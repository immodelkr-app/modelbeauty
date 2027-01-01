// 아임모델 매출 보고서: 확정된 지난 방송을 업체·크루·월별로 모은다. 금액은 크루 방송 매출 화면과 같은 식(settlementOf)을 쓴다

import { isConfirmed, isOrderOf } from "@/lib/external-activity";
import { kstDate, settlementOf, type SheetOrderRow } from "@/lib/live-order-sheet";

type Channel = { live_stream_id: string | null; sales: number | null; views: number | null; auto_sales: number | null; auto_views: number | null };
type Activity = {
  id: string; crew_label: string; crew_ids: string[]; vendor_id: string | null; status: string; scheduled_at: string; ended_at: string | null; channels: Channel[];
  vendor_payout?: number | null; deposit_used?: number; crew_rate?: number | null; house_rate?: number | null; card_crew_rate?: number | null;
};
type Order = SheetOrderRow & { activity_id?: string };
export type ReportData = { activities: Activity[]; orders: Order[]; crews: { id: string; name: string; nickname: string | null }[]; vendors: { id: string; name: string; issues_tax_invoice: boolean }[] };

/** sales = 판매가(택배비 제외) + 채널 매출, pay = 크루 정산금(세전), house = 아임모델 수익, pending = 수익을 아직 계산할 수 없는 방송 */
export type Row = { name: string; count: number; minutes: number; sales: number; sold: number; views: number; pay: number; house: number; pending: number };
const empty = (name: string): Row => ({ name, count: 0, minutes: 0, sales: 0, sold: 0, views: 0, pay: 0, house: 0, pending: 0 });
const byRank = (a: Row, b: Row) => b.sales - a.sales || b.count - a.count || a.name.localeCompare(b.name);

/** from·to = "2026-12" (양 끝 포함) */
export function salesReport({ activities, orders, crews, vendors }: ReportData, from: string, to: string, now = Date.now()) {
  const inRange = (date: string | null) => !!date && date.slice(0, 7) >= from && date.slice(0, 7) <= to;
  const acts = activities.filter((a) => isConfirmed(a.status) && Date.parse(a.scheduled_at) <= now && inRange(kstDate(a.scheduled_at))).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));

  // 주문 1건은 방송 1건에만: 같은 날 같은 크루 방송이 여럿이면 주문 직전에 시작한 방송
  const ordersOf = new Map<string, Order[]>();
  let unmatched = 0;
  for (const o of orders) {
    if (!o.paid || !inRange(o.broadcast_date)) continue;
    const found = acts.filter((a) => isOrderOf(o, a, kstDate(a.scheduled_at)));
    const act = found.filter((a) => o.submitted_at && Date.parse(a.scheduled_at) <= Date.parse(o.submitted_at)).at(-1) ?? found[0];
    if (act) ordersOf.set(act.id, [...(ordersOf.get(act.id) ?? []), o]);
    else unmatched++;
  }

  const total = empty("합계");
  const maps = { vendors: new Map<string, Row>(), crews: new Map<string, Row>(), months: new Map<string, Row>(), pairs: new Map<string, Row & { crew: string; vendor: string }>() };
  const add = <T extends Row>(row: T, v: Omit<Row, "name">) => { for (const k of Object.keys(v) as (keyof typeof v)[]) row[k] += v[k]; };
  const put = (map: Map<string, Row>, name: string, v: Omit<Row, "name">) => { const row = map.get(name) ?? empty(name); add(row, v); map.set(name, row); };

  for (const a of acts) {
    const list = ordersOf.get(a.id) ?? [];
    const vendor = vendors.find((v) => v.id === a.vendor_id);
    const vendorName = vendor?.name ?? (a.vendor_id ? "(삭제된 업체)" : "(업체 미지정)");
    const names = a.crew_ids.map((id) => { const c = crews.find((x) => x.id === id); return c ? (c.nickname || c.name).trim() : "(삭제된 크루)"; });
    if (!names.length) names.push("(크루 미지정)");
    const s = settlementOf(list, { crewRate: a.crew_rate ?? null, houseRate: a.house_rate ?? null, crewCount: a.crew_ids.length, payout: a.vendor_payout ?? null, cardCrewRate: a.card_crew_rate, invoice: vendor?.issues_tax_invoice, deposit: a.deposit_used ?? 0 });
    const v = {
      count: 1,
      minutes: a.ended_at ? Math.max(0, Math.round((Date.parse(a.ended_at) - Date.parse(a.scheduled_at)) / 60000)) : 0,
      sales: s.sale + a.channels.reduce((t, c) => t + ((c.live_stream_id ? c.auto_sales : c.sales) ?? 0), 0),
      sold: list.length,
      views: a.channels.reduce((t, c) => t + ((c.live_stream_id ? c.auto_views : c.views) ?? 0), 0),
      pay: s.sale > 0 ? s.crewTotal ?? 0 : 0,
      house: s.sale > 0 && s.house != null ? s.house + (a.deposit_used ?? 0) : 0,
      pending: s.sale > 0 && s.house == null ? 1 : 0,
    };
    add(total, v);
    put(maps.vendors, vendorName, v);
    put(maps.months, kstDate(a.scheduled_at).slice(0, 7), v);
    // 공동 방송 금액은 출연 크루가 똑같이 나눈다. 횟수·시간·조회수·주문수는 각자 그대로
    const share = { ...v, sales: Math.round(v.sales / names.length), pay: Math.round(v.pay / names.length), house: Math.round(v.house / names.length) };
    for (const crew of names) {
      put(maps.crews, crew, share);
      const key = `${crew}|${vendorName}`;
      const row = maps.pairs.get(key) ?? { ...empty(vendorName), crew, vendor: vendorName };
      add(row, share);
      maps.pairs.set(key, row);
    }
  }
  return {
    total, unmatched,
    vendors: [...maps.vendors.values()].sort(byRank),
    crews: [...maps.crews.values()].sort(byRank),
    months: [...maps.months.values()].sort((a, b) => a.name.localeCompare(b.name)),
    pairs: [...maps.pairs.values()].sort((a, b) => a.crew.localeCompare(b.crew) || b.count - a.count || b.sales - a.sales),
  };
}
