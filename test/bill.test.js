// What a run with a dock costs, as the screens and the exported tables tell it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runFactory } from "../src/engine/simulate.js";
import {
  billOf,
  billText,
  cents,
  extras,
  furthestAbove,
  isWhole,
  listed,
  moneyChange,
  orderBill,
} from "../src/ui/bill.js";
import { costTable, moveTable, orderTable } from "../src/ui/tables.js";
import { DAY, HOUR } from "./checks.js";
import { siteOpening } from "./helpers.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";

const MISS = 9 * DAY + 15 * HOUR + 300; // D10 15:05
const run = runFactory(siteOpening(), { decisions: [] });
const withTruck = runFactory(siteOpening(), { decisions: [{ t: MISS, type: "truck", d: 10 }] });
const order = (no) => run.orders.find((entry) => entry.no === no).id;
const total = (list, measure) => list.reduce((sum, item) => sum + measure(item), 0);

test("the bill is told in two sentences, against the baseline if there is one", () => {
  assert.equal(
    billText(run, null),
    "The 28 days cost €68,882. €8,287 of it is for packs that came late or not at all.",
  );
  assert.match(billText(withTruck, run), /^The 28 days cost €64,732, €4,150 less than the baseline\. /);
  assert.match(billText(run, withTruck), /, €4,150 more than the baseline\. /);
  assert.match(billText(run, run), /, as much as the baseline\. /);
});

test("amounts read the same everywhere", () => {
  assert.deepEqual([145.2, -20.4, 0.4, -0.4].map(moneyChange), ["+€145", "-€20", "€0", "€0"]);
  assert.equal(cents(0.617), "€0.62");
  assert.deepEqual([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(listed), ["", "a", "a and b", "a, b and c"]);
});

test("only orders that made all they should are held against their standard", () => {
  const list = furthestAbove(run);
  assert.equal(list[0].no, "SF210-D12-1");
  assert.ok(list.every((one, k) => isWhole(one) && (!k || gap(one) <= gap(list[k - 1]))));
  const half = orderBill(run, order("FG100-D19-1"));
  assert.ok(!isWhole(half) && !list.includes(half));
  assert.equal(orderBill(run, 1e6), undefined);
  const dear = billOf(withTruck).orders.find(({ no }) => no === "FG110-D19-1"); // 97 of 110 packs by D28
  assert.ok(!isWhole(dear) && gap(dear) > 1, "above its standard already");
  assert.ok(!furthestAbove(withTruck).includes(dear));
});
const gap = ({ total: sum, standard }) => sum - standard;

test("the reasons of a high cost agree with the hours of the lines", () => {
  const { more, free } = extras(run, order("SF210-D12-1"));
  assert.deepEqual(
    [more, free],
    [["1.5 h of cleaning", "30 min more setup", "41 bottles made again"], false],
  );
  assert.match(extras(run, order("FG100-D05-1")).more.join(), /of packing by hand/);
  assert.equal(extras(run, order("SF220-D11-1")).free, true, "its concentrate came from a free transfer");
  for (const { id } of furthestAbove(run)) {
    assert.ok(
      extras(run, id).more.length > 0,
      run.orders[id - 1].no + " is above its standard without a reason",
    );
  }
});

test("the exported tables add up to the bill, and hold every move and wait", () => {
  const costs = costTable(withTruck, run);
  const column = (rows, k) => total(rows.slice(1, -1), (row) => +row[k]);
  for (const k of [1, 2]) {
    assert.ok(Math.abs(column(costs, k) - +costs.at(-1)[k]) < 0.1);
  }
  assert.equal(+costs.at(-1)[2], +billOf(run).total.toFixed(2));
  const without = prepareConfig(createScenario(0));
  assert.equal(costTable(run, { config: without }).at(-1)[2], "", "a baseline without a dock has no bill");

  const orders = orderTable(run);
  assert.equal(orders.length, billOf(run).orders.length + 3);
  assert.ok(Math.abs(column(orders, 8) - +orders.at(-1)[8]) < 1);

  const moves = moveTable(run);
  assert.equal(moves.length, 1 + run.des.moves.length + run.des.waits.length);
  for (const table of [costs, orders, moves]) {
    assert.ok(table.every((row) => row.length === table[0].length));
    assert.ok(table.every((row) => row.every((cell) => !/undefined|NaN|object/.test(String(cell)))));
  }
});
