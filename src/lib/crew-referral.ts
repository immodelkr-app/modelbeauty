// 크루 직접 구매 할인, 크루 추천 링크(/products/[slug]?ref=크루ID): 수수료율·정산 계산과 고객 브라우저에 남은 추천 기록 읽기

/** 기본은 판매가의 20%. 라이브처럼 마진 30%를 크루 20 : 우리 10으로 나누므로, 마진이 낮으면 마진의 2/3까지만 */
export const REFERRAL_RATE = 20;
const REFERRAL_DAYS = 7;
/** 무료배송 주문의 택배비 4,000원은 크루와 반씩 부담 */
export const FREE_SHIP_SHARE = 2000;
const STORAGE_KEY = "crew_refs";
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Terms = { vendor_id: string | null; vendor_cost_type: string | null; vendor_cost_rate: number | string | null; vendor_supply_price: number | null; point_ratio: number | null };

/** 우리 마진(%). 0 = 업체 미지정, 포인트몰 상품, 업체 공급 조건 미입력, 마진 없음 */
function marginRate(p: Terms, unitPrice: number): number {
  if (!p.vendor_id || p.point_ratio != null || unitPrice <= 0) return 0;
  const payRate = Number(p.vendor_cost_rate);
  const supply = p.vendor_supply_price ?? 0;
  return p.vendor_cost_type === "rate"
    ? payRate > 0 ? 100 - payRate : 0
    : supply > 0 ? ((unitPrice - supply) * 100) / unitPrice : 0;
}

/** 추천 수수료율(%). 0 = 추천 불가 */
export function referralRate(p: Terms, unitPrice: number): number {
  return Math.max(0, Math.min(REFERRAL_RATE, Math.floor((marginRate(p, unitPrice) * 20) / 3) / 10));
}

/** 크루 직접 구매 할인: 판매가의 10%, 우리 부담. 카드 수수료(4.4%)까지 빼면 손해인 마진 15% 미만 상품은 제외 */
const CREW_MIN_MARGIN = 15;
export const crewUnitDiscount = (p: Terms, unitPrice: number) => (marginRate(p, unitPrice) >= CREW_MIN_MARGIN ? Math.floor(unitPrice / 10) : 0);

/** 주문 전체의 크루 할인액과, 할인된 상품들의 할인 전 금액(등급 할인은 이만큼 빼고 계산해 겹치지 않게 한다) */
export function crewDiscount(items: { product: Terms; unitPrice: number; quantity: number }[]) {
  let discount = 0, discountedSubtotal = 0;
  for (const i of items) {
    const off = crewUnitDiscount(i.product, i.unitPrice);
    if (!off) continue;
    discount += off * i.quantity;
    discountedSubtotal += i.unitPrice * i.quantity;
  }
  return { discount, discountedSubtotal };
}

type RefItem = { subtotal: number; ref_commission_rate: number | string | null };
type RefOrder = { subtotal: number; total_amount: number; shipping_fee: number | null };

/** 추천 매출 = 할인 반영 후 상품 금액(배송비 제외). 무료배송이면 택배비 분담금을 주문 금액 비율만큼 뺀다 */
export function referralAmount(item: RefItem, order: RefOrder) {
  const paid = Math.max(0, order.total_amount - (order.shipping_fee ?? 0));
  const sales = order.subtotal > 0 ? Math.floor((item.subtotal * paid) / order.subtotal) : 0;
  const ship = order.shipping_fee || order.subtotal <= 0 ? 0 : Math.round((FREE_SHIP_SHARE * item.subtotal) / order.subtotal);
  return { sales, commission: Math.max(0, Math.floor((sales * Number(item.ref_commission_rate ?? 0)) / 100) - ship) };
}

/** 공유 문구. 대가를 받는 추천은 게시물에 표시해야 해서 [광고] 문구를 링크와 함께 복사한다 */
export const referralText = (p: { name: string; slug: string }, crewId: string) =>
  `[광고] 구매 시 제가 판매 수수료를 받습니다.\n${p.name}\nhttps://www.modelbeauty.kr/products/${encodeURIComponent(p.slug)}?ref=${crewId}`;

/** 상품 페이지에 넣는 스크립트: 마지막에 누른 링크가 이긴다. 두 ID 모두 UUID일 때만 호출할 것 */
export const saveReferralScript = (productId: string, crewId: string) =>
  `try{var r=JSON.parse(localStorage.getItem("${STORAGE_KEY}"))||{};r["${productId}"]={crew:"${crewId}",at:Date.now()};localStorage.setItem("${STORAGE_KEY}",JSON.stringify(r))}catch(e){}`;

/** 이 상품을 7일 안에 추천한 크루 ID (브라우저 전용) */
export function savedReferral(productId: string | undefined, now = Date.now()): string | null {
  try {
    const ref = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")[productId ?? ""];
    return ref && now - ref.at < REFERRAL_DAYS * 24 * 3600_000 ? ref.crew : null;
  } catch {
    return null; // 저장소를 막아둔 브라우저
  }
}
