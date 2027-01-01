// 크루 월 정산 — 크루 홈, 마이페이지 카드, 관리자 화면, 월 마감이 같은 식을 쓴다 (확정 방송, 입금완료 주문 기준). 달은 모두 한국 시간

export type MonthInput = {
  id: string;
  crew_label: string;
  status: string;
  scheduled_at: string;
  orders: { items: string[]; hasSales: boolean; crewSales: number | null; myFee: { amount: number; tax: number } | null };
};
export type Adjustment = { id: string; entry_date: string; amount: number; reason: string };
/** late = 이미 마감한 달의 방송 금액이 나중에 바뀌어 이번 달에 반영한 차액, note = 그 이유(반품된 상품 등), items = 계산 당시 입금완료 상품 */
export type Line = { activity_id: string; date: string; label: string; amount: number; tax: number; items: string[]; late?: boolean; note?: string };
export type Closing = {
  id: string; year_month: string; crew_sales: number; fee: number; tax: number; adjust: number; carry: number; net: number;
  lines: Line[]; entries: Adjustment[]; pay_date: string; closed_at: string; paid_at: string | null;
};

const without = (from: string[], remove: string[]) => {
  const rest = [...remove];
  return from.filter((x) => { const i = rest.indexOf(x); if (i >= 0) rest.splice(i, 1); return i < 0; });
};
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
export const addMonth = (key: string, n: number) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
/** "2026-12" 형식. ago = 0 이번 달, 1 지난달 */
export const monthKey = (ago = 0, now = new Date()) => addMonth(kstDay(now.toISOString()).slice(0, 7), -ago);
/** 지급 예정일 기본값: 다음 달 10일, 주말이면 직전 금요일 (공휴일은 관리자가 고친다) */
export function defaultPayDate(key: string) {
  const d = new Date(`${addMonth(key, 1)}-10T00:00:00Z`);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 무료배송 택배비 차감 기록의 id 앞부분. DB에 저장하지 않고 주문서에서 계산한다 (직접 넣은 기록과 구분) */
export const SHIP_ENTRY = "ship:";
/** 방송별 무료배송 택배비 → 환불·차감 기록과 같은 모양 (음수). 마감한 달의 방송은 마감 때와 달라진 금액만 바로 다음 달에 넣는다 */
export function shipEntries(broadcasts: { id: string; scheduled_at: string; status: string; charge: number; items: string[] }[], closings: Closing[]): Adjustment[] {
  const last = closings.map((c) => c.year_month).sort().at(-1) ?? "";
  const settled = closings.flatMap((c) => c.entries).filter((e) => e.id.startsWith(SHIP_ENTRY));
  const ids = new Set([...broadcasts.map((b) => b.id), ...settled.map((e) => e.id.slice(SHIP_ENTRY.length))]); // 삭제된 방송은 마감 내역에만 있다
  return [...ids].flatMap((id) => {
    const b = broadcasts.find((x) => x.id === id);
    const done = settled.filter((e) => e.id === SHIP_ENTRY + id);
    const amount = (b && ["scheduled", "done"].includes(b.status) ? -b.charge : 0) - done.reduce((t, e) => t + e.amount, 0);
    if (!amount) return [];
    const day = b && kstDay(b.scheduled_at);
    const text = b && day ? `[${Number(day.slice(5, 7))}/${Number(day.slice(8))} 방송${b.items.length ? ` · ${b.items.join(", ")}` : ""}] 무료배송 택배비 (크루 부담)${b.items.length > 1 ? ` ${b.items.length}건` : ""}` : done[0].reason;
    const late = !day || day.slice(0, 7) <= last;
    return [{ id: SHIP_ENTRY + id, entry_date: late ? `${addMonth(last, 1)}-01` : day, amount, reason: `${text}${late ? " · 지난 정산 정정" : ""}` }];
  });
}

/** 환불·차감 기록을 방송별로 나눈다. 무료배송은 방송 id로, 직접 넣은 기록은 사유 앞의 "[12/22 판매" 날짜로 찾는다. 못 찾은 기록은 빠지고 월 합계에만 남는다 */
// shortcut: 같은 날 방송이 두 번이면 늦게 시작한 방송에 붙는다, 그런 날이 생기면 crew_adjustments에 방송 id를 저장할 것
export function entriesByBroadcast(broadcasts: { id: string; scheduled_at: string }[], adjustments: Adjustment[], closings: Closing[]) {
  const sorted = [...broadcasts].sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at));
  const map = new Map<string, Adjustment[]>();
  // 마감한 달의 무료배송 택배비는 마감 내역에만 있다 (직접 넣은 기록은 마감 뒤에도 adjustments에 그대로 있다)
  for (const e of [...closings.flatMap((c) => c.entries).filter((x) => x.id.startsWith(SHIP_ENTRY)), ...adjustments]) {
    const sold = /^\[(\d{1,2})\/(\d{1,2}) 판매/.exec(e.reason);
    const day = sold && `-${sold[1].padStart(2, "0")}-${sold[2].padStart(2, "0")}`;
    const id = e.id.startsWith(SHIP_ENTRY) ? e.id.slice(SHIP_ENTRY.length) : day && sorted.find((b) => kstDay(b.scheduled_at).endsWith(day) && kstDay(b.scheduled_at) <= e.entry_date)?.id;
    if (id) map.set(id, [...(map.get(id) ?? []), e]);
  }
  return map;
}

/**
 * net = 이월 + 정산금 - 원천세 + 환불·차감. 마감한 달은 저장된 금액 그대로.
 * 마이너스로 끝난 달만 다음 달로 이월한다 (플러스는 그 달 몫으로 따로 지급). 마감 후 바뀐 방송 금액은 마지막 마감 바로 다음 달에 차액으로 들어간다.
 */
export function crewMonth<T extends MonthInput>(broadcasts: T[], key: string, adjustments: Adjustment[] = [], closings: Closing[] = [], now = new Date()) {
  const counts = (b: T) => ["scheduled", "done"].includes(b.status) && Date.parse(b.scheduled_at) <= now.getTime();
  const list = broadcasts.filter((b) => counts(b) && kstDay(b.scheduled_at).startsWith(key));
  const base = { key, label: `${Number(key.slice(5))}월`, list };

  const closing = closings.find((c) => c.year_month === key) ?? null;
  if (closing) {
    const { crew_sales, fee, tax, adjust, carry, net, lines, entries } = closing;
    return { ...base, crewSales: crew_sales, fee, tax, adjust, carry, net, lines, entries, pending: 0, closing };
  }

  const settled = closings.flatMap((c) => c.lines);
  const diff = (id: string, b: T | undefined): Pick<Line, "amount" | "tax"> => {
    const done = settled.filter((l) => l.activity_id === id);
    const fee = b && counts(b) ? b.orders.myFee : null;
    return { amount: (fee?.amount ?? 0) - done.reduce((t, l) => t + l.amount, 0), tax: (fee?.tax ?? 0) - done.reduce((t, l) => t + l.tax, 0) };
  };
  // 가장 최근 마감 때의 상품 목록과 비교
  const lateInfo = (id: string, b: T | undefined): Pick<Line, "items" | "late" | "note"> => {
    const items = b && counts(b) ? b.orders.items : [];
    const before = [...closings].sort((x, y) => y.year_month.localeCompare(x.year_month)).flatMap((c) => c.lines).find((l) => l.activity_id === id)?.items;
    if (!before) return { items, late: true, note: "지난 마감 때 빠진 방송" };
    const gone = without(before, items);
    const added = without(items, before);
    return { items, late: true, note: [gone.length ? `판매 취소: ${gone.join(", ")}` : "", added.length ? `추가 판매: ${added.join(", ")}` : ""].filter(Boolean).join(" / ") || "금액·수수료율 변경" };
  };
  const lines: Line[] = list.map((b) => ({ activity_id: b.id, date: kstDay(b.scheduled_at), label: b.crew_label, items: b.orders.items, ...diff(b.id, b) }));

  const last = closings.map((c) => c.year_month).sort().at(-1);
  if (last && addMonth(last, 1) === key) {
    const closed = new Set(closings.map((c) => c.year_month));
    const late = new Map<string, Line>();
    // 삭제되었거나 출연자에서 빠진 방송은 broadcasts에 없으므로 마감 내역에서도 찾는다
    for (const l of settled) if (!broadcasts.some((b) => b.id === l.activity_id)) late.set(l.activity_id, { ...l, ...diff(l.activity_id, undefined), ...lateInfo(l.activity_id, undefined) });
    for (const b of broadcasts) if (closed.has(kstDay(b.scheduled_at).slice(0, 7))) late.set(b.id, { activity_id: b.id, date: kstDay(b.scheduled_at), label: b.crew_label, ...diff(b.id, b), ...lateInfo(b.id, b) });
    lines.push(...late.values());
  }
  const shown = lines.filter((l) => l.amount || l.tax).sort((a, b) => a.date.localeCompare(b.date));

  const fee = shown.reduce((t, l) => t + l.amount, 0);
  const tax = shown.reduce((t, l) => t + l.tax, 0);
  const entries = adjustments.filter((a) => a.entry_date.startsWith(key));
  const adjust = entries.reduce((t, a) => t + a.amount, 0);
  const hasPrior = adjustments.some((a) => a.entry_date.slice(0, 7) < key) || closings.some((c) => c.year_month < key);
  const carry: number = hasPrior ? Math.min(0, crewMonth(broadcasts, addMonth(key, -1), adjustments, closings, now).net) : 0;
  return {
    ...base,
    crewSales: list.reduce((t, b) => t + (b.orders.crewSales ?? 0), 0),
    fee, tax, adjust, carry, net: carry + fee - tax + adjust, lines: shown, entries,
    pending: list.filter((b) => b.orders.hasSales && !b.orders.myFee).length,
    closing,
  };
}

/** 정산할 내용이 하나라도 있는 달인지 (없으면 알림도 보내지 않는다) */
export const hasSettlement = (m: { net: number; lines: unknown[]; entries: unknown[] }) => m.net !== 0 || m.lines.length > 0 || m.entries.length > 0;
