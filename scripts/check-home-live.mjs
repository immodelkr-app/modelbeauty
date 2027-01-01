// 실행: node scripts/check-home-live.mjs
import assert from "node:assert/strict";
import { toSlides } from "../src/lib/home-live.ts";

const row = (id, status, scheduled_at, crew) => ({ id, title: id, streamer_name: null, status, scheduled_at, cover_image_url: null, stream_url: "u", live_stream_crews: crew ? [{ live_crews: crew }] : [] });
const s = toSlides([
  row("b", "upcoming", "2027-01-06T10:00:00Z"),
  row("a", "upcoming", "2027-01-05T10:00:00Z", { nickname: "핸썸언니", photo_url: "p" }),
  row("live", "live", "2027-01-09T10:00:00Z"),
  ...[1, 2, 3].map((n) => row(`z${n}`, "upcoming", `2027-02-0${n}T10:00:00Z`)),
]);
assert.deepEqual(s.map((x) => x.id), ["live", "a", "b", "z1", "z2"]); // 방송 중 먼저, 가까운 순, 최대 5개
assert.deepEqual([s[1].name, s[1].photoUrl, s[1].streamUrl], ["핸썸언니", "p", null]); // 예정 방송에는 송출 주소를 내려주지 않는다
assert.equal(s[0].streamUrl, "u");
assert.equal(s[2].name, "아임모델 라이브");
console.log("ok");
