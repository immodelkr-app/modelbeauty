// 실행: node --experimental-strip-types scripts/check-coupon.mjs
import assert from "node:assert/strict";
import { couponDiscountOf, couponInputError } from "../src/lib/coupon.ts";

assert.equal(couponDiscountOf(null, 50000), 0);
assert.equal(couponDiscountOf({ discountType: "fixed", discountValue: 5000 }, 50000), 5000);
assert.equal(couponDiscountOf({ discountType: "percent", discountValue: 15 }, 33333), 4999);
assert.equal(couponDiscountOf({ discountType: "percent", discountValue: 50, maxDiscountAmount: 3000 }, 50000), 3000);
const welcome = { discountType: "fixed", discountValue: 3000, minOrderAmount: 30000 };
assert.deepEqual([29999, 30000].map((s) => couponDiscountOf(welcome, s)), [0, 3000]);

const ok = { code: "WELCOME5000", name: "가입 축하", discountType: "fixed", discountValue: 5000, validityDays: 30 };
assert.equal(couponInputError(ok), null);
for (const bad of [{ code: "한글" }, { name: " " }, { discountType: "x" }, { discountValue: 0 }, { discountValue: 1.5 }, { discountType: "percent", discountValue: 101 }, { validityDays: 0 }, { validityDays: NaN }])
  assert.ok(couponInputError({ ...ok, ...bad }), JSON.stringify(bad));
console.log("ok");
