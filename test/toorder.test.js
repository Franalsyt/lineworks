// Planning by customer order: make-to-order (strategy 20), and planning without final assembly (strategy 50),
// where the forecast also orders the parts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { batchesAt } from "../src/engine/batches.js";
import { documents } from "../src/engine/documents.js";
import { orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { PLANNING, stockList } from "../src/engine/stocklist.js";
import { sum } from "../src/engine/util.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const PACKS = [0, 6];
const isPack = (m) => PACKS.includes(m);

function config(k, change = () => {}, strategy = "20") {
  const own = prepareConfig(createScenario(k));
  PACKS.filter((m) => own.mats[m]).forEach((m) => (own.mats[m].strategy = strategy));
  change(own);
  return own;
}

/** Every pack on a truck came from an order made for that customer order. */
function onlyOwn(run) {
  let shipped = 0;
  for (const { kind, items } of run.des.trucks) {
    for (const { m, sale, src } of kind === "Outbound" ? items : []) {
      for (const { lot, q } of isPack(m) ? src : []) {
        assert.equal(run.orders[lot - 1]?.sale, sale, `a pack of lot ${lot} left for ${sale}`);
        shipped += q;
      }
    }
  }
  return shipped;
}

test("each customer order gets its own planned orders, in exactly its quantity", () => {
  const run = runFactory(config(0));
  const sales = run.sales.filter(({ m }) => isPack(m));
  for (const sale of sales) {
    const own = run.orders.filter((order) => order.sale === sale.id && order.dropped == null);
    assert.ok(own.length, sale.id);
    assert.equal(
      sum(own, ({ q }) => q),
      sale.q,
      sale.id,
    );
  }
  assert.ok(run.orders.every((order) => !isPack(order.m) || !order.ops || order.sale));
  assert.ok(onlyOwn(run) > 2000);
});

test("with a dock, replans and several products, no pack goes to another customer", () => {
  const t = 8 * DAY + 36000;
  for (const k of [4, 7, 9]) {
    const run = runFactory(config(k), { decisions: [{ t, type: "replan" }] });
    assert.ok(onlyOwn(run) > 500, "scenario " + k);
    for (const sale of run.sales.filter(({ m }) => isPack(m))) {
      // Never more is made for an order than it asks for.
      const made = run.orders.filter((order) => order.sale === sale.id && order.finishAt != null);
      assert.ok(sum(made, ({ q }) => q) <= sale.q + 1e-6, `scenario ${k}, ${sale.id}`);
    }
  }
});

test("there is no forecast, safety stock or lot rule, and the stock of day 1 ships to nobody", () => {
  const plain = runFactory(config(0));
  const other = runFactory(
    config(0, (own) => {
      own.orders.filter(({ type, m }) => type === 1 && m === 0).forEach((line) => (line.q *= 3));
      Object.assign(own.mats[0], { ss: 200, lot: "FX", size: 500 });
    }),
  );
  const packOrders = (run) => run.orders.filter(({ m, ops }) => m === 0 && ops).map(({ q, d }) => [d, q]);
  assert.deepEqual(packOrders(other), packOrders(plain));
  assert.ok(plain.snap.at(-1).stock[0] >= plain.config.mats[0].stock);
});

test("the stock/requirements list and the batches keep the stock of each customer order apart", () => {
  const run = runFactory(config(0));
  const time = 10.5 * DAY;
  const docs = documents(run, time);
  const stock = sum(stockByLocation(run, 0, time), ({ unrestricted }) => unrestricted);
  const picked = new Map(); // no dock in this scenario
  const { rows, lasts } = stockList(run, 0, time, { docs, stock, picked });
  const bySale = Map.groupBy(rows, ({ sale }) => sale);
  assert.ok(bySale.size > 3);
  for (const [sale, own] of bySale) {
    let left = 0;
    for (const row of own) {
      left += row.q;
      assert.ok(Math.abs(row.left - left) < 1e-3, `${sale}: a balance of its own`);
      assert.ok(!sale || row.type === "stock" || row.type === "sale" || row.order.sale === sale);
    }
    assert.ok(!sale || own.every(({ type }) => type !== "forecast" && type !== "safety"));
  }
  assert.equal(
    sum(rows, ({ type, q }) => (type === "stock" ? q : 0)),
    stock,
  );
  // SO-5 has its own packs, so what stands alone lasts until SO-6; the 72 packs of day 1 cover neither.
  assert.deepEqual(lasts, { stock: 11, firm: 14, all: null });
  assert.equal(rows[0].q, 72);
  for (const batch of batchesAt(run, time).filter(({ m, order }) => m === 0 && order?.sale)) {
    assert.ok([...batch.sales.keys()].every((sale) => sale === batch.order.sale));
  }
});

test("the strategy is fixed once the plant runs", () => {
  const next = config(0);
  const make = prepareConfig(createScenario(0));
  assert.throws(
    () => runFactory(make, { decisions: [{ t: DAY, type: "replan", config: next }] }),
    /planning strategy of Antibiotic pack is fixed/,
  );
});

test("a game made to order can be saved and comes back the same", () => {
  const opening = config(0);
  const t = 3 * DAY + 3600;
  const game = { opening, decisions: [{ t, type: "replan", config: config(0) }] };
  const saved = JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [] }));
  const back = unpackGames(JSON.parse(saved)).game;
  assert.equal(back.opening.mats[0].strategy, "20");
  const orders = ({ opening, decisions }) =>
    runFactory(opening, { decisions }).orders.map(({ no, q, sale }) => [no, q, sale]);
  assert.deepEqual(orders(back), orders(game));
});

const ahead = (k, change) => config(k, change, "50");
/** Forecast on two late days that no customer order asks for. */
const extra = (own) =>
  own.orders.push({ type: 1, m: 0, d: 20, q: 150, id: "IR-A" }, { type: 1, m: 0, d: 24, q: 90, id: "IR-B" });

test("strategy 50: the forecast left over orders the parts and is never made", () => {
  const plain = runFactory(config(0, extra));
  const run = runFactory(ahead(0, extra));
  const at = DAY;
  const planning = run.orders.filter(
    ({ planning, made, dropped }) => planning && made <= at && !(dropped <= at),
  );
  assert.ok(planning.length >= 2);
  assert.ok(planning.every(({ m, placed, finish }) => isPack(m) && placed == null && finish == null));
  assert.ok(planning.every((order) => orderStatus(order, at) === "Planning segment"));
  // The parts of those packs are planned, which make-to-order does not do.
  const vials = (one) => sum(one.versions[0].lines, ({ m, q }) => (m === 1 ? q : 0));
  assert.ok(vials(run) > vials(plain) + 1000, `${vials(run)} and ${vials(plain)}`);
  assert.ok(onlyOwn(run) > 2000);
  // Once its day has passed, a forecast asks for nothing any more.
  assert.ok(run.orders.every(({ planning, d, dropped }) => !planning || dropped != null || d >= 27));
  assert.throws(
    () => runFactory(ahead(0, extra), { decisions: [{ t: 3600, type: "place", orders: [planning[0].no] }] }),
    /only plans parts/,
  );
});

test("strategy 50 serves customers who order late better than make-to-order", () => {
  const [late, early] = [runFactory(config(8)), runFactory(ahead(8))];
  assert.ok(early.kpi.service > late.kpi.service + 3, `${early.kpi.service}% and ${late.kpi.service}%`);
  assert.ok(onlyOwn(early) > 500);
});

test("strategy 50 keeps the forecast in a part of its own on the list and in the documents", () => {
  const run = runFactory(ahead(0, extra));
  const time = 2 * DAY + 3600;
  const docs = documents(run, time);
  const stock = sum(stockByLocation(run, 0, time), ({ unrestricted }) => unrestricted);
  const { rows } = stockList(run, 0, time, { docs, stock, picked: new Map() });
  const own = rows.filter(({ sale }) => sale === PLANNING);
  assert.deepEqual([...new Set(own.map(({ type }) => type))].sort(), ["forecast", "planned", "stock"]);
  assert.equal(
    sum(own, ({ q }) => q),
    0,
    "the planned orders cover the forecast, no more",
  );
  assert.ok(own.every(({ message }) => !message));
  assert.ok(rows.filter(({ sale }) => sale !== PLANNING).every(({ order }) => !order?.planning));
  const planned = docs.filter(
    ({ type, status }) => type === "pl" && status === "Planning segment: parts only",
  );
  assert.ok(planned.length >= 2);
  assert.ok(docs.every(({ type, order }) => type !== "mo" || !run.orders[order - 1].planning));
});

test("strategy 50 can be saved, and a replan drops what customer orders have taken over", () => {
  const opening = ahead(0, extra);
  const taken = ahead(0, (own) => {
    extra(own);
    own.orders.push({ type: 0, m: 0, d: 20, q: 150, id: "SO-X", locked: true });
  });
  const t = 3 * DAY + 3600;
  const game = { opening, decisions: [{ t, type: "replan", config: taken }] };
  const saved = JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [] }));
  assert.equal(unpackGames(JSON.parse(saved)).game.opening.mats[0].strategy, "50");
  const run = runFactory(opening, { decisions: game.decisions });
  const forDay = (day) => run.orders.filter(({ m, d, made }) => m === 0 && d === day && made >= t);
  assert.ok(forDay(20).some(({ sale }) => sale === "SO-X"));
  assert.ok(forDay(20).every(({ planning }) => !planning));
});
