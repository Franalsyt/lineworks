// The books: every entry balances, and every account agrees with what happened in the plant.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACCOUNTS,
  ENTRY_KINDS,
  accountBalances,
  centerCosts,
  costComponents,
  costEstimate,
  hoursShare,
  orderCosts,
  priceControl,
  stockValues,
} from "../src/engine/accounting.js";
import { activityPrices, costs } from "../src/engine/costs.js";
import { documents } from "../src/engine/documents.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { sum } from "../src/engine/util.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const END = 28 * DAY;
const plant = (scene, change = () => {}) => {
  const config = prepareConfig(createScenario(scene));
  change(config);
  return runFactory(config);
};
const plants = [0, 6, 9].map((scene) => ({ scene, run: plant(scene) }));
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);
const entriesOf = (docs) => docs.filter(({ type }) => type === "fi");
const balanceOf = (docs, account) =>
  accountBalances(docs).find((one) => one.account === account)?.balance ?? 0;

test("every entry balances, at any time, and so do all accounts together", () => {
  for (const { scene, run } of plants) {
    for (const time of [0, 3 * DAY + 40000, 12 * DAY, END]) {
      const docs = documents(run, time);
      const entries = entriesOf(docs);
      assert.ok(entries.length > 0 && entries.length > time / DAY, `scene ${scene} at ${time}`);
      for (const { no, t, kind, status, lines, amount } of entries) {
        const what = `scene ${scene}, entry ${no} ${status}`;
        near(
          sum(lines, (line) => line.amount),
          0,
          what,
        );
        assert.ok(amount > 0 && t <= time && ENTRY_KINDS[kind], what);
        assert.ok(
          lines.every(({ account }) => ACCOUNTS[account]),
          what,
        );
      }
      near(
        sum(accountBalances(docs), ({ balance }) => balance),
        0,
        `scene ${scene} at ${time}`,
      );
    }
  }
});

test("the stock in the books is the stock in the plant, on every evening", () => {
  const full = plant(0, ({ mats, limits }) => (mats[0].stock = limits[0] + 500)); // more than the store holds
  for (const { scene, run } of [...plants, { scene: "with a full store", run: full }]) {
    for (let day = 0; day < 28; day += 4) {
      const time = (day + 1) * DAY - 1;
      const values = stockValues(documents(run, time));
      assert.equal(values.length, run.config.mats.length);
      for (const { m, q } of values) {
        const inStore = sum(stockByLocation(run, m, time), (row) => row.unrestricted + row.quality);
        const outside = sum(run.snap[day].staged, (entry) => (entry.m === m ? entry.q : 0));
        near(q, inStore + outside, `scene ${scene}, D${day + 1}, material ${m}`);
      }
    }
  }
  assert.ok(sum(full.snap[0].staged, ({ q }) => q) > 0, "some of it waits outside");
});

test("what was bought is owed to the suppliers, and nothing waits for its invoice", () => {
  for (const { scene, run } of plants) {
    const docs = documents(run, END);
    near(balanceOf(docs, 211000), 0, "scene " + scene);
    // The game counts a purchase when it is placed, the books when it has come.
    const isUnderWay = ({ type, status }) => type === "po" && status === "Open";
    const underWay = sum(docs.filter(isUnderWay), ({ q, order }) => q * run.orders[order - 1].price);
    near(run.kpi.cost, underWay - balanceOf(docs, 210000), "scene " + scene);
  }
});

test("a standard price stays, and a moving average is the value by the quantity", () => {
  const dear = plant(9, ({ mats }) => (mats[3].allocation = "B")); // the second supplier asks another price
  const config = dear.planningData()[0].config;
  const [first, second] = config.mats[3].vendors.map(({ price }) => price);
  assert.notEqual(first, second);
  let { stock: held, quality } = config.mats[3];
  held += quality;
  let price = first;
  let receipts = 0;
  const docs = documents(dear, END);
  for (const { status, lines } of entriesOf(docs)) {
    const line = lines.find(({ m, q }) => m === 3 && q != null);
    if (!line || status === "Opening balance") {
      continue;
    }
    const isPurchase = lines.some(({ account }) => account === 211000); // not a transfer from another plant
    if (isPurchase) {
      price = (held * price + line.q * second) / (held + line.q);
      near(line.amount, line.q * second, "a purchase comes in at what it cost");
      receipts++;
    }
    held += line.q;
  }
  assert.ok(receipts > 2 && price > Math.min(first, second) && price < Math.max(first, second));
  // An issue of a day is one document, so a receipt within that day can fall between its parts.
  const average = stockValues(docs).find(({ m }) => m === 3);
  assert.ok(Math.abs(average.value / average.q - price) < 0.02 * price, "the average follows by hand");

  for (const time of [4 * DAY, 11 * DAY + 50000, END]) {
    for (const { m, q, value, price: shown } of stockValues(documents(dear, time))) {
      if (priceControl(m) === "S") {
        near(value, q * costEstimate(config, m).price, "material " + m);
        near(shown, costEstimate(config, m).price, `material ${m}, also with ${q} in stock`);
      }
    }
  }
});

test("the first purchase at another price, by hand", () => {
  const run = plant(0, ({ mats }) => {
    mats[5].allocation = "B";
    Object.assign(mats[5].vendors[1], { price: 0.5, allowed: true, from: 0, to: 27 });
  });
  const { stock, quality, vendors } = run.config.mats[5];
  const first = run.des.events.find(({ m, q }) => m === 5 && q > 0);
  assert.equal(run.orders[first.lot - 1].price, 0.5, "cartons came from the second supplier");
  const used = -sum(run.des.events, ({ m, q, t }) => (m === 5 && t <= first.t && q < 0 ? q : 0));
  const before = stock + quality - used;
  const average = (before * vendors[0].price + first.q * 0.5) / (before + first.q);
  const now = stockValues(documents(run, first.t)).find(({ m }) => m === 5);
  near(now.q, before + first.q, "cartons in the books");
  near(now.value / now.q, average, "their price");
});

test("what differs from the standard price of a bought bottle is a price difference", () => {
  const run = plant(0, ({ mats }) => {
    Object.assign(mats[1], { source: "F", allocation: "B" });
    Object.assign(mats[1].vendors[1], { allowed: true, from: 0, to: 27 });
  });
  const [first, second] = run.config.mats[1].vendors.map(({ price }) => price);
  const docs = documents(run, END);
  const received = sum(docs, ({ type, m, q, movement }) =>
    type === "md" && m === 1 && movement === "101" ? q : 0,
  );
  assert.ok(received > 0 && first !== second);
  near(balanceOf(docs, 540000), received * (second - first), "price differences");
  assert.ok(!docs.some(({ type, m }) => type === "mo" && m === 1), "nothing is filled here");
});

test("an order that is complete carries nothing any more, and the open ones are work in process", () => {
  for (const { scene, run } of plants) {
    const docs = documents(run, END);
    const status = new Map(docs.filter(({ type }) => type === "mo").map((doc) => [doc.order, doc.status]));
    let open = 0;
    let settled = 0;
    for (const { order, materials, activities, credit, settled: moved } of orderCosts(docs)) {
      const rest = materials + activities - credit;
      if (/ DLV| TECO/.test(status.get(order))) {
        near(moved, rest, `scene ${scene}, order ${order}`);
        settled += moved;
      } else {
        assert.equal(moved, 0, `scene ${scene}, order ${order} is not settled`);
        open += rest;
      }
    }
    near(balanceOf(docs, 138000), open, `scene ${scene}, work in process`);
    near(balanceOf(docs, 540000), settled, `scene ${scene}, price differences`);
  }
  const { run } = plants[0];
  near(balanceOf(documents(run, END), 540000), 0, "nobody is paid and every recipe is followed");
});

test("the lines pass on all their costs, and the rest is what the bill says", () => {
  const { run } = plants[2];
  const docs = documents(run, END);
  const { lines, total } = costs(run);
  const amountOf = (key) => lines.find((one) => one.key === key).amount;
  const centers = centerCosts(docs);
  for (const { center, costs: spent, charged } of centers) {
    near(charged, center < "4500" ? spent : 0, "cost center " + center);
  }
  const penalties = amountOf("late") + amountOf("missing");
  const ownUse = docs.filter(({ movement }) => movement === "201"); // cartons taken for the plant itself
  const usedUp = sum(entriesOf(docs), ({ status, lines: parts }) =>
    /cost center|Scrapping/.test(status) ? sum(parts, (line) => (line.center ? line.amount : 0)) : 0,
  );
  assert.ok(ownUse.length > 0 && usedUp > 0);
  near(
    sum(centers, (one) => one.costs),
    total - amountOf("materials") - penalties + usedUp,
    "all centers",
  );
  near(balanceOf(docs, 220000), amountOf("materials") - total, "accrued costs");
  // The game counts a sale when the truck arrives, the books when it leaves: here the last one has arrived.
  assert.ok(run.des.trucks.every(({ kind, arrive }) => kind !== "Outbound" || arrive <= END));
  near(-balanceOf(docs, 400000), run.kpi.revenue, "revenue");
});

test("a cost estimate adds up the recipe and the hours of the routing, level by level", () => {
  const config = prepareConfig(createScenario(9));
  const { price, lot, items } = costEstimate(config, 0);
  const { bom, ops } = config.mats[0].versions[0];
  const { labor, energy } = activityPrices(config, ops[0].line);
  const hours = ops[0].setup + lot / ops[0].rate;
  const parts = sum(bom, ({ m, q }) => q * costEstimate(config, m).price);
  near(price, parts + (hours * (labor + energy)) / lot, "a six-pack");
  near(
    sum(items, ({ amount }) => amount),
    price * lot,
    "its items",
  );
  for (let m = 0; m < config.mats.length; m++) {
    const { materials, labor: paid, energy: power } = costComponents(config, m);
    near(materials + paid + power, costEstimate(config, m).price, "components of material " + m);
    assert.ok(hoursShare(config, m) >= 0 && hoursShare(config, m) < 1);
  }
  // Without a dock only materials have a price: 6 bottles and a carton.
  const free = prepareConfig(createScenario(0));
  assert.deepEqual(costComponents(free, 0).labor, 0);
  near(costEstimate(free, 0).price, 6 * (0.5 * 0.25 * 2.4 + 0.16) + 0.32, "by hand");
});

test("an entry keeps its number, its date and its text as time goes on", () => {
  const { run } = plants[2];
  const late = new Map(entriesOf(documents(run, END)).map((entry) => [entry.no, entry]));
  for (const time of [2 * DAY + 30000, 9 * DAY + 50000, 20 * DAY]) {
    for (const { no, t, status, ref } of entriesOf(documents(run, time))) {
      const same = late.get(no);
      assert.deepEqual([same.t, same.status, same.ref], [t, status, ref], `${no} at ${time}`);
    }
  }
});
