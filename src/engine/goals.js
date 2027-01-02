// When a goal counts. A trophy is for a plan: what the planner may decide is free, what the plant is given (its
// opening stock, its suppliers' terms, the trouble of the scenario) has to stay as it came. Only reads.
import { ELEMENT_NAMES, MATERIALS, UNITS } from "./catalog.js";
import { prepareConfig } from "./prepare.js";
import { createScenario } from "./scenarios.js";
import { futures, inFuture } from "./study.js";
import { clone, dice, formatNumber, sum, times } from "./util.js";

/** Percent on time, per scenario. The Sandbox has no goal. */
export const SERVICE_GOALS = [0, 94, 90, 90, 95, 90, 90, 90, 90, 90];

/** What the plan may cost, in euros: see planCost(). Around-the-clock work does not fit in. */
export const BUDGETS = [0, 36500, 32000, 32000, 33500, 36000, 38000, 65000, 62000, 62000];

/**
 * What a plan has to earn, in euros, where customers have prices. There it takes the place of the budget for the
 * second star, and the third star asks for it on average too. Two vial suppliers alone do not reach it.
 */
export const MARGIN_GOALS = { 9: 30000 };

const WAGE = 28; // per person and hour, as in the scenarios with a dock
const PEOPLE = [1, 2, 2, 1]; // per line, where the scenario has no crew of its own

/** What it costs to enlarge a store where there is no dock: once to rebuild it, and per place, by level. */
export const REBUILD = 1000;
const PLACE = [10, 1.5, 3]; // a pack, a vial, a gram of bulk
export const placePrice = (m) => PLACE[MATERIALS[m].level];

/** Larger stores than the scenario has. They are fixed once the plant runs. A smaller one gives nothing back. */
export function roomCost({ scene, site, limits }) {
  if (site) {
    return 0; // there, stores are given and more places are rented
  }
  return sum(scenarioOf(scene).limits, (given, m) => {
    const more = given == null ? 0 : limits[m] - given;
    return more > 0 ? REBUILD + more * placePrice(m) : 0;
  });
}

/** What a lot at high speed costs where there is no dock. Per lot, so that larger lots pay less for the speed. */
export const FAST_LOT = 100;

/** Started lots of the high-speed version, whoever chose it: the plan, MRP or a replan. */
export const fastCost = ({ config, orders }) =>
  config.site ? 0 : FAST_LOT * orders.filter(({ version, startAt }) => version === 1 && startAt != null).length;

/** What a plan costs: the whole bill where there is a dock, else purchases, paid hours, larger stores and fast lots. */
export function planCost(run) {
  const { kpi, config, capacity } = run;
  if (config.site) {
    return kpi.siteCost;
  }
  const { plant } = config;
  const hours = plant
    ? plant.crew * sum(capacity[0], (_, day) => Math.max(...capacity.map((days) => days[day])))
    : sum(capacity, (days, line) => PEOPLE[line] * sum(days, (open) => open));
  return kpi.cost + hours * WAGE + roomCost(config) + fastCost(run);
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const without = (object, ...keys) =>
  object && Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/** Reservations and receipts are given, as sales are. Forecast, proposals and process orders belong to the planner. */
const GIVEN_LINES = ["Reservation", "Purchase order", "Stock transfer", "Shipping notice"].map((name) =>
  ELEMENT_NAMES.indexOf(name),
);

const REQUISITION = ELEMENT_NAMES.indexOf("Purchase req.");

/** Given lines, and a purchase the player fixed on a day on which no supplier could deliver it. */
const isGivenLine = ({ type, m, d, locked }, { mats }) =>
  GIVEN_LINES.includes(type) ||
  (type === REQUISITION && locked && d < Math.min(...mats[m].vendors.map(({ lead }) => lead)));

/** What a piece is worth: the first supplier's price, or its recipe at those prices. */
function worth({ mats }, m) {
  const bom = mats[m].versions[0].bom;
  return MATERIALS[m].level === 3 || !bom.length
    ? mats[m].vendors[0].price
    : sum(bom, (item) => item.q * worth({ mats }, item.m));
}

/**
 * What is not as the scenario gave it, one entry per thing: { key, name, bribe, risk }. The last two are for the
 * hidden mode: what it costs to look away, in euros, and how many of 100 points it adds to the suspicion.
 */
function changesIn(given, config) {
  const list = [];
  const add = (key, name, bribe, risk) => list.push({ key, name, bribe: Math.round(bribe), risk: Math.round(risk) });
  const check = (key, name, read, bribe, risk) => {
    if (!same(read(given), read(config))) {
      add(key, name, bribe, risk);
    }
  };
  given.mats.forEach((old, m) => {
    const mat = config.mats[m];
    const { name } = MATERIALS[m];
    const more = mat.stock + mat.quality - old.stock - old.quality;
    if (more || !same([old.stock, old.quality, old.release], [mat.stock, mat.quality, mat.release])) {
      const value = Math.max(0, more) * worth(given, m);
      const text = more ? `, ${formatNumber(Math.abs(more))} ${UNITS[m]} ${more > 0 ? "more" : "fewer"}` : "";
      add("stock." + m, `${name}: opening stock${text}`, value / 2, 10 + value / 60);
    }
    const read = (find) => (source) => find(source.mats[m]);
    check("recipe." + m, `${name}: recipe`, read(({ versions }) =>
      versions.map(({ bom, ops }) => [bom, ops])), 1200, 30);
    check("terms." + m, `${name}: terms of the suppliers`, read(({ lead, vendors }) =>
      [lead, vendors.map((vendor) => without(vendor, "allowed"))]), 800, 25);
  });
  given.shifts.forEach((_, line) => {
    check("stop." + line, "The planned stop of a line", ({ shifts }) =>
      shifts[line].out < 0 ? null : [shifts[line].out, shifts[line].span], 1500, 35);
  });
  check("plant", "Cleaning and people per line", ({ plant }) => without(plant, "crew"), 1200, 30);
  check("quality", "Tests and rejects", ({ quality }) => without(quality, "most", "least"), 1500, 35);
  check("customers", "Prices and fees of the customers", ({ customers }) => customers, 1500, 35);
  check("site", "Dock, power and prices", ({ site }) =>
    site && { ...without(site, "forklifts", "rank"), repair: without(site.repair, "teams"), pickup: without(site.pickup, "missed") },
    1200, 30);
  if (given.site) {
    check("rooms", "Size of the stores", ({ limits }) => limits, 600, 15);
  }
  const lines = ({ orders }) =>
    orders
      .filter((line) => isGivenLine(line, given))
      .map(({ type, m, d, q, c }) => JSON.stringify([type, m, d, q, c]))
      .sort();
  if (!same(given.world, config.world)) {
    add("world", "The future", 1500, 35); // its orders and trucks come from it
    return list;
  }
  check("trucks", "Trucks that stay away", ({ site }) => site?.pickup.missed, 1500, 35);
  if (!same(lines(given), lines(config))) {
    add("receipts", "Deliveries and reservations", 1500, 35);
  }
  return list;
}

const kept = new Map(); // the scenarios as they came
function scenarioOf(scene) {
  if (!kept.has(scene)) {
    kept.set(scene, prepareConfig(createScenario(scene)));
  }
  return kept.get(scene);
}

/** What the player changed that was not theirs to change, over the opening plan and every replan. */
export function bentRules({ opening, decisions = [] }) {
  const configs = [opening, ...decisions.flatMap(({ config }) => (config ? [config] : []))];
  const found = new Map();
  for (const config of configs) {
    for (const entry of changesIn(scenarioOf(opening.scene), config)) {
      const known = found.get(entry.key);
      if (!known || known.risk < entry.risk) {
        found.set(entry.key, entry);
      }
    }
  }
  return [...found.values()];
}

/** The same plan with everything put back that is given. The planner's own settings stay. */
export function asGiven(config) {
  const given = clone(scenarioOf(config.scene));
  const copy = clone(config);
  copy.mats.forEach((mat, m) => {
    const old = given.mats[m];
    const { stock, quality, release, lead, versions } = old;
    Object.assign(mat, { stock, quality, release, lead });
    mat.versions.forEach((version, k) => Object.assign(version, { bom: versions[k].bom, ops: versions[k].ops }));
    mat.vendors = old.vendors.map((vendor, k) => ({ ...vendor, allowed: mat.vendors[k].allowed }));
  });
  copy.shifts.forEach((shift, line) => {
    const { out, span } = given.shifts[line];
    Object.assign(shift, { out, span });
  });
  if (given.plant) {
    copy.plant = { ...given.plant, crew: copy.plant.crew };
  }
  if (given.quality) {
    copy.quality = { ...given.quality, most: copy.quality.most, least: copy.quality.least };
  }
  if (given.customers) {
    copy.customers = given.customers;
  }
  if (given.site) {
    const { forklifts, rank, repair } = copy.site;
    copy.site = { ...given.site, forklifts, ...(rank && { rank }), repair: { ...given.site.repair, teams: repair.teams } };
    copy.limits = given.limits;
  }
  if (given.world) {
    copy.world = given.world;
  }
  const isGiven = (line) => line.type === 0 || isGivenLine(line, given);
  copy.orders = [...given.orders.filter(isGiven), ...copy.orders.filter((line) => !isGiven(line))];
  return copy;
}

/** True if every customer order of the scenario is still there. In a world they come with its future. */
function keepsSales({ opening }) {
  const list = ({ orders }) =>
    orders.filter(({ type }) => type === 0).map(({ m, d, q, c }) => JSON.stringify([m, d, q, c]));
  const now = list(opening);
  return list(scenarioOf(opening.scene)).every((line) => {
    const at = now.indexOf(line);
    now.splice(at, at < 0 ? 0 : 1);
    return at >= 0;
  });
}

/**
 * How a played game stands against the goal of its scenario:
 * { goal, service, cost, rooms, fast, budget, margin, marginGoal, isOnTime, isInBudget, isPaying, bent,
 * keepsSales, isWon }. null in the Sandbox and where records drift. isOnTime is the figure alone; isWon says that it counts. isPaying is the second
 * star: the margin where the scenario has a goal for it (else marginGoal is null), the budget elsewhere.
 */
export function standing(game, run) {
  const { scene, hidden } = game.opening;
  if (!scene || hidden) {
    return null;
  }
  const { service } = run.kpi;
  const cost = planCost(run);
  const bent = bentRules(game);
  const sales = keepsSales(game);
  const isOnTime = service != null && service >= SERVICE_GOALS[scene];
  const isInBudget = cost <= BUDGETS[scene];
  const margin = run.kpi.margin ?? null;
  const marginGoal = MARGIN_GOALS[scene] ?? null;
  return {
    goal: SERVICE_GOALS[scene],
    service,
    cost,
    rooms: roomCost(run.config), // the part of the cost for larger stores
    fast: fastCost(run), // and for lots at high speed
    budget: BUDGETS[scene],
    margin,
    marginGoal,
    isOnTime,
    isInBudget,
    isPaying: marginGoal == null ? isInBudget : margin >= marginGoal,
    bent,
    keepsSales: sales,
    isWon: isOnTime && sales && !bent.length && !run.issues.length,
  };
}

const SWING = 20; // percent, one customer order

/**
 * The 20 other months a plan has to stand: other futures where the scenario has them, else months in which every
 * customer order is up to 20% smaller or larger. Decisions by hand belong to one future, so they stay out there.
 */
export function otherMonths({ opening, decisions = [] }) {
  if (opening.world) {
    return futures(20, true).map((seed) => ({ config: inFuture(opening, seed), decisions: [] }));
  }
  return times(20, (k) => {
    const config = clone(opening);
    const next = dice(k + 1, "orders");
    for (const line of config.orders.filter(({ type }) => type === 0)) {
      line.q = Math.max(1, Math.round(line.q * (1 + (SWING * (2 * next() - 1)) / 100)));
    }
    return { config, decisions };
  });
}

/** The margin of a scorecard as the screens show it: sales less the bill. Compare also takes off the stock used up. */
export const billMargin = ({ margin, lines }) => margin + lines.used;

const reaches = (values, goal) => values.length > 1 && sum(values, (value) => value) / values.length >= goal;

/** The third star: on average the same plan reaches the goal in the other months too, and the margin if it has one. */
export const holdsUp = (services, goal, margins = [], marginGoal = null) =>
  reaches(services, goal) && (marginGoal == null || reaches(margins, marginGoal));

/**
 * The hidden mode: the same game, but bent rules have a price instead of being refused. `pocket` is what is
 * left of the budget after the bill and the bribes. At 100 points of suspicion the inspector comes.
 */
export function crookedDeal({ bent, cost, budget, isOnTime, keepsSales: sales }) {
  const bribes = sum(bent, ({ bribe }) => bribe);
  const risk = sum(bent, (entry) => entry.risk);
  const isRaided = risk >= 100;
  return {
    bribes,
    risk,
    isRaided,
    pocket: Math.round(budget - cost - bribes),
    isDone: isOnTime && sales && bent.length > 0 && !isRaided,
  };
}
