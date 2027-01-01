// 실행: node scripts/check-sales-report.mjs — 매출 보고서 집계와 크루 정산 내역서
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({ resolve: (s, c, next) => next(s.startsWith("@/") ? new URL(`../src/${s.slice(2)}.ts`, import.meta.url).href : s, c) });
const { salesReport } = await import("@/lib/sales-report");
const { statementRows, statementName } = await import("@/lib/crew-statement");
const { crewMonth } = await import("@/lib/crew-month");

const act = (id, at, crew_ids, vendor_id, x = {}) => ({ id, crew_label: crew_ids.join(""), crew_ids, vendor_id, status: "done", scheduled_at: at, ended_at: null, channels: [], crew_rate: 20, house_rate: 10, ...x });
const order = (crew_label, broadcast_date, price, x = {}) => ({ crew_label, broadcast_date, submitted_at: null, unit_price: price + 4000, total: price, paid: true, ...x });
const data = {
  crews: [{ id: "a", name: "가", nickname: null }, { id: "b", name: "나", nickname: null }],
  vendors: [{ id: "v", name: "업체1", issues_tax_invoice: false }, { id: "w", name: "업체2", issues_tax_invoice: false }],
  activities: [
    act("1", "2026-12-01T03:00:00Z", ["a"], "v"), act("2", "2026-12-01T09:00:00Z", ["a"], "w", { ended_at: "2026-12-01T10:30:00Z" }), // 같은 날 두 방송
    act("3", "2026-12-31T15:30:00Z", ["a", "b"], "v"), // 한국 시간 1월 1일
    act("4", "2026-12-05T03:00:00Z", ["b"], "v", { status: "canceled" }), act("5", "2099-12-05T03:00:00Z", ["b"], "v"),
    act("6", "2026-12-06T03:00:00Z", ["b"], "w", { crew_rate: null, house_rate: null, channels: [{ live_stream_id: null, sales: 500, views: 7 }] }),
  ],
  orders: [
    order("a", "2026-12-01", 100000, { submitted_at: "2026-12-01T04:00:00Z" }), order("a 라이브", "2026-12-01", 50000, { submitted_at: "2026-12-01T09:10:00Z" }),
    order("ab", "2027-01-01", 30000), order("a", "2026-12-01", 999, { paid: false }), order("b", "2026-12-06", 1000), order("없음", "2026-12-07", 1000),
  ],
};
const dec = salesReport(data, "2026-12", "2026-12");
assert.deepEqual(dec.vendors.map((v) => [v.name, v.count, v.sales, v.house]), [["업체1", 1, 100000, 10000], ["업체2", 2, 51500, 5000]]);
assert.deepEqual([dec.total.count, dec.total.sales, dec.total.pending, dec.total.minutes, dec.total.views, dec.unmatched], [3, 151500, 1, 90, 7, 1]);
const all = salesReport(data, "2026-12", "2027-01");
assert.deepEqual(all.crews.map((c) => [c.name, c.count, c.sales]), [["가", 3, 165000], ["나", 2, 16500]]); // 공동 방송은 반씩, 횟수는 각자
assert.deepEqual(all.pairs.filter((p) => p.crew === "가").map((p) => [p.vendor, p.count]), [["업체1", 2], ["업체2", 1]]);
assert.deepEqual(all.months.map((m) => m.name), ["2026-12", "2027-01"]);

const b = (id, day, fee, vendor = "업체1") => ({ id, crew_label: "가", status: "done", scheduled_at: `2026-${day}T09:00:00Z`, vendor, orders: { items: fee ? ["코트"] : [], hasSales: !!fee, crewSales: fee * 2, myFee: { amount: fee, tax: fee / 10 } } });
const list = [b("x", "11-10", 1000), b("y", "11-20", 0)];
const m = crewMonth(list, "2026-11", [{ id: "e", entry_date: "2026-11-30", amount: -300, reason: "택배비" }], [], new Date("2027-01-01"));
const rows = statementRows(" 가 ", m, "2026-12-10");
assert.deepEqual(rows[4], ["2026-11-10", "가", "업체1", "코트", 2000, 1000, 100, 900]);
assert.equal(rows[5][3], "판매 없음");
assert.deepEqual(rows.at(-1), ["최종 지급액", "", "", "", "", "", "", 600]);
assert.equal(statementName(" 가 ", "2026-01"), "가_2026년1월_정산내역.xlsx");
// 마감한 달: 그 뒤 반품으로 매출이 바뀌어도 마감 금액 그대로
const closing = { id: "c", year_month: "2026-11", crew_sales: 2000, fee: 1000, tax: 100, adjust: 0, carry: 0, net: 900, lines: m.lines, entries: [], pay_date: "2026-12-10", closed_at: "", paid_at: null };
const after = statementRows("가", crewMonth([b("x", "11-10", 0)], "2026-11", [], [closing]), "");
assert.deepEqual([after[4][4], after[4][5], after[5][4], after.at(-1)[7]], ["", 1000, 2000, 900]);
assert.ok(statementRows("가", crewMonth([b("x", "11-10", 0)], "2026-12", [], [closing]), "").some((r) => String(r[3]).startsWith("지난 정산 정정")));
console.log("ok");

// 환불·차감을 방송별로 나누기
const { entriesByBroadcast } = await import("@/lib/crew-month");
const shows = [{ id: "p", scheduled_at: "2025-12-22T08:00:00Z" }, { id: "q", scheduled_at: "2026-12-22T08:00:00Z" }, { id: "r", scheduled_at: "2026-12-28T08:00:00Z" }];
const entry = (id, entry_date, reason) => ({ id, entry_date, amount: -1, reason });
const split = entriesByBroadcast(shows, [entry("1", "2026-12-26", "[12/22 판매 · 코트] 반품"), entry("ship:r", "2026-12-28", "택배비"), entry("2", "2026-12-26", "판매일 없는 기록"), entry("3", "2026-12-26", "[12/28 판매] 방송보다 먼저 적은 기록")], [{ entries: [entry("ship:q", "2026-12-22", "마감한 택배비"), entry("1", "2026-12-26", "[12/22 판매 · 코트] 반품")] }]);
assert.deepEqual([...split].map(([id, l]) => [id, l.map((e) => e.id)]), [["q", ["ship:q", "1"]], ["r", ["ship:r"]]]);
console.log("entries ok");
