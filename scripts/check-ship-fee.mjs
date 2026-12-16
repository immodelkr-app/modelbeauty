// 실행: node scripts/check-ship-fee.mjs
import assert from "node:assert/strict";
import { shipFeeOf } from "../src/lib/live-order-sheet.ts";

// 2026-12-14 핸썸한수다 실제 주문 (입금금액, 실금액) → 택배 4건 16,000원
const orders = [[99000, 95000], [140000, 131100], [100000, 100000], [61000, 57000], [34000, 30000]];
const fees = orders.map(([paid, net]) => shipFeeOf(paid, net));
assert.deepEqual(fees, [4000, 4000, 0, 4000, 4000]);
assert.equal(shipFeeOf(140000, 135100), 0); // 카드 + 묶음배송
assert.equal(shipFeeOf(99900, 92404), 4000); // 카드 수수료 반올림
assert.equal(shipFeeOf(99000, 90000), null); // 규칙에 없는 차액
assert.equal(shipFeeOf(null, 95000), null);
console.log("ok");
