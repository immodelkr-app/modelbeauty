// ============================================================
// GET /api/crew/referrals[?productId=] — 크루 추천 링크용 상품 목록(판매 시 받을 금액)과 본인 추천 판매 내역
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { crewUnitDiscount, referralAmount, referralRate, UUID_RE } from "@/lib/crew-referral";
import { calcShippingFee, loadShipping } from "@/lib/shipping";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type SaleOrder = { created_at: string; status: string; subtotal: number; total_amount: number; shipping_fee: number | null };

export async function GET(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const admin = createSupabaseAdmin();
    const productId = new URL(request.url).searchParams.get("productId"); // 상품 상세 버튼용: 그 상품만
    if (productId && !UUID_RE.test(productId)) return Response.json({ success: false, error: "상품 정보가 올바르지 않습니다." }, { status: 400 });
    let productQuery = admin.from("products")
      .select("id, name, slug, images, base_price, sale_price, vendor_id, vendor_cost_type, vendor_cost_rate, vendor_supply_price, point_ratio")
      .eq("is_active", true);
    if (productId) productQuery = productQuery.eq("id", productId);
    const [products, sales, shipping] = await Promise.all([
      productQuery.order("created_at", { ascending: false }),
      admin.from("order_items")
        .select("id, product_name, quantity, subtotal, ref_commission_rate, orders!inner ( created_at, status, subtotal, total_amount, shipping_fee )")
        .eq("ref_crew_id", crew.id)
        .in("orders.status", ["paid", "preparing", "shipping", "delivered", "confirmed"])
        .order("created_at", { ascending: false })
        .limit(100),
      loadShipping(admin),
    ]);
    if (products.error) throw products.error;
    if (sales.error) throw sales.error;

    return Response.json({
      success: true,
      data: {
        crewId: crew.id,
        products: products.data.flatMap((p) => {
          const price = p.sale_price ?? p.base_price;
          const rate = referralRate(p, price);
          if (!rate) return [];
          const fee = calcShippingFee(price, shipping);
          const earn = referralAmount({ subtotal: price, ref_commission_rate: rate }, { subtotal: price, total_amount: price + fee, shipping_fee: fee }).commission;
          return [{ id: p.id, name: p.name, slug: p.slug, image: (p.images as { url: string }[] | null)?.[0]?.url ?? null, price, crewPrice: price - crewUnitDiscount(p, price), earn }];
        }),
        sales: sales.data.map((s) => {
          const order = s.orders as unknown as SaleOrder;
          return { id: s.id, name: s.product_name, quantity: s.quantity, orderedAt: order.created_at, confirmed: order.status === "confirmed", earn: referralAmount(s, order).commission };
        }),
      },
    });
  } catch (err) {
    console.error("[GET /api/crew/referrals]", err);
    return Response.json({ success: false, error: "추천 상품을 불러올 수 없습니다." }, { status: 500 });
  }
}
