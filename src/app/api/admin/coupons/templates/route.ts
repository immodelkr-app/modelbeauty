// ============================================================
// GET  /api/admin/coupons/templates — 발급 가능한 쿠폰 목록
// POST /api/admin/coupons/templates — 쿠폰 생성
// 쿠폰 원장(public.coupon_master)은 아임모델 공화국과 같은 DB에 있고,
// 공화국 서버에는 생성·삭제 API가 없어 여기서 직접 다룬다.
// ============================================================

import { NextResponse } from "next/server";
import { requireAdmin, requireStaff } from "@/lib/auth-admin";
import { couponInputError } from "@/lib/coupon";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET() {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  const { data, error } = await createSupabaseAdmin()
    .schema("public")
    .from("coupon_master")
    .select("coupon_code, coupon_name, discount_type, discount_value, validity_days, user_coupons(count)")
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[GET /api/admin/coupons/templates] Error:", error);
    return NextResponse.json({ success: false, error: "쿠폰 목록을 불러오지 못했습니다.", templates: [] }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    templates: data.map((t) => ({
      id: t.coupon_code,
      name: t.coupon_name,
      discountType: t.discount_type,
      discountValue: t.discount_value,
      validityDays: t.validity_days,
      issuedCount: t.user_coupons[0]?.count ?? 0,
    })),
  });
}

export async function POST(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  const body = await request.json().catch(() => ({}));
  const invalid = couponInputError(body);
  if (invalid) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

  const { error } = await createSupabaseAdmin().schema("public").from("coupon_master").insert({
    coupon_code: body.code,
    coupon_name: body.name.trim(),
    discount_type: body.discountType,
    discount_value: body.discountValue,
    validity_days: body.validityDays,
    is_active: true,
  });

  if (error) {
    console.error("[POST /api/admin/coupons/templates] Error:", error);
    const dup = error.code === "23505";
    return NextResponse.json(
      { success: false, error: dup ? "이미 쓴 적 있는 코드입니다(삭제한 쿠폰 포함). 다른 코드를 입력해 주세요." : "쿠폰 생성에 실패했습니다." },
      { status: dup ? 409 : 500 }
    );
  }
  return NextResponse.json({ success: true });
}
