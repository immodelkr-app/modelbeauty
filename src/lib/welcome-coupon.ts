// 신규가입 쿠폰(첫 구매 전용): 발급과 사용 조건 확인. 쿠폰 원장은 아임모델 공화국 DB(public)에 있다

import { getAvailableCoupons, issueCoupon } from "@/lib/core-auth";
import { WELCOME_COUPON } from "@/lib/coupon";
import type { createSupabaseAdmin } from "@/lib/supabase/server";
import type { AvailableCoupon } from "@/types";

type Admin = ReturnType<typeof createSupabaseAdmin>;

/** 가입 시 1장 지급. 탈퇴 후 재가입해도 회원(전화번호)당 한 번만. 지급했으면 true */
export async function issueWelcomeCoupon(admin: Admin, masterUserId: string): Promise<boolean> {
  const { data, error } = await admin.schema("public").from("user_coupons").select("id").eq("master_user_id", masterUserId).eq("coupon_code", WELCOME_COUPON.code).limit(1);
  if (error) throw error;
  if (data.length) return false;
  await issueCoupon({ masterUserId, couponTemplateId: WELCOME_COUPON.code, issuedBy: "model_beauty_signup" });
  return true;
}

/** 회원이 지금 쓸 수 있는 쿠폰. 가입쿠폰은 최소 주문금액을 붙이고, 이미 구매한 회원에게는 뺀다 */
export async function memberCoupons(admin: Admin, masterUserId: string): Promise<AvailableCoupon[]> {
  const coupons = await getAvailableCoupons(masterUserId);
  if (!coupons.some((c) => c.code === WELCOME_COUPON.code)) return coupons;
  const { data, error } = await admin.from("orders").select("id").eq("master_user_id", masterUserId).not("status", "in", "(pending,cancelled,refunded)").limit(1);
  if (error) throw error;
  return coupons.flatMap((c) => (c.code !== WELCOME_COUPON.code ? [c] : data.length ? [] : [{ ...c, minOrderAmount: WELCOME_COUPON.minOrderAmount }]));
}
