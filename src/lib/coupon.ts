export interface CouponRule {
  discountType: "fixed" | "percent";
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
}

/** 신규가입 쿠폰: 첫 구매 전용. 금액·유효기간은 관리자 쿠폰 관리에도 같은 코드로 등록되어 있다 */
export const WELCOME_COUPON = { code: "WELCOME3000", amount: 3000, minOrderAmount: 30000 };

/** 쿠폰 할인액 — 결제 화면 표시와 서버 주문 금액이 같은 계산을 쓴다 */
export function couponDiscountOf(c: CouponRule | null | undefined, subtotal: number): number {
  if (!c || subtotal < (c.minOrderAmount ?? 0)) return 0;
  if (c.discountType === "fixed") return c.discountValue;
  const off = Math.floor(subtotal * (c.discountValue / 100));
  return c.maxDiscountAmount ? Math.min(off, c.maxDiscountAmount) : off;
}

/** 관리자 쿠폰 생성 입력 검증. 문제가 있으면 안내 문구, 없으면 null */
export function couponInputError(b: { code?: unknown; name?: unknown; discountType?: unknown; discountValue?: unknown; validityDays?: unknown }): string | null {
  if (typeof b.code !== "string" || !/^[A-Z0-9_-]{2,40}$/.test(b.code)) return "코드는 영문 대문자·숫자·_·- 로 2~40자여야 합니다.";
  if (typeof b.name !== "string" || !b.name.trim()) return "쿠폰 이름을 입력해 주세요.";
  if (b.discountType !== "fixed" && b.discountType !== "percent") return "할인 유형이 올바르지 않습니다.";
  if (!Number.isInteger(b.discountValue) || (b.discountValue as number) < 1) return "할인값은 1 이상의 정수여야 합니다.";
  if (b.discountType === "percent" && (b.discountValue as number) > 100) return "정률 할인은 100%를 넘을 수 없습니다.";
  if (!Number.isInteger(b.validityDays) || (b.validityDays as number) < 1 || (b.validityDays as number) > 3650) return "유효일수는 1~3650일이어야 합니다.";
  return null;
}
