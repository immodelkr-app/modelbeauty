// 실행: node scripts/check-youtube-live.mjs  (유튜브·DB는 가짜로 대신한다)
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// "@/..." 경로를 node가 찾을 수 있게
registerHooks({ resolve: (s, c, next) => next(s.startsWith("@/") ? new URL(`../src/${s.slice(2)}.ts`, import.meta.url).href : s, c) });
const { linkYoutubeLive, pickLive } = await import("@/lib/youtube-live");
const { withAppLive } = await import("@/lib/external-activity");

const A = "aaaaaaaaaaa", B = "bbbbbbbbbbb", OLD = "ccccccccccc", NOEMBED = "ddddddddddd";
const videos = {
  [A]: { id: A, liveStreamingDetails: { actualStartTime: "2027-01-01T01:00:00Z" } },
  [B]: { id: B, liveStreamingDetails: { actualStartTime: "2027-01-01T03:00:00Z" } },
  [OLD]: { id: OLD, liveStreamingDetails: { actualStartTime: "2027-01-01T04:00:00Z", actualEndTime: "2027-01-01T05:00:00Z" } },
  [NOEMBED]: { id: NOEMBED, status: { embeddable: false }, liveStreamingDetails: { actualStartTime: "2027-01-01T01:00:00Z" } },
};
let uploads = [], searched = [], down = false;
globalThis.fetch = (async (u) => {
  if (down) return new Response("quota", { status: 403 });
  const ids = (list) => list.map((videoId) => ({ id: { videoId }, contentDetails: { videoId } }));
  const items = u.pathname.endsWith("/videos") ? u.searchParams.get("id").split(",").map((i) => videos[i]).filter(Boolean) : ids(u.pathname.endsWith("/search") ? searched : uploads);
  return Response.json({ items });
});
process.env.YOUTUBE_API_KEY = "test";

const db = (stream_url, url, platforms = ["youtube", "modelbeauty"]) => {
  const saved = {};
  const read = (table) => ({ data: table === "live_streams" ? { stream_url } : { activity: { id: "act", url, channels: platforms.map((platform) => ({ platform })) } }, error: null });
  const from = (table) => {
    const q = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => read(table), update: (v) => ({ eq: async () => (Object.assign(saved, { [table]: v }), { error: null }) }) };
    return q;
};
  return { saved, admin: { from } };
};
const link = (id) => `https://www.youtube.com/watch?v=${id}`;

assert.deepEqual(withAppLive(["youtube"]), ["youtube", "modelbeauty"]);
assert.deepEqual(withAppLive(["tiktok"]), ["tiktok"]);
assert.equal(pickLive(Object.values(videos))?.id, B); // 끝난 방송 제외, 가장 최근 시작

let t = db(null, null);
uploads = [OLD, B];
assert.equal(await linkYoutubeLive(t.admin, "s"), null);
assert.deepEqual(t.saved, { live_streams: { stream_url: link(B) }, crew_external_activities: { url: link(B) } });

t = db(null, null); uploads = [OLD]; searched = [A]; // 목록에 아직 없으면 검색으로
assert.equal(await linkYoutubeLive(t.admin, "s"), null);
assert.deepEqual(t.saved.live_streams, { stream_url: link(A) });

t = db(null, null); searched = [];
assert.match((await linkYoutubeLive(t.admin, "s")), /찾지 못했습니다/);
assert.deepEqual(t.saved, {});

t = db("https://aws/x.m3u8", null); uploads = [A]; // 정해 둔 주소는 건드리지 않는다
assert.equal(await linkYoutubeLive(t.admin, "s"), null);
assert.deepEqual(t.saved, {});
t = db(null, null, ["modelbeauty"]);
assert.equal(await linkYoutubeLive(t.admin, "s"), null);
assert.deepEqual(t.saved, {});

t = db(link(A), link(A)); uploads = [B]; // 다시 연결
assert.equal(await linkYoutubeLive(t.admin, "s", { again: true }), null);
assert.deepEqual(t.saved.live_streams, { stream_url: link(B) });

for (const [url, msg] of [["https://evil.com/x", /영상 링크/], [link(OLD), /방송 중이 아닙니다/], [link(NOEMBED), /퍼가기/], [link("zzzzzzzzzzz"), /비공개/]]) {
  t = db(null, null);
  assert.match((await linkYoutubeLive(t.admin, "s", { url })), msg);
  assert.deepEqual(t.saved, {});
}

down = true; console.error = () => {}; // 유튜브 조회 장애: 직접 넣은 링크만 통과
t = db(null, null);
assert.match((await linkYoutubeLive(t.admin, "s")), /찾지 못했습니다/);
assert.equal(await linkYoutubeLive(t.admin, "s", { url: `https://youtube.com/live/${A}?feature=share` }), null);
assert.deepEqual(t.saved.live_streams, { stream_url: link(A) });
console.log("ok");
