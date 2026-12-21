// ============================================================
// PATCH /api/partner/products/[id] — 업체 본인 상품 수정
// - 승인대기·반려 상품: 내용 전체 수정 → 다시 승인대기
// - 승인된 상품: 재고와 판매중지/재개만 (가격·내용 변경은 판매 중 화면이 바뀌므로 관리자에게 요청)
// ============================================================

import { getVendor } from "@/lib/auth-vendor";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { partnerProductFields } from "@/lib/partner-product";

const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const vendor = await getVendor();
  if (vendor instanceof Response) return vendor;

  try {
    const { id } = await params;
    const body = await request.json();
    const admin = createSupabaseAdmin();

    const { data: product, error } = await admin.from("products").select("approval_status").eq("id", id).eq("vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    if (!product) return fail("상품을 찾을 수 없습니다.", 404);

    let update: Record<string, unknown>;
    if (product.approval_status === "approved") {
      update = {};
      if (body.stockQuantity !== undefined) {
        const stock = Number(body.stockQuantity);
        if (!Number.isInteger(stock) || stock < 0) return fail("재고는 0 이상의 숫자로 입력해주세요.", 400);
        update.stock_quantity = stock;
      }
      if (typeof body.isActive === "boolean") update.is_active = body.isActive;
      if (Object.keys(update).length === 0) return fail("승인된 상품은 재고와 판매중지만 바꿀 수 있습니다. 가격·내용 변경은 관리자에게 요청해주세요.", 400);
    } else {
      const fields = partnerProductFields(body);
      if (typeof fields === "string") return fail(fields, 400);
      update = { ...fields, approval_status: "pending", reject_reason: null, is_active: false };
    }

    const { error: upErr } = await admin.from("products").update(update).eq("id", id).eq("vendor_id", vendor.id);
    if (upErr) throw upErr;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/partner/products/[id]]", err);
    return fail("상품을 수정하지 못했습니다.", 500);
  }
}
