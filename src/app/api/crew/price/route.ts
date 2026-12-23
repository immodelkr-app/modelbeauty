// ============================================================
// POST /api/crew/price — 결제 화면에 보여줄 크루 할인 금액. 크루가 아니면 0
// body: { items: [{ productId, unitPrice, quantity }] }  실제 할인은 주문 생성 때 서버가 다시 계산한다
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { crewDiscount, UUID_RE } from "@/lib/crew-referral";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew.status === 403 ? Response.json({ success: true, data: { discount: 0, discountedSubtotal: 0 } }) : crew;

  const body = await request.json().catch(() => null);
  const items = body?.items as { productId: string; unitPrice: number; quantity: number }[];
  if (!Array.isArray(items) || !items.length || items.length > 100 || items.some((i) => !UUID_RE.test(i?.productId) || !Number.isInteger(i.unitPrice) || !Number.isInteger(i.quantity) || i.quantity < 1))
    return Response.json({ success: false, error: "상품 정보가 올바르지 않습니다." }, { status: 400 });

  const { data, error } = await createSupabaseAdmin().from("products")
    .select("id, vendor_id, vendor_cost_type, vendor_cost_rate, vendor_supply_price, point_ratio")
    .in("id", items.map((i) => i.productId));
  if (error) {
    console.error("[POST /api/crew/price]", error);
    return Response.json({ success: false, error: "크루 할인을 확인할 수 없습니다." }, { status: 500 });
  }
  const products = new Map(data.map((p) => [p.id, p]));
  return Response.json({ success: true, data: crewDiscount(items.flatMap((i) => { const product = products.get(i.productId); return product ? [{ ...i, product }] : []; })) });
}
