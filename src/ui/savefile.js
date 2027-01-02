import {
  CUSTOMER_NAMES,
  DISPATCH_RULES,
  ELEMENT_NAMES,
  LINE_NAMES,
  MATERIALS,
  SCENARIO_NAMES,
} from "../engine/catalog.js";
import { canCount } from "../engine/drift.js";
import { IMPORT_KINDS } from "../engine/imports.js";
import { lotProblem, prepareConfig } from "../engine/prepare.js";
import { sum } from "../engine/util.js";
import { DAY, DAY_LABELS } from "./format.js";

const WORDS = [
  "20",
  "40",
  "50",
  "PD",
  "VB",
  "DD",
  "M0",
  "EX",
  "FX",
  "WB",
  "MB",
  "F",
  "X",
  "E",
  "A",
  "B",
  "Split",
  "Basic",
  "Routing",
  "Rework",
  "Scrap",
  "Ask",
];
const BATCH_ACTIONS = ["hold", "release", "rework", "scrap"];
/** Two rules had other names while the plant bottled citrus drinks. */
const RENAMED_RULES = { orange: "antibiotic", lemon: "vitamin" };
const CODE = /^[A-Z0-9-]{1,24}$/;

const assertValid = (ok) => {
  if (!ok) {
    throw Error("Not a valid Lineworks file.");
  }
};

/**
 * What a save file and the browser session hold. A checkpoint repeats the opening data and the
 * decisions before it, so each of those is stored once, in `pool`, and referred to by index.
 * `policies` are kept plans, `months` the rows of the month plan. Both are left out when there are none.
 */
export function packGames({ game, base, checkpoints, imports = [], policies = [], months = null }) {
  const pool = [];
  const indexes = new Map();
  const put = (value) => {
    const key = JSON.stringify(value);
    if (!indexes.has(key)) {
      indexes.set(key, pool.push(value) - 1);
    }
    return indexes.get(key);
  };
  const pack = ({ opening, decisions, ...rest }) => ({
    ...rest,
    opening: put(opening),
    decisions: decisions.map((decision) =>
      put(decision.config ? { ...decision, config: put(decision.config) } : decision),
    ),
  });
  const saved = { v: 5, game: pack(game), base: pack(base), checkpoints: checkpoints.map(pack), pool };
  return {
    ...saved,
    ...(imports.length && { imports }),
    ...(policies.length && { policies: policies.map(put) }),
    ...(months && { months }),
  };
}

/** Reads and checks version 5, or version 4 from before decisions existed. Throws if invalid. */
export function unpackGames(saved) {
  if (saved?.v === 4) {
    const [game, base] = [saved.config, saved.base].map((config) => {
      const opening = prepareConfig(config);
      checkConfig(opening);
      return { opening, decisions: [] };
    });
    return { game, base, checkpoints: [], imports: [] };
  }
  assertValid(saved?.v === 5 && Array.isArray(saved.pool) && Array.isArray(saved.checkpoints));
  const configs = new Map();
  const entry = (index) => {
    assertValid(Number.isInteger(index) && saved.pool[index] && typeof saved.pool[index] === "object");
    return saved.pool[index];
  };
  const config = (index) => {
    if (!configs.has(index)) {
      checkConfig(entry(index));
      configs.set(index, entry(index));
    }
    return configs.get(index);
  };
  const decisions = new Map();
  const decision = (index) => {
    if (!decisions.has(index)) {
      const value = entry(index);
      if (Object.hasOwn(RENAMED_RULES, value.rule)) {
        value.rule = RENAMED_RULES[value.rule];
      }
      checkDecision(value);
      decisions.set(index, value.type === "replan" ? { ...value, config: config(value.config) } : value);
    }
    return decisions.get(index);
  };
  const unpack = (packed) => {
    assertValid(Array.isArray(packed?.decisions) && packed.decisions.length <= 2000);
    const list = packed.decisions.map(decision);
    assertValid(list.every((item, k) => !k || item.t >= list[k - 1].t));
    return { opening: config(packed.opening), decisions: list };
  };
  assertValid(saved.checkpoints.length <= 500);
  const imports = saved.imports ?? [];
  assertValid(Array.isArray(imports) && imports.length <= 10);
  imports.forEach(checkImport);
  const { policies, months } = saved;
  assertValid(policies === undefined || (Array.isArray(policies) && policies.length <= 2));
  assertValid(months === undefined || (Array.isArray(months) && months.length === 5));
  months?.forEach(checkMonth);
  return {
    imports,
    ...(policies && { policies: policies.map(config) }),
    ...(months && { months }),
    game: unpack(saved.game),
    base: unpack(saved.base),
    checkpoints: saved.checkpoints.map((point) => {
      assertValid(
        isTime(point?.t) &&
          typeof point.fingerprint === "string" &&
          /^[a-z0-9]{1,20}$/.test(point.fingerprint),
      );
      return { t: point.t, fingerprint: point.fingerprint, ...unpack(point) };
    }),
  };
}

/** The source texts are free text; the page shows them escaped. */
function checkImport(entry) {
  assertValid(entry && Object.hasOwn(IMPORT_KINDS, entry.kind));
  assertValid(typeof entry.text === "string" && entry.text.length <= 200000);
  assertValid(typeof entry.name === "string" && entry.name.length <= 80);
  assertValid([entry.start, entry.at].every((text) => typeof text === "string"));
  assertValid(/^\d{4}-\d\d-\d\d$/.test(entry.start) && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(entry.at));
  assertValid([entry.rows, entry.rejected].every(Number.isInteger));
  assertValid(Array.isArray(entry.steps) && Array.isArray(entry.lines));
  assertValid(entry.mapping && Object.values(entry.mapping).every(Number.isInteger));
}

const isTime = (t) => Number.isFinite(t) && t >= 0 && t <= 28 * DAY;

const FIELDS = {
  place: ["orders"],
  reject: ["orders"],
  move: ["order", "d", "q"],
  replan: ["config"],
  sequence: ["line", "orders"],
  dispatch: ["rule"],
  close: ["order"],
  issue: ["orders"],
  confirm: ["orders"],
  batch: ["order", "action"],
  truck: ["d"],
  storage: ["m", "q"],
  service: ["line"],
  count: ["m"],
};

/** The engine checks whether a decision fits the plan; this checks its form. */
function checkDecision(decision) {
  const { group, ...plain } = decision; // set on decisions made together
  assertValid(group === undefined || (Number.isInteger(group) && group > 0));
  assertValid(isTime(decision.t) && Object.hasOwn(FIELDS, decision.type));
  assertValid(Object.keys(plain).sort().join() === ["t", "type", ...FIELDS[decision.type]].sort().join());
  const { orders = [], order = "NONE", d = 0, q = 1 } = decision;
  assertValid(Array.isArray(orders) && [...orders, order].every((no) => typeof no === "string"));
  assertValid([...orders, order].every((no) => CODE.test(no)));
  assertValid(Number.isInteger(d) && Number.isFinite(q));
  assertValid(decision.type !== "sequence" || (LINE_NAMES[decision.line] && orders.length <= 300));
  assertValid(decision.type !== "service" || (Number.isInteger(decision.line) && LINE_NAMES[decision.line]));
  assertValid(decision.type !== "truck" || (d >= 0 && d <= 27));
  assertValid(
    decision.type !== "storage" ||
      (Number.isInteger(decision.m) &&
        MATERIALS[decision.m]?.finished &&
        Number.isInteger(q) &&
        q >= 0 &&
        q <= 400),
  );
  assertValid(decision.type !== "count" || canCount(decision.m));
  assertValid(decision.type !== "batch" || BATCH_ACTIONS.includes(decision.action));
  assertValid(decision.type !== "dispatch" || Object.hasOwn(DISPATCH_RULES, decision.rule));
}

/** Only known words, codes and plain numbers may enter from a file: texts end up in the page. */
function checkValues(value, key = "") {
  if (typeof value === "string") {
    assertValid(key === "id" ? CODE.test(value) : WORDS.includes(value));
  } else if (typeof value === "number") {
    assertValid(Number.isFinite(value) && value <= 999999 && value >= -1);
  } else if (typeof value === "object") {
    assertValid(value);
    Object.entries(value).forEach(([name, entry]) => checkValues(entry, name));
  }
}

function checkPlant(plant, lines) {
  if (plant === undefined) {
    return;
  }
  const whole = (value, least) => Number.isInteger(value) && value >= least;
  assertValid(whole(plant.crew, 1) && whole(plant.cleaners, 1));
  assertValid(plant.needs?.length === lines && plant.needs.every((people) => whole(people, 0)));
  assertValid(plant.clean?.length === lines && plant.clean.flat(2).length === 4 * lines);
  assertValid(plant.clean.every((rows) => rows.every((row) => row.length === 2 && row.every((h) => h >= 0))));
}

function checkQuality(quality) {
  if (quality === undefined) {
    return;
  }
  const { most, least, hours, failEvery, onFail, reworkHours, rejectEvery, allowance } = quality;
  assertValid([most, least, failEvery, rejectEvery].every(Number.isInteger));
  assertValid(least >= 1 && most >= least && failEvery >= 0);
  assertValid(rejectEvery === 0 || rejectEvery >= 2); // else no vial would ever be good
  assertValid([hours, reworkHours, allowance].every((n) => Number.isFinite(n) && n >= 0));
  assertValid(["Rework", "Scrap", "Ask"].includes(onFail));
}

const between = (value, least, most) => Number.isFinite(value) && value >= least && value <= most;
const whole = (value, least, most) => Number.isInteger(value) && between(value, least, most);
/** An object with exactly these fields. */
const has = (value, names) =>
  assertValid(
    value?.constructor === Object && Object.keys(value).sort().join() === names.split(" ").sort().join(),
  );
/** Two whole numbers, from and to. */
const isRange = (pair, least, most) =>
  Array.isArray(pair) && pair.length === 2 && pair.every((n) => whole(n, least, most)) && pair[0] <= pair[1];

const RATES = "wage kwh kw forklift team repair service truck extra room hold late missing returned";

/** The dock, trucks, technicians and power. See addSite() in scenarios.js for what each value means. */
function checkSite(site, { plant, mats, shifts, limits, customers }) {
  if (site === undefined) {
    return;
  }
  const all = (list, length, test) => Array.isArray(list) && list.length === length && list.every(test);
  const hours = (pair) => all(pair, 2, (hour) => whole(hour, 0, 24)) && pair[0] < pair[1];
  assertValid(plant && mats.length === 11 && shifts.length === 4);
  has(
    site,
    "lanes pallet forklifts minutes hours pickup delivery returns repair power rates" +
      (customers ? " rank" : ""),
  );
  const { pickup, delivery, returns, repair, power, rates } = site;
  has(pickup, "come stay extra room missed");
  has(delivery, "drive window early");
  has(returns, "every days");
  has(repair, "teams after hours service");
  has(power, "limit needs");
  has(rates, RATES);
  assertValid(!customers || all(site.rank, CUSTOMER_NAMES.length, (turn) => whole(turn, 1, 3)));
  assertValid(whole(site.lanes, 1, 24) && whole(site.forklifts, 1, 4) && hours(site.hours));
  assertValid(between(site.minutes, 1, 60) && 2 * site.minutes <= 60 * pickup.stay);
  const onPallets = (m) => MATERIALS[m].finished || MATERIALS[m].level === 3;
  assertValid(
    all(site.pallet, mats.length, (qty, m) => (onPallets(m) ? whole(qty, 1, limits[m]) : qty === 0)),
  );
  assertValid(mats.every(({ stock }, m) => stock <= limits[m])); // as prepareConfig() asks
  assertValid(whole(pickup.come, 0, 24) && whole(pickup.extra, site.hours[0], 24));
  assertValid(between(pickup.stay, 0.5, 6) && pickup.come + pickup.stay <= site.hours[1]);
  assertValid(pickup.extra + pickup.stay <= pickup.come && whole(pickup.room, 1, 24));
  assertValid(Array.isArray(pickup.missed) && new Set(pickup.missed).size === pickup.missed.length);
  assertValid(pickup.missed.every((day) => whole(day, 0, 27) && day % 7 < 5));
  assertValid(between(delivery.drive, 0, 24) && hours(delivery.window) && whole(delivery.early, 0, 7));
  assertValid((returns.every === 0 || whole(returns.every, 2, 999)) && whole(returns.days, 1, 14));
  assertValid(whole(repair.teams, 0, 4) && between(repair.hours, 0.5, 48));
  assertValid(all(repair.after, shifts.length, (after) => after === 0 || between(after, 5, 999)));
  assertValid(between(repair.service, 0.5, repair.hours));
  assertValid(whole(power.limit, 1, 9999) && all(power.needs, shifts.length, (kw) => whole(kw, 0, 9999)));
  assertValid(Object.values(rates).every((rate) => between(rate, 0, 9999)));
}

const hourText = (hour) => String(hour).padStart(2, "0") + ":00";

/**
 * The rules of checkSite() that several fields share, told in words the player can act on. The desk asks before
 * a run, so that every run from the page can be saved. The engine itself also plays such days.
 */
export function checkHours({ minutes, hours, pickup, returns, repair }) {
  const { come, extra, stay } = pickup;
  const [open, close] = hours;
  const refuse = (what) => {
    throw Error(what);
  };
  if (open >= close) {
    refuse("The dock closes before it opens. Enter a later hour for closing.");
  }
  if (come + stay > close) {
    refuse(
      `The truck must leave before the dock closes at ${hourText(close)}. Let it come earlier or stay shorter.`,
    );
  }
  if (extra < open) {
    refuse(`The second truck cannot come before the dock opens at ${hourText(open)}.`);
  }
  if (extra + stay > come) {
    refuse(
      `The second truck must leave before the regular one comes at ${hourText(come)}. Let it come earlier or stay shorter.`,
    );
  }
  if (2 * minutes > 60 * stay) {
    refuse("A truck must stay long enough for two moves of a forklift.");
  }
  if (repair.after.some((after) => after > 0 && after < 5)) {
    refuse("A line runs at least 5 hours between two repairs. Enter 5 or more, or 0 for never.");
  }
  if (repair.service > repair.hours) {
    refuse("A service cannot take longer than a repair.");
  }
  if (returns.every === 1) {
    refuse("At most one pallet in two can come back. Enter 2 or more, or 0 for never.");
  }
}

/** The buffer of a bought material. Its values may stay when the MRP type is changed back. */
function checkBuffer({ mrp, source, buffer }, material) {
  assertValid(mrp !== "DD" || (buffer && source === "F"));
  if (buffer === undefined) {
    return;
  }
  assertValid(MATERIALS[material].level === 3);
  has(buffer, "use factor spread cycle");
  assertValid(between(buffer.use, 0.01, 99999) && between(buffer.factor, 0.1, 2));
  assertValid(between(buffer.spread, 0, 2) && whole(buffer.cycle, 1, 14));
}

/**
 * What happens outside the plant; see world.js. The lists are checked by themselves, not drawn again:
 * a file from before a change of the draw keeps its world.
 */
function checkWorld({ world, site, orders, customers }) {
  if (world === undefined) {
    return;
  }
  assertValid(site);
  has(world, "seed dial sales gaps stops");
  const { seed, dial, sales, gaps, stops } = world;
  has(
    dial,
    "demand swing level notice gapOf gapChance gapDays gapFrom stops missed" +
      (customers ? " customers" : ""),
  );
  const list = (value, most) => assertValid(Array.isArray(value) && value.length <= most);
  const isProduct = (m) => whole(m, 0, MATERIALS.length - 1) && !!MATERIALS[m].finished;
  const isBought = (m) => whole(m, 0, MATERIALS.length - 1) && MATERIALS[m].level === 3;
  assertValid(whole(seed, 1, 9999));
  list(dial.demand, 100);
  assertValid(
    dial.demand.length &&
      dial.demand.every(
        (line) =>
          Array.isArray(line) &&
          line.length === 3 &&
          isProduct(line[0]) &&
          whole(line[1], 0, 27) &&
          whole(line[2], 1, 9999),
      ),
  );
  assertValid(whole(dial.swing, 0, 90) && whole(dial.level, 0, 50) && isRange(dial.notice, 0, 27));
  list(dial.gapOf, 5);
  assertValid(dial.gapOf.every(isBought) && new Set(dial.gapOf).size === dial.gapOf.length);
  list(dial.gapChance, 2);
  assertValid(dial.gapChance.length === 2 && dial.gapChance.every((chance) => whole(chance, 0, 100)));
  assertValid(isRange(dial.gapDays, 1, 14) && whole(dial.gapFrom, 0, 3));
  assertValid(whole(dial.stops, 0, 5) && whole(dial.missed, 0, 5));

  if (customers) {
    list(dial.customers, CUSTOMER_NAMES.length);
    assertValid(dial.customers.length === CUSTOMER_NAMES.length);
    assertValid(
      dial.customers.every((share) => whole(share, 0, 100)) && sum(dial.customers, (n) => n) === 100,
    );
  }

  list(sales, 100);
  const taken = new Set(orders.map(({ id }) => id));
  sales.forEach((sale, k) => {
    has(sale, "id t m d q" + (customers ? " c" : ""));
    assertValid(!customers || isCustomer(sale.c));
    const { id, t, m, d, q } = sale;
    assertValid(typeof id === "string" && /^SO-W\d{1,3}$/.test(id) && !taken.has(id));
    taken.add(id);
    assertValid(isProduct(m) && whole(d, 0, 27) && whole(q, 1, 99999));
    assertValid(whole(t, k ? sales[k - 1].t : 0, d * DAY + 8 * 3600)); // known on the due day at the latest
  });
  list(gaps, 40);
  for (const gap of gaps) {
    has(gap, "m v d days");
    assertValid(isBought(gap.m) && whole(gap.v, 0, 1) && whole(gap.d, 0, 27) && whole(gap.days, 1, 14));
  }
  list(stops, 5);
  stops.forEach((stop, k) => {
    has(stop, "line t");
    assertValid(whole(stop.line, 1, 2) && whole(stop.t, k ? stops[k - 1].t : 0, 28 * DAY - 1));
  });
}

const isCustomer = (c) => whole(c, 0, CUSTOMER_NAMES.length - 1);

/** Who buys, at what price and with what fees. Only together with a site. */
function checkCustomers({ customers, site, orders }) {
  if (customers === undefined) {
    assertValid(orders.every(({ c }) => c === undefined));
    return;
  }
  assertValid(site && Array.isArray(customers) && customers.length === CUSTOMER_NAMES.length);
  const isRate = (rate) => between(rate, 0, 9999);
  for (const customer of customers) {
    has(customer, "price late missing");
    has(customer.price, "0 6"); // the two products
    assertValid([...Object.values(customer.price), customer.late, customer.missing].every(isRate));
  }
  assertValid(orders.every(({ c, type }) => c === undefined || (type === 0 && isCustomer(c))));
}

/** One row of the month plan; see months.js. */
function checkMonth(row) {
  has(row, "volume make mix hours crew");
  const { volume, make, mix, hours, crew } = row;
  assertValid(whole(volume, 0, 200000) && (make === null || whole(make, 0, 200000)));
  assertValid(whole(mix, 0, 100) && between(hours, 1, 24) && Number.isInteger(2 * hours));
  assertValid(whole(crew, 1, 60));
}

/** A plain number from 0. Missing values and texts are not. */
const isAmount = (value) => Number.isFinite(value) && value >= 0;

/** Throws unless planning data has the structure the engine and the screens expect. */
/** Records that drift, see drift.js. Nothing else that is hidden can be in a file. */
function checkHidden({ hidden, mats }) {
  if (hidden === undefined) {
    return;
  }
  has(hidden, "seed countHours losses");
  assertValid(whole(hidden.seed, 1, 999999) && between(hidden.countHours, 0.25, 8));
  assertValid(Array.isArray(hidden.losses) && hidden.losses.length <= 200);
  for (const loss of hidden.losses) {
    has(loss, "t m q");
    assertValid(isTime(loss.t) && canCount(loss.m) && mats[loss.m] && between(loss.q, 0, 99999));
  }
}

export function checkConfig(config) {
  assertValid(Array.isArray(config.limits) && Array.isArray(config.mats));
  // Without a site only made materials have a store of their own; the others have no limit (null).
  // The world is checked by itself: its times are larger than any other number.
  checkValues({ ...config, world: undefined, hidden: undefined, limits: config.limits.filter((limit) => limit !== null) });
  const count = config.mats.length;
  assertValid(count === (config.scene >= 4 ? 11 : 6));
  const known = (material) => Number.isInteger(material) && material >= 0 && material < count;
  assertValid(config.shifts.length === (config.scene >= 5 ? 4 : 3) && !(config.orders.length > 300));
  assertValid(Number.isInteger(config.scene) && SCENARIO_NAMES[config.scene]);
  config.shifts.forEach(({ hours, out, span }) => {
    assertValid(isAmount(hours) && hours >= 1 && hours <= 24 && Number.isInteger(out) && isAmount(span));
  });
  config.mats.forEach((mat, material) => {
    assertValid([mat.back ?? 0, mat.ahead ?? 0].every((n) => Number.isInteger(n) && n >= 0 && n < 28));
    assertValid(mat.mrp !== "M0" || (MATERIALS[material].finished && mat.weeks));
    assertValid(
      mat.weeks === undefined ||
        (Array.isArray(mat.weeks) &&
          mat.weeks.length === 4 &&
          mat.weeks.every((qty) => Number.isInteger(qty) && qty >= 0)),
    );
    assertValid([mat.stock, mat.quality, mat.ss, mat.rop, mat.lead, mat.make].every(isAmount));
    assertValid(isAmount(mat.size) && mat.size >= 1);
    assertValid(["PD", "VB", "DD", "M0"].includes(mat.mrp) && ["EX", "FX", "WB", "MB"].includes(mat.lot));
    assertValid(
      mat.strategy === undefined ||
        (MATERIALS[material].finished && ["40", "20", "50"].includes(mat.strategy)),
    );
    const { least = 0, most = 0, round = 0, early = 0, fence = 0 } = mat;
    assertValid([least, most, round].every((n) => whole(n, 0, 99999)) && !lotProblem(mat));
    assertValid(whole(early, 0, 10) && whole(fence, 0, 20));
    checkBuffer(mat, material);
    mat.vendors.forEach((vendor) => {
      assertValid([vendor.price, vendor.lead, vendor.delay, vendor.from, vendor.to].every(isAmount));
    });
    assertValid(mat.versions.length === 2 && mat.vendors.length === 2 && mat.versions[mat.version]);
    assertValid([undefined, true, false].includes(mat.anyVersion));
    mat.versions.forEach((version) => {
      assertValid(version.ops.length && !(version.ops.length > 4));
      const line = ({ line, rate, setup }) =>
        config.shifts[line] && isAmount(rate) && rate >= 1 && isAmount(setup);
      assertValid(
        version.ops.every((op) => line(op) && isAmount(op.wait) && (op.alt === undefined || line(op.alt))),
      );
      assertValid(
        !version.bom.some(
          (item) =>
            !known(item.m) || MATERIALS[item.m].level <= MATERIALS[material].level || !isAmount(item.q),
        ),
      );
    });
  });
  assertValid(
    !config.orders.some(
      (order) => !ELEMENT_NAMES[order.type] || !known(order.m) || !DAY_LABELS[order.d] || !(order.q > 0),
    ),
  );
  assertValid(config.limits.length === (config.site ? 11 : count > 6 ? 9 : 3));
  assertValid(
    config.limits.every((limit, material) =>
      MATERIALS[material].store || config.site
        ? Number.isInteger(limit) && limit >= 1 && limit <= 99999
        : limit === null,
    ),
  );
  checkPlant(config.plant, config.shifts.length);
  checkQuality(config.quality);
  checkSite(config.site, config);
  checkCustomers(config);
  checkWorld(config);
  checkHidden(config);
  assertValid([config.manual?.buy, config.manual?.make].every((choice) => typeof choice === "boolean"));
  const { issue, confirm } = config.manual;
  assertValid([issue, confirm].every((choice) => choice === undefined || typeof choice === "boolean"));
  // Line ids are never reused, so the counter must be past all of them.
  const ids = config.orders.map((line) => line.id);
  assertValid(ids.every((id) => typeof id === "string") && new Set(ids).size === ids.length);
  assertValid(ids.every((id) => !/^[A-Z]{2}-\d+$/.test(id) || Number(id.slice(3)) <= config.lastLine));
}
