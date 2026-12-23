// 실행: node scripts/check-vendor-settlement.mjs
import assert from "node:assert/strict";
import { feeOrPayRate, toSalesLines, monthRange } from "../src/lib/vendor-settlement.ts";

const products = {
  rate: { vendor_id: "A", vendor_cost_type: "rate", vendor_cost_rate: 60, vendor_supply_price: 0 },
  fixed: { vendor_id: "A", vendor_cost_type: "fixed", vendor_cost_rate: 0, vendor_supply_price: 7000 },
  other: { vendor_id: "B", vendor_cost_type: "rate", vendor_cost_rate: 50, vendor_supply_price: 0 },
  house: { vendor_id: null, vendor_cost_type: "rate", vendor_cost_rate: 0, vendor_supply_price: 0 },
};
const item = (product_id, unit_price, quantity) => ({ product_id, product_name: product_id, unit_price, quantity });
const orders = [
  // 앱 라이브 주문, 10% 할인 → 요율 상품은 할인 반영, 고정 공급가는 수량만
  { created_at: "2026-12-03T10:00:00Z", subtotal: 40000, total_amount: 36000, live_stream_id: "s1", order_items: [item("rate", 10000, 2), item("fixed", 10000, 2)] },
  // 쇼핑몰 주문: 다른 업체·자사 상품 섞임, 고객이 낸 배송비 4,000원은 업체 매출에서 제외, 쿠폰 3,000원과 크루 할인 2,000원은 우리 부담이라 업체 매출이 줄지 않음
  { created_at: "2026-12-05T10:00:00Z", subtotal: 30000, total_amount: 29000, shipping_fee: 4000, coupon_discount: 3000, crew_discount: 2000, live_stream_id: null, order_items: [item("rate", 10000, 1), item("other", 10000, 1), item("house", 10000, 1)] },
];

const a = toSalesLines(orders, products, "A");
assert.deepEqual(a.map((l) => [l.channel, l.sales, l.payout]), [["live", 18000, 10800], ["live", 18000, 14000], ["shop", 10000, 6000]]);

const all = toSalesLines(orders, products);
assert.equal(all.length, 4); // 업체 없는 자사 상품은 제외
assert.deepEqual(all.filter((l) => l.vendorId === "B").map((l) => l.payout), [5000]);

assert.deepEqual(monthRange("2026-12"), { start: "2026-12-01T00:00:00+09:00", end: "2027-01-01T00:00:00+09:00" });
console.log("vendor settlement OK");

// 수수료율 ↔ 업체 지급률
assert.deepEqual([30, "30", 70, 30.1, 69.9].map(feeOrPayRate), [70, 70, 30, 69.9, 30.1]);
console.log("ok 수수료율");
