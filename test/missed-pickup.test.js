// Scenario 7, "Missed pickup": two trucks do not come, and what that does to the lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LINE_NAMES } from "../src/engine/catalog.js";
import { missEffect, whyStopped, withoutMiss } from "../src/engine/queue.js";
import { runFactory } from "../src/engine/simulate.js";
import { SERVICE_GOALS } from "../src/ui/metrics.js";
import { DAY, HOUR, checkRun, past } from "./checks.js";
import { siteOpening } from "./helpers.js";

const MISS = 9 * DAY + 15 * HOUR; // the first truck that does not come
const DECIDE = MISS + 300;
const truck = { t: DECIDE, type: "truck", d: 10 };
const storage = [
  { t: DECIDE, type: "storage", m: 0, q: 160 },
  { t: DECIDE, type: "storage", m: 6, q: 80 },
];
const bothCome = ({ site }) => (site.pickup.missed = []);
const play = (decisions = [], change) => {
  const run = runFactory(siteOpening(change), { decisions });
  checkRun(run, () => run.config);
  return run;
};
const asItIs = play();

/** Hours a line stands blocked from the first missed truck to the end of D14. */
const blocked = (run, line) =>
  run.des.periods[line].reduce(
    (hours, { state, a, b }) =>
      hours + (state === "Blocked" ? Math.max(0, Math.min(b, 14 * DAY) - Math.max(a, MISS)) / HOUR : 0),
    0,
  );

test("the missed trucks stop every line, and nothing differs before the first of them", () => {
  const twin = play([], bothCome);
  assert.equal(past(asItIs, MISS), past(twin, MISS));
  LINE_NAMES.forEach((name, line) => {
    const more = blocked(asItIs, line) - blocked(twin, line);
    const least = name === "Filling" || name === "Packing" ? 3 : 0;
    assert.ok(more > least, `${name} is blocked ${more} h more`);
  });
});

test("a second truck and more storage each help, both together help most", () => {
  const runs = [[truck], storage, [truck, ...storage]].map((list) => play(list));
  const [second, more, both] = runs.map(({ kpi }) => kpi.service);
  const goal = SERVICE_GOALS[asItIs.config.scene];
  const { service } = asItIs.kpi;
  assert.ok(service < goal - 5, `the goal of ${goal}% is reached by doing nothing: ${service}%`);
  assert.ok(second > service + 5 && more > service + 5, `${second}% and ${more}% instead of ${service}%`);
  assert.ok(both >= Math.max(second, more) && both >= goal, `${both}% with both`);
  const cost = runs.map(({ kpi }) => kpi.siteCost);
  assert.ok(Math.max(...cost) < asItIs.kpi.siteCost && Math.min(...cost) === cost[2], "total cost " + cost);
});

test("a run stays far from the limit of 285,000 events", () => {
  assert.ok(asItIs.des.iterations < 150000, asItIs.des.iterations + " events");
});

const FILLING = 1;
const PACKING = 2;
const at = (day, hour, minutes = 0) => (day - 1) * DAY + hour * HOUR + minutes * 60;
const places = (run, line, t) => whyStopped(run, line, t).map(({ place }) => place);
const texts = (run, line, t) => whyStopped(run, line, t).map(({ text }) => text);

test("the queue leads from the filler over the racks and the dock to the trucks that did not come", () => {
  const steps = whyStopped(asItIs, FILLING, at(12, 10));
  assert.deepEqual(
    steps.map(({ place, text }) => [place, text.replace(/ since D.*/, "")]),
    [
      ["Filling", "Filling has been blocked"],
      ["Antibiotic vial rack", "The antibiotic vial rack has been full"],
      ["Packing", "Packing has been blocked"],
      ["Antibiotic rack", "The antibiotic rack has been full"],
      ["Dock", "The dock has been full"],
      ["OUT-D11", "The truck of D11 did not come."],
      ["OUT-D10", "The truck of D10 did not come."],
    ],
  );
  for (const [k, { t, text }] of steps.slice(0, 5).entries()) {
    assert.ok(t > MISS && t < at(12, 10) && (!k || k % 2 || t <= steps[k - 1].t), text);
  }
  const purification = places(asItIs, 0, at(12, 10));
  assert.deepEqual(purification.slice(0, 3), ["Purification", "Vitamin tank", "Filling"]);
  assert.deepEqual(purification.slice(-2), ["OUT-D11", "OUT-D10"]);
});

/** The run with other records, for what is rare: the explanation reads nothing else. */
const altered = (des) => ({ ...asItIs, des: { ...asItIs.des, ...des } });

test("only a truck that was missed is blamed", () => {
  const { pickups } = asItIs.des;
  const empty = pickups.map((pickup) => (pickup.d === 9 ? { ...pickup, state: "Gone", load: [] } : pickup));
  const t = at(12, 10);
  assert.deepEqual(places(altered({ pickups: empty }), PACKING, t).slice(2), ["Dock", "OUT-D11"]);
  const over = altered({ pickups: pickups.filter(({ d }) => d < 9) });
  assert.equal(texts(over, PACKING, t).at(-1), "No more truck comes before the end of D28.");
  const early = pickups.map((pickup) => (pickup.d === 11 ? { ...pickup, come: at(12, 9) } : pickup));
  assert.equal(texts(altered({ pickups: early }), PACKING, t).at(-3), "The truck of D12 waits for the door.");
});

test("a place that is kept free is no room: for a pallet on the forklift, or for an earlier batch", () => {
  const t = at(12, 10);
  const limitAt = () => 5000;
  const lifts = [{ from: "RET-D12", to: "Store", m: 0 }];
  const carried = altered({ limitAt, siteAt: () => ({ lifts }) });
  assert.deepEqual(texts(carried, PACKING, t).slice(1), [
    "The last free places are kept for the pallet on the forklift.",
  ]);
  assert.deepEqual(texts(altered({ limitAt }), 0, t).slice(1), [
    "The room in the tank is kept for the batch that began before.",
  ]);
});

test("since when: over the night, and through the moment in which a batch is released", () => {
  assert.equal(texts(asItIs, FILLING, at(25, 6, 2))[0], "Filling has been blocked since D24 07:46.");
  const tank = texts(asItIs, 0, at(3, 6, 2))[1];
  assert.equal(tank, "The antibiotic tank has been full since D02 10:35.");
  const released = asItIs.des.events.some(
    ({ why, m, t }) => why === "Batch released" && m === 2 && t > at(2, 10, 35) && t < at(3, 6),
  );
  assert.ok(released, "a batch is released in between");
});

test("of two lines that pack, the blocked one shows the way", () => {
  const t = at(24, 8);
  assert.notEqual(asItIs.des.at(t).stations[PACKING].state, "Blocked");
  assert.equal(places(asItIs, FILLING, t)[2], "Hand packing");
});

test("a filler under repair is the cause itself, and no truck is blamed", () => {
  assert.deepEqual(texts(asItIs, FILLING, at(11, 8)), ["Filling has been under repair since D11 06:06."]);
  // The bulk waits behind it, with the trucks already missing.
  const steps = texts(asItIs, 0, at(11, 8));
  assert.equal(steps.length, 3);
  assert.match(steps[2], /^Filling has been under repair/);
});

test("with room on the dock the packs were made early, and no truck is blamed", () => {
  const steps = whyStopped(asItIs, PACKING, at(19, 12));
  assert.deepEqual(
    steps.map(({ place }) => place),
    ["Packing", "Vitamin rack", "Dock"],
  );
  assert.equal(steps[2].text, "No more vitamin packs are due for the truck of D19.");
});

test("a slow packing line is named with what both lines can do in a day", () => {
  // Hand packing: 10 packs of 6 an hour for 10 hours. The filler: 180 vials an hour.
  const { a, b } = asItIs.des.periods[FILLING].find((p) => p.state === "Blocked" && p.a > at(4, 8));
  const t = (a + b) / 2;
  const answer = "Hand packing can take 600 vials a day. Filling can make 1,800.";
  assert.equal(texts(asItIs, FILLING, t).at(-1), answer);
  // The same if the job went on on the other line later: its record then names that one first.
  const orders = asItIs.orders.map((order) =>
    order.ops?.[0].line === 3
      ? { ...order, ops: order.ops.map(({ alt, ...op }) => ({ ...alt, alt: op })) }
      : order,
  );
  assert.equal(texts({ ...asItIs, orders }, FILLING, t).at(-1), answer);
});

test("the other ends of the queue: full trucks, the next truck, the forklift, the technician, closing time", () => {
  /** How the explanations of a run end, looked at every ten minutes while a line is blocked. */
  const ends = (change) => {
    const run = play([], change);
    const list = [];
    run.des.periods.forEach((periods, line) => {
      for (const { a, b, state } of periods) {
        for (let t = a + 1; t < b && state === "Blocked"; t += 600) {
          list.push(texts(run, line, t).at(-1));
        }
      }
    });
    return list.join("\n");
  };
  const small = ends(({ site }) => (site.pickup.room = 1));
  assert.match(small, /^The truck of D\d\d was full\.$/m);
  assert.match(small, /^The truck of D\d\d is full and leaves at 16:30\.$/m);
  assert.match(small, /^There is room again\. The belt is moving on\.$/m);
  const slow = ends(({ site }) => Object.assign(site, { lanes: 2, minutes: 30 }));
  assert.match(slow, /^The next truck comes on D\d\d at 15:00\.$/m);
  const busy = ends(({ site }) => (site.minutes = 15));
  assert.match(busy, /^The forklift is busy until D\d\d \d\d:\d\d\.$/m);
  const late = ends((config) => {
    config.shifts.forEach((shift) => (shift.hours = 18));
    config.site.hours = [8, 17];
  });
  assert.match(late, /^The dock is closed until D\d\d 08:00\.$/m);
  const broken = ends(({ site }) => (site.repair.teams = 0));
  assert.match(broken, /^(Filling|Packing) has been waiting for a technician since D/m);
});

test("the same game with the truck shows what its absence did", () => {
  const game = { opening: siteOpening(), decisions: [] };
  const { run, refused } = withoutMiss(game, 9);
  assert.equal(refused, undefined);
  assert.deepEqual(run.config.site.pickup.missed, [10]);
  assert.deepEqual(game.opening.site.pickup.missed, [9, 10], "the game itself stays as it is");
  assert.equal(past(run, MISS), past(asItIs, MISS));
  const { blocked: more, late, text } = missEffect(asItIs, run, 9);
  LINE_NAMES.forEach((name, line) => assert.ok(more[line] > 0, name));
  assert.equal(late, asItIs.kpi.late - run.kpi.late);
  assert.match(
    text,
    /^Because of this missed pickup: \w.* blocked [\d.]+ h more, .*, \d+ packs more late\.$/,
  );
  assert.equal(
    missEffect(asItIs, asItIs, 9).text,
    "This missed pickup changed nothing for the lines and the customers.",
  );
});

test("replans keep the truck too, and a decision that no longer fits is named", () => {
  const config = siteOpening(({ site }) => (site.forklifts = 2));
  const opening = siteOpening();
  const replan = { t: at(9, 8), type: "replan", config };
  const { run } = withoutMiss({ opening, decisions: [replan, truck] }, 10);
  assert.deepEqual([run.config.site.pickup.missed, run.config.site.forklifts], [[9], 2]);
  assert.deepEqual(config.site.pickup.missed, [9, 10]);
  // The player ends a job early that is long finished in the game with the truck.
  const t = at(15, 10);
  const twin = withoutMiss({ opening, decisions: [] }, 9).run;
  const done = new Set(twin.orders.filter(({ finishAt }) => finishAt < t).map((order) => order.no));
  const late = asItIs.orders.find(
    ({ ops, startAt, finishAt, no }) => ops && startAt < t && !(finishAt <= t) && done.has(no),
  );
  const close = { t, type: "close", order: late.no };
  assert.ok(runFactory(opening, { decisions: [close] }), "it fits the game as it is");
  const { run: none, refused } = withoutMiss({ opening, decisions: [close] }, 9);
  assert.equal(none, null);
  assert.equal(refused, `Order ${late.no} has made nothing yet, or is already finished.`);
});

test("a line under repair is named, also while another line works on the same material", () => {
  const run = play([truck]);
  assert.equal(run.des.at(at(24, 9, 20)).stations[PACKING].state, "Repair");
  assert.deepEqual(texts(run, FILLING, at(24, 9, 20)).slice(-2), [
    "Hand packing can take 600 vials a day. Filling can make 1,800.",
    "Packing has been under repair since D24 08:05.",
  ]);
});

test("the cause of a stop stays the same when the next truck begins to empty the dock", () => {
  const [before, after] = [at(12, 14), at(12, 15, 7)].map((t) => places(asItIs, FILLING, t));
  assert.deepEqual(before.slice(-2), ["OUT-D11", "OUT-D10"]);
  assert.deepEqual(after.slice(-3), ["OUT-D12", "OUT-D11", "OUT-D10"]);
  assert.match(texts(asItIs, FILLING, at(12, 15, 7)).join(" "), /The truck of D12 is being loaded\./);
});

test("a missed truck for which nothing stood on the dock is not blamed", () => {
  const run = play([], ({ site }) => (site.pickup.missed = [18, 21]));
  assert.equal(run.des.siteAt(at(19, 15)).dock.length, 0);
  assert.deepEqual(places(run, PACKING, at(23, 14, 28)).slice(-2), ["Dock", "OUT-D22"]);
});

test("a full rack beside a free dock: what is due, for which truck, and what it holds up", () => {
  assert.equal(
    texts(asItIs, PACKING, at(25, 10)).at(-1),
    "No more vitamin packs are due for the truck of D25. Antibiotic orders are due, but the full rack holds up the lines.",
  );
  const long = play([], ({ shifts }) => shifts.forEach((shift) => (shift.hours = 14)));
  assert.equal(texts(long, PACKING, at(26, 17)).at(-1), "No more truck comes before the end of D28.");
});

test("orders that came later do not change why a line stood still before", () => {
  const t = at(19, 12);
  const config = siteOpening(({ orders }) => orders.push({ type: 0, m: 6, d: 18, q: 90, locked: true }));
  const later = runFactory(siteOpening(), { decisions: [{ t: at(19, 13), type: "replan", config }] });
  assert.ok(later.sales.length > asItIs.sales.length);
  assert.deepEqual(whyStopped(later, PACKING, t), whyStopped(asItIs, PACKING, t));
});

test("two missed trucks are measured together, and a longer wait of the same late packs counts", () => {
  const { run } = withoutMiss({ opening: siteOpening(), decisions: [] }, 9, 10);
  assert.equal(past(run, 28 * DAY), past(play([], bothCome), 28 * DAY));
  const both = missEffect(asItIs, run, 9, 10);
  assert.equal(both.late, asItIs.kpi.late - run.kpi.late);
  assert.match(both.text, /^Because of these missed pickups: .*619 packs more late\.$/);
  const opening = siteOpening(({ site }) => (site.pickup.missed = [24]));
  const alone = missEffect(runFactory(opening), withoutMiss({ opening, decisions: [] }, 24).run, 24);
  assert.match(alone.text, /the same packs late, but 3 more days of waiting/);
});

test("a rework of 0 hours is over at once, so looking at the factory changes nothing", () => {
  const opening = siteOpening(({ quality }) => Object.assign(quality, { reworkHours: 0, failEvery: 2 }));
  const run = runFactory(opening);
  const reworked = run.batches.flatMap(({ log }) =>
    log.flatMap(({ state, t }, k) => (state === "Rework" ? [log[k + 1].t - t] : [])),
  );
  assert.ok(reworked.length > 3 && reworked.every((wait) => wait === 0), String(reworked));
});

test("a line that waits for a failed batch says that the player must decide", () => {
  const run = play([], ({ quality }) => Object.assign(quality, { onFail: "Ask", failEvery: 2 }));
  const all = [1, 2].flatMap((line) =>
    run.des.periods[line]
      .filter(({ state }) => state === "Starved")
      .map(({ a, b }) => texts(run, line, (a + b) / 2).at(-1)),
  );
  assert.ok(all.some((text) => /failed its test or is on hold, and waits for your decision\.$/.test(text)));
});
