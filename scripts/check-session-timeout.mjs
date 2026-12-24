// 로그인 유지시간 규칙 점검: node scripts/check-session-timeout.mjs
import assert from "node:assert";
import { isSessionExpired, isIdleExpired, markActivity, markLoginAt } from "../src/lib/session-timeout.ts";

const jar = new Map();
globalThis.document = {
  get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join("; "); },
  set cookie(c) { const [k, v] = c.split(";")[0].split("="); jar.set(k, v); },
};
const ago = (h) => Date.now() - h * 60 * 60 * 1000;

assert(!isSessionExpired("admin")); // 기록 없음
markLoginAt(ago(29 * 24)); markActivity(ago(48));
assert(!isSessionExpired()); // 회원 29일
for (const r of ["staff", "admin", "super_admin", "vendor"]) assert(isSessionExpired(r));
markLoginAt(ago(31 * 24));
assert(isSessionExpired()); // 회원 31일
markLoginAt(ago(2)); markActivity(ago(1));
assert(!isSessionExpired("admin")); // 2시간째 사용 중
markActivity(ago(1.6));
assert(isSessionExpired("admin")); // 무조작 1시간 30분 초과
markLoginAt(ago(3.1)); markActivity();
assert(isSessionExpired("admin")); // 사용 중이어도 3시간 초과
markLoginAt(); markActivity(ago(48));
assert(!isIdleExpired()); // 새 로그인 직후 옛 활동 기록 무시
console.log("CHECK OK");
