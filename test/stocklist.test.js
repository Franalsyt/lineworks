// The stock/requirements list: every open need and supply once, and the same balance as the planner sees.
import assert from "node:assert/strict";
import { test } from "node:test";
import { documents } from "../src/engine/documents.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { ELEMENTS, MESSAGES, stockList } from "../src/engine/stocklist.js";
import { byLevel, salesAt, sum } from "../src/engine/util.js";
import { saleAt } from "../src/ui/dock.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const [PACK, VIAL, BULK, BROTH] = [0, 1, 2, 3];

/** The lists of all materials at a time, put together as the screen does. */
function listsAt(run, time) {
  const docs = documents(run, time);
  const sales = run.config.site ? salesAt(run, time) : [];
  const picked = new Map(sales.map((sale) => [sale.id, saleAt(run, sale, time).dock]));
  return run.config.mats.map((_, m) => {
    const stock = sum(stockByLocation(run, m, time), ({ unrestricted }) => unrestricted);
    return stockList(run, m, time, { docs, stock, picked });
  });
}

/** Without stock reserved by hand: the planner sets it aside at once, the list on its day. */
function scenario(k) {
  const config = prepareConfig(createScenario(k));
  config.orders = config.orders.filter(({ type }) => type !== 2);
  return config;
}

/** Compares the list with the planner's balance from a day on. Returns how many days it could compare. */
function compare(run, lists, from) {
  let days = 0;
  lists.forEach(({ rows }, m) => {
    const mat = run.config.mats[m];
    for (let d = from; d < 28 && !byLevel(mat); d++) {
      // The planner counts a purchase on the day of the need, the list on the day it comes.
      const isLate = rows.some(({ q, order }) => q > 0 && order?.arrival > d && order.d <= d);
      if (!isLate) {
        const { left } = rows.findLast((row) => row.d <= d);
        assert.ok(Math.abs(left - (run.projected[m][d] - mat.ss)) < 0.01, `material ${m}, day ${d + 1}`);
        days++;
      }
    }
  });
  return days;
}

test("at the start the list shows the balance of the plan, day by day", () => {
  for (const k of [0, 4]) {
    const run = runFactory(scenario(k));
    assert.ok(compare(run, listsAt(run, 0), 0) > 150, "scenario " + k);
  }
});

test("after a replan the list shows what the planner sees, with work in progress and packs on the dock", () => {
  for (const [k, day] of [
    [0, 8],
    [5, 15],
    [6, 21], // vials that inspection rejected are made again
    [8, 21], // with a dock and customer orders that come in later
  ]) {
    const t = day * DAY + 36000;
    const run = runFactory(scenario(k), { decisions: [{ t, type: "replan" }] });
    assert.ok(compare(run, listsAt(run, t), day) > 40, "scenario " + k);
  }
});

test("each row says what is left after it, receipts of a day before its needs", () => {
  const run = runFactory(prepareConfig(createScenario(7)));
  for (const { rows } of listsAt(run, 5 * DAY + 50000)) {
    assert.equal(rows[0].type, "stock");
    let left = 0;
    rows.forEach((row, k) => {
      left += row.q;
      assert.ok(Math.abs(row.left - left) < 1e-3);
      assert.equal(Math.sign(row.q) || 1, ELEMENTS[row.type].sign);
      const last = rows[k - 1];
      if (last && !["stock", "safety"].includes(last.type)) {
        assert.ok(row.d > last.d || (row.d === last.d && !(row.q > 0 && last.q < 0)));
      }
    });
  }
});

test("a proposal becomes a firm order with a reservation, and leaves when it is finished", () => {
  const run = runFactory(prepareConfig(createScenario(0)));
  const order = run.orders.find(({ m, ops, placed }) => m === VIAL && ops && placed > 5 * DAY);
  const mine = (time) =>
    listsAt(run, time).map(({ rows }) => rows.filter((row) => row.order === order).map(({ type }) => type));
  assert.deepEqual(mine(order.placed - 60).flat(), ["planned", "dependent", "dependent"]);
  assert.deepEqual(mine(order.placed)[VIAL], ["process"]);
  assert.deepEqual(mine(order.placed)[BULK], ["component"]);
  assert.deepEqual(mine(order.finishAt).flat(), []);
});

test("a customer order asks only for what has not left yet", () => {
  const run = runFactory(prepareConfig(createScenario(0)));
  const sale = run.sales.find(({ m, d }) => m === PACK && d > 3);
  const open = (time) =>
    -sum(listsAt(run, time)[PACK].rows, ({ type, ref, q }) => (type === "sale" && ref === sale.id ? q : 0));
  const left = run.des.trucks.filter(({ items }) => items.some((item) => item.sale === sale.id));
  assert.equal(open(0), sale.q);
  assert.ok(left.length > 0);
  const gone = (t) =>
    sum(left, (truck) =>
      truck.t <= t ? sum(truck.items, (item) => (item.sale === sale.id ? item.q : 0)) : 0,
    );
  for (const { t } of left) {
    assert.ok(Math.abs(open(t) - (sale.q - gone(t))) < 1e-6);
  }
});

test("messages: bring forward, postpone, too late, below the safety stock", () => {
  const run = runFactory(prepareConfig(createScenario(0)));
  const found = (from, time, m) =>
    listsAt(from, time)[m].rows.flatMap(({ type, ref, message, to }) =>
      message ? [[type, ref, message, to].filter((part) => part != null).join(" ")] : [],
    );
  // Two purchases come after their need. A proposal is as early as it can be; a firm order could be moved.
  const config = prepareConfig(createScenario(0));
  config.manual = { buy: true, make: false };
  const late = ["request RM310-D03-1 30 2", "request RM310-D04-1 30 3"];
  assert.deepEqual(found(runFactory(config), 0, BROTH).slice(0, 2), late);
  assert.deepEqual(found(run, 3.3 * DAY, BROTH), [
    "safety 96",
    "purchase RM310-D03-1 10 3",
    "purchase RM310-D04-1 10 3",
    "purchase ST-21 15 9",
  ]);
  assert.ok(Object.keys(MESSAGES).every((key) => /^\d\d$/.test(key)));
});

test("what nobody needs should be cancelled, and a need that nothing covers is named", () => {
  const config = prepareConfig(createScenario(0));
  config.manual = { buy: true, make: true };
  const run = runFactory(config);
  const time = 2 * DAY;
  // Nothing was released by hand, so nothing is firm, and the start of the first orders has passed.
  const [packs] = listsAt(run, time);
  assert.ok(packs.rows.some(({ type, message }) => type === "planned" && message === "06"));

  const fixed = prepareConfig(createScenario(0));
  // The first covers what is needed on the last day, so nobody needs the second.
  fixed.orders.push({ type: 8, m: PACK, d: 26, q: 500, locked: true, id: "MO-98" });
  fixed.orders.push({ type: 8, m: PACK, d: 26, q: 100, locked: true, id: "MO-99" });
  const extra = listsAt(runFactory(fixed), 0)[PACK].rows.find(({ ref }) => ref === "MO-99");
  assert.equal(extra.message, "20");

  // A rejected proposal leaves its need open until the next replan.
  const last = run.orders.findLast(({ m, d }) => m === PACK && d === 27);
  const decisions = [{ t: 3600, type: "reject", orders: [last.no] }];
  const [{ rows, lasts }] = listsAt(runFactory(config, { decisions }), 7200);
  assert.deepEqual([rows.at(-1).type, rows.at(-1).d, rows.at(-1).message], ["sale", 27, "56"]);
  assert.equal(lasts.all, 27);
});

test("bulk in its test is an inspection lot that counts from the end of the test", () => {
  const run = runFactory(prepareConfig(createScenario(6)));
  const batch = run.batches.find(({ m, log }) => m === BULK && log.some(({ state }) => state === "Released"));
  const at = (name) => batch.log.find(({ state }) => state === name).t;
  const time = (at("Testing") + at("Released")) / 2;
  const lots = (t) =>
    listsAt(run, t)[BULK].rows.filter(({ type, ref }) => type === "lot" && ref === batch.no);
  const [lot] = lots(time);
  assert.equal(lot.q, batch.made);
  assert.equal(lot.d, Math.floor(at("Released") / DAY));
  assert.equal(lot.doc.type, "il");
  assert.deepEqual(lots(at("Released")), []);
});

test("how long a material lasts: with its stock, with firm orders, with the whole plan", () => {
  const run = runFactory(prepareConfig(createScenario(0)));
  const lasts = listsAt(run, 3.3 * DAY).map(({ lasts: { stock, firm, all } }) => [stock, firm, all]);
  assert.deepEqual(lasts[VIAL], [3, 7, null]);
  assert.deepEqual(lasts[BROTH], [3, 3, 3]);
  for (const [stock, firm, all] of lasts) {
    assert.ok((stock ?? 28) <= (firm ?? 28) && (firm ?? 28) <= (all ?? 28));
  }
});
