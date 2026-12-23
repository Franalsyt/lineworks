// Rules of the plant view that need no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { nameOf } from "../src/floor/names.js";

test("everything that can be clicked on the floor has a name", () => {
  const stock = [120, 675, 640, 1200, 2000, 900, 12, 34, 160, 300, 400];
  assert.equal(nameOf(4, stock), "Hand packing");
  assert.equal(nameOf(11, stock), "Bottle buffer · 675 bottles");
  assert.equal(nameOf(13, stock), "Concentrate · 1,200 L");
  assert.equal(nameOf(38, stock), "Lemon tank · 160 L");
  assert.equal(nameOf(20, stock), "Trucks and deliveries");
  assert.equal(nameOf({ order: "RM310-D03-1" }, stock), "Order RM310-D03-1");
  assert.equal(nameOf({ board: 4, card: "due3" }, stock), "Customers");
  assert.equal(nameOf({ j: { m: 1, no: "SF210-D03-1" }, index: 41 }, stock), "Order SF210-D03-1 · bottle 42");
  assert.equal(
    nameOf({ j: { m: 0, no: "FG100-D03-1" }, index: 1199 }, stock),
    "Order FG100-D03-1 · pack 1,200",
  );
  for (const hit of [1, 2, 3, 4, 10, 11, 12, 13, 14, 15, 20, 36, 37, 38, 39, 40]) {
    assert.ok(nameOf(hit, stock), `pick ${hit}`);
  }
});
