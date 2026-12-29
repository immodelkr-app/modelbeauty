// 실행: node scripts/check-vendor-notice.mjs
import assert from "node:assert/strict";
import { LOCATION_LABEL, parseLocationNames, vendorNotices } from "../src/lib/external-activity.ts";

const now = Date.parse("2026-12-29T00:00:00Z");
const base = { status: "scheduled", vendor_id: "A", crew_label: "핸썸언니", scheduled_at: "2027-01-05T10:00:00Z", ended_at: "2027-01-05T12:00:00Z", location_type: "studio", location_detail: null, vendor_notice: null };
const run = (over, mode) => vendorNotices({ ...base, ...over }, mode, LOCATION_LABEL, now);
const kinds = (over, mode) => run(over, mode).map((n) => `${n.kind}:${n.vendor_id}`);

const [first] = run({}, "approve");
assert.equal(first.kind, "확정");
assert.match(first.text, /크루: 핸썸언니\n일시: .*19:00~21:00\n장소: 당산 스튜디오/);
const told = { vendor_notice: first.notice };
const moved = { ...told, scheduled_at: "2027-01-06T10:00:00Z", ended_at: "2027-01-06T12:00:00Z" };

assert.deepEqual(kinds({}, "update"), []); // 안내한 적 없는 방송은 수정·취소해도 조용히
assert.deepEqual(kinds({ status: "rejected" }, "update"), []); // 첫 신청 반려
assert.deepEqual(kinds(told, "update"), []); // 매출만 고친 저장은 중복 발송 없음
assert.deepEqual(kinds(told, "approve"), []);
assert.deepEqual(kinds(told, "resend"), ["확정:A"]);
assert.deepEqual(kinds(moved, "approve"), ["변경:A"]);
assert.deepEqual(kinds({ ...moved, status: "requested" }, "update"), []); // 승인 전 변경 신청
const [gone] = run({ ...moved, status: "rejected" }, "update"); // 변경 신청 반려 → 업체가 아는 옛 일정을 취소
assert.deepEqual([gone.kind, gone.text, gone.notice], ["취소", first.text, null]);
assert.deepEqual(kinds({ ...told, status: "canceled" }, "update"), ["취소:A"]);
assert.deepEqual(kinds({ ...told, vendor_id: "B" }, "update"), ["취소:A", "확정:B"]);
assert.deepEqual(kinds({ ...told, status: "done" }, "update"), []);
assert.deepEqual(vendorNotices({ ...base, ...told, status: "canceled" }, "update", LOCATION_LABEL, Date.parse("2027-01-06T00:00:00Z")), []); // 지난 방송
assert.match(run({ ended_at: null }, "approve")[0].text, /19:00 시작/);
const names = parseLocationNames({ studio: " 당산 본점 ", jamsil: "", hacked: "x" }); // 장소 이름 변경
assert.deepEqual(names, { ...LOCATION_LABEL, studio: "당산 본점" });
assert.match(vendorNotices(base, "approve", names, now)[0].text, /장소: 당산 본점/);
console.log("ok");
