// 엑셀을 내 PC의 정해둔 폴더에 바로 저장한다 (PC 크롬·엣지). 폴더는 처음 한 번만 고르고, 지원하지 않는 브라우저에서는 일반 다운로드

type Dir = FileSystemDirectoryHandle & { queryPermission(o: object): Promise<string>; requestPermission(o: object): Promise<string> };
type Picker = (o: object) => Promise<Dir>;
export type SaveFile = { folder?: string; name: string; data: ArrayBuffer };

const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
export const canPickFolder = () => typeof window !== "undefined" && !!picker();

function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("save-folder", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("dirs");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction("dirs", mode).objectStore("dirs"));
      req.onsuccess = () => { resolve(req.result); open.result.close(); };
      req.onerror = () => { reject(req.error); open.result.close(); };
    };
  });
}

const ACCESS = { mode: "readwrite" };
/** 저장할 폴더. 버튼을 누른 직후에 불러야 한다 (브라우저 규칙). 취소하면 null */
export async function pickFolder(change = false): Promise<Dir | null> {
  const saved = change ? undefined : await store<Dir | undefined>("readonly", (s) => s.get("crew")).catch(() => undefined);
  try {
    if (saved && ((await saved.queryPermission(ACCESS)) === "granted" || (await saved.requestPermission(ACCESS)) === "granted")) return saved;
    if (saved) return null;
    const dir = await picker()!({ id: "crew-settlement", ...ACCESS });
    await store("readwrite", (s) => s.put(dir, "crew")).catch(() => {}); // 기억하지 못해도 이번 저장은 된다
    return dir;
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
}

const safe = (name: string) => name.trim().replace(/[\\/:*?"<>|]/g, "_");

/** 폴더를 먼저 고른 뒤 build로 파일을 만든다 (누른 지 오래되면 브라우저가 폴더 창을 막는다). 저장한 곳을 알려주는 문구, 취소하면 null */
export async function saveFiles(build: () => Promise<SaveFile[]>): Promise<string | null> {
  const root = canPickFolder() ? await pickFolder() : undefined;
  if (root === null) return null;
  const files = await build();
  if (!root) {
    for (const f of files) {
      const url = URL.createObjectURL(new Blob([f.data]));
      Object.assign(document.createElement("a"), { href: url, download: safe(f.name) }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    return "다운로드 폴더에 저장했습니다.";
  }
  const at = (f: SaveFile, create: boolean) => (f.folder ? root.getDirectoryHandle(safe(f.folder), { create }) : Promise.resolve(root as FileSystemDirectoryHandle));
  const missing = (e: Error) => { if (e.name === "NotFoundError") return null; throw e; };
  const exists = [];
  for (const f of files) if (await at(f, false).then((d) => d.getFileHandle(safe(f.name))).catch(missing)) exists.push(f.name);
  if (exists.length && !confirm(`이미 있는 파일을 새 내용으로 바꿀까요?\n\n${exists.join("\n")}`)) return null;

  const failed = [];
  for (const f of files) {
    try {
      const out = await (await (await at(f, true)).getFileHandle(safe(f.name), { create: true })).createWritable();
      await out.write(f.data);
      await out.close();
    } catch (e) {
      console.error("[saveFiles]", f.name, e);
      failed.push(f.name);
    }
  }
  if (failed.length) throw new Error(`저장하지 못한 파일이 있습니다. 엑셀에서 열려 있으면 닫고 다시 눌러주세요.\n\n${failed.join("\n")}`);
  return `"${root.name}" 폴더에 저장했습니다.\n\n${files.map((f) => (f.folder ? `${f.folder} › ` : "") + f.name).join("\n")}`;
}
