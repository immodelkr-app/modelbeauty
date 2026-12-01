// 쇼핑몰 전체 배송 설정 — system_settings.key = "shipping" 에 저장 (관리자 > 상품 관리 > 배송 설정)
// 클라이언트에서도 import하므로 서버 전용 코드는 넣지 않는다. (화면용 훅은 use-shipping.ts)

import { CARRIER_CODES } from "@/lib/sweettracker";

export type ShippingSettings = { fee: number; freeThreshold: number; carrierCode: string };

export const SHIPPING_DEFAULT: ShippingSettings = { fee: 3000, freeThreshold: 50000, carrierCode: "04" };

const won = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 && n <= 10_000_000 ? n : fallback;
};

/** DB/요청 값 검증 — 이상한 값은 기본값으로 */
export function parseShipping(v: unknown): ShippingSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const code = String(o.carrierCode ?? "");
  return {
    fee: won(o.fee, SHIPPING_DEFAULT.fee),
    freeThreshold: won(o.freeThreshold, SHIPPING_DEFAULT.freeThreshold), // 0 = 항상 유료 배송비(무료 기준 없음)
    carrierCode: CARRIER_CODES[code] ? code : SHIPPING_DEFAULT.carrierCode,
  };
}

/** 상품 합계 기준 배송비. 합계 0원(빈 장바구니)은 0원 */
export function calcShippingFee(subtotal: number, s: ShippingSettings): number {
  if (subtotal <= 0) return 0;
  if (s.freeThreshold > 0 && subtotal >= s.freeThreshold) return 0;
  return s.fee;
}

/** 서버에서 설정 읽기 (admin 클라이언트를 넘겨받아 서버 전용 import를 피한다) */
export async function loadShipping(admin: { from: (t: string) => any }): Promise<ShippingSettings> {
  const { data, error } = await admin.from("system_settings").select("value").eq("key", "shipping").maybeSingle();
  if (error) throw error;
  return parseShipping(data?.value);
}

