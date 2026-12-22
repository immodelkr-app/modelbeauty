// @ts-nocheck — node --experimental-strip-types 전용 (.ts 확장자 import)
// 구성형 신청서 검증 자가 점검: node --experimental-strip-types scripts/check-recruit-form.ts
import assert from "node:assert/strict";
import { AUDITION_TEMPLATE, validateAnswers, sanitizeFields, isBelowAuditionQualification } from "../src/lib/recruit-form.ts";

const ok = {
  category: "뷰티 (색조 화장품)", career_months: "12", broadcast_count: 30, career_detail: " 그립 방송 ",
  available_days: ["월", "토", "없는요일"], available_times: ["저녁"],
  sns: { "인스타그램": { id: "@me", followers: "1200" } },
  photo_face: "u1/a.jpg", photo_full: "u1/b.jpg",
  intro_video: { method: "email" },
  consent_privacy: true, consent_refund: true, consent_image: true, hacker: "x",
};
const r = validateAnswers(AUDITION_TEMPLATE, ok, "u1/");
assert.equal(r.error, undefined, r.error);
assert.equal(r.answers!.career_months, 12);
assert.deepEqual(r.answers!.available_days, ["월", "토"]);
assert.equal(r.answers!.career_detail, "그립 방송");
assert.equal((r.answers!.sns as any)["인스타그램"].followers, 1200);
assert.equal("hacker" in r.answers!, false);

// 남의 폴더 사진은 거부
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, photo_face: "u2/a.jpg" }, "u1/").error);
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, photo_face: "u1/../u2/a.jpg" }, "u1/").error);
// 필수 동의·영상·SNS 누락 거부
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, consent_refund: false }, "u1/").error);
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, intro_video: { method: "link", link: "javascript:alert(1)" } }, "u1/").error);
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, sns: {} }, "u1/").error);
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, sns: { "인스타그램": { id: " ", followers: null } } }, "u1/").error);
assert.ok(validateAnswers(AUDITION_TEMPLATE, { ...ok, category: "기타" }, "u1/").error);
// 선택 항목은 비워도 됨
assert.equal(validateAnswers(AUDITION_TEMPLATE, { ...ok, schedule_memo: "" }, "u1/").error, undefined);

// 어드민 항목 구성 검증
assert.equal(sanitizeFields(AUDITION_TEMPLATE).error, undefined);
assert.ok(sanitizeFields([{ key: "a", label: "A", type: "select", required: true, options: [" ", ""] }]).error);
assert.ok(sanitizeFields([{ key: "a", label: "A", type: "text" }, { key: "a", label: "B", type: "text" }]).error);
assert.ok(sanitizeFields([{ key: "A-1", label: "A", type: "text" }]).error);

assert.equal(isBelowAuditionQualification({ career_months: 5, broadcast_count: 20 }), true);
assert.equal(isBelowAuditionQualification({ career_months: 6, broadcast_count: 10 }), false);
console.log("recruit-form self-check OK");
