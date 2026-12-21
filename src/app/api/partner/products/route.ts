// ============================================================
// GET  /api/partner/products — 로그인한 업체 본인 상품 목록
// POST /api/partner/products — 상품 등록 신청 (비공개 + 승인대기로 저장, 관리자 승인 후 판매)
// ============================================================

import { randomUUID } from "crypto";
import { getVendor } from "@/lib/auth-vendor";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { PARTNER_PRODUCT_COLUMNS, partnerProductFields } from "@/lib/partner-product";

export async function GET() {
  const vendor = await getVendor();
  if (vendor instanceof Response) return vendor;

  const { data, error } = await createSupabaseAdmin()
    .from("products")
    .select(PARTNER_PRODUCT_COLUMNS)
    .eq("vendor_id", vendor.id)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[GET /api/partner/products]", error);
    return Response.json({ success: false, error: "상품 목록을 불러오지 못했습니다." }, { status: 500 });
  }
  return Response.json({ success: true, data, vendor: { name: vendor.name } });
}

export async function POST(request: Request) {
  const vendor = await getVendor();
  if (vendor instanceof Response) return vendor;

  try {
    const fields = partnerProductFields(await request.json());
    if (typeof fields === "string") return Response.json({ success: false, error: fields }, { status: 400 });

    const { error } = await createSupabaseAdmin().from("products").insert({
      ...fields,
      slug: `p-${randomUUID().slice(0, 8)}`, // 관리자가 승인할 때 바꿀 수 있음
      detail_content_type: "images",
      is_active: false,
      approval_status: "pending",
      // 업체·공급 조건은 서버가 정한다 (업체 기본값 → 관리자가 승인 시 확인)
      vendor_id: vendor.id,
      vendor_cost_type: vendor.default_cost_type,
      vendor_cost_rate: Number(vendor.default_cost_rate) || 0,
      vendor_supply_price: vendor.default_cost_type === "fixed" ? Number(vendor.default_cost_price) || 0 : 0,
    });
    if (error) throw error;
    return Response.json({ success: true }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/partner/products]", err);
    return Response.json({ success: false, error: "상품을 등록하지 못했습니다." }, { status: 500 });
  }
}
