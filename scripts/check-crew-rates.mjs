// 실행: node scripts/check-crew-rates.mjs — 결제수단별 크루 수수료율
import assert from "node:assert/strict";
import { bonusCheck, CREW_RATES_DEFAULT, defaultRates, parseRates, parseSoloRate, settlementOf, shipNote, shipOf, freeShipDiff, toSheetRows, withholdingOf } from "../src/lib/live-order-sheet.ts";
import { parseTerms } from "../src/lib/external-activity.ts";

let n = 0;
const order = (sale, card, x = {}) => ({ id: String(++n), activity_id: "A", product_name: "1번", option_text: null, quantity: 1, phone: `0100000${1000 + n}`, amount: sale + 4000, paid_at: "2026-12-29T10:00:00Z", paid_method: card ? "card" : "cash", shipped_at: null, canceled_at: null, created_at: `2026-12-29T10:00:${10 + n}Z`, payment: null, activity: { crew_label: "크루", scheduled_at: "2026-12-29T08:00:00Z", card_fee_rate: 4.4 }, ...x });
const run = (orders, t) => {
  const s = settlementOf(toSheetRows(orders), { houseRate: 12, crewRate: 18, crewCount: 1, payout: null, cardCrewRate: 10, ...t });
  return { 공급가: s.vendor, 크루: s.crewTotal, 공제후: (s.each - withholdingOf(s.each)) * (t?.crewCount ?? 1), 카드수수료: s.cardFee, 부가세: s.vat, 대표: s.house };
};
const joint = { crewRate: 20, houseRate: 10, crewCount: 2, cardCrewRate: 16 };
const results = {
  "단독 카드": run([order(100000, true)]),
  "단독 이체": run([order(100000, false)]),
  "핸썸한수다 카드": run([order(100000, true)], joint),
  "핸썸한수다 이체": run([order(100000, false)], joint),
  "혼합(카드+이체)": run([order(100000, true), order(100000, false)]),
  "여러 금액 혼합": run([order(356000, true), order(187000, false)]),
};
console.table(results);
const v = (k) => Object.values(results[k]);
assert.deepEqual(v("단독 카드"), [70000, 10000, 9670, 4400, 8691, 6909]);
assert.deepEqual(v("단독 이체"), [70000, 18000, 17410, 0, 9091, 2909]);
assert.deepEqual(v("핸썸한수다 카드"), [70000, 16000, 15480, 4400, 8691, 909]);
assert.deepEqual(v("핸썸한수다 이체"), [70000, 20000, 19340, 0, 9091, 909]);
assert.deepEqual([0, 1, 3, 4, 5].map((i) => v("혼합(카드+이체)")[i]), [0, 1, 3, 4, 5].map((i) => v("단독 카드")[i] + v("단독 이체")[i]));
assert.equal(results["여러 금액 혼합"].크루, 69260);
// 관리자 정산표의 이체·카드 판매가 구분
assert.equal(settlementOf(toSheetRows([order(356000, true), order(187000, false)]), { crewRate: 18, houseRate: 12, crewCount: 1, payout: null, cardCrewRate: 12 }).cardSale, 356000);

// 요청서의 이체 12.5%도 설정만 바꾸면 그대로 나온다
assert.deepEqual(Object.values(run([order(100000, false)], { crewRate: 12.5, houseRate: 17.5 })), [70000, 12500, 12100, 0, 9091, 8409]);
// 개인결제창(링크) 결제 = 카드
assert.equal(run([order(100000, false, { paid_at: null, paid_method: null, payment: { status: "paid" } })]).크루, 10000);
// 반품·취소: 그 주문의 비율만큼만 빠진다
const cash = order(100000, false), card = order(100000, true);
const back = (o) => ({ ...o, shipped_at: "2026-12-30T01:00:00Z", canceled_at: "2026-12-31T01:00:00Z" });
assert.deepEqual([run([cash, back(card)]).크루, run([back(cash), card]).크루], [18000, 10000]);
// 묶음 배송은 택배비 한 번
assert.deepEqual(toSheetRows([order(100000, true, { phone: "1" }), order(50000, true, { phone: "1", amount: 50000 })]).map(shipOf), [4000, 0]);
// 카드 비율이 없는 이전 방송은 기존 계산 그대로 (카드 수수료는 택배비 포함 금액 기준, 부가세 없음)
const old = [order(136000, true, { activity: { crew_label: "크루", scheduled_at: "2026-12-14T08:00:00Z" } })];
const o = settlementOf(toSheetRows(old), { crewRate: 18, houseRate: 12, crewCount: 1, payout: null });
assert.deepEqual([o.sale, o.each, o.vendor, o.cardFee, o.vat, o.house], [136000, 24480, 95200, 6160, 0, 10160]);

// 기본값: 시작일, 인원, 계산서 발급 여부
const d = (date, crewCount, invoice, feeTotal = 30) => Object.values(defaultRates(CREW_RATES_DEFAULT, { date, crewCount, invoice, feeTotal }));
assert.deepEqual([d("2026-12-28", 1, false), d("2026-12-29", 1, false), d("2026-12-29", 2, false), d("2026-12-29", 1, true, 23), d("2026-12-29", 3, false)], [[18, null, null], [18, 10, 4.4], [20, 16, 4.4], [14.95, null, null], [null, null, null]]);
// 계산서 업체: 공급가의 1/11 공제, 예치금으로 낸 만큼은 공제에서 제외, 카드 비율이 없는 방송도 부가세 계산
const vatIn = { invoice: true, cardCrewRate: 15 };
assert.deepEqual(Object.values(run([order(100000, false)], vatIn)), [70000, 18000, 17410, 0, 2727, 9273]);
assert.deepEqual(Object.values(run([order(100000, true)], vatIn)), [70000, 15000, 14510, 4400, 2327, 8273]);
assert.equal(run([order(100000, false)], { ...vatIn, deposit: 11000 }).부가세, 3727);
assert.equal(run([order(100000, false)], { invoice: true, cardCrewRate: null }).부가세, 2727);
// 업체별 카드 비율은 단독 방송에만
const sogo = (x) => defaultRates(CREW_RATES_DEFAULT, { date: "2026-12-29", crewCount: 1, invoice: false, feeTotal: 30, soloCard: 15, ...x }).card;
assert.deepEqual([sogo(), sogo({ crewCount: 2 }), sogo({ soloCard: null }), sogo({ date: "2026-12-28" })], [15, 16, 10, null]);
assert.deepEqual(["", null, "15", 0, 101, "x"].map(parseSoloRate), [null, null, 15, 0, undefined, undefined]);
// 부가세 별도 업체(공급가 70% + 부가세 = 77%): 이체 15%·카드 13%, 12/23 실제 방송
const pleats = { invoice: true, crewRate: 15, houseRate: 8, cardCrewRate: 13 };
assert.deepEqual(Object.values(run([order(100000, false)], pleats)), [77000, 15000, 14510, 0, 2091, 5909]);
assert.deepEqual(Object.values(run([order(100000, true)], pleats)), [77000, 13000, 12580, 4400, 1691, 3909]);
assert.deepEqual(Object.values(run([order(90000, false)], { ...pleats, payout: 69300 })), [69300, 13500, 13060, 0, 1882, 5318]);
const extra = (x) => { const r = defaultRates(CREW_RATES_DEFAULT, { date: "2026-12-31", crewCount: 1, invoice: true, feeTotal: 23, soloCash: 15, soloCard: 13, ...x }); return [r.crew, r.card, r.cardFee]; };
assert.deepEqual([extra(), extra({ soloCash: null }), extra({ crewCount: 2 })], [[15, 13, 4.4], [14.95, null, null], [16.1, null, null]]);
// 무료배송(크루 부담): 받은 금액 전부가 판매가, 같은 고객의 묶음 주문에도 택배비가 옮겨 붙지 않는다
const freeShip = (x = {}) => order(356000, true, { phone: "7", free_ship: true, ...x });
const sogo16 = { crewRate: 18, houseRate: 12, crewCount: 1, payout: null, cardCrewRate: 16, invoice: true };
assert.deepEqual([[freeShip()], [freeShip({ free_ship: false })]].map((l) => { const r = settlementOf(toSheetRows(l), sogo16); return [r.sale, r.ship, r.each, r.cardFee]; }), [[360000, 0, 57600, 15840], [356000, 4000, 56960, 15664]]);
assert.deepEqual(toSheetRows([freeShip(), freeShip({ free_ship: false })]).map(shipOf), [0, 0]);
assert.deepEqual(toSheetRows([freeShip({ canceled_at: "2026-12-30T01:00:00Z" }), freeShip({ free_ship: false })]).map(shipOf), [4000]);
// 고객 문자: 일반 / 무료배송 / 이미 택배비를 낸 고객의 묶음 주문
const kim = order(10000, true, { phone: "8" }), kim2 = order(10000, true, { phone: "8", paid_at: null }), lee = freeShip();
assert.deepEqual([[kim], [lee], [kim2]].map((l) => shipNote(l, [kim, kim2, lee])), [" (택배비 4,000원 포함)", " (무료배송)", ""]);
// 무료배송 표시를 바꾸면 미입금 주문의 금액만 4,000원 달라지고, 이미 받은 금액은 그대로
const wait = order(36000, false, { phone: "9", paid_at: null }), wait2 = order(9000, false, { phone: "9", paid_at: null, amount: 9000 });
assert.deepEqual(freeShipDiff([wait, wait2, kim], wait, true), [{ id: wait.id, amount: 36000 }]);
assert.deepEqual(freeShipDiff([{ ...wait, free_ship: true, amount: 36000 }, { ...wait2, free_ship: true }], wait, false), [{ id: wait.id, amount: 40000 }]);
assert.deepEqual([freeShipDiff([kim, kim2], kim, true), freeShipDiff([wait], wait, false), freeShipDiff([{ ...wait, amount: null }], wait, true)], [[], [], [{ id: wait.id, amount: null }]]);
// 수량 보너스: 반품·취소·미입금은 빼고 센다
const bonus = (orders, cash = 10, card = 8) => { const r = bonusCheck({ vendorId: "V", keyword: "진주", min: 5, add: 1 }, toSheetRows(orders), { cash: 10, card: 8 }, { cash, card }); return [r.qty, r.other, r.cash, r.card, r.ok]; };
const item = (quantity, x) => order(10000, false, { product_name: "진 주 1호", quantity, ...x });
assert.deepEqual(bonus([item(3), item(2, { product_name: "1번", option_text: "진주" }), item(9, { product_name: "3번" })]), [5, 9, 11, 9, false]);
assert.equal(bonus([item(5)], 11, 9)[4], true);
assert.equal(bonus([item(5)], 11, 8)[4], false);
assert.deepEqual(bonus([item(4), back(item(1)), item(1, { canceled_at: "2026-12-30T01:00:00Z" }), item(1, { paid_at: null })], 11, 9), [4, 0, 10, 8, false]);
// 설정·입력 검증
assert.deepEqual(parseRates({ ...CREW_RATES_DEFAULT, soloCard: "9.5" })?.soloCard, 9.5);
for (const bad of [null, {}, { ...CREW_RATES_DEFAULT, soloCard: "" }, { ...CREW_RATES_DEFAULT, cardFee: -1 }, { ...CREW_RATES_DEFAULT, jointCard: 60 }, { ...CREW_RATES_DEFAULT, startDate: "12/29" }]) assert.equal(parseRates(bad), null);
assert.ok(parseTerms({ crew_rate: 18, house_rate: 12, card_crew_rate: 10 }).error);
assert.equal(parseTerms({ crew_rate: 18, house_rate: 12, card_crew_rate: 10, card_fee_rate: 4.4 }).terms?.card_crew_rate, 10);
console.log("ok");
