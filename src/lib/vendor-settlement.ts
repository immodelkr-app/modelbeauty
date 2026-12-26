// 업체 월 정산 계산 — 관리자 정산 계산(POST /api/admin/vendor-settlements)과 업체 화면(/partner) 상세가 같은 식을 쓴다.
// 대상: 해당 월(KST)에 주문된 구매확정 주문 전체. 앱 라이브(단독 방송, 카드결제) = live_stream_id 있음, 나머지 = 쇼핑몰.
// 외부 방송(구글폼) 주문은 orders에 없고 방송 직후 공급가를 바로 입금하므로 여기에 들어오지 않는다.

import type { createSupabaseAdmin } from "@/lib/supabase/server";

/** 저장은 업체 지급률(원가율), 업체 관리·방송 화면은 우리 수수료율: 30 ↔ 70 (양방향 같은 식) */
export const feeOrPayRate = (rate: number | string) => Number((100 - Number(rate)).toFixed(2));

export type SalesLine = {
  vendorId: string;
  orderedAt: string;
  channel: "live" | "shop";
  productName: string;
  quantity: number;
  sales: number;
  payout: number;
};

export function monthRange(yearMonth: string) {
  const [y, m] = yearMonth.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${yearMonth}-01T00:00:00+09:00`, end: `${next}-01T00:00:00+09:00` };
}

type Item = { product_id: string | null; product_name: string | null; unit_price: number | null; quantity: number | null };
type Order = { created_at: string; total_amount: number | null; shipping_fee: number | null; coupon_discount?: number | null; crew_discount?: number | null; subtotal: number | null; live_stream_id: string | null; order_items: Item[] };
type Product = { vendor_id: string | null; vendor_cost_type: string; vendor_cost_rate: number; vendor_supply_price: number };

/** 순수 계산: 주문 + 상품 공급 조건 → 업체 상품 줄 단위 매출·지급액 */
export function toSalesLines(orders: Order[], products: Record<string, Product>, vendorId?: string): SalesLine[] {
  const lines: SalesLine[] = [];
  for (const order of orders) {
    const orderSubtotal = order.subtotal ?? order.total_amount ?? 0;
    // 할인 비례 계수 (등급·포인트 할인만 배분). 쿠폰·크루 할인은 우리가 전액 부담하므로 되돌려 더하고, 배송은 우리가 보내므로 고객이 낸 배송비는 업체 매출이 아니다
    const discountRatio = orderSubtotal > 0 ? Math.min(1, Math.max(0, (order.total_amount ?? 0) - (order.shipping_fee ?? 0) + (order.coupon_discount ?? 0) + (order.crew_discount ?? 0)) / orderSubtotal) : 1;
    for (const item of order.order_items ?? []) {
      const p = item.product_id ? products[item.product_id] : undefined;
      if (!p?.vendor_id || (vendorId && p.vendor_id !== vendorId)) continue;
      const quantity = item.quantity ?? 1;
      const sales = Math.floor((item.unit_price ?? 0) * quantity * discountRatio);
      const payout = p.vendor_cost_type === "rate"
        ? Math.floor(sales * (Number(p.vendor_cost_rate) / 100))
        : p.vendor_supply_price * quantity; // 고정 공급가: 수량 반영, 할인 배분 미적용
      lines.push({
        vendorId: p.vendor_id,
        orderedAt: order.created_at,
        channel: order.live_stream_id ? "live" : "shop",
        productName: item.product_name ?? "",
        quantity,
        sales,
        payout,
      });
    }
  }
  return lines;
}

export async function vendorSalesLines(admin: ReturnType<typeof createSupabaseAdmin>, yearMonth: string, vendorId?: string) {
  const { start, end } = monthRange(yearMonth);
  const { data: orders, error } = await admin
    .from("orders")
    .select("created_at, total_amount, shipping_fee, coupon_discount, crew_discount, subtotal, live_stream_id, order_items ( product_id, product_name, unit_price, quantity )")
    .eq("status", "confirmed")
    .gte("created_at", start)
    .lt("created_at", end)
    .order("created_at");
  if (error) throw error;

  const ids = [...new Set((orders ?? []).flatMap((o) => (o.order_items ?? []).map((i) => i.product_id)).filter((x): x is string => !!x))];
  let query = admin.from("products").select("id, vendor_id, vendor_cost_type, vendor_cost_rate, vendor_supply_price").in("id", ids);
  if (vendorId) query = query.eq("vendor_id", vendorId);
  const { data: products, error: pErr } = ids.length ? await query : { data: [], error: null };
  if (pErr) throw pErr;

  const map = Object.fromEntries((products ?? []).map((p) => [p.id, p]));
  return toSalesLines((orders ?? []) as Order[], map, vendorId);
}

/** 업체 한 곳의 월 상세: 구매확정 주문 줄 + 외부 방송 입금(방송 직후 입금, 완료 처리되고 지급액이 적힌 방송만). 업체 화면·관리자 정산 펼침 공용 */
export async function vendorMonthDetail(admin: ReturnType<typeof createSupabaseAdmin>, vendorId: string, yearMonth: string) {
  const { start, end } = monthRange(yearMonth);
  const [lines, external] = await Promise.all([
    vendorSalesLines(admin, yearMonth, vendorId),
    admin.from("crew_external_activities")
      .select("title, scheduled_at, vendor_payout, deposit_used")
      .eq("vendor_id", vendorId).eq("status", "done").not("vendor_payout", "is", null)
      .gte("scheduled_at", start).lt("scheduled_at", end)
      .order("scheduled_at"),
  ]);
  if (external.error) throw external.error;
  return { lines, external: external.data as { title: string; scheduled_at: string; vendor_payout: number; deposit_used: number }[] };
}
