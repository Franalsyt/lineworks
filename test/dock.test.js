// What the screens say about the dock, the trucks and the technicians, checked against the records of a run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { movedPromises } from "../src/engine/promises.js";
import { runFactory } from "../src/engine/simulate.js";
import { traceBatch } from "../src/engine/trace.js";
import { openQty } from "../src/engine/util.js";
import {
  bestWay,
  customerTruckAt,
  daysToBook,
  dockAt,
  forecast,
  isStop,
  missedTruckAt,
  nextStop,
  nextTruck,
  packsAway,
  packsByPlace,
  racksAt,
  stockMoves,
  stopNote,
  stoppedLines,
  truckName,
  vehiclesAt,
  wearAt,
} from "../src/ui/dock.js";
import { lateReason, makerOf } from "../src/ui/late.js";
import { DAY, HOUR } from "./checks.js";
import { siteOpening } from "./helpers.js";

const at = (day, hour) => (day - 1) * DAY + hour * HOUR; // at(12, 10): D12 10:00
const MISS = at(10, 15) + 300;
const TRUCK = { t: MISS, type: "truck", d: 10 };
const play = (decisions = [], change) => runFactory(siteOpening(change), { decisions });
const run = play();
const withTruck = play([TRUCK]);
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} is not ${b}`);
const total = (list, measure) => list.reduce((sum, item) => sum + measure(item), 0);

test("every ordered pack is in one place, and moves only towards the customer", () => {
  let last = { arrived: 0, toTake: Infinity };
  for (let t = 0; t <= 28 * DAY; t += 1.5 * HOUR) {
    const now = packsByPlace(run, t);
    const { ordered, toTake, dock, road, arrived } = now;
    near(toTake + dock + road + arrived, ordered, "all places");
    assert.ok(Math.min(toTake, dock, road, arrived) >= 0, JSON.stringify(now));
    assert.ok(arrived >= last.arrived && toTake <= last.toTake, "a pack went back");
    const away = [0, 6].map((m) => packsAway(run, m, t));
    near(
      total(away, (one) => one.dock),
      dock,
      "on the dock, by product",
    );
    near(
      total(away, (one) => one.road),
      road,
      "on the road, by product",
    );
    last = now;
  }
  near(
    last.arrived,
    total(run.sales, ({ arrived }) => arrived ?? 0),
    "arrived in the end",
  );
  assert.deepEqual(packsByPlace(run, at(12, 10)), {
    ordered: 3587,
    toTake: 2103,
    dock: 290,
    road: 0,
    arrived: 1194,
  });
});

test("packs leave the rack once, on the way to the dock", () => {
  for (const m of [0, 6]) {
    const all = run.des.series[m];
    const shown = stockMoves(all);
    assert.ok(shown.length < all.length && shown.every(({ why }) => why !== "Shipped"));
    near(
      total(shown, ({ q }) => q),
      total(all, ({ q }) => q),
      "the same change of stock",
    );
  }
});

test("the dock shows its pallets with their order, and since when others wait", () => {
  const { pallets, lanes, waitSince } = dockAt(run, at(12, 10));
  assert.equal(pallets.length, lanes);
  assert.deepEqual([...new Set(pallets.flatMap(({ sales }) => sales))], ["SO-25", "SO-6"]);
  assert.equal(pallets[0].due, 10);
  assert.ok(waitSince > at(11, 10) && waitSince < at(11, 12));
  assert.equal(dockAt(run, at(9, 10)).waitSince, null);
});

test("a missed truck is never shown as one that comes", () => {
  assert.equal(truckName(missedTruckAt(run, MISS)), "Truck of D10");
  assert.equal(missedTruckAt(run, at(12, 15.1)), null);
  assert.equal(customerTruckAt(run, MISS) ?? null, null);
  assert.equal(nextTruck(run, MISS).no, "OUT-D12");
  const here = customerTruckAt(run, at(12, 15.5));
  assert.equal(here.no, "OUT-D12");
  assert.ok(here.loaded > 0 && here.loaded < here.room);
});

test("a second truck can be booked from tomorrow on, once per working day", () => {
  assert.deepEqual(daysToBook(run, MISS).slice(0, 3), [10, 11, 14]);
  assert.deepEqual(daysToBook(withTruck, MISS).slice(0, 2), [11, 14]);
  assert.deepEqual(daysToBook(run, at(28, 1)), []);
});

test("a delivery shows what is still on it", () => {
  const waiting = vehiclesAt(run, at(17, 7)).find(({ no }) => no === "IN-D17");
  assert.equal(waiting.wait.why, "No free place in the store");
  assert.deepEqual(waiting.rest, [{ m: 4, q: 1200 }]);
  const truck = run.des.trucks.find(({ no }) => no === "IN-D17");
  const all = total(truck.items, ({ q }) => q);
  const unloaded = run.des.moves.filter(({ from, b }) => from === "IN-D17" && b <= at(17, 7));
  assert.equal(all - total(unloaded, ({ q }) => q), 1200);
  assert.ok(!vehiclesAt(run, truck.out + 1).some(({ no }) => no === "IN-D17"));
});

test("running hours reach the limit when the repair begins, and start again after it", () => {
  const repairs = run.repairs.filter(({ kind }) => kind === "Repair");
  assert.ok(repairs.length >= 4);
  for (const { line, a, b } of repairs) {
    const wear = (t) => wearAt(run, t).find((one) => one.line === line);
    const over = wear(a).hours - wear(a).after; // it finishes the piece it has begun
    assert.ok(over > -1e-6 && over < 0.05, `${over} h over the limit`);
    assert.equal(wear(a).now.a, a);
    if (b != null) {
      near(wear(b).hours, 0, "hours after the repair");
    }
  }
  const evening = at(10, 19); // the technician is back in the morning
  const service = { t: evening, type: "service", line: 2 };
  const served = play([service]);
  const packing = (t) => wearAt(served, t, [service]).find(({ line }) => line === 2);
  assert.deepEqual([packing(evening).planned, packing(evening).now], [true, null]);
  assert.deepEqual([packing(at(11, 6.5)).planned, packing(at(11, 6.5)).now?.kind], [false, "Service"]);
});

test("rented places count in the rack from the decision on", () => {
  const rented = play([{ t: MISS, type: "storage", m: 0, q: 160 }]);
  const antibiotic = (t) => racksAt(rented, t).find(({ m }) => m === 0);
  assert.deepEqual([antibiotic(MISS - 1).places, antibiotic(MISS - 1).rented], [160, 0]);
  assert.deepEqual([antibiotic(MISS + 1).places, antibiotic(MISS + 1).rented], [320, 160]);
});

test("the reason for no power agrees with the limit", () => {
  let seen = 0;
  run.des.periods.forEach((list, line) => {
    for (const { state, a, b } of list) {
      if (state === "No power" && b - a > 60) {
        const text = stopNote(run, line, (a + b) / 2);
        const [needs, used, limit] = text.match(/\d+/g).map(Number);
        assert.ok(used <= limit && used + needs > limit, text);
        seen++;
      }
    }
  });
  assert.ok(seen > 10);
  assert.match(stopNote(run, 1, at(11, 8)), /^Under repair\. The line is free again at D11 · 10:06\.$/);
  const alone = play([], ({ site }) => (site.repair.teams = 0));
  const stop = alone.repairs[0];
  assert.match(
    stopNote(alone, stop.line, stop.a + 60),
    /There is no technician\. Nobody comes before the end/,
  );
});

test("the next stop is one that lasts, and its line stands still then", () => {
  let skipped = 0;
  for (let time = at(8, 0); time < at(13, 0); time += HOUR) {
    const { line, t } = nextStop(run, time);
    assert.ok(t > time && stoppedLines(run, t + 60).includes(line));
    const earlier = run.des.periods.flat().filter((one) => one.a > time && one.a < t && isStop(one));
    assert.ok(earlier.every(({ a, b }) => b - a < 600));
    assert.ok(run.des.periods[line].some(({ a, b }) => a === t && b - a >= 600));
    skipped += earlier.length;
  }
  assert.ok(skipped > 0, "a short stop is passed over");
});

test("a forecast counts orders and money, and says when nothing changes", () => {
  const good = (one) => one.sales.filter(({ late }) => !late).length;
  assert.equal(
    forecast(run, withTruck, "With this truck"),
    `With this truck: ${good(withTruck)} of 21 orders on time instead of ${good(run)}, total cost €64,732 instead of €68,882.`,
  );
  assert.match(forecast(run, run, "With this"), /on time as before, total cost €68,882 as before\.$/);
});

test("the best way is named, and the cheapest if it is another one", () => {
  const row = (name, service, siteCost) => ({ name, kpi: { service, siteCost } });
  const now = row("As now", 74.5, 68882);
  const truck = row("Second truck on D15", 85.3, 65715);
  assert.equal(
    bestWay([now, truck, row("Both", 88.5, 65886)]),
    "Most on time: both together, 88.5% instead of 74.5%. Lowest total cost: second truck on D15, €3,167 less.",
  );
  assert.match(
    bestWay([now, truck]),
    /85\.3% instead of 74\.5%\. It also has the lowest total cost, €3,167 less\.$/,
  );
  assert.match(
    bestWay([now, row("Both", 80, 69882)]),
    /80% instead of 74\.5%\. It costs €1,000 more in total\.$/,
  );
  assert.equal(bestWay([now, row("Both", 74.5, 69000)]), "None of these helps from here on.");
  assert.match(
    bestWay([now, row("Both", 70, 60000)]),
    /^None of these brings more on time\. Lowest total cost: both/,
  );
});

test("a late order names the truck that left it behind", () => {
  const reason = (id) => {
    const sale = run.sales.find((one) => one.id === id);
    return lateReason(sale, makerOf(sale, run), run);
  };
  assert.equal(reason("SO-25"), "Truck of D11 did not come");
  assert.equal(reason("SO-6"), "Truck of D12 was full");
});

test("a promise counts what has arrived, not what has left", () => {
  const moved = movedPromises(run, withTruck, MISS);
  assert.ok(moved.length > 3);
  for (const { id, was, is } of moved) {
    const [a, b] = [run, withTruck].map(({ sales }) => sales.find((sale) => sale.id === id));
    assert.deepEqual([was.left, is.left], [openQty(a, true), openQty(b, true)], id);
  }
  assert.ok(moved.some(({ why }) => why === "Its packs arrive sooner"));
  const sale = { q: 100, left: 0, arrived: 60 };
  assert.deepEqual([openQty(sale, true), openQty(sale, undefined)], [40, 0]);
});

test("a batch on a truck is on the road until the truck arrives", () => {
  const { t, arrive } = run.des.trucks.find(({ no }) => no === "OUT-D12"); // 90 vitamin packs, 200 antibiotic ones
  const vitamin = run.orders.filter(({ m }) => m === 8);
  const road = (time) =>
    total(vitamin, ({ id }) => total(traceBatch(run, id, time).sales, (sale) => sale.road));
  assert.deepEqual([road(t - 60), road(t + 60), road(arrive - 60), road(arrive)], [0, 90, 90, 0]);
});
