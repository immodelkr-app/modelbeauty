// 실행: node scripts/check-ship-fee.mjs
import assert from "node:assert/strict";
import { shipFeeOf, settlementOf } from "../src/lib/live-order-sheet.ts";

// 2026-12-14 핸썸한수다 실제 주문 (입금금액, 실금액) → 택배 4건 16,000원
const orders = [[99000, 95000], [140000, 131100], [100000, 100000], [61000, 57000], [34000, 30000]];
const fees = orders.map(([paid, net]) => shipFeeOf(paid, net));
assert.deepEqual(fees, [4000, 4000, 0, 4000, 4000]);
assert.equal(shipFeeOf(140000, 135100), 0); // 카드 + 묶음배송
assert.equal(shipFeeOf(99900, 92404), 4000); // 카드 수수료 반올림
assert.equal(shipFeeOf(99000, 90000), null); // 규칙에 없는 차액
assert.equal(shipFeeOf(null, 95000), null);

// 업체에 실제 지급한 292,600원과 일치해야 한다
const rows = orders.map(([unit_price, total]) => ({ unit_price, total, paid: true }));
const s = settlementOf("핸썸한수다 라이브", [...rows, { unit_price: 50000, total: 46000, paid: false }]);
assert.deepEqual([s.gross, s.ship, s.sale, s.cardFee], [434000, 16000, 418000, 4900]);
assert.deepEqual([s.split.vendor, s.split.each, s.split.crewTotal, s.split.house], [292600, 41800, 83600, 36900]);
// 실제 지급액을 적으면 차액은 아임모델 수익에만 반영, 크루 수수료는 그대로
const t = settlementOf("핸썸한수다 라이브", rows, 300000).split;
assert.deepEqual([t.vendor, t.each, t.house], [300000, 41800, 29500]);
assert.equal(settlementOf("찐언니 라이브", rows).split, null); // 요율 미정
console.log("ok");
