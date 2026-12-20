// 앱 라이브 ↔ 등록 방송 짝짓기 확인: node --experimental-strip-types scripts/check-app-stream-match.mjs
import assert from "node:assert/strict";
import { crewScheduleInput, dueAlerts, hasAppResult, matchAppStreams, overlaps, slotParts, slotText } from "../src/lib/external-activity.ts";

const s = (id, start, ...crew_ids) => ({ id, start, crew_ids });
const a = (id, scheduled_at, crew_ids, extra = {}) => ({ id, scheduled_at, crew_ids, status: "done", hasApp: false, ...extra });
const T = "2026-12-13T10:00:00Z";
const match = (st, ac) => Object.fromEntries(matchAppStreams(st, ac));

assert.deepEqual(match([s("s", "2026-12-13T10:10:04+00:00", "h")], [a("x", T, ["h", "j"])]), { s: "x" }); // 공동 방송, 10분 늦게 시작
assert.deepEqual(match([s("s", T, "j")], [a("x", T, ["h"])]), {}); // 다른 크루
assert.deepEqual(match([s("s", "2026-12-13T13:00:00Z", "h")], [a("x", T, ["h"])]), {}); // 3시간 차이
assert.deepEqual(match([s("s", T, "h")], [a("x", T, ["h"], { status: "canceled" }), a("y", T, ["h"], { hasApp: true })]), {});
assert.deepEqual(match([s("s1", "2026-12-13T11:30:00Z", "h"), s("s2", T, "h")], [a("x", T, ["h"])]), { s2: "x" }); // 가장 가까운 것 하나만

// 시간 겹침
const slot = (scheduled_at, ended_at = null) => ({ scheduled_at, ended_at });
const base = slot("2026-12-20T09:00:00Z", "2026-12-20T11:00:00Z");
assert.equal(overlaps(base, slot("2026-12-20T10:30:00Z", "2026-12-20T12:00:00Z")), true);
assert.equal(overlaps(base, slot("2026-12-20T08:00:00Z", "2026-12-20T12:00:00Z")), true); // 감싸는 경우
assert.equal(overlaps(base, slot("2026-12-20T11:00:00Z", "2026-12-20T12:00:00Z")), false); // 바로 이어짐
assert.equal(overlaps(slot("2026-12-20T09:00:00Z"), slot("2026-12-20T10:59:00Z", "2026-12-20T12:00:00Z")), true); // 종료 없음 = 2시간
assert.equal(slotText(base), "12. 20. (일) 18:00~20:00");
assert.equal(slotParts(base).length, "2시간");
assert.equal(slotParts(slot("2026-12-20T09:00:00Z", "2026-12-20T11:30:00Z")).length, "2시간 30분");
assert.equal(slotParts(slot("2026-12-20T09:00:00Z", "2026-12-20T09:29:00Z")).length, "29분");
assert.equal(slotParts(slot("2026-12-20T09:00:00Z")).length, "2시간");

// 알림 시점: 실제 시작·종료만, 예정 시각만으로는 보내지 않는다
const types = (status, started_at, ended_at, at) => dueAlerts({ key: "k", stream: { status, started_at, ended_at } }, Date.parse(at)).map((x) => x.type);
assert.deepEqual(types("upcoming", null, null, "2026-12-20T09:05:00Z"), []);
assert.deepEqual(types("live", "2026-12-20T09:10:00Z", null, "2026-12-20T09:10:01Z"), ["start"]);
assert.deepEqual(types("live", "2026-12-20T09:10:00Z", null, "2026-12-20T11:05:00Z"), []); // 방송 중
assert.deepEqual(types("ended", "2026-12-20T09:10:00Z", "2026-12-20T11:20:00Z", "2026-12-20T11:20:01Z"), ["end"]);
assert.deepEqual(types("ended", "2026-12-20T09:10:00Z", "2026-12-20T11:20:00Z", "2026-12-20T12:30:00Z"), []); // 뒤늦게 보내지 않음

// 크루가 앱 채널을 고르기만 하면 자동 짝짓기 대상, 연결·수기 결과가 있으면 제외
const ch = (over = {}) => ({ platform: "modelbeauty", live_stream_id: null, sales: null, views: null, ...over });
assert.equal(hasAppResult([ch()]), false);
assert.equal(hasAppResult([ch({ live_stream_id: "x" })]), true);
assert.equal(hasAppResult([ch({ sales: 0 })]), true);
const req = crewScheduleInput(
  { title: "t", vendor_id: "1abb1367-f2e3-415d-be72-b40f07b99c49", ...base, platforms: ["modelbeauty", "youtube"] },
  { crew_label: "h", crew_ids: [], status: "requested" }
);
assert.deepEqual(req.channels?.map((c) => c.platform), ["modelbeauty", "youtube"]);
console.log("ok");
