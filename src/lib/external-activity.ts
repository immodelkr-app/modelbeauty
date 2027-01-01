// 크루 외부 방송(방송 1건) 입력 검증 (POST/PATCH 공용)

import type { createSupabaseAdmin } from "@/lib/supabase/server";

export const PLATFORMS = ["youtube", "naver", "coupang", "grip", "modelbeauty", "tiktok", "band", "instagram", "etc"] as const;
// requested = 크루 신청(승인 대기), rejected = 반려
export const STATUSES = ["requested", "rejected", "scheduled", "done", "canceled"] as const;
// 확정된 방송만 시간대를 차지하고 매출·기재 대상이 된다
export const CONFIRMED_STATUSES = ["scheduled", "done"];
export const isConfirmed = (status: string) => CONFIRMED_STATUSES.includes(status);
// 구글폼 크루 이름 ↔ 방송 크루 이름: 띄어쓰기·끝의 "라이브"는 무시 ("핸썸언니 라이브" = "핸썸언니")
const crewKey = (label: string | null | undefined) => (label ?? "").replace(/\s+/g, "").replace(/라이브$/, "");
export const sameCrew = (a: string | null | undefined, b: string | null | undefined) => crewKey(a) === crewKey(b);
/** 주문 ↔ 방송 연결: 앱 주문서는 방송이 정해져 있고, 구글폼은 크루 이름 + 방송날짜로 맞춘다 */
export const isOrderOf = (o: { activity_id?: string; crew_label: string; broadcast_date: string | null }, a: { id: string; crew_label: string }, date: string) =>
  o.activity_id ? o.activity_id === a.id : sameCrew(o.crew_label, a.crew_label) && o.broadcast_date === date;

export type Slot = { scheduled_at: string; ended_at: string | null };
const DAY_MS = 24 * 3600_000;
// 종료 시각이 없는 기존 방송은 2시간으로 본다
const slotEnd = (s: Slot) => (s.ended_at ? Date.parse(s.ended_at) : Date.parse(s.scheduled_at) + 2 * 3600_000);
export const overlaps = (a: Slot, b: Slot) => Date.parse(a.scheduled_at) < slotEnd(b) && Date.parse(b.scheduled_at) < slotEnd(a);
/** 라이브 주문서: 방송 종료 2시간 뒤까지 주문을 받는다 */
export const takesOrders = (s: Slot, now = Date.now()) => now <= slotEnd(s) + 2 * 3600_000;
/** 통합 주문서의 지난 방송 주문: 방송 종료 7일 뒤까지 (방송이 끝난 뒤 구매를 결심한 고객, 크루 대신 입력) */
export const takesLateOrders = (s: Slot, now = Date.now()) => now <= slotEnd(s) + 7 * DAY_MS;
const seoulDate = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }); // YYYY-MM-DD
/** 고객이 폼에서 방송날짜를 잘못 고른 주문: 그 날짜에 크루 방송이 없으면, 주문한 시각에 주문을 받던 같은 크루 방송의 날짜로 바로잡는다 (activities = 확정 방송) */
export function fixBroadcastDate<T extends { crew_label: string; broadcast_date: string | null; submitted_at: string | null }>(o: T, activities: (Slot & { crew_label: string })[]): T {
  if (!o.submitted_at) return o;
  const at = Date.parse(o.submitted_at);
  const mine = activities.filter((a) => sameCrew(a.crew_label, o.crew_label));
  if (mine.some((a) => seoulDate(a.scheduled_at) === o.broadcast_date)) return o;
  const live = mine.find((a) => at >= Date.parse(a.scheduled_at) && takesOrders(a, at));
  return live ? { ...o, broadcast_date: seoulDate(live.scheduled_at) } : o;
}
/** 크루가 앱 라이브를 시작할 수 있는 시간: 1시간 전 ~ 종료 2시간 뒤 */
export const canStartLive = (s: Slot, now = Date.now()) => now >= Date.parse(s.scheduled_at) - 3600_000 && takesOrders(s, now);
/** 크루가 올린 커버 사진: 우리 저장소 주소만 허용 (빈값 = 없음, undefined = 잘못된 값) */
export function parseCover(v: unknown): string | null | undefined {
  const url = String(v ?? "").trim();
  if (!url) return null;
  return url.startsWith(`${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/^["']|["']$/g, "")}/storage/v1/object/public/product-images/`) && url.length < 500 ? url : undefined;
}
/** 고정 주소에 띄울 방송: 가장 최근에 시작한 방송, 마감됐으면 다음 방송 */
export function orderSlot<T extends Slot>(slots: T[], now = Date.now()): T | undefined {
  const open = slots.filter((s) => takesOrders(s, now)).sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  return open.findLast((s) => Date.parse(s.scheduled_at) <= now) ?? open[0];
}
/** 고객 화면의 방송 상태 (등록된 방송 시간 기준) */
export const slotPhase = (s: Slot, now = Date.now()): "soon" | "live" | "ended" => (now < Date.parse(s.scheduled_at) ? "soon" : now < slotEnd(s) ? "live" : "ended");
/** 통합 주문서에서 지금 주문받는 방송: 출연 크루 구성마다 하나, 시작 10분 전부터. 끝난 방송은 아래로, 나머지는 방송 시각 순 */
export function nowSlots<T extends Slot & { crew_ids: string[] }>(slots: T[], now = Date.now()): T[] {
  const groups = new Map<string, T[]>();
  for (const s of slots) {
    if (Date.parse(s.scheduled_at) - 600_000 > now) continue;
    const key = [...s.crew_ids].sort().join();
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()].flatMap((g) => orderSlot(g, now) ?? []).sort((a, b) => Number(slotPhase(a, now) === "ended") - Number(slotPhase(b, now) === "ended") || Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
}
/** 통합 주문서의 예정 방송 안내: 오늘부터 7일 뒤까지 아직 시작하지 않은 방송 (방송 시각 순) */
export const weekSlots = <T extends Slot>(slots: T[], now = Date.now()): T[] =>
  slots
    .filter((s) => Date.parse(s.scheduled_at) > now && seoulDate(s.scheduled_at) <= seoulDate(new Date(now + 7 * DAY_MS).toISOString()))
    .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
/** 통합 주문서의 지난 방송: 종료 7일 뒤까지, 최근 방송부터 */
export const pastSlots = <T extends Slot>(slots: T[], now = Date.now()): T[] =>
  slots
    .filter((s) => slotPhase(s, now) === "ended" && takesLateOrders(s, now))
    .sort((a, b) => Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at));
/** 고객에게 보여줄 방송 시간과 주문 마감 시각 */
export const orderTimes = (s: Slot) => {
  const t = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" }).replace(":00", "시").replace(/:(\d\d)/, "시 $1분");
  const start = t(Date.parse(s.scheduled_at)), end = t(slotEnd(s));
  return { time: `${start}~${start.slice(0, 2) === end.slice(0, 2) ? end.slice(3) : end}`, until: t(slotEnd(s) + 2 * 3600_000) };
};
export const slotParts = (s: Slot) => {
  const tz = { timeZone: "Asia/Seoul" } as const;
  const time = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { ...tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const start = new Date(s.scheduled_at);
  const min = Math.round((slotEnd(s) - start.getTime()) / 60_000);
  const length = [min >= 60 && `${Math.floor(min / 60)}시간`, min % 60 > 0 && `${min % 60}분`].filter(Boolean).join(" ");
  return {
    date: start.toLocaleDateString("ko-KR", { ...tz, month: "numeric", day: "numeric" }),
    weekday: start.toLocaleDateString("ko-KR", { ...tz, weekday: "short" }),
    time: `${time(start.getTime())}~${time(slotEnd(s))}`,
    length,
  };
};
export const slotText = (s: Slot) => {
  const p = slotParts(s);
  return `${p.date} (${p.weekday}) ${p.time}`;
};

/** 같은 시간대에 이미 확정된 방송 (크루·장소 구분 없이 한 시간대에 하나) */
export async function findConflict(admin: ReturnType<typeof createSupabaseAdmin>, slot: Slot, excludeId?: string) {
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id, crew_label, scheduled_at, ended_at")
    .in("status", CONFIRMED_STATUSES)
    .lt("scheduled_at", new Date(slotEnd(slot)).toISOString())
    .gt("scheduled_at", new Date(Date.parse(slot.scheduled_at) - DAY_MS).toISOString());
  if (error) throw error;
  return (data ?? []).find((a) => a.id !== excludeId && overlaps(a, slot)) ?? null;
}
// 방송실: studio(=당산, 초기값 호환) · jamsil · namdaemun, 그 외 장소는 onsite + location_detail 필수
export const LOCATIONS = ["jamsil", "namdaemun", "studio", "onsite"] as const;
// 기본 이름. 관리자가 바꾼 이름은 system_settings.broadcast_location_names에 저장된다
export const LOCATION_LABEL: Record<string, string> = {
  jamsil: "잠실 스튜디오",
  namdaemun: "남대문 스튜디오",
  studio: "당산 스튜디오",
  onsite: "기타 장소",
  app: "앱 라이브 (장소 미지정)",
};
// 화면 표시: 기타 장소는 입력한 장소명을 그대로
export const locationText = (type: string, detail: string | null, names: Record<string, string>) =>
  type === "onsite" ? detail || "기타 장소" : `${names[type] ?? type}${detail ? ` · ${detail}` : ""}`;

export const LOCATION_NAMES_KEY = "broadcast_location_names";
/** 저장된 장소 이름 + 기본 이름. 빈칸이면 기본 이름을 쓴다 */
export function parseLocationNames(v: unknown): Record<string, string> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const names = { ...LOCATION_LABEL };
  for (const key of LOCATIONS) if (key !== "onsite") names[key] = String(o[key] ?? "").trim().slice(0, 50) || LOCATION_LABEL[key];
  return names;
}
export async function loadLocationNames(admin: ReturnType<typeof createSupabaseAdmin>) {
  const { data, error } = await admin.from("system_settings").select("value").eq("key", LOCATION_NAMES_KEY).maybeSingle();
  if (error) throw error;
  return parseLocationNames(data?.value);
}

/** 업체에 마지막으로 안내한 일정 (crew_external_activities.vendor_notice) */
export type VendorNotice = { vendor_id: string; scheduled_at: string; text: string };
export type VendorAct = Slot & { status: string; vendor_id: string | null; crew_label: string; location_type: string; location_detail: string | null; vendor_notice: VendorNotice | null };
/** approve = 승인(첫 안내 포함), update = 이미 안내한 방송의 변경·취소만, resend = 관리자가 직접 다시 보내기 */
export type VendorNoticeMode = "approve" | "update" | "resend";
/** 업체에 보낼 문자 목록. notice = 발송 성공 시 저장할 값. 이미 시작한 일정은 안내하지 않는다 */
export function vendorNotices(a: VendorAct, mode: VendorNoticeMode, names: Record<string, string>, now = Date.now()): { kind: "확정" | "변경" | "취소"; vendor_id: string; text: string; notice: VendorNotice | null }[] {
  if (a.status === "requested" || a.status === "done") return []; // 변경 신청은 승인·반려될 때 안내
  const prev = a.vendor_notice;
  const time = a.ended_at ? slotText(a) : `${slotText(a).split("~")[0]} 시작`;
  const next: VendorNotice | null = a.status === "scheduled" && a.vendor_id
    ? { vendor_id: a.vendor_id, scheduled_at: a.scheduled_at, text: `크루: ${a.crew_label}\n일시: ${time}\n장소: ${locationText(a.location_type, a.location_detail, names)}` }
    : null;
  const out: ReturnType<typeof vendorNotices> = [];
  const same = prev && prev.vendor_id === next?.vendor_id;
  if (prev && !same && Date.parse(prev.scheduled_at) > now) out.push({ kind: "취소", vendor_id: prev.vendor_id, text: prev.text, notice: null });
  if (next && Date.parse(next.scheduled_at) > now && (prev || mode !== "update") && (!same || prev.text !== next.text || mode === "resend")) {
    out.push({ kind: same && prev.text !== next.text ? "변경" : "확정", vendor_id: next.vendor_id, text: next.text, notice: next });
  }
  return out;
}

export type ChannelInput = { platform: string; live_stream_id: string | null; sales: number | null; views: number | null };

export type ActivityInput = {
  crew_label: string;
  crew_ids: string[];
  vendor_id: string | null;
  location_type: string;
  location_detail: string | null;
  scheduled_at: string;
  ended_at: string | null;
  title: string;
  url: string | null;
  status: string;
  memo: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 유튜브 영상 링크 → 영상 ID. 영상 주소가 아닌 유튜브 링크(채널 홈 등)는 null, 유튜브가 아니면 undefined */
export function youtubeId(link: string | null): string | null | undefined {
  let u: URL;
  try {
    u = new URL(link ?? "");
  } catch {
    return undefined;
  }
  const short = u.hostname === "youtu.be";
  if (!short && !/^([\w-]+\.)*youtube\.com$/.test(u.hostname)) return undefined;
  const id = short ? u.pathname.slice(1).split("/")[0] : u.pathname === "/watch" ? u.searchParams.get("v") : u.pathname.match(/^\/(?:live|shorts|embed|video)\/([^/]+)/)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
function urlError(url: string) {
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) return "링크는 http:// 또는 https:// 로 시작해야 합니다.";
  if (youtubeId(url) === null) return "유튜브 채널 주소가 아니라 방송 영상 링크를 넣어주세요. 유튜브 방송에서 [공유] > [링크 복사]를 누르면 됩니다.";
}

// 빈칸 = 미입력(null), 그 외엔 0 이상 정수만
function optInt(v: unknown): number | null | undefined {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isSafeInteger(n) && n >= 0 && n < 2_000_000_000 ? n : undefined;
}

// 관리자만 입력하는 정산 조건. 크루 일정 등록·수정(crewScheduleInput)으로는 바꿀 수 없도록 parseActivity와 분리
export function parseTerms(body: any): { terms?: { vendor_payout: number | null; deposit_used: number; crew_rate: number | null; house_rate: number | null; card_crew_rate: number | null; card_fee_rate: number | null }; error?: string } {
  const vendor_payout = optInt(body?.vendor_payout);
  if (vendor_payout === undefined) return { error: "업체공급가는 0 이상의 숫자로 입력해주세요." };
  const deposit_used = body?.status === "canceled" ? 0 : optInt(body?.deposit_used); // 취소한 방송은 예치금을 쓰지 않는다
  if (deposit_used === undefined) return { error: "예치금 사용액을 확인해주세요." };
  const rate = (v: unknown) => (v == null || String(v).trim() === "" ? null : Number(v));
  const crew_rate = rate(body?.crew_rate);
  const house_rate = rate(body?.house_rate);
  const card_crew_rate = rate(body?.card_crew_rate);
  const card_fee_rate = rate(body?.card_fee_rate);
  if ([crew_rate, house_rate, card_crew_rate, card_fee_rate].some((r) => r !== null && !(r >= 0 && r <= 100)) || (crew_rate ?? 0) + (house_rate ?? 0) > 100) {
    return { error: "수수료율은 0~100 사이, 합계 100 이하로 입력해주세요." };
  }
  if ((card_crew_rate == null) !== (card_fee_rate == null)) return { error: "카드결제 크루 수수료율과 카드 수수료율은 함께 입력해주세요." };
  return { terms: { vendor_payout, deposit_used: deposit_used ?? 0, crew_rate, house_rate, card_crew_rate, card_fee_rate } };
}

export function parseActivity(body: any): { data?: ActivityInput; channels?: ChannelInput[]; error?: string } {
  const crew_label = String(body?.crew_label ?? "").trim();
  const title = String(body?.title ?? "").trim();
  const url = String(body?.url ?? "").trim();
  const memo = String(body?.memo ?? "").trim();
  const location_detail = String(body?.location_detail ?? "").trim();
  const vendor_id = String(body?.vendor_id ?? "").trim() || null;
  const crew_ids: string[] = Array.isArray(body?.crew_ids) ? [...new Set(body.crew_ids.map(String))] as string[] : [];
  const ts = Date.parse(String(body?.scheduled_at ?? ""));
  const endTs = body?.ended_at ? Date.parse(String(body.ended_at)) : null;

  if (!crew_label || crew_label.length > 100) return { error: "구글폼 크루 이름을 입력해주세요." };
  if (!title || title.length > 200) return { error: "제목을 입력해주세요. (200자 이내)" };
  if (!STATUSES.includes(body?.status ?? "scheduled")) return { error: "상태 값이 올바르지 않습니다." };
  if (!LOCATIONS.includes(body?.location_type ?? "studio")) return { error: "장소 값이 올바르지 않습니다." };
  if (Number.isNaN(ts)) return { error: "방송 시작 시각을 입력해주세요." };
  if (endTs !== null && (Number.isNaN(endTs) || endTs <= ts)) return { error: "종료 시각은 시작 시각보다 뒤여야 합니다." };
  if (crew_ids.length > 10 || crew_ids.some((c) => !UUID_RE.test(c))) return { error: "크루 선택이 올바르지 않습니다." };
  if (vendor_id && !UUID_RE.test(vendor_id)) return { error: "브랜드 선택이 올바르지 않습니다." };
  const badUrl = urlError(url);
  if (badUrl) return { error: badUrl };
  if (memo.length > 2000) return { error: "메모는 2000자 이내로 입력해주세요." };
  if (location_detail.length > 200) return { error: "장소는 200자 이내로 입력해주세요." };
  if ((body?.location_type ?? "studio") === "onsite" && !location_detail) return { error: "기타 장소를 입력해주세요." };

  const rawChannels: any[] = Array.isArray(body?.channels) ? body.channels : [];
  if (rawChannels.length === 0) return { error: "송출 채널을 하나 이상 선택해주세요." };
  const channels: ChannelInput[] = [];
  for (const c of rawChannels) {
    if (!PLATFORMS.includes(c?.platform)) return { error: "채널 값이 올바르지 않습니다." };
    if (channels.some((x) => x.platform === c.platform)) return { error: "같은 채널이 중복되었습니다." };
    const sales = optInt(c?.sales);
    const views = optInt(c?.views);
    if (sales === undefined || views === undefined) return { error: "매출·조회수는 0 이상의 숫자로 입력해주세요." };
    const live_stream_id = c.platform === "modelbeauty" ? String(c?.live_stream_id ?? "").trim() || null : null;
    if (live_stream_id && !UUID_RE.test(live_stream_id)) return { error: "앱 라이브 선택이 올바르지 않습니다." };
    channels.push({ platform: c.platform, live_stream_id, sales, views });
  }

  return {
    channels,
    data: {
      crew_label,
      crew_ids,
      vendor_id,
      location_type: body?.location_type ?? "studio",
      location_detail: body?.location_type === "onsite" ? location_detail : null, // 방송실은 이름만으로 충분
      scheduled_at: new Date(ts).toISOString(),
      ended_at: endTs === null ? null : new Date(endTs).toISOString(),
      title,
      url: url || null,
      status: body?.status ?? "scheduled",
      memo: memo || null,
    },
  };
}

// 앱 채널이 이미 채워졌는지(앱 라이브 연결 또는 수기 결과). 크루가 채널만 고른 상태는 아직 빈 것 → 자동 짝짓기 대상
export const hasAppResult = (channels: { platform: string; live_stream_id: string | null; sales: number | null; views: number | null }[]) =>
  channels.some((c) => c.platform === "modelbeauty" && (!!c.live_stream_id || c.sales != null || c.views != null));

// 동시 송출한 앱 라이브 ↔ 등록 방송 짝짓기: 출연 크루가 겹치고 시작 시각 차이가 2시간 이내인 가장 가까운 방송.
// 확정되지 않은 방송(승인 대기·반려·취소)과 이미 앱 채널이 채워진 방송(hasApp)은 제외. 반환: 앱 라이브 id → 방송 id
// shortcut: 관리자가 앱 채널을 빼도 조건이 맞으면 다시 합쳐진다, 따로 두어야 할 방송이 생기면 제외 표시 추가
export function matchAppStreams(
  streams: { id: string; start: string; crew_ids: string[] }[],
  activities: { id: string; scheduled_at: string; crew_ids: string[] | null; status: string; hasApp: boolean }[]
) {
  const gap = (s: { start: string }, a: { scheduled_at: string }) => Math.abs(Date.parse(s.start) - Date.parse(a.scheduled_at));
  const pairs = streams
    .flatMap((s) => activities.filter((a) => isConfirmed(a.status) && !a.hasApp && (a.crew_ids ?? []).some((c) => s.crew_ids.includes(c)) && gap(s, a) <= 2 * 3600_000).map((a) => ({ s, a, gap: gap(s, a) })))
    .sort((x, y) => x.gap - y.gap);
  const matched = new Map<string, string>();
  const used = new Set<string>();
  for (const { s, a } of pairs) {
    if (matched.has(s.id) || used.has(a.id)) continue;
    matched.set(s.id, a.id);
    used.add(a.id);
  }
  return matched;
}

// 지금 보내야 할 방송 알림. 앱 라이브의 실제 시작·종료만 기준으로 삼고, 예정 시각만으로는 보내지 않는다.
// 1시간 안에 일어난 것만 (지난 방송에 뒤늦게 보내지 않음)
export function dueAlerts(
  u: { key: string; stream: { status: string; started_at: string | null; ended_at: string | null } },
  now: number
): { type: "start" | "end"; key: string }[] {
  const recent = (v: string | null) => !!v && Date.parse(v) <= now && now - Date.parse(v) < 3600_000;
  const { status, started_at, ended_at } = u.stream;
  const out: { type: "start" | "end"; key: string }[] = [];
  if (recent(started_at)) out.push({ type: "start", key: `start:${u.key}` });
  if (status === "ended" && started_at && recent(ended_at)) out.push({ type: "end", key: `end:${u.key}` });
  return out;
}

// 채널 행 교체: 먼저 upsert 후 빠진 채널만 삭제 → 중간 실패해도 기존 입력값이 사라지지 않음
export async function saveChannels(admin: ReturnType<typeof createSupabaseAdmin>, activityId: string, channels: ChannelInput[]) {
  const { error } = await admin
    .from("crew_external_activity_channels")
    .upsert(channels.map((c) => ({ ...c, activity_id: activityId })), { onConflict: "activity_id,platform" });
  if (error) throw error;
  const { error: delErr } = await admin
    .from("crew_external_activity_channels")
    .delete()
    .eq("activity_id", activityId)
    .not("platform", "in", `(${channels.map((c) => c.platform).join(",")})`);
  if (delErr) throw delErr;
}

// 크루 방송 후 기재: 실제 시작·종료, 채널별 조회수, 특이사항. 매출은 받지 않는다(구글폼·앱 자동, 플랫폼 매출은 관리자).
export function parseReport(body: any): {
  report?: { scheduled_at: string; ended_at: string; note: string | null; url?: string | null; views: { platform: string; views: number | null }[] };
  error?: string;
} {
  const start = Date.parse(String(body?.scheduled_at ?? ""));
  const end = Date.parse(String(body?.ended_at ?? ""));
  if (Number.isNaN(start) || Number.isNaN(end)) return { error: "실제 시작·종료 시각을 입력해주세요." };
  if (end <= start) return { error: "종료 시각은 시작 시각보다 뒤여야 합니다." };
  if (end - start > 24 * 3600_000) return { error: "방송 시간이 24시간을 넘습니다. 날짜를 확인해주세요." };
  const note = String(body?.note ?? "").trim();
  if (note.length > 2000) return { error: "특이사항은 2000자 이내로 입력해주세요." };

  // url을 보내지 않으면(이전 화면) 기존 링크 유지
  const url = body?.url === undefined ? undefined : String(body.url ?? "").trim();
  const badUrl = url && urlError(url);
  if (badUrl) return { error: badUrl };

  const raw: any[] = Array.isArray(body?.views) ? body.views : [];
  if (raw.length > PLATFORMS.length) return { error: "채널 값이 올바르지 않습니다." };
  const views: { platform: string; views: number | null }[] = [];
  for (const r of raw) {
    if (!PLATFORMS.includes(r?.platform)) return { error: "채널 값이 올바르지 않습니다." };
    if (views.some((x) => x.platform === r.platform)) return { error: "같은 채널이 중복되었습니다." };
    const v = optInt(r?.views);
    if (v === undefined) return { error: "조회수는 0 이상의 숫자로 입력해주세요." };
    views.push({ platform: r.platform as string, views: v });
  }
  return { report: { scheduled_at: new Date(start).toISOString(), ended_at: new Date(end).toISOString(), note: note || null, ...(url === undefined ? {} : { url: url || null }), views } };
}

// 크루가 등록·수정하는 일정 → parseActivity 입력으로 변환.
// 크루는 채널 이름만 고른다: 기존 채널의 입력 결과·앱 라이브 연결은 유지, 새 채널은 빈값.
// 아임모델 라이브 앱(modelbeauty)도 고를 수 있고, 실제 앱 라이브와의 연결은 자동 짝짓기나 관리자가 한다.
/** 유튜브로 방송하면 앱 라이브도 함께 만든다 (영상은 시작할 때 유튜브에서 찾아 연결) */
export const withAppLive = (platforms: string[]) => (platforms.includes("youtube") && !platforms.includes("modelbeauty") ? [...platforms, "modelbeauty"] : platforms);

export function crewScheduleInput(
  body: any,
  fixed: { crew_label: string; crew_ids: string[]; status: string },
  existing: { platform: string; live_stream_id: string | null; sales: number | null; views: number | null }[] = []
) {
  if (!String(body?.vendor_id ?? "").trim()) return { error: "브랜드를 선택해주세요. 목록에 없으면 관리자에게 요청해주세요." };
  if (!body?.ended_at) return { error: "방송 종료 시각을 입력해주세요." };
  if (Date.parse(String(body.ended_at)) - Date.parse(String(body?.scheduled_at)) > DAY_MS) return { error: "방송 시간이 24시간을 넘습니다. 날짜를 확인해주세요." };
  const platforms = withAppLive(Array.isArray(body?.platforms) ? [...new Set<string>(body.platforms.map(String))] : []);
  if (existing.some((c) => c.live_stream_id && !platforms.includes(c.platform))) {
    return { error: "관리자가 연결한 앱 라이브 채널은 뺄 수 없습니다." };
  }
  const channels = platforms.map((platform) => existing.find((c) => c.platform === platform) ?? { platform, live_stream_id: null, sales: null, views: null });
  return parseActivity({ ...body, ...fixed, channels });
}
