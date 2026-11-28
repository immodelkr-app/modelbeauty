// 크루 외부 활동 입력 검증 (POST/PATCH 공용)

export const PLATFORMS = ["youtube", "tiktok", "band", "instagram", "etc"] as const;
export const STATUSES = ["scheduled", "done", "canceled"] as const;

export type ActivityInput = {
  crew_label: string;
  crew_ids: string[];
  platform: string;
  scheduled_at: string;
  title: string;
  url: string | null;
  status: string;
  memo: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseActivity(body: any): { data?: ActivityInput; error?: string } {
  const crew_label = String(body?.crew_label ?? "").trim();
  const title = String(body?.title ?? "").trim();
  const url = String(body?.url ?? "").trim();
  const memo = String(body?.memo ?? "").trim();
  const crew_ids: string[] = Array.isArray(body?.crew_ids) ? [...new Set(body.crew_ids.map(String))] as string[] : [];
  const ts = Date.parse(String(body?.scheduled_at ?? ""));

  if (!crew_label || crew_label.length > 100) return { error: "구글폼 크루 이름을 입력해주세요." };
  if (!title || title.length > 200) return { error: "제목을 입력해주세요. (200자 이내)" };
  if (!PLATFORMS.includes(body?.platform)) return { error: "플랫폼을 선택해주세요." };
  if (!STATUSES.includes(body?.status ?? "scheduled")) return { error: "상태 값이 올바르지 않습니다." };
  if (Number.isNaN(ts)) return { error: "방송 일시를 입력해주세요." };
  if (crew_ids.length > 10 || crew_ids.some((c) => !UUID_RE.test(c))) return { error: "크루 선택이 올바르지 않습니다." };
  if (url && !/^https?:\/\//i.test(url)) return { error: "링크는 http:// 또는 https:// 로 시작해야 합니다." };
  if (memo.length > 2000) return { error: "메모는 2000자 이내로 입력해주세요." };

  return {
    data: {
      crew_label,
      crew_ids,
      platform: body.platform,
      scheduled_at: new Date(ts).toISOString(),
      title,
      url: url || null,
      status: body?.status ?? "scheduled",
      memo: memo || null,
    },
  };
}
