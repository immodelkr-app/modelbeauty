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
const sogo = { crewRate: 20, houseRate: 10, crewCount: 2, payout: null };
const s = settlementOf([...rows, { unit_price: 50000, total: 46000, paid: false }], sogo);
assert.deepEqual([s.gross, s.ship, s.sale, s.cardFee], [434000, 16000, 418000, 4900]);
assert.deepEqual([s.vendor, s.each, s.crewTotal, s.house], [292600, 41800, 83600, 36900]);
// 실제 지급액을 적으면 차액은 아임모델 수익에만 반영, 크루 수수료는 그대로
const t = settlementOf(rows, { ...sogo, payout: 300000 });
assert.deepEqual([t.vendor, t.each, t.house], [300000, 41800, 29500]);
// 수수료율 미입력 → 계산하지 않음 / 단독 방송은 크루 몫 전액
const u = settlementOf(rows, { crewRate: null, houseRate: null, crewCount: 1, payout: null });
assert.deepEqual([u.each, u.vendor, u.house], [null, null, null]);
assert.equal(settlementOf(rows, { ...sogo, crewCount: 1 }).each, 83600);
// 2026-12-14부터: 총 30% 중 크루 비율 핸썸한수다 70%(35%씩) = 21/9, 단독 65% = 19.5/10.5
const v = settlementOf(rows, { crewRate: 21, houseRate: 9, crewCount: 2, payout: 292600 });
assert.deepEqual([v.each, v.crewTotal, v.house], [43890, 87780, 32720]);
assert.equal(settlementOf(rows, { crewRate: 19.5, houseRate: 10.5, crewCount: 1, payout: null }).each, 81510);
console.log("ok");
