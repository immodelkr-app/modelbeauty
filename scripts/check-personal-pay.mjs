// node --experimental-strip-types scripts/check-personal-pay.mjs
import assert from "node:assert";
import { maxPoints, pointError } from "../src/lib/personal-pay.ts";

assert.equal(maxPoints(50000, 30, 100000), 15000);
assert.equal(maxPoints(50000, 100, 2000), 2000);
assert.equal(maxPoints(50000, 0, 100000), 0);
assert.equal(pointError(0, 50000, 0, 0), null);
assert.equal(pointError(15000, 50000, 30, 100000), null);
assert.equal(pointError(50000, 50000, 100, 50000), null);
for (const bad of [-1000, 999, 1500.5, NaN, 15001]) assert.ok(pointError(bad, 50000, 30, 100000), String(bad));
assert.ok(pointError(1000, 50000, 0, 100000), "한도 0인 링크");
assert.ok(pointError(3000, 50000, 100, 2000), "잔액 초과");
assert.ok(pointError(49950, 50000, 100, 50000), "카드 100원 미만");
console.log("ok");
