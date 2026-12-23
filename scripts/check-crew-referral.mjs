// 실행: node scripts/check-crew-referral.mjs
import assert from "node:assert/strict";
import { referralAmount, referralRate, savedReferral, saveReferralScript } from "../src/lib/crew-referral.ts";

const p = (o) => ({ vendor_id: "v", vendor_cost_type: "rate", vendor_cost_rate: 70, vendor_supply_price: 0, point_ratio: null, ...o });
assert.equal(referralRate(p({}), 30000), 20); // 마진 30 → 크루 20 : 우리 10
assert.equal(referralRate(p({ vendor_cost_rate: "50" }), 30000), 20); // 마진이 높아도 20
assert.equal(referralRate(p({ vendor_cost_rate: 80 }), 30000), 13.3);
assert.equal(referralRate(p({ vendor_cost_rate: 0 }), 30000), 0); // 업체 조건 미입력
assert.equal(referralRate(p({ vendor_cost_type: "fixed", vendor_supply_price: 21000 }), 30000), 20);
assert.equal(referralRate(p({ vendor_cost_type: "fixed", vendor_supply_price: 31000 }), 30000), 0); // 손해 상품
assert.equal(referralRate(p({ vendor_id: null }), 30000), 0); // 업체 미지정 상품
assert.equal(referralRate(p({ point_ratio: 50 }), 30000), 0);

// 상품 2종 4만원, 쿠폰 4천원, 배송비 3천원 → 3만원 상품은 27,000원 기준
assert.deepEqual(referralAmount({ subtotal: 30000, ref_commission_rate: "20" }, { subtotal: 40000, total_amount: 39000, shipping_fee: 3000 }), { sales: 27000, commission: 5400 });
// 무료배송: 택배비 2,000원 분담, 다른 상품과 함께 사면 금액 비율만큼만
assert.equal(referralAmount({ subtotal: 80000, ref_commission_rate: 20 }, { subtotal: 80000, total_amount: 80000, shipping_fee: 0 }).commission, 14000);
assert.equal(referralAmount({ subtotal: 40000, ref_commission_rate: 20 }, { subtotal: 80000, total_amount: 80000, shipping_fee: 0 }).commission, 7000);
assert.deepEqual(referralAmount({ subtotal: 0, ref_commission_rate: 20 }, { subtotal: 0, total_amount: 0, shipping_fee: 0 }), { sales: 0, commission: 0 });

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
new Function(saveReferralScript("p1", "c1"))();
new Function(saveReferralScript("p1", "c2"))();
assert.equal(savedReferral("p1"), "c2"); // 마지막 링크
assert.equal(savedReferral("p2"), null); // 추천한 상품만
assert.equal(savedReferral("p1", Date.now() + 8 * 24 * 3600_000), null); // 7일 지남
store.crew_refs = "{깨짐";
assert.equal(savedReferral("p1"), null);
console.log("crew referral OK");
