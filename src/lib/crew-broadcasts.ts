import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { shipEntries, type Closing } from "@/lib/crew-month";
import { isOrderOf } from "@/lib/external-activity";
import { SHIP_FEE, freeShipItems, kstDate, settlementOf, supplyItems, toSheetRows, withholdingOf } from "@/lib/live-order-sheet";
import { liveHost, loadFormOrders } from "@/lib/live-form-orders";

/** 크루 한 명의 방송별 정산금 + 환불·차감 기록. 크루 화면과 관리자 환불·차감 기록이 같은 값을 쓴다 (최근 63일 + 예정) */
export async function loadCrewBroadcasts(admin: ReturnType<typeof createSupabaseAdmin>, crewId: string) {
  const { data: adjustments, error: adjErr } = await admin
    .from("crew_adjustments")
    .select("id, entry_date, amount, reason")
    .eq("crew_id", crewId)
    .is("vendor_id", null) // 업체 디파짓은 크루 정산금이 아니다
    .is("canceled_at", null)
    .order("entry_date", { ascending: false });
  if (adjErr) throw adjErr;
  const { data: closings, error: cErr } = await admin
    .from("crew_closings")
    .select("id, year_month, crew_sales, fee, tax, adjust, carry, net, lines, entries, pay_date, closed_at, paid_at")
    .eq("crew_id", crewId)
    .order("year_month", { ascending: false });
  if (cErr) throw cErr;
  // 이월과 마감 후 정정을 처음부터 다시 계산할 수 있게 첫 차감·첫 마감이 있는 달의 1일부터 가져온다
  const first = [adjustments.at(-1)?.entry_date, closings.at(-1)?.year_month].filter(Boolean).sort()[0];
  const since = new Date(Math.min(Date.now() - 63 * 86400_000, first ? Date.parse(`${first.slice(0, 7)}-01T00:00:00+09:00`) : Infinity)).toISOString();
  const { data: acts, error } = await admin
    .from("crew_external_activities")
    .select("id, crew_label, crew_ids, crew_rate, house_rate, card_crew_rate, title, url, status, reject_reason, memo, report_note, reported_at, scheduled_at, ended_at, location_type, location_detail, vendor_id, vendor_payout, crew_supply, cover_image_url, vendor:vendors(name, issues_tax_invoice, supply_vat_included), channels:crew_external_activity_channels(platform, live_stream_id, views, live_stream:live_streams(status))")
    .contains("crew_ids", [crewId])
    .gte("scheduled_at", since)
    .order("scheduled_at", { ascending: true });
  if (error) throw error;

  // 이름 표기("…라이브" 유무)가 달라도 맞추려고 기간으로만 가져와 isOrderOf로 거른다
  // 1회 1000행 제한에 잘리면 정산금이 줄어 보이므로 나눠서 모두 읽는다
  const orders = [];
  for (let from = 0; acts?.length; from += 1000) {
    const { data: page, error: oErr } = await admin.from("external_live_orders").select("crew_label, broadcast_date, product_name, option_text, quantity, unit_price, total, paid, shipped").gte("broadcast_date", since.slice(0, 10)).order("id").range(from, from + 999);
    if (oErr) throw oErr;
    orders.push(...page);
    if (page.length < 1000) break;
  }
  const formOrders = await loadFormOrders(admin, (acts ?? []).map((a) => a.id));
  const allOrders = [...orders, ...toSheetRows(formOrders)];
  // 무료배송 택배비는 출연 크루가 똑같이 나눠 낸다
  const free = freeShipItems(formOrders);
  const ships = shipEntries((acts ?? []).map((a) => { const items = free.get(a.id) ?? []; return { ...a, items, charge: Math.round((items.length * SHIP_FEE) / a.crew_ids.length) }; }), closings as Closing[]);

  const data = (acts ?? []).map(({ crew_ids, crew_rate, house_rate, card_crew_rate, vendor_payout, crew_supply, vendor: vendorRow, ...a }) => {
    const vendor = vendorRow as unknown as { name: string; issues_tax_invoice: boolean; supply_vat_included: boolean } | null; // 타입은 배열로 추론되지만 실제로는 1건
    const mine = allOrders.filter((o) => isOrderOf(o, a, kstDate(a.scheduled_at)));
    // 총 판매가·입금 총액·업체 지급액·아임모델 수익·수수료율은 크루에게 내려주지 않는다
    // 크루매출 = 판매가 × 총 수수료율(크루+아임모델). 아임모델 비율이 미입력이면 총율을 몰라 null
    const feeRate = crew_rate != null && house_rate != null ? Number(crew_rate) + Number(house_rate) : 0;
    const { sale, each } = settlementOf(mine, { crewRate: crew_rate, houseRate: null, crewCount: crew_ids.length, payout: null, cardCrewRate: card_crew_rate });
    return {
      ...a,
      vendor: vendor && { name: vendor.name },
      // 크루가 직접 적은 공급가만 내려주고 업체 지급액은 확정 여부만 알려준다
      supply: { items: supplyItems(mine, crew_supply), locked: vendor_payout != null, vatExtra: !!vendor?.issues_tax_invoice && !vendor.supply_vat_included },
      isLiveHost: liveHost(crew_ids) === crewId,
      orders: {
        count: mine.length,
        items: mine.filter((o) => o.paid).map((o) => [o.product_name, o.option_text].filter(Boolean).join(" ")), // 마감 뒤 어떤 상품이 반품됐는지 비교용
        hasSales: sale > 0,
        crewSales: feeRate > 0 ? Math.round((sale * feeRate) / 100) : null,
        myFee: each != null ? { amount: each, tax: withholdingOf(each) } : null,
        unpaid: mine.filter((o) => !o.paid).length,
        unshipped: mine.filter((o) => o.paid && !o.shipped).length,
      },
    };
  });
  return { broadcasts: data, adjustments: [...adjustments, ...ships].sort((a, b) => b.entry_date.localeCompare(a.entry_date)), closings: closings as Closing[] };
}
