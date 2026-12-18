// 실행: node --experimental-strip-types scripts/check-session-phone.mjs
import assert from "node:assert/strict";
import { sessionPhone } from "../src/lib/session-phone.ts";

assert.equal(sessionPhone({ phone: "821000000001" }), "01000000001");
assert.equal(sessionPhone({ phone: "", email: "01000000001@modelbeauty.kr" }), "01000000001");
assert.equal(sessionPhone({ phone: "821000000001", email: "01099999999@modelbeauty.kr" }), "01000000001");
for (const email of ["admin@immodel.kr", "01000000001@evil.com", "01000000001@staff.modelbeauty.kr", "x01000000001@modelbeauty.kr", null])
  assert.equal(sessionPhone({ phone: "", email }), null, String(email));
assert.equal(sessionPhone({ user_metadata: { phone: "01012345678" } }), null); // 조작 가능한 값은 무시
console.log("ok");
