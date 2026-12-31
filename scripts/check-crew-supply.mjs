// 실행: node scripts/check-crew-supply.mjs — 크루가 넣은 상품별 공급가 합계
import assert from "node:assert/strict";
import { parseSupplyPrices, supplyItems, crewSupplyTotal } from "../src/lib/live-order-sheet.ts";

const o = (product_name, quantity, paid = true, option_text = null) => ({ product_name, option_text, quantity, paid });
const orders = [o("1번 니트", 2), o("1번니트", 1), o("2번 코트", 1, true, "블랙"), o("3번", 5, false)];
const supply = { prices: [{ name: "1번 니트", price: 10000 }, { name: "2번 코트 블랙", price: 50005 }, { name: "없는 상품", price: 999 }], at: "" };

// 띄어쓰기가 달라도 한 상품, 미입금은 제외
assert.deepEqual(supplyItems(orders, supply), [{ name: "1번 니트", qty: 3, price: 10000 }, { name: "2번 코트 블랙", qty: 1, price: 50005 }]);
assert.equal(crewSupplyTotal(supplyItems(orders, supply), false), 80005);
assert.equal(crewSupplyTotal(supplyItems(orders, supply), true), 88006); // 부가세 별도 10%
// 반품·취소로 주문이 빠지면 합계도 줄고, 새 상품이 들어오면 합계를 내지 않는다
assert.equal(crewSupplyTotal(supplyItems(orders.slice(0, 2), supply), false), 30000);
assert.equal(crewSupplyTotal(supplyItems([...orders, o("4번", 1)], supply), false), null);
assert.equal(crewSupplyTotal([], false), null);
assert.equal(supplyItems(orders, null)[0].price, null);

assert.deepEqual(parseSupplyPrices([{ name: " 1번 ", price: 0, x: 1 }]), [{ name: "1번", price: 0 }]);
for (const bad of [null, [], [{ name: "a", price: null }], [{ name: "a", price: "5" }], [{ name: "a", price: -1 }], [{ name: "a", price: 1.5 }], [{ name: "", price: 1 }], Array(201).fill({ name: "a", price: 1 })]) assert.equal(parseSupplyPrices(bad), null);
console.log("ok");
