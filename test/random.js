// Plays random games: random planning data, then random decisions at random moments. Each game has
// a number; the same number always gives the same game. To repeat one: GAME=17 npm test
// Games from SITE_GAMES on have the dock, trucks, forklifts, repairs and power of Stage 5, those from
// WORLD_GAMES on also the late orders, gaps and breakdowns of Stage 6, and buffers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MATERIALS } from "../src/engine/catalog.js";
import { configAt, prepareConfig } from "../src/engine/prepare.js";
import { movedPromises } from "../src/engine/promises.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { drawWorld, withWorld } from "../src/engine/world.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { DAY, HOUR, checkRun, dice, past } from "./checks.js";

/** Refusals the player gets to read. Any other error is a fault in the program. */
const REFUSALS =
  /^(Over 2,500|This run exceeds|Order |Batch |A batch of|Choose a day|The quantity|The production version|The supplier)|cannot|Plan production from day 1|^(No second truck|Extra storage|Rent between|There is no technician)|packs are stored|already being repaired|never needs/;
export const SITE_GAMES = 5000;
export const WORLD_GAMES = 7000;
const BOUGHT = [3, 4, 5, 9, 10];

function changeRules(config, { whole, chance, pick }) {
  const { plant, quality } = config;
  if (plant && chance(0.7)) {
    const hours = () => [
      [pick(0, 0.25, 1), pick(0, 0.5, 2)],
      [pick(0, 0.5, 2), pick(0, 0.25, 1)],
    ];
    Object.assign(plant, {
      crew: whole(1, 9),
      cleaners: whole(1, 3),
      needs: plant.needs.map(() => whole(0, 3)),
      clean: plant.clean.map(hours),
    });
  }
  if (quality && chance(0.8)) {
    const least = pick(10, 40, 80, 120);
    Object.assign(quality, {
      least,
      most: Math.max(least, pick(50, 100, 150, 320, 600)),
      hours: pick(0, 0.5, 4, 12, 30),
      failEvery: pick(0, 2, 3, 5, 9),
      onFail: pick("Rework", "Scrap", "Ask"),
      reworkHours: pick(0, 3, 6, 20),
      rejectEvery: pick(0, 2, 5, 17, 40),
      allowance: pick(0, 2.5, 10),
    });
  }
  if (quality && chance(0.4)) {
    for (const m of [2, 8]) {
      const wait = pick(0, 0.25, 2, 8);
      config.mats[m].versions.forEach((version) => (version.ops[0].wait = wait));
    }
  }
  if (chance(0.3)) {
    for (const shift of config.shifts) {
      Object.assign(shift, { hours: pick(4, 8, 8, 12, 16, 24), weekend: chance(0.3) });
    }
  }
}

/** Any site a save file may hold, with stores that hold the opening stock. */
function changeSite({ site, mats, limits, shifts }, { whole, chance, pick }) {
  const { pickup } = site;
  site.forklifts = whole(1, 3);
  site.lanes = whole(1, 10);
  site.minutes = pick(1, 3, 6, 6, 12, 20, 45);
  site.hours = pick([6, 18], [6, 18], [0, 24], [8, 17], [5, 24]);
  pickup.stay = Math.max(pick(1.5, 1.5, 2.5), (2 * site.minutes) / 60);
  pickup.come = Math.min(pick(13, 15, 22), Math.floor(site.hours[1] - pickup.stay));
  pickup.extra = Math.min(whole(site.hours[0], 10), Math.floor(pickup.come - pickup.stay));
  pickup.room = pick(1, 4, 8, 24);
  const share = pick(0, 0.15, 0.5);
  pickup.missed = Array.from({ length: 28 }, (_, d) => d).filter((d) => d % 7 < 5 && chance(share));
  site.delivery = {
    drive: pick(0, 3, 3, 8, 24),
    window: pick([7, 20], [9, 12], [0, 24]),
    early: whole(0, 3),
  };
  site.returns = { every: pick(0, 2, 5, 25), days: whole(1, 5) };
  site.repair = {
    teams: pick(0, 1, 1, 2),
    after: shifts.map(() => pick(0, 5, 15, 40)),
    hours: pick(1.5, 4, 12, 30),
    service: pick(0.5, 1.5),
  };
  site.power.limit = pick(1, 20, 30, 45, 60, 70, 100);
  mats.forEach((mat, m) => {
    limits[m] = Math.max(limits[m], MATERIALS[m].finished ? 40 : 1);
    mat.stock = Math.min(mat.stock, limits[m]);
    if (site.pallet[m]) {
      const size = pick(0.25, 1, 1, 1, 2, 99) * site.pallet[m];
      site.pallet[m] = Math.min(limits[m], Math.ceil(size));
    }
  });
}

/** A buffer on some bought materials, and now and then an end to one. */
function changeBuffers({ mats }, { whole, chance, pick }) {
  mats.forEach((mat, m) => {
    if (MATERIALS[m].level < 3 || mat.source !== "F") {
      return;
    }
    if (mat.mrp === "DD" && chance(0.15)) {
      mat.mrp = pick("PD", "VB");
    } else if (chance(0.35)) {
      mat.mrp = "DD";
      mat.buffer = {
        use: pick(0.01, whole(1, 60), whole(20, 200), whole(100, 1200), 45.5),
        factor: pick(0.1, 0.5, 0.5, 1, 2),
        spread: pick(0, 0.5, 0.5, 1, 2),
        cycle: pick(1, 2, 2, 5, 14),
      };
      mat.usePIR = chance(0.3);
      mat.allocation = pick("A", "A", "B", "Split");
      mat.lot = pick("EX", "FX");
    }
  });
}

/** Any world a save file may hold. Half of the dials are as calm as the scenario, half are wild. */
function addWorld(config, { whole, chance, pick }) {
  const range = (...ends) => ends.sort((a, b) => a - b);
  const demand = config.orders.filter(({ type }) => type === 1).map(({ m, d, q }) => [m, d, q]);
  const calm = chance(0.5);
  const dial = {
    demand: chance(0.6)
      ? demand
      : Array.from({ length: whole(1, 40) }, () => [pick(0, 0, 6), whole(0, 27), whole(1, 300)]),
    swing: calm ? 35 : whole(0, 90),
    level: calm ? 10 : whole(0, 50),
    notice: calm ? [2, 7] : range(whole(0, 27), whole(0, 5)),
    gapOf: calm ? [4] : BOUGHT.filter(() => chance(0.6)),
    gapChance: calm ? [60, 20] : [whole(0, 100), whole(0, 100)],
    gapDays: calm ? [3, 5] : range(whole(1, 7), whole(1, 14)),
    gapFrom: calm ? 1 : whole(0, 3),
    stops: calm ? 1 : whole(0, 5),
    missed: calm ? 1 : whole(0, 5),
  };
  return withWorld(config, drawWorld(dial, whole(1, 9999)));
}

function randomOpening(random, number) {
  const { whole, chance, pick, share } = random;
  const hasSite = number >= SITE_GAMES;
  const { world, ...config } = createScenario(
    number >= WORLD_GAMES ? pick(7, 8) : hasSite ? 7 : pick(0, 1, 2, 3, 4, 5, 5, 6, 6, 6),
  ); // a world is drawn later, from any dial
  changeRules(config, random);
  for (const shift of config.shifts.filter(() => chance(0.15))) {
    Object.assign(shift, { out: whole(0, 25), span: whole(1, 4) });
  }
  if (chance(0.3)) {
    config.limits = config.limits.map((limit) => limit && Math.ceil(limit * pick(0.5, 0.7, 1.5)));
  }
  config.mats.forEach((mat, m) => {
    if (chance(0.3)) mat.stock = Math.round(mat.stock * share() * 2);
    if (chance(0.1)) mat.schedule = "Routing";
    if (chance(0.1)) mat.version = 1;
    if (chance(0.08)) mat.mrp = "VB";
    if (chance(0.08)) mat.vendors[0].delay = whole(1, 6);
    if (chance(0.1)) mat.make = whole(0, 4);
    if (chance(0.08)) mat.versions[0].from = whole(1, 6);
    if (MATERIALS[m].finished && chance(0.12)) {
      Object.assign(mat, { mrp: "M0", weeks: [0, 0, 0, 0].map(() => whole(0, m ? 300 : 900)) });
    }
  });
  if (hasSite) {
    for (const mat of config.mats) {
      if (chance(0.05)) Object.assign(mat, { source: "X", buy: true });
    }
    changeSite(config, random);
  }
  config.manual = { buy: chance(0.2), make: chance(0.2) };
  return prepareConfig(config);
}

function randomDecision(run, config, t, random) {
  const { whole, chance, pick, share } = random;
  const today = Math.floor(t / DAY);
  const alive = run.orders.filter(
    (order) =>
      order.made <= t &&
      !order.invalid &&
      !(order.dropped <= t && order.dropped != null) &&
      !(order.finishAt <= t && order.finishAt != null),
  );
  const proposals = alive.filter((order) => order.placed == null || order.placed > t);
  const jobs = alive.filter((order) => order.ops);
  const running = jobs.filter((order) => order.startAt != null && order.startAt < t);
  const batches = (run.batches ?? []).filter((batch) => batch.log[0].t <= t);
  const some = (list, count) => [
    ...new Set(Array.from({ length: list.length && count }, () => pick(...list).no)),
  ];
  const byHand = config.manual.buy || config.manual.make;
  const { site } = config;
  if (site && chance(0.6)) {
    const rent = run.rents.at(-1);
    return pick(
      { type: "truck", d: whole(today, Math.min(27, today + 4)) },
      rent?.q
        ? { type: "storage", m: rent.m, q: pick(0, Math.floor(rent.q / 2)) } // give places back
        : { type: "storage", m: pick(0, 0, 6, 6, 1), q: pick(0, 40, 200, 400, 500) },
      { type: "service", line: whole(0, 3) },
    );
  }
  const type = pick("place", "move", "reject", "replan", "sequence", "dispatch", "close", "batch", "batch");
  if (type === "place" || (byHand && chance(0.4))) {
    return {
      type: "place",
      orders: some(
        proposals.filter((order) => order.release <= today + 4),
        20,
      ),
    };
  }
  if (type === "reject") return { type, orders: some(proposals, whole(1, 3)) };
  if (type === "dispatch") return { type, rule: pick("due", "campaign", "antibiotic", "vitamin", "short") };
  if (type === "sequence") {
    const line = whole(0, config.shifts.length - 1);
    const can = jobs.filter(({ ops: [op] }) => op.line === line || op.alt?.line === line);
    return { type, line, orders: some(can, whole(0, 6)) };
  }
  if (type === "move" && proposals.length) {
    const { no, q } = pick(...proposals);
    return { type, order: no, d: whole(today, 27), q: Math.max(1, Math.round(q * (0.3 + share() * 1.5))) };
  }
  if (type === "close" && running.length) return { type, order: pick(...running).no };
  if (type === "batch" && batches.length) {
    return { type, order: pick(...batches).no, action: pick("hold", "hold", "release", "rework", "scrap") };
  }
  const next = structuredClone(config);
  changeRules(next, random);
  if (next.plant && chance(0.5)) {
    next.plant.crew = 1; // people go home while the lines work
  }
  if (site) {
    next.site.forklifts = whole(1, 4);
    next.site.repair.teams = whole(0, 3);
    const sales = next.orders.filter((line) => line.type === 0 && line.d >= today);
    if (sales.length && chance(0.7)) {
      const sale = pick(...sales); // its packs can be on the dock or on the road already
      Object.assign(
        sale,
        pick({ q: Math.ceil(sale.q * 1.5) }, { q: whole(1, sale.q) }, { d: whole(today, 27) }),
      );
    }
  }
  if (config.world) {
    changeBuffers(next, random);
    if (chance(0.03)) {
      next.world.seed++; // always refused
    }
  }
  if (today < 26) {
    const m = next.mats.length > 6 ? pick(0, 6) : 0;
    next.orders.push({ type: pick(0, 0, 1), m, d: whole(today + 1, 27), q: whole(10, 300), locked: true });
  }
  return { type: "replan", config: prepareConfig(next) };
}

/** The same game in a world that differs from some moment on: nothing before it may be different. */
function checkTwin(opening, decisions, run, { whole, pick }) {
  const t = whole(1, 26) * DAY + whole(0, 23) * HOUR + whole(0, 3599);
  const day = Math.floor(t / DAY);
  const world = structuredClone(opening.world);
  let from = t;
  const kind = pick("order", "gap", "stop");
  if (kind === "order") {
    const d = whole(Math.min(27, day + 1), 27);
    from = Math.min(t, d * DAY + 8 * HOUR);
    world.sales.push({ id: "SO-W999", t: from, m: pick(0, 6), d, q: whole(1, 300) });
    world.sales.sort((a, b) => a.t - b.t);
  } else if (kind === "gap") {
    from = day * DAY;
    world.gaps.push({ m: pick(...BOUGHT), v: whole(0, 1), d: day, days: whole(1, 6) });
  } else {
    world.stops.push({ line: whole(1, 2), t });
    world.stops.sort((a, b) => a.t - b.t);
  }
  const inTwin = (config) => ({ ...config, world });
  const list = decisions.map((decision) =>
    decision.config ? { ...decision, config: inTwin(decision.config) } : decision,
  );
  // A later decision may name an order that does not exist there.
  const until = list.filter((decision) => decision.t < from);
  let twin;
  try {
    twin = runFactory(inTwin(opening), { decisions: until });
  } catch (error) {
    assert.match(error.message, REFUSALS, error.stack); // too much for one run, for example
    return;
  }
  const same =
    until.length === list.length ? run : runFactory(opening, { decisions: decisions.slice(0, until.length) });
  assert.equal(past(twin, from), past(same, from), "one more " + kind + " was known before " + from);
  checkRun(twin, (time) => configAt(inTwin(opening), until, time));
}

/** Plays one game and checks the factory after every decision. Returns what happened, for the count. */
function play(number) {
  const random = dice(number);
  const plan = randomOpening(random, number);
  if (number >= WORLD_GAMES) {
    changeBuffers(plan, random);
  }
  const opening = number >= WORLD_GAMES ? addWorld(plan, random) : plan;
  const decisions = [];
  const count = { made: 0, refused: 0 };
  const attempt = (list, capture) => {
    try {
      return runFactory(opening, { decisions: list, capture });
    } catch (error) {
      assert.match(error.message, REFUSALS, error.stack);
      count.refused++;
      return null;
    }
  };
  let run = attempt([]);
  if (!run) {
    return count;
  }
  const check = () => {
    const rules = [opening, ...decisions.map(({ config }) => config)].filter(Boolean);
    const waits = ({ manual, quality }) => manual.buy || manual.make || quality?.onFail === "Ask";
    const automatic = !rules.some(waits) && !decisions.some(({ type }) => type === "batch");
    checkRun(run, (t) => configAt(opening, decisions, t), automatic);
  };
  check();
  let t = 0;
  for (let k = random.whole(2, opening.site ? 6 : 4); k > 0; k--) {
    t = Math.round(t + random.share() * random.share() * 12 * DAY);
    if (random.chance(0.6)) {
      t = Math.max(t, Math.floor(t / DAY) * DAY + random.whole(7, 13) * HOUR); // while the lines are open
    }
    if (t > 27.9 * DAY) {
      break;
    }
    const decision = { t, ...randomDecision(run, configAt(opening, decisions, t), t, random) };
    const next = attempt([...decisions, decision], [t]);
    if (!next) {
      continue;
    }
    count.made++;
    assert.equal(past(next, t), past(run, t), decision.type + " changed what happened before it");
    for (const { id, was, is, later, why } of movedPromises(run, next, t)) {
      const worse = is.late > was.late || (is.day ?? 99) > (was.day ?? 99) || is.left > was.left;
      assert.equal(later, worse, id + " is reported the wrong way round");
      assert.ok(why && !/undefined|null|NaN/.test(why), why);
    }
    decisions.push(decision);
    run = next;
    check();
  }
  if (opening.world) {
    checkTwin(opening, decisions, run, random);
  }
  // Saved, read back and run again, it is the same factory.
  const game = { opening, decisions };
  const saved = JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  const again = unpackGames(saved).game;
  const middle = Math.min(28 * DAY, t + DAY / 2);
  const [first, second] = [game, again].map((one) =>
    runFactory(one.opening, { decisions: one.decisions, capture: [middle] }),
  );
  assert.equal(second.captured[0].fingerprint, first.captured[0].fingerprint, "changed by saving");
  assert.equal(past(second, 28 * DAY), past(run, 28 * DAY), "another result from the same game");
  return count;
}

/** Runs the games from `first` on. Split over files, because node runs files side by side. */
export function playGames(first, games = Number(process.env.GAMES ?? 8)) {
  const one = process.env.GAME;
  test(`random games from ${one ?? first} keep every rule of the factory`, () => {
    const total = { made: 0, refused: 0 };
    for (let k = 0; k < (one ? 1 : games); k++) {
      const number = Number(one ?? first + k);
      try {
        const { made, refused } = play(number);
        total.made += made;
        total.refused += refused;
      } catch (error) {
        error.message = `Game ${number}: ${error.message}`;
        throw error;
      }
    }
    assert.ok(one || total.made > games, `only ${total.made} decisions were accepted`);
  });
}
