// node --experimental-strip-types scripts/check-crew-notice.mjs
import assert from "node:assert/strict";
import { noticeActive, noticeFor, parseNotice } from "../src/lib/crew-notice.ts";

// 종료일 당일 한국 시간 23:59까지 게시, 자정에 종료
assert.equal(noticeActive({ ends_on: "2027-01-05" }, Date.parse("2027-01-05T23:59:00+09:00")), true);
assert.equal(noticeActive({ ends_on: "2027-01-05" }, Date.parse("2027-01-06T00:00:00+09:00")), false);
assert.equal(noticeActive({ ends_on: null }), true);

assert.equal(noticeFor({ crew_ids: null }, "new"), true); // 새로 들어온 크루도 전체 공지를 본다
assert.equal(noticeFor({ crew_ids: ["a"] }, "b"), false);

const ok = { title: " 제목 ", body: "내용" };
assert.deepEqual(parseNotice(ok, ["a"]), { data: { title: "제목", body: "내용", important: false, crew_ids: null, ends_on: null } });
assert.deepEqual(parseNotice({ ...ok, crew_ids: ["a", "a"] }, ["a"]).data.crew_ids, ["a"]);
for (const bad of [{ title: "" }, { body: " " }, { crew_ids: [] }, { crew_ids: ["x"] }, { ends_on: "2027-02-30" }, { ends_on: "abc" }]) assert.ok(parseNotice({ ...ok, ...bad }, ["a"]).error, JSON.stringify(bad));
console.log("ok");
