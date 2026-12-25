// Customer orders on their way, moves of the forklift and what waited, against the records of a run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runFactory } from "../src/engine/simulate.js";
import {
  loadText,
  missedTrucks,
  packsByPlace,
  placeName,
  placesOn,
  saleAt,
  waitText,
} from "../src/ui/dock.js";
import { checkConfig, checkHours } from "../src/ui/savefile.js";
import { DAY, HOUR, dice } from "./checks.js";
import { siteOpening } from "./helpers.js";

const MISS = 9 * DAY + 15 * HOUR + 300; // D10 15:05
const run = runFactory(siteOpening(), {
  decisions: [{ t: MISS, type: "storage", m: 0, q: 160 }],
});
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} is not ${b}`);
const total = (list, measure) => list.reduce((sum, item) => sum + measure(item), 0);

test("each customer order is followed from the rack to the customer", () => {
  const shared = run.des.moves.filter(({ sales }) => sales?.length > 1);
  assert.ok(shared.length > 0, "a pallet with two orders is part of this test");
  const last = new Map();
  for (let t = 0; t <= 28 * DAY; t += 3 * HOUR) {
    const places = packsByPlace(run, t);
    const all = run.sales.map((sale) => ({ sale, now: saleAt(run, sale, t) }));
    for (const place of ["toTake", "dock", "road", "arrived"]) {
      near(
        total(all, ({ now }) => now[place]),
        places[place],
        place,
      );
    }
    for (const { sale, now } of all) {
      near(now.toTake + now.dock + now.road + now.arrived, sale.q, sale.id);
      assert.ok(Math.min(now.toTake, now.dock, now.road, now.arrived) >= 0, sale.id);
      const before = last.get(sale.id);
      assert.ok(
        !before || (now.arrived >= before.arrived && now.toTake <= before.toTake),
        "a pack went back",
      );
      last.set(sale.id, now);
    }
  }
  for (const sale of run.sales) {
    const end = saleAt(run, sale, 28 * DAY - 1);
    near(end.toTake, sale.left, sale.id + " still in the rack");
    near(end.arrived, sale.arrived ?? 0, sale.id + " arrived");
    near(
      total(end.trips, ({ q }) => q),
      sale.q - end.toTake - end.dock,
      sale.id + " on trucks",
    );
  }
});

test("a move names its places and its load", () => {
  assert.deepEqual(
    [placeName("Store", 0), placeName("Store", 3), placeName("Dock", 0), placeName("OUT-D12", 0)],
    ["rack", "store", "dock", "truck OUT-D12"],
  );
  const orderNo = () => "PC330-D05-1";
  assert.equal(loadText({ sales: ["SO-6", "SO-7"] }, orderNo), "for SO-6, SO-7");
  assert.equal(loadText({ order: 4 }, orderNo), "order PC330-D05-1");
  assert.equal(loadText({ pno: 12 }, orderNo), "returned pallet 12");
});

test("every wait says what waited, for how long and why", () => {
  const told = run.des.waits.map((wait) => ({ wait, ...waitText(wait) }));
  const of = (why) => told.filter(({ wait }) => wait.why === why);
  const kinds = {
    "The truck did not come": /^Truck OUT-D1[01] did not come$/,
    "No free door": /waited for the door$/,
    "The truck was full": /^Truck OUT-D\d\d was full$/,
  };
  for (const [why, title] of Object.entries(kinds)) {
    assert.ok(of(why).length > 0, why);
    of(why).forEach((entry) => assert.match(entry.title, title));
  }
  for (const { wait, title, detail } of told) {
    assert.match(detail, /^D\d\d · \d\d:\d\d/);
    assert.doesNotMatch(title + detail, /undefined|NaN|null/);
    assert.equal(/did not come/.test(title), wait.why === "The truck did not come", title);
  }
  assert.deepEqual(
    missedTrucks(run).map(({ no }) => no),
    ["OUT-D10", "OUT-D11"],
  );
  assert.deepEqual(
    waitText({ what: "IN-D05", why: "No room in the store", m: 3, q: 600, a: 4 * DAY + 6 * HOUR }),
    {
      title: "Truck IN-D05 found no free place in the store",
      detail: "D05 · 06:00, not over by the end of D28 · 600 L Antibiotic broth",
    },
  );
});

test("the places of a day hold the rented ones from the day they are rented", () => {
  const own = run.config.limits[0];
  assert.deepEqual(
    [8, 9, 27].map((day) => placesOn(run, 0, day)),
    [own, own + 160, own + 160],
  );
});

test("hours that do not fit into the day are refused in plain words", () => {
  const refuse = (change, words) => {
    const { site } = siteOpening();
    change(site);
    assert.throws(() => checkHours(site), words);
  };
  checkHours(siteOpening().site);
  refuse(({ pickup }) => (pickup.come = 17), /leave before the dock closes at 18:00/);
  refuse(({ pickup }) => (pickup.extra = 5), /before the dock opens at 06:00/);
  refuse(
    ({ pickup }) => (pickup.extra = 14),
    /second truck must leave before the regular one comes at 15:00/,
  );
  refuse((site) => (site.hours = [18, 6]), /closes before it opens/);
  refuse((site) => (site.minutes = 50), /two moves of a forklift/);
  refuse(({ repair }) => (repair.after[1] = 3), /at least 5 hours/);
  refuse(({ repair }) => (repair.service = 9), /longer than a repair/);
  refuse(({ returns }) => (returns.every = 1), /one pallet in two/);
});

test("whatever the settings of the dock accept can be saved", () => {
  let taken = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const { whole, pick } = dice(seed);
    let config;
    try {
      config = siteOpening(({ site }) => {
        const [first, second] = [whole(0, 9), whole(0, 14)];
        for (const k of [first, second]) {
          [
            () => (site.pickup.come = whole(0, 23)),
            () => (site.pickup.extra = whole(0, 23)),
            () => (site.pickup.stay = whole(1, 12) / 2),
            () => (site.pickup.room = whole(1, 24)),
            () => (site.hours[0] = whole(0, 23)),
            () => (site.hours[1] = whole(0, 24)),
            () => (site.minutes = whole(1, 60)),
            () => (site.repair.after[whole(0, 3)] = whole(0, 12)),
            () => (site.repair.hours = whole(1, 20) / 2),
            () => (site.repair.service = whole(1, 20) / 2),
            () => (site.returns.every = whole(0, 4)),
            () => (site.returns.days = whole(1, 14)),
            () => (site.lanes = whole(1, 24)),
            () => (site.delivery.drive = whole(0, 48) / 2),
            () => (site.pickup.missed = pick([], [0], [3, 25])),
          ][k]();
        }
      });
      checkHours(config.site);
    } catch (error) {
      assert.match(error.message, /^[A-Z][^]*\.$/);
      continue;
    }
    taken++;
    assert.doesNotThrow(() => checkConfig(config), JSON.stringify(config.site));
  }
  assert.ok(taken > 100 && taken < 400, taken + " of 400");
});
