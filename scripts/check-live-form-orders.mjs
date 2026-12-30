// 실행: node scripts/check-live-form-orders.mjs
import assert from "node:assert/strict";
import { canStartLive, fixBroadcastDate, orderSlot, nowSlots, orderTimes, pastSlots, slotPhase, weekSlots, parseCover, parseReport, youtubeId } from "../src/lib/external-activity.ts";
import { smsFailText } from "../src/lib/sms-error.ts";
import { crewMonth, defaultPayDate, monthKey, shipEntries } from "../src/lib/crew-month.ts";
import { depositUse, freeShipItems, crewCustomer, isFullAddress, maskName, returnState, needsShipAlert, orderAlertText, paidText, smsBytes, settlementOf, shipBearers, suggestAmount, taxReport, toSheetRows, withholdingOf } from "../src/lib/live-order-sheet.ts";

for (const a of ["(06236) 서울 강남구 테헤란로 152 (역삼동)", "경기 성남시 분당구 판교역로146번길 20 806동 503호", "서울 성동구 성수동2가 300-1", "충남 홍성군 홍북읍 신경리 12", "부산 중앙대로12번길 3"]) assert.ok(isFullAddress(a), a);
for (const a of ["806동503호", "806동 503호", "101호", "서울", "힐스테이트806동 503호", "서울 강남구"]) assert.ok(!isFullAddress(a), a);

const base = { activity_id: "A", product_name: "12번", option_text: "블랙 L", quantity: 1, phone: "01011112222", amount: null, paid_at: null, paid_method: null, shipped_at: null, canceled_at: null, payment: null, activity: { crew_label: "핸썸언니", scheduled_at: "2026-12-22T15:30:00Z" } };
const at = (n) => `2026-12-22T10:0${n}:00Z`;
const cash = { ...base, id: "1", created_at: at(1), amount: 54000, paid_at: at(9), paid_method: "cash" };
const bundled = { ...base, id: "2", created_at: at(2), amount: 100000, paid_at: at(9), paid_method: "cash" };
const link = { ...base, id: "3", created_at: at(3), phone: "01033334444", amount: 140000, payment: { status: "paid" } };
const refunded = { ...base, id: "4", created_at: at(4), phone: "01055556666", amount: 200000, payment: { status: "canceled" } };
const canceled = { ...base, id: "5", created_at: at(0), canceled_at: at(9) };
const all = [cash, bundled, link, refunded, canceled];

const rows = toSheetRows(all);
assert.deepEqual(rows.map((r) => [r.unit_price, r.total, r.paid]), [[54000, 50000, true], [100000, 100000, true], [140000, 129840, true], [200000, 196000, false]]);
assert.equal(rows[0].broadcast_date, "2026-12-23"); // KST
assert.ok(!JSON.stringify(rows).includes("0101111"), "고객 연락처 미포함");
// 기존 정산 계산과 맞물림: 택배 2건, 카드 수수료 4.4%
const s = settlementOf(rows, { crewRate: 19.5, houseRate: 10.5, crewCount: 1, payout: null });
assert.deepEqual([s.gross, s.ship, s.sale, s.cardFee], [294000, 8000, 286000, 6160]);

// 첫 주문이 미입금이면 입금된 주문이 택배비를 부담
assert.deepEqual([...shipBearers([{ ...cash, paid_at: null }, bundled])], ["2"]);

// 반품(발송 후 취소): 매출에서 빠지고, 반품된 주문이 낸 택배비를 남은 묶음 주문에 다시 물리지 않는다
const returned = { ...cash, shipped_at: at(9), canceled_at: at(9) };
assert.deepEqual(toSheetRows([returned, bundled]).map((r) => r.total), [100000]);
assert.deepEqual(toSheetRows([{ ...returned, paid_at: null, payment: { status: "canceled" } }, bundled]).map((r) => r.total), [100000]);
assert.deepEqual(toSheetRows([{ ...cash, canceled_at: at(9) }, bundled]).map((r) => r.total), [96000]);

// 금액 자동 채움: 표기 차이(공백·대소문자) 무시, 수량·택배비 반영
const next = { ...base, id: "6", created_at: at(6), phone: "01077778888", option_text: "블랙l", quantity: 2 };
assert.equal(suggestAmount(next, [cash, next], shipBearers([cash, next])), 104000);
assert.equal(suggestAmount({ ...next, option_text: "화이트" }, [cash], new Set()), null);
assert.equal(suggestAmount({ ...next, activity_id: "B" }, [cash], new Set()), null);
console.log("ok");

// 크루 화면 고객 정보: 발송 30일 뒤 가림
const who = { customer_name: "홍길동", phone: "01012345678", address: "서울" };
const now = Date.parse("2026-12-31T00:00:00Z");
assert.equal(crewCustomer({ ...who, shipped_at: null }, now).phone, "01012345678");
assert.equal(crewCustomer({ ...who, shipped_at: "2026-12-02T00:00:00Z" }, now).address, "서울");
assert.equal(maskName("홍길동"), "홍**");
assert.deepEqual([[null, null], [null, "t"], ["t", "t"]].map(([rejected_at, canceled_at]) => returnState({ rejected_at }, { canceled_at })), ["requested", "done", "rejected"]);
const hidden = JSON.stringify(crewCustomer({ ...who, shipped_at: "2026-12-01T00:00:00Z" }, now));
assert.ok(!/길동|1234|서울/.test(hidden) && hidden.includes("5678"));

// 크루 월 매출: 이번 달 확정 방송만
const b = (scheduled_at, status, sale, fee) => ({ scheduled_at, status, orders: { items: [], hasSales: sale > 0, crewSales: sale * 0.3, myFee: fee == null ? null : { amount: fee } } });
const m = crewMonth([b("2026-12-05T09:00:00Z", "done", 1000, 195), b("2026-12-06T09:00:00Z", "scheduled", 2000, null), b("2026-12-07T09:00:00Z", "canceled", 9000, 1), b("2026-11-05T09:00:00Z", "done", 500, 90)], "2026-12", [], [], new Date("2026-12-20T09:00:00Z"));
assert.deepEqual([m.label, m.list.length, m.crewSales, m.fee, m.pending], ["12월", 2, 900, 195, 1]);
// 환불·차감: 마이너스는 다음 달로 이월되어 새 매출에서 갚고, 플러스로 끝난 달은 이월하지 않는다
const f = (id, scheduled_at, amount, tax = 0) => ({ id, crew_label: "크루", scheduled_at, status: "done", orders: { items: [`${id} 상품`], hasSales: true, crewSales: 0, myFee: amount == null ? null : { amount, tax } } });
const fees = [f("n", "2026-11-10T09:00:00Z", 9000), f("a", "2026-12-14T09:00:00Z", 43890), f("j", "2027-01-10T09:00:00Z", 50000), f("f", "2027-02-10T09:00:00Z", 30000), f("m", "2027-03-10T09:00:00Z", 7000)];
const adj = [{ id: "1", entry_date: "2026-12-26", amount: -105300, reason: "반품" }];
const at3 = new Date("2027-03-20T09:00:00Z");
const nums = (r) => [r.carry, r.fee, r.adjust, r.net];
const mon = (key, list = fees, closings = []) => crewMonth(list, key, adj, closings, at3);
assert.deepEqual(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"].map((k) => nums(mon(k))), [[0, 9000, 0, 9000], [0, 43890, -105300, -61410], [-61410, 50000, 0, -11410], [-11410, 30000, 0, 18590], [0, 7000, 0, 7000]]);
// 월 마감: 금액 고정, 마감 뒤 바뀐 방송(반품·늦은 공급가·삭제)은 바로 다음 달에 한 번만 정정
const close = (key, list, closings = []) => { const r = mon(key, list, closings); return { ...r, id: key, year_month: key, crew_sales: r.crewSales, pay_date: "", closed_at: "", paid_at: null }; };
const dec = [...fees, f("late", "2026-12-20T09:00:00Z", null), f("gone", "2026-12-21T09:00:00Z", 1000, 33)];
const c12 = close("2026-12", dec);
assert.equal(c12.net, 43890 + 1000 - 33 - 105300);
const after = [...fees.map((x) => (x.id === "a" ? f("a", x.scheduled_at, 40000) : x)), f("late", "2026-12-20T09:00:00Z", 8000)];
assert.equal(mon("2026-12", after, [c12]).net, c12.net, "마감한 달은 그대로");
const jan = mon("2027-01", after, [c12]);
assert.deepEqual(jan.lines.filter((l) => l.late).map((l) => [l.activity_id, l.amount, l.tax]), [["a", -3890, 0], ["late", 8000, 0], ["gone", -1000, -33]]);
assert.deepEqual(jan.lines.filter((l) => l.late).map((l) => l.note), ["금액·수수료율 변경", "지난 마감 때 빠진 방송", "판매 취소: gone 상품"]);
assert.equal(jan.net, c12.net + 50000 - 3890 + 8000 - 1000 + 33);
const c01 = close("2027-01", after, [c12]);
assert.deepEqual(nums(mon("2027-02", after, [c01, c12])), [Math.min(0, c01.net), 30000, 0, Math.min(0, c01.net) + 30000], "정정은 두 번 들어가지 않는다");
// 마감한 방송을 다음 달로 옮겨도 이중 지급되지 않는다
assert.equal(mon("2027-01", dec.map((x) => (x.id === "a" ? f("a", "2027-01-05T09:00:00Z", 43890) : x)), [c12]).fee, 50000);
assert.deepEqual([defaultPayDate("2026-12"), defaultPayDate("2027-01"), monthKey(1, new Date("2026-12-31T15:30:00Z"))], ["2027-01-08", "2027-02-10", "2026-12"]);
// 무료배송 택배비: 고객당 1건, 미입금·발송 전 취소는 빼고 발송 뒤 반품은 남긴다
const fs = { ...cash, free_ship: true };
const freeList = [fs, { ...fs, id: "f2" }, { ...fs, id: "f3", phone: "3", paid_at: null }, { ...fs, id: "f4", phone: "4", canceled_at: at(9) }, { ...fs, id: "f5", phone: "5", canceled_at: at(9), shipped_at: at(8), product_name: "반품" }, { ...cash, id: "f6", phone: "6" }];
assert.deepEqual([...freeShipItems(freeList)], [["A", ["12번", "반품"]]]);
// 마감 전에는 방송 달에서 빼고, 마감 뒤에는 달라진 금액만 다음 달에 한 번 정정한다
const sb = (charge, x = {}) => ({ id: "a", scheduled_at: "2026-12-14T09:00:00Z", status: "done", charge, items: charge ? ["7번"] : [], ...x });
const e12 = shipEntries([sb(4000)], []);
assert.deepEqual(e12, [{ id: "ship:a", entry_date: "2026-12-14", amount: -4000, reason: "[12/14 방송 · 7번] 무료배송 택배비 (크루 부담)" }]);
const shipM = (key, entries, closings = []) => crewMonth(fees, key, entries, closings, at3);
const s12 = { ...shipM("2026-12", e12), id: "c", year_month: "2026-12" };
assert.equal(s12.net, 43890 - 4000);
assert.deepEqual([shipEntries([sb(4000)], [s12]), shipEntries([sb(0, { status: "canceled" })], []), shipEntries([sb(0)], [])], [[], [], []]);
for (const now of [[sb(0)], [sb(4000, { status: "canceled" })], []]) assert.deepEqual(shipEntries(now, [s12]).map((e) => [e.entry_date, e.amount]), [["2027-01-01", 4000]]);
const s01 = { ...shipM("2027-01", shipEntries([sb(0)], [s12]), [s12]), id: "d", year_month: "2027-01" };
assert.equal(s01.net, 50000 + 4000);
assert.deepEqual(shipEntries([sb(0)], [s01, s12]), [], "정정은 두 번 들어가지 않는다");
// 원천징수: 소득세 3% + 지방소득세 0.3%, 각각 10원 미만 버림
assert.deepEqual([withholdingOf(13455), withholdingOf(null), withholdingOf(1000), withholdingOf(1_000_000)], [440, 0, 30, 33000]);
// 원천세 신고: 지급한 달(한국 시간) 기준, 상계는 지급 예정일, 미지급은 빠지고 경고
const pay = (crew_id, fee, paid_at, x = {}) => ({ crew_id, fee, tax: withholdingOf(fee), net: fee, pay_date: "2027-01-08", paid_at, ...x });
const tr = taxReport([pay("a", 43890, "2027-01-08T03:00:00Z"), pay("a", 11505, "2027-01-31T14:59:00Z"), pay("a", 9000, "2027-01-31T15:01:00Z"), pay("b", 50000, null, { net: -100 }), pay("c", 7000, null), pay("d", 0, null), pay("e", -500, "2027-01-08T03:00:00Z")], "2027-01");
assert.deepEqual(tr.rows, [{ crew_id: "a", fee: 55395, withheld: 1810, income: 1660, local: 160 }, { crew_id: "b", fee: 50000, withheld: 1650, income: 1500, local: 150 }]);
assert.deepEqual([tr.unpaid, tr.minus], [["c"], ["e"]]);
console.log("ok 배송·월매출");

// 주문서에 띄울 방송: 종료 2시간 뒤까지, 이후 다음 방송
const A = { id: "안경", scheduled_at: "2026-12-22T13:00:00+09:00", ended_at: "2026-12-22T17:00:00+09:00" };
const B = { id: "플리츠", scheduled_at: "2026-12-23T18:00:00+09:00", ended_at: null }; // 종료 시각 없음 = 2시간
const C = { id: "연속", scheduled_at: "2026-12-23T21:00:00+09:00", ended_at: "2026-12-23T23:00:00+09:00" };
const shown = (t) => orderSlot([C, B, A], Date.parse(`2026-12-${t}:00+09:00`))?.id;
assert.deepEqual(["22T10:00", "22T19:00", "22T19:01", "23T20:59", "23T21:00", "24T01:00", "24T01:01"].map(shown), ["안경", "안경", "플리츠", "플리츠", "연속", "연속", undefined]);
console.log("ok 주문서 방송 전환");

// 입금완료 푸시: 10분 안에 같은 방송 입금이 있었으면 생략
const T = Date.parse("2026-12-24T12:00:00Z"), paidAgo = (min, x = {}) => ({ ...base, id: "old", paid_at: new Date(T - min * 60_000).toISOString(), ...x });
const fresh = { ...base, id: "new", paid_at: new Date(T).toISOString() };
assert.deepEqual([[fresh], [fresh, paidAgo(9)], [fresh, paidAgo(11)], [fresh, paidAgo(9, { canceled_at: "x" })], [fresh, { ...paidAgo(9), paid_at: null, payment: { status: "paid", paid_at: new Date(T - 60_000).toISOString() } }]].map((l) => needsShipAlert(l, ["new"], T)), [true, false, true, true, false]);
console.log("ok 배송 알림");

// 크루 앱 라이브 시작 가능 시간(1시간 전 ~ 종료 2시간 뒤), 커버 사진은 우리 저장소만
assert.deepEqual(["22T11:59", "22T12:00", "22T19:00", "22T19:01"].map((t) => canStartLive(A, Date.parse(`2026-12-${t}:00+09:00`))), [false, true, true, false]);
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://x.supabase.co";
assert.deepEqual(["", "https://x.supabase.co/storage/v1/object/public/product-images/a.jpg", "https://evil.com/a.jpg", "javascript:1"].map(parseCover), [null, "https://x.supabase.co/storage/v1/object/public/product-images/a.jpg", undefined, undefined]);
console.log("ok 크루 라이브");

// 유튜브 링크: 영상 링크만 ID로, 채널 주소는 null(안내), 유튜브가 아니면 undefined
const V = "Z4GfKKC83io";
for (const l of [`https://youtu.be/${V}?si=abc`, `https://www.youtube.com/watch?v=${V}&t=3`, `https://youtube.com/live/${V}?feature=share`, `https://m.youtube.com/watch?v=${V}`, `https://studio.youtube.com/video/${V}/livestreaming`, `https://youtube.com/shorts/${V}`]) assert.equal(youtubeId(l), V, l);
for (const l of ["https://www.youtube.com/@IM_MODEL_BEAUTY", "https://youtube.com/@a/live", "https://youtu.be/"]) assert.equal(youtubeId(l), null, l);
for (const l of [null, "", "https://instagram.com/x", `https://notyoutube.com/watch?v=${V}`]) assert.equal(youtubeId(l), undefined, String(l));
const rep = { scheduled_at: "2026-12-24T10:00:00Z", ended_at: "2026-12-24T11:00:00Z" };
assert.ok(!("url" in parseReport(rep).report));
assert.equal(parseReport({ ...rep, url: "" }).report.url, null);
assert.ok(parseReport({ ...rep, url: "https://youtube.com/@a" }).error);

// 방송날짜를 잘못 고른 주문 (2026-12-22 찐언니 방송 중 주문인데 12-23 선택)
const jjin = { crew_label: "찐언니 라이브", scheduled_at: "2026-12-22T08:00:00Z", ended_at: "2026-12-22T12:00:00Z" };
const wrong = { crew_label: "찐언니", broadcast_date: "2026-12-23", submitted_at: "2026-12-22T10:11:43Z" };
const fixed = (o, acts) => fixBroadcastDate({ ...wrong, ...o }, acts).broadcast_date;
assert.equal(fixed({}, [jjin]), "2026-12-22");
assert.equal(fixed({}, [jjin, { ...jjin, scheduled_at: "2026-12-23T08:00:00Z", ended_at: null }]), "2026-12-23"); // 고른 날짜에 방송이 있으면 그대로
assert.equal(fixed({ crew_label: "핸썸언니" }, [jjin]), "2026-12-23"); // 다른 크루
assert.equal(fixed({ submitted_at: "2026-12-22T15:00:00Z" }, [jjin]), "2026-12-23"); // 주문 마감 뒤
console.log("ok 유튜브 링크");

// 예치금: 공급가·잔액 중 작은 금액까지만, 체크를 풀거나 공급가 미입력·잔액 마이너스면 0
assert.deepEqual([depositUse(true, 100000, 21000), depositUse(true, 15000, 21000), depositUse(false, 100000, 21000), depositUse(true, null, 21000), depositUse(true, 100000, -5000)], [21000, 15000, 0, 0, 0]);
console.log("ok 예치금 사용");

// 통합 주문서: 핸썸언니 17~19시 → 찐언니 19~21시 연속 방송 (KST), 시작 10분 전부터, 끝난 방송은 아래, 자정 넘긴 방송은 유지
const day = [
  { id: "H", crew_ids: ["h"], scheduled_at: "2026-12-28T08:00:00Z", ended_at: "2026-12-28T10:00:00Z" },
  { id: "J", crew_ids: ["j"], scheduled_at: "2026-12-28T10:00:00Z", ended_at: "2026-12-28T12:00:00Z" },
  { id: "HJ", crew_ids: ["j", "h"], scheduled_at: "2026-12-29T10:00:00Z", ended_at: null },
  { id: "N", crew_ids: ["n"], scheduled_at: "2026-12-29T14:00:00Z", ended_at: "2026-12-29T15:30:00Z" },
];
const slotsAt = (t) => nowSlots(day, Date.parse(t)).map((s) => s.id).join();
assert.deepEqual(["2026-12-28T07:49:00Z", "2026-12-28T07:50:00Z", "2026-12-28T09:55:00Z", "2026-12-28T10:10:00Z", "2026-12-28T12:30:00Z", "2026-12-28T14:30:00Z", "2026-12-29T01:00:00Z", "2026-12-29T16:00:00Z"].map(slotsAt), ["", "H", "H,J", "J,H", "J", "", "", "N"]);
assert.deepEqual(["07:59", "08:00", "10:00"].map((t) => slotPhase(day[0], Date.parse(`2026-12-28T${t}:00Z`))), ["soon", "live", "ended"]);
assert.deepEqual(orderTimes(day[3]), { time: "오후 11시~오전 12시 30분", until: "오전 2시 30분" });
assert.equal(orderTimes(day[0]).time, "오후 5시~7시");
// 예정 방송 안내: 시작한 방송은 빼고, 7일 뒤 날짜까지만
const weekAt = (t) => weekSlots(day, Date.parse(t)).map((s) => s.id).join();
assert.deepEqual(["2026-12-20T14:00:00Z", "2026-12-21T01:00:00Z", "2026-12-26T08:00:00Z", "2026-12-28T10:10:00Z", "2026-12-29T16:00:00Z"].map(weekAt), ["", "H,J", "H,J,HJ,N", "HJ,N", ""]);
// 지난 방송 주문: 끝난 직후부터 7일 뒤까지, 최근 방송부터
const pastAt = (t) => pastSlots(day, Date.parse(t)).map((s) => s.id).join();
assert.deepEqual(["2026-12-28T09:59:00Z", "2026-12-28T10:00:00Z", "2026-12-29T16:00:00Z", "2027-01-04T10:00:00Z", "2027-01-04T10:01:00Z"].map(pastAt), ["", "H", "N,HJ,J,H", "N,HJ,J,H", "N,HJ,J"]);
console.log("ok 통합 주문서");

// 문자 실패 안내: 키·잔액 문제를 고객 번호 문제로 안내하지 않는다
const smsText = (e, word) => assert.ok(smsFailText(e).includes(word), smsFailText(e));
smsText({ _tag: "ClientError", errorCode: "SignatureDoesNotMatch", errorMessage: "생성한 signature를 확인하세요." }, "인증키");
smsText(new Error("문자 발송 설정(SOLAPI_*)이 없습니다."), "인증키");
smsText({ _tag: "ClientError", errorCode: "NotEnoughBalance", errorMessage: "잔액이 부족합니다." }, "잔액");
smsText({ _tag: "MessageNotReceivedError", failedMessageList: [{ statusMessage: "수신번호 형식 오류" }] }, "수신번호 형식 오류");
smsText({ _tag: "NetworkError" }, "잠시 후");
smsText(null, "잠시 후");
console.log("ok 문자 실패 안내");

// 주문 알림 문자: 아무리 길어도 단문(90바이트) 안에, 수량은 남는다
const alertOrder = { product_name: "12번 니트", option_text: "블랙", quantity: 1, customer_name: "홍길동", wants_card: false };
assert.equal(orderAlertText("핸썸언니", alertOrder), "[라이브주문] 핸썸언니\n12번 니트/블랙 1개\n홍길동 입금");
const longOrder = { product_name: "가".repeat(200), option_text: "나".repeat(200), quantity: 999, customer_name: "다".repeat(50), wants_card: true };
for (const paused of [false, true]) {
  const t = orderAlertText("라".repeat(50), longOrder, paused);
  assert.ok(smsBytes(t) <= 90 && t.includes("가") && t.includes(" 999개") && t.includes(paused ? "멈춤" : "카드"), t);
}
assert.ok(paidText(54000).includes("54,000원") && smsBytes(paidText(100_000_000)) <= 90);
console.log("ok 주문 알림 문자");
