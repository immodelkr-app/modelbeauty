// 앱 라이브 ↔ 등록 방송 짝짓기 확인: node --experimental-strip-types scripts/check-app-stream-match.mjs
import assert from "node:assert/strict";
import { matchAppStreams } from "../src/lib/external-activity.ts";

const s = (id, start, ...crew_ids) => ({ id, start, crew_ids });
const a = (id, scheduled_at, crew_ids, extra = {}) => ({ id, scheduled_at, crew_ids, status: "done", hasApp: false, ...extra });
const T = "2026-12-13T10:00:00Z";
const match = (st, ac) => Object.fromEntries(matchAppStreams(st, ac));

assert.deepEqual(match([s("s", "2026-12-13T10:10:04+00:00", "h")], [a("x", T, ["h", "j"])]), { s: "x" }); // 공동 방송, 10분 늦게 시작
assert.deepEqual(match([s("s", T, "j")], [a("x", T, ["h"])]), {}); // 다른 크루
assert.deepEqual(match([s("s", "2026-12-13T13:00:00Z", "h")], [a("x", T, ["h"])]), {}); // 3시간 차이
assert.deepEqual(match([s("s", T, "h")], [a("x", T, ["h"], { status: "canceled" }), a("y", T, ["h"], { hasApp: true })]), {});
assert.deepEqual(match([s("s1", "2026-12-13T11:30:00Z", "h"), s("s2", T, "h")], [a("x", T, ["h"])]), { s2: "x" }); // 가장 가까운 것 하나만
console.log("ok");
