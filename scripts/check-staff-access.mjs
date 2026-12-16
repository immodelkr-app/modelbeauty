// 부계정·피클 권한 점검. 임시 부계정을 만들어 확인한 뒤 삭제한다.
// 실행: node --env-file=.env.local scripts/check-staff-access.mjs http://localhost:3000  (PICKLE_API_KEY 필요)
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const base = process.argv[2] ?? "http://localhost:3000";
const supa = process.env.NEXT_PUBLIC_SUPABASE_URL;
const NONE = "00000000-0000-0000-0000-000000000000";
const pickle = { authorization: `Bearer ${process.env.PICKLE_API_KEY}` };
const call = (path, headers = {}, method = "GET", body) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });

assert.equal((await call("/api/admin/stats")).status, 403, "비로그인 차단");
assert.equal((await call("/api/admin/stats", { authorization: "Bearer wrong" })).status, 403, "잘못된 키 차단");
for (const p of ["stats", "users", "crews", "settings", "settlements?yearMonth=2026-12", "staff"])
  assert.equal((await call(`/api/admin/${p}`, pickle)).status, 200, `피클 ${p}`);

const loginId = `check_${randomBytes(4).toString("hex")}`;
const password = randomBytes(12).toString("hex");
assert.equal((await call("/api/admin/staff", pickle, "POST", { loginId, password })).status, 201, "부계정 생성");
const { id } = (await (await call("/api/admin/staff", pickle)).json()).data.find((s) => s.loginId === loginId);
let staff;
try {
  const r = await fetch(`${supa}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${loginId}@staff.modelbeauty.kr`, password }),
  });
  assert.equal(r.status, 200, "부계정 로그인");
  const session = Buffer.from(JSON.stringify(await r.json())).toString("base64url");
  staff = { cookie: `sb-${new URL(supa).hostname.split(".")[0]}-auth-token=base64-${session}` };

  for (const p of ["stats", "stats/sales-analytics", "users/stats", "products", "orders", "personal-payments", "crews", "vendors", "coupons/templates"])
    assert.equal((await call(`/api/admin/${p}`, staff)).status, 200, `부계정 허용 ${p}`);
  assert.equal((await (await call("/api/admin/stats", staff)).json()).isStaff, true);
  for (const [p, key] of [["crews", "resident_registration_number"], ["crews", "ivs_stream_key"], ["vendors", "account_number"]])
    assert.ok((await (await call(`/api/admin/${p}`, staff)).json()).data.every((x) => !(key in x)), `${p}.${key} 비노출`);
  // 등록 API: 빈 값 → 권한은 통과하고 입력 검증에서 400
  assert.equal((await call("/api/admin/personal-payments", staff, "POST", {})).status, 400, "부계정 개인결제 등록");

  for (const p of ["users", "settings", "settlements", "staff", "membership", "vendor-settlements"])
    assert.equal((await call(`/api/admin/${p}`, staff)).status, 403, `부계정 차단 ${p}`);
  for (const [p, m] of [[`/api/admin/products/${NONE}`, "DELETE"], ["/api/live", "DELETE"], [`/api/live/${NONE}/notify`, "POST"], ["/api/admin/staff", "POST"], [`/api/admin/users/${NONE}/role`, "PATCH"]])
    assert.equal((await call(p, staff, m, {})).status, 403, `부계정 차단 ${m} ${p}`);
} finally {
  assert.equal((await call(`/api/admin/staff/${id}`, pickle, "DELETE")).status, 200, "부계정 삭제");
}
assert.equal((await call("/api/admin/stats", staff)).status, 403, "삭제된 부계정 즉시 차단");
console.log("OK");
