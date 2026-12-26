// Make-to-order (planning strategy 20): each customer order is planned alone and gets only its own packs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { batchesAt } from "../src/engine/batches.js";
import { documents } from "../src/engine/documents.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { stockList } from "../src/engine/stocklist.js";
import { sum } from "../src/engine/util.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const PACKS = [0, 6];
const isPack = (m) => PACKS.includes(m);

function config(k, change = () => {}) {
  const own = prepareConfig(createScenario(k));
  PACKS.filter((m) => own.mats[m]).forEach((m) => (own.mats[m].strategy = "20"));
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
