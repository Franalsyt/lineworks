import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMonths } from "../src/engine/months.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { HARSH, siteOpening, worldOpening } from "./helpers.js";

const opening = prepareConfig(createScenario());
const replans = Array.from({ length: 50 }, (_, k) => {
  const config = structuredClone(opening);
  config.mats[0].ss = k;
  return { t: k * 40000, type: "replan", config };
});
const game = {
  opening,
  decisions: [
    { t: 0, type: "place", orders: ["PK420-D03-1"] },
    { t: 0, type: "move", order: "PK420-D04-1", d: 9, q: 240 },
    { t: 0, type: "reject", orders: ["PK420-D05-1"] },
    ...replans,
  ],
};
const checkpoints = Array.from({ length: 56 }, (_, k) => ({
  t: k * 40000,
  opening,
  decisions: game.decisions.slice(0, k),
  fingerprint: "a" + k,
}));
const all = { game, base: { opening, decisions: [] }, checkpoints };
const file = () => JSON.parse(JSON.stringify(packGames(all)));

test("a saved game comes back unchanged", () =>
  assert.deepEqual(unpackGames(file()), { ...all, imports: [] }));

test("a full month with two replans and two checkpoints a day fits in the browser", () => {
  assert.ok(JSON.stringify(packGames(all)).length < 1_000_000);
});

test("a version 4 file still loads, as a game without decisions", () => {
  const config = createScenario(1);
  const saved = unpackGames(JSON.parse(JSON.stringify({ v: 4, config, base: config })));
  assert.deepEqual(saved.game.decisions, []);
  assert.equal(saved.game.opening.scene, 1);
  assert.ok(saved.game.opening.orders.every((line) => line.id));
});

test("a file that calls the dispatching rules by their old names still loads", () => {
  const rules = (names) => names.map((rule, k) => ({ t: k * 3600, type: "dispatch", rule }));
  const saved = (names) => {
    const one = { opening, decisions: rules(names) };
    return unpackGames(JSON.parse(JSON.stringify(packGames({ game: one, base: one, checkpoints: [] }))));
  };
  const now = rules(["antibiotic", "vitamin", "campaign"]);
  assert.deepEqual(saved(["orange", "lemon", "campaign"]).game.decisions, now);
  assert.deepEqual(saved(["antibiotic", "vitamin", "campaign"]).game.decisions, now);
  assert.throws(() => saved(["constructor"]), /Not a valid Lineworks file/);
});

test("damaged and malicious files are refused", () => {
  const bad = {
    "no switches": (saved) => delete saved.pool[saved.game.opening].manual,
    "no store limits": (saved) => delete saved.pool[saved.game.opening].limits,
    "markup in a line id": (saved) => (saved.pool[saved.game.opening].orders[0].id = "<img onerror=x>"),
    "markup in an order number": (saved) => (saved.pool[saved.game.decisions[0]].orders = ["<b>"]),
    "markup in a fingerprint": (saved) => (saved.checkpoints[0].fingerprint = "<b>"),
    "a line id used twice": ({ pool, game: { opening: k } }) => (pool[k].orders[1].id = pool[k].orders[0].id),
    "a counter behind its ids": (saved) => (saved.pool[saved.game.opening].lastLine = 1),
    "a checkpoint after day 28": (saved) => (saved.checkpoints[0].t = 1e9),
    "decisions out of order": (saved) => saved.game.decisions.reverse(),
    "an unknown decision": (saved) => (saved.pool[saved.game.decisions[0]].type = "constructor"),
    "an unknown field": (saved) => (saved.pool[saved.game.decisions[0]].extra = 1),
    "a missing pool entry": (saved) => (saved.game.opening = 999),
    "no checkpoints": (saved) => (saved.checkpoints = null),
  };
  for (const [name, damage] of Object.entries(bad)) {
    const saved = file();
    damage(saved);
    assert.throws(() => unpackGames(saved), undefined, name);
  }
  for (const saved of [null, {}, { v: 5 }, { v: 6 }, []]) assert.throws(() => unpackGames(saved));
});

test("a two-medicine game is saved and comes back; mismatched materials are refused", () => {
  const opening = prepareConfig(createScenario(4));
  Object.assign(opening.mats[0], { mrp: "M0", weeks: [600, 700, 800, 500] });
  const mixed = { opening, decisions: [] };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game: mixed, base: mixed, checkpoints: [] })));
  assert.deepEqual(unpackGames(packed()).game, mixed);
  const bad = {
    "vitamin materials in an antibiotic scenario": (config) => (config.scene = 0),
    "a missing material": (config) => config.mats.pop(),
    "a limit on bought material": (config) => (config.limits[4] = 5),
    "no limit on vitamin vials": (config) => (config.limits[7] = null),
    "a recipe that uses itself": (config) => (config.mats[7].versions[0].bom[0].m = 7),
    "a recipe that uses its own product": (config) => (config.mats[8].versions[0].bom[0].m = 1),
    "a weekly schedule on a component": (config) =>
      Object.assign(config.mats[1], { mrp: "M0", weeks: [1, 1, 1, 1] }),
    "a weekly schedule without quantities": (config) => (config.mats[6].mrp = "M0"),
    "a week too few": (config) => (config.mats[6].weeks = [1, 2, 3]),
    "a broken weekly quantity": (config) => (config.mats[6].weeks = [1, 2, 3, "4"]),
    "an unknown material": (config) => (config.orders[0].m = 11),
    "a broken material number": (config) => (config.orders[0].m = 0.5),
  };
  for (const [name, damage] of Object.entries(bad)) {
    const saved = packed();
    damage(saved.pool[saved.game.opening]);
    assert.throws(() => unpackGames(saved), undefined, name);
  }
});

test("the choice of the production version is saved; a version that does not exist is refused", () => {
  const opening = prepareConfig(createScenario(0));
  opening.mats[1].anyVersion = true;
  const chosen = { opening, decisions: [] };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game: chosen, base: chosen, checkpoints: [] })));
  assert.deepEqual(unpackGames(packed()).game, chosen);
  for (const damage of [
    (mat) => (mat.version = 2),
    (mat) => (mat.version = "a"),
    (mat) => (mat.anyVersion = 1),
  ]) {
    const saved = packed();
    damage(saved.pool[saved.game.opening].mats[1]);
    assert.throws(() => unpackGames(saved), undefined, damage.toString());
  }
});

test("decisions made together stay together in a file", () => {
  const opening = prepareConfig(createScenario(5));
  const decisions = [0, 1].map((line) => ({ t: 36000, type: "sequence", line, orders: [], group: 1 }));
  const game = { opening, decisions };
  const saved = JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(saved).game.decisions, decisions);
  saved.pool.find((entry) => entry.group).group = "<b>";
  assert.throws(() => unpackGames(saved));
});

test("the decisions about trucks, storage and service are saved; bad ones are refused", () => {
  const opening = siteOpening();
  const decisions = [
    { t: 36000, type: "truck", d: 10 },
    { t: 36000, type: "storage", m: 6, q: 0 },
    { t: 36000, type: "storage", m: 0, q: 400 },
    { t: 36000, type: "service", line: 3 },
  ];
  const packed = (list) => {
    const game = { opening, decisions: list };
    return JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  };
  assert.deepEqual(unpackGames(packed(decisions)).game.decisions, decisions);
  const bad = {
    truck: { d: [-1, 28, 1.5, "10", null] },
    storage: { m: [1, 11, "0", "length", null], q: [-1, 401, 0.5, "40", null] },
    service: { line: [-1, 4, 0.5, "length", null] },
  };
  for (const [type, fields] of Object.entries(bad)) {
    const good = decisions.findLast((decision) => decision.type === type);
    for (const [field, values] of Object.entries(fields)) {
      for (const value of values) {
        const file = packed([{ ...good, [field]: value }]);
        assert.throws(() => unpackGames(file), /Not a valid/, `${type} ${field} ${value}`);
      }
      const { [field]: _, ...rest } = good;
      assert.throws(() => unpackGames(packed([rest])), /Not a valid/, type + " without " + field);
    }
    assert.throws(() => unpackGames(packed([{ ...good, more: 1 }])), /Not a valid/, type);
  }
});

test("a game with a dock is saved and comes back; one bad value in any field is refused", () => {
  const opening = siteOpening();
  const game = {
    opening,
    decisions: [{ t: 36000, type: "replan", config: siteOpening(({ site }) => (site.forklifts = 2)) }],
  };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(packed()).game, game);

  const values = {
    lanes: [0, 25, 1.5, "8", null],
    pallet: [[], Array(11).fill(40), [161, 0, 0, 200, 600, 240, 40, 0, 0, 100, 160]],
    forklifts: [0, 5, 1.5],
    minutes: [0.5, 61, 46], // 46: two moves take longer than a truck stays
    hours: [[18, 6], [6, 25], [6.5, 18], [6], 6],
    pickup: [[], null],
    "pickup.come": [15.5, 17, 9],
    "pickup.stay": [0.4, 7, 3.5],
    "pickup.extra": [5, 14, 8.5],
    "pickup.room": [0, 25, 2.5],
    "pickup.missed": [[5], [28], [9, 9], [-1], [1.5], 9],
    "delivery.drive": [-1, 25, "3"],
    "delivery.window": [
      [20, 7],
      [7, 25],
    ],
    "delivery.early": [-1, 8, 0.5],
    "returns.every": [1, 1000, 2.5, -1],
    "returns.days": [0, 15, 1.5],
    "repair.teams": [-1, 5, 0.5],
    "repair.after": [
      [0, 4, 40, 0],
      [0, 1000, 40, 0],
      [0, 40, 40],
    ],
    "repair.hours": [0.4, 49, 1],
    "repair.service": [0.4, 5],
    "power.limit": [0, 10000, 70.5],
    "power.needs": [
      [30, 25, 15],
      [-1, 25, 15, 5],
      [30.5, 25, 15, 5],
    ],
    rates: [{}, null],
  };
  for (const rate of Object.keys(opening.site.rates)) {
    values["rates." + rate] = [-1, 10000, "28", null];
  }
  const refused = (change, name) => {
    const saved = packed();
    change(saved.pool[saved.game.opening]);
    assert.throws(() => unpackGames(saved), /Not a valid Lineworks file/, name);
  };
  for (const [path, list] of Object.entries(values)) {
    const steps = path.split(".");
    const field = steps.pop();
    const holder = ({ site }) => steps.reduce((part, step) => part[step], site);
    list.forEach((value) =>
      refused((config) => (holder(config)[field] = value), path + " " + JSON.stringify(value)),
    );
    refused((config) => delete holder(config)[field], path + " missing");
  }
  // Every field above, and no others: a field added later has to be checked too.
  const fields = Object.entries(opening.site).flatMap(([key, part]) =>
    Object.prototype.toString.call(part) === "[object Object]"
      ? Object.keys(part).map((name) => key + "." + name)
      : key,
  );
  assert.deepEqual(
    fields.filter((field) => !values[field]),
    [],
  );
  for (const part of ["", "pickup", "delivery", "returns", "repair", "power", "rates"]) {
    refused(({ site }) => ((part ? site[part] : site).more = 1), "a field too many in " + part);
  }
  refused((config) => (config.site = null), "no site");
  refused((config) => delete config.site, "limits of a site without one");
  refused((config) => delete config.plant, "no crew");
  refused((config) => {
    const { shifts, plant, mats, site } = Object.assign(config, { scene: 4 });
    mats.forEach(({ versions }) => versions.forEach(({ ops: [op] }) => delete op.alt));
    [shifts, plant.needs, plant.clean, site.repair.after, site.power.needs].forEach((list) => list.pop());
  }, "three lines");
  refused((config) => (config.limits[4] = null), "no limit on empty vials");
  refused((config) => config.limits.pop(), "a limit too few");
  refused((config) => (config.mats[4].stock = 4801), "opening stock that does not fit");
});

/** Refuses every wrong value in the lists below, and says which fields of `part` have none. */
function refuseEach(packed, part, values) {
  const refused = (change, name) => {
    const saved = packed();
    change(part(saved.pool[saved.game.opening]));
    assert.throws(() => unpackGames(saved), /Not a valid Lineworks file/, name);
  };
  for (const [path, list] of Object.entries(values)) {
    const steps = path.split(".");
    const field = steps.pop();
    const holder = (whole) => steps.reduce((inside, step) => inside[step], whole);
    list.forEach((value) =>
      refused((whole) => (holder(whole)[field] = value), path + " " + JSON.stringify(value)),
    );
    refused((whole) => delete holder(whole)[field], path + " missing");
  }
  return refused;
}

test("a game in a world is saved and comes back; one bad value in any field is refused", () => {
  const opening = worldOpening({ dial: HARSH });
  opening.world.stops[1].t = opening.world.stops[0].t; // two lines can break down at the same time
  const next = structuredClone(opening);
  next.mats[0].ss = 31;
  const game = { opening, decisions: [{ t: 36000, type: "replan", config: next }] };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.ok(opening.world.sales.at(-1).t > 999999, "no time above the largest other number");
  assert.deepEqual(unpackGames(packed()).game, game);

  const { sales, gaps, stops, dial } = opening.world;
  const [demand] = dial.demand;
  const values = {
    seed: [0, 10000, 1.5, "1", null],
    dial: [{}, null, []],
    "dial.demand": [[], Array(101).fill(demand), [[1, 0, 5]], [[0, 28, 5]], [[0, 1, 0]], [[0, 1]], [null], 9],
    "dial.swing": [-1, 91, 0.5, "35"],
    "dial.level": [-1, 51, 0.5, null],
    "dial.notice": [[3, 2], [-1, 2], [0, 28], [1], [1, 2, 3], [0.5, 2], 5],
    "dial.gapOf": [[2], [4, 4], [11], ["length"], [3, 4, 5, 9, 10, 3], 4],
    "dial.gapChance": [[60], [101, 0], [-1, 0], [0.5, 0], [1, 2, 3], 60],
    "dial.gapDays": [[0, 2], [5, 3], [3, 15], [3], [1.5, 3]],
    "dial.gapFrom": [-1, 4, 0.5],
    "dial.stops": [-1, 6, 0.5],
    "dial.missed": [-1, 6, 0.5, "1"],
    sales: [Array(101).fill(sales[0]), [sales[0], sales[0]], [...sales].reverse(), {}, null, [null]],
    "sales.1.id": ["SO-1", "SO-W", "SO-W1", "SO-W1234", "<b>", ["SO-W77"], 7],
    "sales.1.t": [-1, sales[1].d * 86400 + 8 * 3600 + 1, 0.5, "0", null],
    "sales.1.m": [1, 11, -1, "0", "length", null],
    "sales.1.d": [-1, 28, 0.5, "9"],
    "sales.1.q": [0, 100000, 1.5, "9", null],
    gaps: [Array(41).fill(gaps[0]), {}, null, [null]],
    "gaps.0.m": [0, 11, "4", null],
    "gaps.0.v": [-1, 2, "0", null],
    "gaps.0.d": [-1, 28, 0.5],
    "gaps.0.days": [0, 15, 1.5],
    stops: [Array(6).fill(stops[0]), [...stops].reverse(), {}, null, [null]],
    "stops.0.line": [0, 3, "1", null],
    "stops.0.t": [-1, 28 * 86400, stops[1].t + 1, 0.5, null],
  };
  const refused = refuseEach(packed, ({ world }) => world, values);
  const fields = [
    ...Object.keys(opening.world),
    ...Object.keys(dial).map((key) => "dial." + key),
    ...Object.keys(sales[1]).map((key) => "sales.1." + key),
    ...Object.keys(gaps[0]).map((key) => "gaps.0." + key),
    ...Object.keys(stops[0]).map((key) => "stops.0." + key),
  ];
  assert.deepEqual(fields.sort(), Object.keys(values).sort());
  for (const place of [[], ["dial"], ["sales", 1], ["gaps", 0], ["stops", 0]]) {
    const add = (world) => (place.reduce((part, step) => part[step], world).more = 1);
    refused(add, "a field too many in " + place);
  }
  const inConfig = refuseEach(packed, (config) => config, {});
  inConfig((config) => (config.world = null), "no world");
  inConfig((config) => (config.orders[0].id = sales[3].id), "an order id that the world uses");
  const plain = structuredClone({ ...prepareConfig(createScenario(6)), world: opening.world });
  const home = { game: { opening: plain, decisions: [] }, base: { opening: plain, decisions: [] } };
  assert.throws(() => unpackGames(JSON.parse(JSON.stringify(packGames({ ...home, checkpoints: [] })))));
});

test("a buffer is saved and comes back; one bad value in any field is refused", () => {
  const opening = prepareConfig(createScenario(4));
  const buffer = { use: 690.5, factor: 0.5, spread: 0, cycle: 2 };
  Object.assign(opening.mats[4], { mrp: "DD", buffer });
  Object.assign(opening.mats[5], { mrp: "PD", source: "X", buffer }); // kept from before
  const game = { opening, decisions: [] };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(packed()).game, game);
  const refused = refuseEach(packed, ({ mats }) => mats[4].buffer, {
    use: [0, 100000, "5", null],
    factor: [0.05, 2.1, "1", null],
    spread: [-0.1, 2.1, "1", null],
    cycle: [0, 15, 1.5, "2", null],
  });
  refused((values) => (values.more = 1), "a field too many");
  const bad = {
    "a buffer without values": ({ mats }) => delete mats[4].buffer,
    "an empty buffer": ({ mats }) => (mats[5].buffer = null),
    "a buffer on material that is made here too": ({ mats }) => (mats[4].source = "X"),
    "a buffer on vials that are filled": ({ mats }) =>
      Object.assign(mats[1], { mrp: "DD", source: "F", buffer }),
    "a buffer kept on packs": ({ mats }) => (mats[0].buffer = buffer),
  };
  for (const [name, damage] of Object.entries(bad)) {
    const saved = packed();
    damage(saved.pool[saved.game.opening]);
    assert.throws(() => unpackGames(saved), /Not a valid/, name);
  }
});

test("kept plans and the month plan are saved and come back; one bad value in any field is refused", () => {
  const opening = worldOpening();
  const game = { opening, decisions: [] };
  const other = structuredClone(opening);
  other.mats[4].ss = 1500;
  const months = defaultMonths();
  Object.assign(months[1], { make: 25000, hours: 10.5 });
  const all = { game, base: game, checkpoints: [], imports: [], policies: [other, opening], months };
  const packed = () => JSON.parse(JSON.stringify(packGames(all)));
  assert.deepEqual(unpackGames(packed()), all);
  assert.equal(packed().pool.length, 2, "a kept plan that is the opening is stored once");
  const without = packGames({ ...all, policies: [], months: null });
  assert.ok(!("policies" in without) && !("months" in without));
  assert.deepEqual(Object.keys(unpackGames(without)).sort(), ["base", "checkpoints", "game", "imports"]);

  const refused = (change, name) => {
    const saved = packed();
    change(saved);
    assert.throws(() => unpackGames(saved), /Not a valid Lineworks file/, name);
  };
  const values = {
    volume: [-1, 200001, 0.5, "21000", null],
    make: [-1, 200001, 0.5, "21000"],
    mix: [-1, 101, 84.5, "85", null],
    hours: [0.5, 24.5, 10.25, "10", null],
    crew: [0, 61, 1.5, "6", null],
  };
  assert.deepEqual(Object.keys(values), Object.keys(months[0]));
  for (const [field, list] of Object.entries(values)) {
    list.forEach((value) => refused(({ months }) => (months[4][field] = value), field + " " + value));
    refused(({ months }) => delete months[4][field], field + " missing");
  }
  refused(({ months }) => (months[0].more = 1), "a field too many");
  refused(({ months }) => months.pop(), "a month too few");
  refused(({ months }) => months.push(months[0]), "a month too many");
  for (const value of [null, {}, "months", [1, 2, 3, 4, 5]]) {
    refused((saved) => (saved.months = value), "months " + JSON.stringify(value));
  }
  for (const value of [null, {}, 1, [0, 0, 0], [9], ["0"], [-1], [null], [0.5]]) {
    refused((saved) => (saved.policies = value), "policies " + JSON.stringify(value));
  }
  refused(({ pool, policies }) => (pool[policies[0]].mats[4].ss = "1500"), "a kept plan with a text in it");
});
