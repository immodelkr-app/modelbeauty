// 크루 공지 공용 규칙: 대상 크루, 게시 기간, 입력 검증

export type CrewNotice = { id: string; title: string; body: string; important: boolean; crew_ids: string[] | null; ends_on: string | null; created_at: string };
/** 크루 화면에 내려주는 공지. isNew = 게시 중이고 아직 확인하지 않음 */
export type MyNotice = Pick<CrewNotice, "id" | "title" | "body" | "important" | "created_at"> & { isNew: boolean };

export const NOTICE_COLUMNS = "id, title, body, important, crew_ids, ends_on, created_at";
export const NOTICE_READ_EVENT = "crew-notice-read"; // 확인하면 하단 메뉴의 빨간 점을 갱신

/** 종료일 당일(한국 시간)까지 게시 중 */
export const noticeActive = (n: { ends_on: string | null }, now = Date.now()) =>
  !n.ends_on || new Date(now + 9 * 3600_000).toISOString().slice(0, 10) <= n.ends_on;

export const noticeFor = (n: { crew_ids: string[] | null }, crewId: string) => !n.crew_ids || n.crew_ids.includes(crewId);

export function parseNotice(body: any, crewIds: string[]): { error: string } | { data: Omit<CrewNotice, "id" | "created_at"> } {
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  const ends_on = body?.ends_on || null;
  const crew_ids = body?.crew_ids ?? null;
  if (!title || title.length > 100) return { error: "제목을 입력해주세요. (100자 이내)" };
  if (!text || text.length > 3000) return { error: "내용을 입력해주세요. (3,000자 이내)" };
  const at = Date.parse(`${ends_on}T00:00:00Z`);
  if (ends_on && (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== ends_on)) return { error: "게시 종료일을 확인해주세요." };
  if (crew_ids && (!Array.isArray(crew_ids) || !crew_ids.length || crew_ids.some((id) => !crewIds.includes(id)))) return { error: "받는 크루를 선택해주세요." };
  return { data: { title, body: text, important: body?.important === true, crew_ids: crew_ids && [...new Set<string>(crew_ids)], ends_on } };
}
