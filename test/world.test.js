// Stage 6: the world around the plant. Customers order late, suppliers stop for days, lines break down
// and trucks stay away. All of it is drawn before the run; nobody in the plant knows it beforehand.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsUntil } from "../src/engine/prepare.js";
import { runFactory } from "../src/engine/simulate.js";
import { drawWorld, withWorld } from "../src/engine/world.js";
import { checkConfig } from "../src/ui/savefile.js";
import { DAY, HOUR, checkRun, dice, past } from "./checks.js";
import { DIAL, HARSH, siteOpening, worldOpening } from "./helpers.js";

const VIALS = 4;
/** Runs a game and checks every rule of the factory, the site and the world. */
function play(opening, options) {
  const run = runFactory(opening, options);
  checkRun(run, () => run.config);
  return run;
}
/** Everything a player could have seen before `t`: what happened, the orders and the plans. */
function seen(run, t) {
  const before = (time) => (time != null && time < t ? time : null);
  return {
    past: past(run, t),
    orders: run.orders
      .filter(({ made }) => made < t)
      .map(({ no, m, made, placed, dropped }) => [no, m, made, before(placed), before(dropped)]),
    versions: run.versions.filter((version) => version.t < t),
    sales: run.sales.filter(({ known = 0 }) => known < t).map(({ id }) => id),
  };
}
const change = (opening, edit) => {
  const copy = structuredClone(opening);
  edit(copy);
  return copy;
};
const byTime = (a, b) => a.t - b.t;

// ---- The draw ----
const lists = ({ world: { sales, gaps, stops }, missed }) => ({ sales, gaps, stops, missed });

test("a future is always the same", () => {
  assert.deepEqual(drawWorld(DIAL, 7), drawWorld(DIAL, 7));
  assert.notDeepEqual(lists(drawWorld(DIAL, 7)), lists(drawWorld(DIAL, 8)));
  const { world, missed } = drawWorld(DIAL, 1);
  assert.deepEqual([world.seed, world.dial], [1, DIAL]);
  assert.notEqual(world.dial, DIAL, "a dial that is changed later would change the world");
  assert.deepEqual(world.gaps, [
    { m: VIALS, v: 0, d: 7, days: 5 },
    { m: VIALS, v: 0, d: 17, days: 5 },
    { m: VIALS, v: 0, d: 23, days: 4 },
  ]);
  assert.deepEqual(world.stops, [{ line: 2, t: 16 * DAY + 14 * HOUR }]);
  assert.deepEqual(missed, [2]);
  assert.equal(world.sales.length, 20);
  assert.equal(
    world.sales.reduce((sum, { q }) => sum + q, 0),
    3507,
  );
});

test("one dial changes one subject and leaves the others alone", () => {
  const all = lists(drawWorld(DIAL, 1));
  const same = (dial, ...kept) => {
    const other = lists(drawWorld({ ...DIAL, ...dial }, 1));
    for (const key of Object.keys(all)) {
      assert.equal(
        JSON.stringify(other[key]) === JSON.stringify(all[key]),
        kept.includes(key),
        JSON.stringify(dial) + " and " + key,
      );
    }
    return other;
  };
  const more = same({ stops: 4 }, "sales", "gaps", "missed");
  assert.ok(more.stops.some((stop) => JSON.stringify(stop) === JSON.stringify(all.stops[0])));
  assert.ok(same({ missed: 4 }, "sales", "gaps", "stops").missed.includes(all.missed[0]));
  const other = same({ gapOf: [VIALS, 5], gapChance: [60, 90] }, "sales", "stops", "missed");
  const ofA = ({ gaps }) => gaps.filter(({ m, v }) => m === VIALS && v === 0);
  assert.deepEqual(ofA(other), ofA(all));
  const wild = same({ swing: 80 }, "gaps", "stops", "missed");
  assert.deepEqual(
    wild.sales.map(({ t }) => t).sort(),
    all.sales.map(({ t }) => t).sort(),
    "the quantities changed the days on which orders come in",
  );
  // Fewer gaps are some of the same gaps, not others.
  const few = same({ gapChance: [30, 10] }, "sales", "stops", "missed").gaps.map((gap) =>
    JSON.stringify(gap),
  );
  assert.ok(few.every((gap) => all.gaps.map((one) => JSON.stringify(one)).includes(gap)));
  // The vitamin orders do not move with the antibiotic ones.
  const vitamin = ({ sales }) => sales.filter(({ m }) => m === 6).map(({ t, d, q }) => [t, d, q]);
  assert.deepEqual(vitamin(lists(drawWorld({ ...DIAL, demand: DIAL.demand.slice(3) }, 1))), vitamin(all));
});

test("the plan does not change the world, and the world changes nothing else in the plan", () => {
  const plan = siteOpening();
  const other = siteOpening(({ mats, orders }) => {
    mats[VIALS].ss = 2300;
    orders.find(({ type }) => type === 1).q = 999;
  });
  const drawn = drawWorld(DIAL, 3);
  const [one, two] = [plan, other].map((config) => withWorld(config, drawn));
  assert.deepEqual(one.world, two.world);
  assert.deepEqual(one.site, two.site);
  const { world, site, ...rest } = one;
  const { site: before, ...planned } = plan;
  assert.deepEqual(rest, planned);
  assert.deepEqual({ ...site, pickup: { ...site.pickup, missed: before.pickup.missed } }, before);
  one.world.sales[0].q = one.world.dial.swing = -5; // each game has its own copy
  assert.deepEqual(two.world, drawWorld(DIAL, 3).world);
});

test("200 random dials give worlds that a save file accepts", () => {
  const plan = siteOpening();
  const { whole, share, pick } = dice(1);
  const range = (least, most) => [whole(least, most), whole(least, most)].sort((a, b) => a - b);
  let [sales, gaps] = [0, 0];
  for (let k = 0; k < 200; k++) {
    const dial = {
      demand: Array.from({ length: whole(1, 100) }, () => [
        6 * whole(0, 1),
        whole(0, 27),
        pick(1, 2, whole(1, 9999)),
      ]),
      swing: whole(0, 90),
      level: whole(0, 50),
      notice: range(0, 27),
      gapOf: [3, 4, 5, 9, 10].filter(() => share() < 0.5),
      gapChance: [whole(0, 100), whole(0, 100)],
      gapDays: range(1, 14),
      gapFrom: whole(0, 3),
      stops: whole(0, 5),
      missed: whole(0, 5),
    };
    const drawn = drawWorld(dial, whole(1, 9999));
    checkConfig(withWorld(plan, drawn));
    const { world, missed } = drawn;
    assert.equal(world.sales.length, dial.demand.length);
    assert.equal(world.stops.length, dial.stops);
    assert.ok(missed.length <= dial.missed);
    assert.ok(world.gaps.every((gap) => gap.d >= 7 * dial.gapFrom && dial.gapOf.includes(gap.m)));
    assert.ok(world.gaps.every(({ days }) => days >= dial.gapDays[0] && days <= dial.gapDays[1]));
    for (const { t, d } of world.sales) {
      const ordered = Math.floor(t / DAY);
      assert.ok(d - ordered <= dial.notice[1] && (d - ordered >= dial.notice[0] || t === 0));
    }
    sales += world.sales.length;
    gaps += world.gaps.length;
  }
  assert.ok(sales > 5000 && gaps > 500);
});

// ---- Nobody knows it before ----
test("the past does not know what the world will do", () => {
  const opening = worldOpening({ seed: 3 });
  const run = play(opening);
  const order = opening.world.sales.find(({ t }) => t > 8 * DAY);
  const twins = {
    "a larger order": [order.t, ({ world }) => (world.sales.find(({ id }) => id === order.id).q += 150)],
    "one more order": [
      9 * DAY + 11 * HOUR + 7,
      ({ world }) => {
        world.sales.push({ id: "SO-W99", t: 9 * DAY + 11 * HOUR + 7, m: 6, d: 14, q: 120 });
        world.sales.sort(byTime);
      },
    ],
    "no supplies from D13": [12 * DAY, ({ world }) => world.gaps.push({ m: VIALS, v: 0, d: 12, days: 6 })],
    "one more breakdown": [
      13 * DAY + 9 * HOUR + 17,
      ({ world }) => world.stops.push({ line: 2, t: 13 * DAY + 9 * HOUR + 17 }) && world.stops.sort(byTime),
    ],
    "one more missed truck": [14 * DAY + 15 * HOUR, ({ site }) => site.pickup.missed.push(14)],
  };
  for (const [name, [t, edit]] of Object.entries(twins)) {
    const twin = play(change(opening, edit));
    assert.deepEqual(seen(twin, t), seen(run, t), name + " was known before");
    assert.notEqual(past(twin, 28 * DAY), past(run, 28 * DAY), name + " changed nothing");
  }
});

test("a checkpoint also proves which world is still to come", () => {
  const opening = worldOpening({ seed: 3 });
  const twin = change(opening, ({ world }) => world.gaps.push({ m: VIALS, v: 0, d: 20, days: 6 }));
  const [one, two] = [opening, twin].map(
    (config) => runFactory(config, { capture: [5 * DAY] }).captured[0].fingerprint,
  );
  assert.notEqual(one, two);
});

test("a customer order is planned from the moment it comes in, and shows up as the demand of proposals", () => {
  const t = 9 * DAY + 11 * HOUR;
  const extra = { id: "SO-W99", t, m: 6, d: 16, q: 300 };
  const opening = worldOpening({ seed: 3 });
  const run = play(
    change(opening, ({ world }) => {
      world.sales.push(extra);
      world.sales.sort(byTime);
    }),
  );
  const version = run.versions.find((plan) => plan.t === t);
  assert.equal(version.why, "New customer orders");
  const forIt = run.orders.filter(({ covers }) => covers?.some(({ id }) => id === extra.id));
  assert.ok(forIt.some(({ m, d }) => m === 6 && d <= 16));
  assert.ok(
    forIt.some(({ m }) => m > 6),
    "no component is for it",
  );
  assert.ok(!run.config.orders.some(({ id }) => id === extra.id));
  // The same plan without the order, made again at the same time: the antibiotic orders have the same numbers.
  const replanned = play(opening, { decisions: [{ t, type: "replan", config: opening }] });
  const antibiotic = ({ versions }) => versions.find((plan) => plan.t === t).lines.filter(({ m }) => m <= 2);
  assert.ok(antibiotic(run).length > 10);
  assert.deepEqual(antibiotic(run), antibiotic(replanned));
});

test("an order that comes in on its due day is taken, and one at midnight of day 1 too", () => {
  const opening = worldOpening({ dial: { ...DIAL, notice: [0, 0], stops: 0, missed: 0, gapOf: [] } });
  assert.ok(opening.world.sales.every(({ t, d }) => t === d * DAY + 8 * HOUR));
  const first = change(opening, ({ world }) =>
    world.sales.unshift({ id: "SO-W99", t: 0, m: 0, d: 0, q: 60 }),
  );
  const run = play(first);
  assert.ok(run.sales.find(({ id }) => id === "SO-W99").onTime > 0);
  assert.equal(
    run.kpi.total,
    first.world.sales.reduce((sum, { q }) => sum + q, 0),
  );
});

test("the world acts before a player who decides at the same time", () => {
  const opening = worldOpening({ seed: 3 });
  const { t, id } = opening.world.sales.find((sale) => sale.t > 8 * DAY);
  const [stop] = opening.world.stops;
  const run = play(opening, { decisions: [{ t, type: "replan", config: opening }] });
  const made = run.versions.filter((version) => version.t === t).map(({ why }) => why);
  assert.deepEqual(made, ["New customer orders", "Replanned"]);
  assert.ok(run.sales.some((sale) => sale.id === id));
  // With wear, so that a service makes sense: it is refused for a line that has just broken down.
  const worn = change(opening, ({ site, world }) => {
    site.repair.after = [0, 999, 999, 0];
    world.stops = [{ line: stop.line, t: 6 * DAY + 3 * HOUR }]; // on a Sunday night nothing is on the line
  });
  assert.throws(
    () => play(worn, { decisions: [{ t: 6 * DAY + 3 * HOUR, type: "service", line: stop.line }] }),
    /is already being repaired/,
  );
});

// ---- Decisions and checkpoints ----
test("replans and placing in a world leave the past as it was, and a checkpoint restores exactly", () => {
  const opening = change(worldOpening({ seed: 9, dial: HARSH }), (config) => (config.manual.buy = true));
  const placeAll = (run, t) => ({
    t,
    type: "place",
    orders: run.orders
      .filter(
        ({ made, placed, dropped, invalid }) => made <= t && placed == null && dropped == null && !invalid,
      )
      .map(({ no }) => no),
  });
  const decisions = [];
  let run = play(opening);
  assert.ok(run.orders.some(({ ops, placed }) => !ops && placed == null));
  for (const day of [0, 3, 8, 15]) {
    const t = day * DAY + 10 * HOUR;
    const replan = {
      t,
      type: "replan",
      config: change(run.config, ({ mats }) => (mats[0].ss = 20 + day)),
    };
    for (const decision of [replan, placeAll]) {
      const next = typeof decision === "function" ? decision(run, t) : decision;
      const after = play(opening, { decisions: [...decisions, next] });
      assert.deepEqual(seen(after, t), seen(run, t), next.type + " on day " + day);
      decisions.push(next);
      run = after;
    }
  }
  assert.ok(run.kpi.packed > 500, "the lines made only " + run.kpi.packed);
  const { gaps, sales } = opening.world;
  const repair = run.repairs.find(({ start, b }) => b - start > HOUR);
  const during = {
    "a gap": gaps.find(({ d }) => d > 3).d * DAY + 11 * HOUR,
    "a repair": repair.start + HOUR / 2,
    "orders still to come": sales.at(-1).t - DAY / 3,
  };
  for (const [name, t] of Object.entries(during)) {
    const at = (list) => runFactory(structuredClone(opening), { decisions: list, capture: [t] }).captured[0];
    assert.equal(at(decisionsUntil(decisions, t)).fingerprint, at(decisions).fingerprint, "during " + name);
  }
  assert.equal(past(play(structuredClone(opening), { decisions }), 28 * DAY), past(run, 28 * DAY));
});

test("in manual mode orders that come in only make proposals", () => {
  const opening = change(worldOpening(), (config) => (config.manual = { buy: true, make: true }));
  const run = play(opening);
  assert.equal(run.versions.length, 1 + new Set(opening.world.sales.map(({ t }) => t)).size);
  assert.equal(run.kpi.packed, 0);
  const placed = run.orders.filter(({ placed }) => placed != null);
  assert.ok(placed.every(({ fixed, kind }) => fixed && kind !== "Purchase req."));
  const bought = run.des.events.filter(({ q, lot }) => q > 0 && lot).map(({ lot }) => run.orders[lot - 1]);
  assert.ok(bought.every((order) => placed.includes(order)));
});

test("the world is fixed once the plant runs", () => {
  const opening = worldOpening();
  const replan = (edit) => () =>
    play(opening, { decisions: [{ t: DAY, type: "replan", config: change(opening, edit) }] });
  const text =
    /^Error: Customers, suppliers and breakdowns are fixed once the plant runs\. Plan production from day 1 to change them\.$/;
  assert.throws(
    replan(({ world }) => (world.seed = 2)),
    text,
  );
  assert.throws(
    replan(({ world }) => world.gaps.pop()),
    text,
  );
  assert.throws(
    replan(({ world }) => (world.dial.swing = 0)),
    text,
  );
  assert.throws(
    replan((config) => delete config.world),
    text,
  );
  const other = drawWorld(DIAL, 2);
  assert.throws(
    replan((config) => Object.assign(config, withWorld(config, other))),
    text,
  );
  assert.throws(
    () =>
      play(siteOpening(), {
        decisions: [{ t: DAY, type: "replan", config: withWorld(siteOpening(), other) }],
      }),
    text,
  );
  assert.ok(replan(({ mats }) => (mats[0].ss = 31))());
});

// ---- Suppliers ----
/** Vials from supplier A on D03 to D06 and one lot from B on D04, in a world with these gaps. */
const deliveries = () =>
  worldOpening({
    dial: { ...DIAL, stops: 0, missed: 0, gapOf: [] },
    change: (config) => {
      config.orders = [
        ...[2, 3, 4, 5].map((d) => ({
          type: 3,
          m: VIALS,
          d,
          q: 300 + d,
          vendor: 0,
          price: 1,
          locked: true,
        })),
        { type: 3, m: VIALS, d: 3, q: 350, vendor: 1, price: 1, locked: true },
      ];
    },
  });

test("in a gap a supplier brings nothing; the day after everything comes at once", () => {
  const came = (gaps) => {
    const opening = change(deliveries(), ({ world }) => (world.gaps = gaps));
    const run = play(opening);
    const fixed = run.orders.filter(({ fixed, m }) => fixed && m === VIALS);
    return Object.fromEntries(fixed.map(({ q, docked }) => [q, Math.floor(docked / DAY)]));
  };
  assert.deepEqual(came([]), { 302: 2, 303: 3, 304: 4, 305: 5, 350: 3, 600: 3 });
  // Supplier B still delivers, and the vials in inspection are in the building already.
  assert.deepEqual(came([{ m: VIALS, v: 0, d: 3, days: 2 }]), {
    302: 2,
    303: 5,
    304: 5,
    305: 5,
    350: 3,
    600: 3,
  });
  assert.deepEqual(came([{ m: VIALS, v: 1, d: 3, days: 2 }]), {
    302: 2,
    303: 3,
    304: 4,
    305: 5,
    350: 5,
    600: 3,
  });
  assert.deepEqual(came([{ m: 5, v: 0, d: 3, days: 2 }]), { 302: 2, 303: 3, 304: 4, 305: 5, 350: 3, 600: 3 });
  // Two gaps in a row are one long one.
  const long = [
    { m: VIALS, v: 0, d: 2, days: 2 },
    { m: VIALS, v: 0, d: 3, days: 4 },
  ];
  assert.deepEqual(came(long), { 302: 7, 303: 7, 304: 7, 305: 7, 350: 3, 600: 3 });
});

// ---- Breakdowns ----
/** A world whose only trouble are these breakdowns. */
const breaking = (stops, edit = () => {}) =>
  change(worldOpening({ seed: 5, dial: { ...DIAL, stops: 0, missed: 0, gapOf: [] } }), (config) => {
    config.world.stops = stops;
    edit(config);
  });

test("a breakdown stops a line that never wears out, between two units", () => {
  const t = 8 * DAY + 9 * HOUR + 100;
  const run = play(breaking([{ line: 1, t }]));
  assert.equal(run.repairs.length, 1);
  const [{ line, kind, a, start, b }] = run.repairs;
  assert.deepEqual([line, kind, start], [1, "Repair", a]);
  assert.ok(a >= t && a < t + 5 * 60);
  assert.ok(Math.abs(b - start - 4 * HOUR) < 1);
  const calm = play(breaking([]));
  assert.equal(calm.repairs.length, 0);
  assert.equal(past(run, t), past(calm, t));
});

test("a breakdown during a repair is part of it", () => {
  const first = { line: 1, t: 8 * DAY + 9 * HOUR };
  const twice = play(breaking([first, { line: 1, t: first.t + 2 * HOUR }]));
  assert.equal(twice.repairs.length, 1);
  assert.equal(past(twice, 28 * DAY), past(play(breaking([first])), 28 * DAY));
  // After the repair it is a new one, and the other line has its own.
  const later = play(
    breaking([first, { line: 1, t: first.t + 5 * HOUR }, { line: 2, t: first.t + 5 * HOUR }]),
  );
  assert.deepEqual(later.repairs.map(({ line }) => line).sort(), [1, 1, 2]);
});

test("a breakdown at night or at the weekend is repaired when the technicians come", () => {
  const sunday = play(breaking([{ line: 2, t: 13 * DAY + 2 * HOUR }]));
  const [{ a, start, b }] = sunday.repairs;
  assert.equal(a, 13 * DAY + 2 * HOUR);
  assert.deepEqual([start, b], [14 * DAY + 6 * HOUR, 14 * DAY + 10 * HOUR]);
  const meanwhile = sunday.des.periods[2].filter((period) => period.a >= start && period.b <= b);
  assert.ok(meanwhile.length && meanwhile.every(({ state }) => state === "Repair"));
  const none = play(breaking([{ line: 2, t: 13 * DAY }], ({ site }) => (site.repair.teams = 0)));
  assert.deepEqual([none.repairs[0].start, none.repairs[0].b], [null, null]);
});

test("a line that is also worn out breaks down once", () => {
  const wear = ({ site }) => (site.repair.after = [0, 40, 40, 0]);
  const worn = play(breaking([], wear)).repairs.find(({ line }) => line === 1);
  const run = play(breaking([{ line: 1, t: worn.a }], wear));
  const mine = run.repairs.filter(({ line }) => line === 1);
  assert.equal(mine[0].a, worn.a);
  assert.ok(!mine[1] || mine[1].a - mine[0].b > 20 * HOUR);
});
