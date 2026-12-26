// Batches: each quantity belongs to one, all of it is accounted for, and it can be followed both ways.
import assert from "node:assert/strict";
import { test } from "node:test";
import { batchesAt, whereUsed, workLog } from "../src/engine/batches.js";
import { MATERIALS } from "../src/engine/catalog.js";
import { documents } from "../src/engine/documents.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { traceBatch } from "../src/engine/trace.js";
import { sum } from "../src/engine/util.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const HOUR = 3600;
const [PACK, VIAL, BULK, BROTH, GLASS] = [0, 1, 2, 3, 4];
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);
const play = (k, options) => runFactory(prepareConfig(createScenario(k)), options);
const PLACES = ["free", "test", "dock", "used", "out", "own", "scrapped"];

const runs = new Map(); // plants that several tests look at
const plant = (k) => runs.get(k) ?? runs.set(k, play(k)).get(k);

test("batches add up to the stock overview, and nothing of a batch gets lost", () => {
  for (const k of [0, 6, 7]) {
    const run = plant(k);
    for (const time of [0, 7 * HOUR, 3.3 * DAY, 9.6 * DAY, 20.5 * DAY, 28 * DAY]) {
      const list = batchesAt(run, time);
      run.config.mats.forEach((_, m) => {
        const own = list.filter((batch) => batch.m === m);
        const [store, dock] = stockByLocation(run, m, time);
        const at = `scenario ${k}, material ${m}, day ${time / DAY}`;
        near(
          sum(own, ({ free }) => free),
          store.unrestricted,
          at + ", free",
        );
        near(
          sum(own, ({ test: inTest }) => inTest),
          store.quality,
          at + ", in its test",
        );
        near(
          sum(own, (batch) => batch.dock),
          dock?.unrestricted ?? 0,
          at + ", on the dock",
        );
        for (const batch of own) {
          near(
            sum(PLACES, (place) => batch[place]),
            batch.got,
            at + ", batch " + batch.no,
          );
        }
      });
    }
  }
});

test("a batch keeps its number, whatever comes later", () => {
  const run = plant(0);
  const name = ({ no, m, lot }) => [no, m, lot].join(" ");
  const last = batchesAt(run, 28 * DAY).map(name);
  assert.equal(last[0].split(" ")[0], "0000000001");
  for (const time of [0, 3.3 * DAY, 12 * DAY]) {
    const list = batchesAt(run, time).map(name);
    assert.deepEqual(list, last.slice(0, list.length));
  }
  const time = 6 * DAY + 10 * HOUR;
  const other = play(0, { decisions: [{ t: time, type: "replan" }] });
  assert.deepEqual(batchesAt(other, time - 1).map(name), batchesAt(run, time - 1).map(name));
});

test("opening stock in its test is a batch of its own until its release", () => {
  const run = plant(0);
  const [first] = run.orders;
  assert.equal(first.kind, "Quality release");
  const at = (time) => batchesAt(run, time).find(({ m, lot }) => m === GLASS && lot === first.id);
  assert.deepEqual([at(0).got, at(0).test, at(0).free], [600, 600, 0]);
  const later = at(first.finishAt);
  assert.deepEqual([later.got, later.test], [600, 0]);
  assert.equal(later.free + later.used, 600);
});

test("a bulk batch on hold goes back into its test, and scrap leaves it for good", () => {
  const run = plant(6);
  const one = run.batches.find(
    ({ m, log }) => m === BULK && log.some(({ state }) => state === "Released") && log[0].t > 4 * DAY,
  );
  const freed = one.log.find(({ state }) => state === "Released").t;
  const hold = { t: freed + 60, type: "batch", order: one.no, action: "hold" };
  const scrap = { ...hold, t: freed + 600, action: "scrap" };
  const changed = play(6, { decisions: [hold, scrap] });
  const at = (time) => batchesAt(changed, time).find(({ lot }) => lot === one.id);
  assert.ok(at(freed).free > 0 && at(freed).test === 0);
  assert.ok(at(freed + 300).free === 0 && at(freed + 300).test > 0);
  assert.equal(at(freed + 300).got, one.made, "it is not received twice");
  assert.ok(at(freed + 900).scrapped > 0 && at(freed + 900).test === 0);
});

test("the where-used list leads from a purchase to the customers, and back", () => {
  const run = plant(0);
  const list = batchesAt(run, 28 * DAY);
  const bought = list.find(({ order }) => order?.no === "PO-19");
  const up = whereUsed(bought, "to");
  assert.deepEqual([...new Set(up.map(({ batch }) => batch.m))], [VIAL, PACK]);
  assert.ok(up.some(({ batch }) => batch.sales.size));
  for (const { batch } of up) {
    assert.ok(
      whereUsed(batch, "from").some((one) => one.batch === bought),
      "and back again",
    );
  }
  // What a batch gave to others is what it was used for, and it is told in its own unit.
  for (const batch of list) {
    const given = sum([...batch.to.values()], (q) => q);
    near(given, batch.used, "used of " + batch.no);
  }
  const direct = up.filter(({ batch }) => batch.from.has(bought));
  assert.ok(direct.every(({ m }) => m === GLASS));
  near(
    sum(direct, ({ q }) => q),
    bought.used,
    "taken by its users",
  );
  const pack = list.findLast(({ m, got }) => m === PACK && got > 0);
  const down = new Set(whereUsed(pack, "from").map(({ batch }) => batch.m));
  assert.deepEqual([...down].sort(), [VIAL, BULK, BROTH, GLASS, 5]);
});

test("a recall by batches takes every pack that holds something of it, and more", () => {
  const run = plant(6);
  const list = batchesAt(run, 12 * DAY);
  let more = 0;
  for (const batch of list.filter(({ m, used }) => !MATERIALS[m].finished && used > 0)) {
    const exact = traceBatch(run, batch.lot, 12 * DAY, batch.m);
    const packs = whereUsed(batch, "to").filter((one) => MATERIALS[one.batch.m].finished);
    const byNo = new Map(packs.map((one) => [one.batch.order.no, one.batch]));
    for (const { no, q } of exact.packs) {
      assert.ok(byNo.get(no).got >= q - 1e-6, `${no} holds something of batch ${batch.no}`);
    }
    const [all, held] = [sum(packs, (one) => one.batch.got), sum(exact.packs, ({ q }) => q)];
    assert.ok(held <= all + 1e-6);
    more += all > held ? 1 : 0;
  }
  assert.ok(more > 5, "whole batches are more than the packs that really hold it");
});

test("a batch of vials, packs or opening stock can be followed piece by piece too", () => {
  const run = plant(0);
  const { units, trucks } = run.des;
  /** The slow way: does this piece hold something of the batch? */
  const holds = (m, lot, index, want) => {
    if (m === want.m && lot === want.lot) {
      return true;
    }
    const unit = units[m].find(
      (one) => one.j.id === lot && !one.rejected && one.index <= index && index < one.index + one.q,
    );
    return (unit?.inputs ?? []).some((input) => {
      for (let k = 0; k < input.q; k++) {
        if (holds(input.m, input.lot, input.index + k, want)) {
          return true;
        }
      }
      return false;
    });
  };
  const vial = run.orders.find(({ m, ops, finishAt }) => m === VIAL && ops && finishAt < 6 * DAY).id;
  const pack = run.orders.find(({ m, ops, finishAt }) => m === PACK && ops && finishAt < 6 * DAY).id;
  const early = trucks.filter(({ kind, t }) => kind === "Outbound" && t < 8 * DAY);
  for (const want of [
    { m: VIAL, lot: vial },
    { m: PACK, lot: pack },
    { m: VIAL, lot: 0 },
    { m: PACK, lot: 0 },
  ]) {
    let packs = 0;
    for (const { items } of early) {
      for (const { m, src } of items) {
        for (const { lot, index, q } of src) {
          for (let k = 0; k < q; k++) {
            packs += holds(m, lot, index + k, want) ? 1 : 0;
          }
        }
      }
    }
    const trace = traceBatch(run, want.lot, 8 * DAY - 1, want.m);
    assert.ok(packs > 0);
    assert.equal(
      sum(trace.sales, ({ q }) => q),
      packs,
      `material ${want.m}, lot ${want.lot}`,
    );
    assert.ok(trace.inStock >= 0);
  }
});

test("goods movements and deliveries name their batches", () => {
  for (const k of [0, 7]) {
    const run = plant(k);
    const time = 16.3 * DAY;
    const known = new Set(batchesAt(run, time).map(({ m, lot }) => m + "|" + lot));
    const docs = documents(run, time).filter(({ type }) => type === "md" || type === "dl");
    assert.ok(docs.length > 100);
    for (const { no, m, q, lots } of docs) {
      near(
        sum(lots, (one) => one.q),
        q,
        "document " + no,
      );
      assert.ok(
        lots.every(({ lot }) => known.has(m + "|" + lot)),
        "batches of " + no,
      );
    }
  }
});

test("the batch record tells the hours and the stops of an order", () => {
  const run = plant(7);
  const time = 12 * DAY;
  const docs = documents(run, time);
  let stopped = 0;
  for (const order of run.orders.filter(({ ops, startAt }) => ops && startAt < time)) {
    const log = workLog(run, order, time);
    const booked = docs.filter(({ type, order: id }) => type === "cf" && id === order.id);
    const worked = sum(log, ({ work }) => sum(work, ({ hours }) => hours));
    // Confirmations leave out the seconds in which the packing line moves a pack on.
    const told = sum(booked, ({ setup, machine }) => setup + machine);
    assert.ok(worked >= told - 1e-6 && worked - told < 0.2, `${order.no}: ${worked} h and ${told} h`);
    for (const { a, b, stops } of log) {
      assert.ok(a == null || a <= b);
      stopped += stops.length;
      for (const { state, m, hours } of stops) {
        assert.ok(hours > 0 && state !== "Off shift");
        assert.equal(["Blocked", "Starved"].includes(state), m != null, state);
      }
    }
  }
  assert.ok(stopped > 10);
});
