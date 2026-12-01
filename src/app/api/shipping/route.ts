// GET /api/shipping — 배송비·무료배송 기준·기본 택배사 (공개, 장바구니/결제 화면 표시용. 실제 금액은 주문 API가 서버에서 다시 계산)

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { loadShipping, SHIPPING_DEFAULT } from "@/lib/shipping";

export async function GET() {
  try {
    return Response.json({ success: true, data: await loadShipping(createSupabaseAdmin()) });
  } catch (err) {
    console.error("[GET /api/shipping]", err);
    return Response.json({ success: true, data: SHIPPING_DEFAULT });
  }
}
