import { CUSTOMER_NAMES, ELEMENT_NAMES, LINE_NAMES, MATERIALS, UNITS } from "./catalog.js";
import { runFactory } from "./simulate.js";
import { clone, formatNumber, hashText, sum, times } from "./util.js";
import { drawWorld, withWorld } from "./world.js";

/**
 * Compares plans over many futures. One run can be luck, so every plan is played in the same futures
 * and only the differences count. The number of futures is chosen before the start, and nothing is said
 * about the result before all of them are played: else a player would stop when he likes the answer.
 */

const FORECAST = 1;
const EPS = 1e-9;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const name = (m) => MATERIALS[m].name;
const without = (object, ...keys) =>
  object && Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

export const COUNTS = [10, 20, 30];

/** The futures 1, 2, 3... or, to check a result on others, 101, 102, 103... */
export const futures = (count, fresh = false) => times(count, (k) => (fresh ? 101 : 1) + k);

// ---- Which plans can be compared ----

/** The order lines of one type and material. Their ids say nothing about the plant. */
const linesOf = ({ orders }, type, m) =>
  orders
    .filter((line) => line.type === type && line.m === m)
    .map((line) => [line.d, line.q, without(line, "id", "d", "q")])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const quantity = (list) => sum(list, ([, q]) => q);

/** What differs between two plants, or null. A plan may only change what a planner decides. */
function otherPlant(base, plan) {
  if (base.mats.length !== plan.mats.length) {
    return "the products differ";
  }
  const differ = (read) => !same(read(base), read(plan));
  const each = (list, find) => {
    for (let k = 0; k < list.length; k++) {
      const what = find(k);
      if (what) {
        return what;
      }
    }
    return null;
  };
  const material = (m) => {
    const differs = (...keys) => keys.some((key) => differ(({ mats }) => mats[m][key]));
    const type = ELEMENT_NAMES.findIndex(
      (_, k) => k !== FORECAST && differ((config) => linesOf(config, k, m)),
    );
    if (type >= 0) {
      return `the lines of type ${ELEMENT_NAMES[type]} for ${name(m)} differ`;
    }
    if (differs("stock", "quality", "release")) {
      return `the opening stock of ${name(m)} differs`;
    }
    if (differs("lead")) {
      return `the delivery time of ${name(m)} differs`; // the engine takes it as the real one
    }
    if (differs("versions")) {
      return `the recipe of ${name(m)} differs`;
    }
    const vendor = [0, 1].find((v) => differ(({ mats }) => without(mats[m].vendors[v], "allowed")));
    if (vendor !== undefined) {
      return `supplier ${"AB"[vendor]} of ${name(m)} differs`;
    }
    return differ(({ limits }) => limits[m] ?? null) ? `the store for ${name(m)} differs` : null;
  };
  const siteOf = ({ site }) =>
    site && {
      ...without(without(site, "forklifts"), "rank"),
      repair: without(site.repair, "teams"),
      pickup: without(site.pickup, "missed"),
    };
  return (
    each(base.mats, material) ??
    (base.shifts.length !== plan.shifts.length ? "the number of lines differs" : null) ??
    each(base.shifts, (k) =>
      differ(({ shifts }) => [shifts[k].out, shifts[k].span])
        ? `the planned stop of ${LINE_NAMES[k]} differs`
        : null,
    ) ??
    (differ(({ plant }) => without(plant, "crew")) ? "cleaning or the people per line differ" : null) ??
    (differ(({ quality }) => without(quality, "most", "least")) ? "the rules for quality differ" : null) ??
    (differ(({ customers }) => customers) ? "the prices and fees of the customers differ" : null) ??
    (differ(siteOf) ? "the dock, the trucks or the prices differ" : null) ??
    (differ(({ world }) => world?.dial) ? "the customers and suppliers they are drawn from differ" : null)
  );
}

/** Refuses two plans that do not start from the same plant: a text, or null if they can be compared. */
export function sameStart(base, plan) {
  const what = otherPlant(base, plan);
  return what && `These are not two plans for the same plant: ${what}.`;
}

const MRP = { PD: "Demand", VB: "Reorder point", DD: "Buffer", M0: "Weekly quantities" };
const yes = (value) => (value ? "yes" : "no");
const list = (values) => (values ? values.map(formatNumber).join(" / ") : "none");

const hasLimits = ({ lot, mrp }) => lot !== "FX" && mrp !== "M0";

/** What a planner sets per material: the name on the screen, its value as a text, and when it is used. */
const SETTINGS = [
  ["", ({ mrp }) => MRP[mrp]],
  ["buffer, average use", ({ buffer }) => formatNumber(buffer.use), ({ mrp }) => mrp === "DD"],
  ["buffer, lead time factor", ({ buffer }) => formatNumber(buffer.factor), ({ mrp }) => mrp === "DD"],
  ["buffer, extra", ({ buffer }) => formatNumber(buffer.spread), ({ mrp }) => mrp === "DD"],
  ["buffer, days between orders", ({ buffer }) => formatNumber(buffer.cycle), ({ mrp }) => mrp === "DD"],
  ["reorder point", ({ rop }) => formatNumber(rop), ({ mrp }) => mrp === "VB"],
  ["weekly quantities", ({ weeks }) => list(weeks), ({ mrp }) => mrp === "M0"],
  ["safety stock", ({ ss }) => formatNumber(ss)],
  ["lot size", ({ lot }) => ({ EX: "Lot-for-lot", FX: "Fixed", WB: "Weekly", MB: "Monthly" })[lot]],
  ["smallest lot", ({ least = 0 }) => formatNumber(least), hasLimits],
  ["largest lot", ({ most = 0 }) => (most ? formatNumber(most) : "none"), hasLimits],
  ["rounding value", ({ round = 0 }) => formatNumber(round), hasLimits],
  ["safety time", ({ early = 0 }) => formatNumber(early) + " workdays", ({ mrp }) => mrp === "PD"],
  ["time fence", ({ fence = 0 }) => formatNumber(fence) + " workdays", ({ mrp }) => mrp === "PD"],
  ["fixed lot size", ({ size }) => formatNumber(size), ({ lot }) => lot === "FX"],
  ["procurement", ({ source }) => ({ E: "In-house", F: "External", X: "Both" })[source]],
  ["external preferred", ({ buy }) => yes(buy), ({ source }) => source === "X"],
  ["forecast window, days earlier", ({ back = 0 }) => formatNumber(back)],
  ["forecast window, days later", ({ ahead = 0 }) => formatNumber(ahead)],
  ["production time", ({ make }) => formatNumber(make) + " days"],
  ["scheduling", ({ schedule }) => schedule],
  ["production version", ({ version, anyVersion }) => (anyVersion ? "by date and lot size" : "AB"[version])],
  ["source list", ({ allocation }) => (allocation === "Split" ? "Quota" : "Supplier " + allocation)],
  [
    "quota of supplier A",
    ({ quota }) => formatNumber(quota) + "%",
    ({ allocation }) => allocation === "Split",
  ],
  ["vendor lead times", ({ usePIR }) => yes(usePIR)],
  ["supplier A approved", ({ vendors }) => yes(vendors[0].allowed)],
  ["supplier B approved", ({ vendors }) => yes(vendors[1].allowed)],
];

/**
 * What differs from the baseline, one text each: "Empty vial: Buffer instead of Demand". A value that
 * only one plan uses belongs to that change, and one that no plan uses, such as a reorder point under
 * another MRP type, is not a difference.
 */
export function describePlan(base, plan) {
  const texts = [];
  const compare = (what, now, before) => {
    if (now !== before) {
      texts.push(`${what} ${now} instead of ${before}`);
    }
  };
  plan.mats.forEach((mat, m) => {
    const before = base.mats[m];
    for (const [label, read, isUsed = () => true] of SETTINGS) {
      if (isUsed(mat) && isUsed(before)) {
        compare(`${name(m)}:${label && " " + label}`, read(mat), read(before));
      }
    }
    const [now, old] = [plan, base].map((config) => linesOf(config, FORECAST, m));
    if (!same(now, old)) {
      const [total, was] = [quantity(now), quantity(old)];
      if (total === was) {
        texts.push(`${name(m)}: the same forecast in total, on other days`);
      } else {
        const unit = " " + UNITS[m];
        compare(`${name(m)}: forecast`, formatNumber(total) + unit, formatNumber(was) + unit);
      }
    }
  });
  plan.shifts.forEach(({ hours, weekend }, k) => {
    compare(`${LINE_NAMES[k]}:`, hours + " h a day", base.shifts[k].hours + " h a day");
    compare(`${LINE_NAMES[k]}: weekend work`, yes(weekend), yes(base.shifts[k].weekend));
  });
  const counted = [
    ["Crew:", ({ plant }) => plant?.crew],
    ["Largest batch:", ({ quality }) => quality?.most],
    ["Smallest batch:", ({ quality }) => quality?.least],
    ["Forklifts:", ({ site }) => site?.forklifts],
    ["Technicians:", ({ site }) => site?.repair.teams],
    ...CUSTOMER_NAMES.map((who, c) => [`${who}: turn`, ({ site }) => site?.rank?.[c]]),
  ];
  counted.forEach(([what, read]) => compare(what, read(plan), read(base)));
  return texts;
}

/** Shown with more than one difference. */
export const JOINT_EFFECT = "This shows their joint effect, not which one did it.";

/** A text if these plans cannot be compared, else null. The first config is the baseline. */
export function refusePlans([base, ...plans]) {
  const refused = plans.map((plan) => sameStart(base, plan)).find(Boolean);
  if (refused) {
    return refused;
  }
  if (!base.world) {
    return "This scenario has only one future.";
  }
  return plans.some((plan) => describePlan(base, plan).length)
    ? null
    : "Both plans are the same. Change a setting and plan production, or set a baseline.";
}

// ---- Playing ----

/** Plays one plan in one future and keeps the plain numbers only: a whole run takes tens of megabytes. */
export function playCard(config, scorecard, decisions = []) {
  try {
    const run = runFactory(config, { decisions });
    return { card: { made: run.kpi.packed, ...(config.site ? scorecard(run) : { service: run.kpi.service }) } };
  } catch (error) {
    return { error: error.message };
  }
}

/** One plan in one future. Decisions by hand belong to one future, so everything is automatic. */
export function inFuture(config, seed) {
  const plan = withWorld(config, drawWorld(config.world.dial, seed));
  plan.manual = { buy: false, make: false };
  return plan;
}

/**
 * A study: which run comes next, and the result once all are played. It plays nothing itself, so the
 * same study works with a worker and without.
 *
 * plans: [{ name, config }], the first one is the baseline. seeds: see futures(). cache: a Map that
 * outlives the study; a plan that is added later then plays alone.
 *
 *   next()             { key, config, seed, plan } to give to playCard(), or null when nothing is left. The
 *                      same one again until its answer is there: "Stop" just stops asking, "Continue" asks.
 *   take(key, answer)  the { card } or { error } of that run
 *   progress()         { run, total } for "Run 9 of 40", without the runs that were in the cache
 *   result()           null before the end. See results() below.
 *   error              a text if two plans of one future did not have the same world, else null
 */
export function createStudy({ plans, seeds, cache = new Map() }) {
  const refused = plans.slice(1).map(({ config }) => sameStart(plans[0].config, config));
  if (refused.some(Boolean)) {
    throw Error(refused.find(Boolean));
  }
  const kept = plans.map(({ name, config }) => ({ name, config: clone(config) }));
  // Future 1 for all plans, then future 2. Two equal plans share their runs.
  const rows = seeds.map((seed) => ({
    seed,
    keys: kept.map(({ config }) => hashText(JSON.stringify(inFuture(config, seed)))),
  }));
  const failed = ({ keys }) => keys.map((key) => cache.get(key)?.error).find(Boolean);
  // A future in which one plan cannot run is dropped for all, so its other runs are not needed.
  const missing = () => rows.flatMap((row) => (failed(row) ? [] : row.keys.filter((key) => !cache.has(key))));
  const total = new Set(missing()).size;
  const study = {
    error: null,
    next() {
      const [key] = study.error ? [] : missing();
      if (!key) {
        return null;
      }
      const { seed, keys } = rows.find((row) => row.keys.includes(key));
      const plan = keys.indexOf(key);
      return { key, seed, plan, config: inFuture(kept[plan].config, seed) };
    },
    take(key, { card, error }) {
      cache.set(key, error === undefined ? { card } : { error });
      checkWorlds();
    },
    progress() {
      const left = new Set(missing()).size;
      return { run: Math.min(total, total - left + 1), total };
    },
    result() {
      if (study.error || missing().length) {
        return null;
      }
      const played = rows.filter((row) => !failed(row));
      return {
        seeds: played.map(({ seed }) => seed),
        left: rows.filter(failed).map((row) => `Future ${row.seed} left out: ${failed(row)}`),
        ...results(
          kept.map((plan, k) => ({ ...plan, cards: played.map(({ keys }) => cache.get(keys[k]).card) })),
        ),
      };
    },
  };
  function checkWorlds() {
    const row = rows.find(
      ({ keys }) => new Set(keys.flatMap((key) => cache.get(key)?.card?.world ?? [])).size > 1,
    );
    study.error = row
      ? `The plans did not get the same future ${row.seed}, so they cannot be compared.`
      : null;
  }
  checkWorlds();
  return study;
}

// ---- What the cards say ----

// 95% of the t distribution, for 1 to 29 differences more than one.
const T = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045,
];
const LEAST = 6; // futures, below this nothing is said

/**
 * The average of differences between two plans, one per future, and the range that holds the true average
 * about 19 times in 20. `good` is -1 when less is better. mean is null without a future, low and high
 * with fewer than two.
 */
export function paired(differences, good = 1) {
  const n = differences.length;
  const count = (test) => differences.filter((x) => test(good * x)).length;
  const mean = n ? sum(differences, (x) => x) / n : null;
  const s = n > 1 ? Math.sqrt(sum(differences, (x) => (x - mean) ** 2) / (n - 1)) : null;
  const half = n > 1 ? (T[n - 2] * s) / Math.sqrt(n) : null;
  return {
    n,
    mean,
    s,
    low: n > 1 ? mean - half : null,
    high: n > 1 ? mean + half : null,
    better: count((x) => x > EPS),
    equal: count((x) => Math.abs(x) <= EPS),
    worse: count((x) => x < -EPS),
  };
}

/** Only these get a verdict, `margin` where customers have prices. `small`: a true difference below it does not matter. */
export const MEASURES = {
  service: { good: 1, small: () => 1 }, // points
  value: { good: -1, small: (mean) => 0.02 * mean },
  cost: { good: -1, small: (mean) => 0.01 * mean },
  margin: { good: 1, small: (mean) => 0.01 * Math.abs(mean) },
};

export const VERDICTS = {
  few: "Too few futures to say",
  open: "No clear difference",
  small: "Clear, but small",
  better: "Better",
  worse: "Worse",
};

/** In words what paired() found for a measure; `before` is the average of the baseline. */
export function verdict(measure, { n, mean, low, high }, before) {
  const { good, small } = MEASURES[measure];
  if (n < LEAST) {
    return VERDICTS.few;
  }
  if (low <= 0 && high >= 0) {
    return VERDICTS.open;
  }
  if (Math.abs(mean) < small(before)) {
    return VERDICTS.small;
  }
  return good * mean > 0 ? VERDICTS.better : VERDICTS.worse;
}

export const LUCK =
  "The range holds the true average about 19 times in 20. So one verdict in twenty can be luck: check it on 20 new futures.";

/** The average card. Every entry of it is a sum, so the parts still add up to the whole. */
export function average(cards) {
  const mean = (values) =>
    typeof values[0] === "number"
      ? sum(values, (x) => x) / values.length
      : Array.isArray(values[0])
        ? values[0].map((_, k) => mean(values.map((value) => value[k])))
        : Object.fromEntries(
            Object.keys(values[0]).map((key) => [key, mean(values.map((value) => value[key]))]),
          );
  return cards.length ? mean(cards.map((card) => without(card, "world"))) : null;
}

/**
 * Each plan against the baseline, the first one. `mean` is its average card and `worst` the place of its
 * future with the lowest service. All but the baseline have `differs`, the texts of describePlan();
 * `against`, per measure what paired() gives with its `verdict`; and `sentences`, see explain().
 */
function results(plans) {
  const [base] = plans;
  const worst = (cards) =>
    cards.reduce((low, { service }, k) => (low < 0 || service < cards[low].service ? k : low), -1);
  const told = plans.map((plan) => ({ ...plan, mean: average(plan.cards), worst: worst(plan.cards) }));
  return {
    plans: told.map((plan, k) =>
      k === 0
        ? plan
        : {
            ...plan,
            differs: describePlan(base.config, plan.config),
            against: against(base.cards, plan.cards),
            sentences: explain(told[0], plan),
          },
    ),
  };
}

/** The measures that these cards hold. */
export const measuresOf = ([card]) =>
  Object.keys(MEASURES).filter((measure) => measure !== "margin" || card?.margin !== undefined);

/** Per measure the paired differences of two lists of cards from the same futures, and the verdict. */
export function against(before, now) {
  const mean = average(before);
  return Object.fromEntries(
    measuresOf(before).map((measure) => {
      const { good } = MEASURES[measure];
      const pair = paired(
        now.map((card, k) => card[measure] - before[k][measure]),
        good,
      );
      return [measure, { ...pair, verdict: verdict(measure, pair, mean?.[measure]) }];
    }),
  );
}

// ---- The result in sentences ----

const CAUSES = [
  "were never in the plan",
  "were removed when the plan changed",
  "were planned but not made in time",
  "were made but not delivered in time",
];
const HOURS = {
  waiting: (now, before) => `Lines waited ${now} h for components instead of ${before} h.`,
  repair: (now, before) => `Repairs took ${now} h instead of ${before} h.`,
  people: (now, before) => `Lines waited ${now} h for people instead of ${before} h.`,
  blocked: (now, before) => `Lines were blocked for ${now} h instead of ${before} h.`,
};
export const GROUPS = { bought: "bought materials", process: "goods in process", packs: "finished packs" };
/** The lines of costs(), and `used` for the stock that was used up. */
export const COSTS = {
  materials: "materials",
  people: "people",
  energy: "energy",
  power: "the power connection",
  staff: "forklifts and technicians",
  repairs: "repairs and services",
  trucks: "trucks",
  rooms: "rented places",
  stock: "keeping packs in stock",
  late: "late packs",
  missing: "packs not delivered",
  returned: "returned packs",
  used: "stock used up",
};
const SINGLE = ["energy", "power", "stock", "used"];

const whole = (value) => formatNumber(Math.round(Math.abs(value)));
const euro = (value) => "€" + whole(value);
const points = (value) => Math.abs(value).toFixed(1);
const signed = (value, write) => (value < 0 ? "-" : "+") + write(value);
const capital = (text) => text[0].toUpperCase() + text.slice(1);
/** The keys of the numbers that changed, the largest change first. Less than half a unit is no change. */
const changes = (before, now) =>
  Object.keys(before)
    .map((key) => ({ key, by: now[key] - before[key] }))
    .filter(({ by }) => Math.abs(by) >= 0.5)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by));

/** The range of a clear difference is on one side of 0, so it is told without signs. */
function range({ mean, low, high, n }, write) {
  if (Math.abs(mean) <= EPS && high - low <= EPS) {
    return `There was no difference in any of the ${n} futures.`;
  }
  if (low <= 0 && high >= 0) {
    return `The difference could go either way: between ${signed(low, write)} and ${signed(high, write)}`;
  }
  const [least, most] = [low, high].map(Math.abs).sort((a, b) => a - b);
  return `The true difference is probably between ${write(least)} and ${write(most)}.`;
}

/**
 * Why the plan did better or worse than the baseline, from the averages: { service, why, value, cost },
 * each a text, `why` empty when nothing changed. base and plan: { name, cards }.
 */
export function explain(base, plan) {
  const { service, value, cost, margin } = against(base.cards, plan.cards);
  if (service.n < LEAST) {
    const few = VERDICTS.few + ".";
    return { service: few, why: "", value: few, cost: few };
  }
  const [before, now] = [base, plan].map(({ cards }) => average(cards));
  return {
    service: serviceText(service, before, now, base, plan),
    why: whyText(before, now, service.low > 0 || service.high < 0),
    value: valueText(value, before, now),
    cost: costText(cost, before, now),
    ...(margin && { margin: marginText(margin, before, now) }),
  };
}

const isOpen = ({ low, high }) => low <= 0 && high >= 0;

function serviceText(pair, before, now, base, plan) {
  const { mean, better, equal, worse, n } = pair;
  const worst = ({ cards }) => Math.round(Math.min(...cards.map((card) => card.service))) + "%";
  const counts = `Better in ${better}, equal in ${equal}, worse in ${worse} of ${n} futures.`;
  const shares = `${points(now.service)}% instead of ${points(before.service)}%`;
  const spread = range(pair, points);
  if (isOpen(pair)) {
    return pair.equal === n ? spread : `${spread} points. On average ${shares}. ${counts}`;
  }
  return (
    `${plan.name} delivers ${points(mean)} points ${mean > 0 ? "more" : "less"} on time: ${shares}. ${spread} ` +
    `${counts} Worst future: ${worst(plan)} instead of ${worst(base)}.`
  );
}

/** The cause that moved late packs most in the direction in which all of them moved, then the hours. */
function whyText(before, now, isClear) {
  const total = sum(now.causes, (q) => q) - sum(before.causes, (q) => q);
  const cause = changes(before.causes, now.causes).find(({ by }) => by * total > 0);
  const [hours] = changes(before.hours, now.hours);
  const texts = [];
  if (cause) {
    const packs = `${whole(cause.by)} ${cause.by < 0 ? "fewer" : "more"} packs ${CAUSES[cause.key]}.`;
    texts.push((isClear ? "Mainly " : "On average ") + packs);
  }
  if (hours) {
    texts.push(HOURS[hours.key](whole(now.hours[hours.key]), whole(before.hours[hours.key])));
  }
  return texts.join(" ");
}

function valueText(pair, before, now) {
  const { mean } = pair;
  const start =
    `The average stock is worth ${euro(mean)} ${mean < 0 ? "less" : "more"}: ` +
    `${euro(now.value)} instead of ${euro(before.value)}.`;
  if (pair.equal === pair.n) {
    return `The stock is worth ${euro(now.value)} in both plans. ${range(pair, euro)}`;
  }
  const pick = ({ bought, process, packs }) => ({ bought, process, packs });
  const [group] = changes(pick(before), pick(now));
  const most = group
    ? ` The largest change: ${euro(group.by)} ${group.by < 0 ? "less" : "more"} in ${GROUPS[group.key]}.`
    : "";
  return `${start} ${range(pair, euro)}${isOpen(pair) ? "." : ""}${most}`;
}

/** Sales less all costs, and the customer whose late packs changed most. */
function marginText(pair, before, now) {
  const { mean } = pair;
  const start =
    `The margin is ${euro(mean)} ${mean < 0 ? "lower" : "higher"}: ` +
    `${euro(now.margin)} instead of ${euro(before.margin)}. ${range(pair, euro)}${isOpen(pair) ? "." : ""}`;
  const late = ({ customers }) => customers.map((customer) => customer.late);
  const [first, second] = changes(late(before), late(now));
  const packs = ({ key, by }) => `${CUSTOMER_NAMES[key]} ${whole(by)} ${by < 0 ? "fewer" : "more"}`;
  return first ? `${start} Late packs: ${packs(first)}${second ? ", " + packs(second) : ""}.` : start;
}

function costText(pair, before, now) {
  const { mean } = pair;
  if (pair.equal === pair.n) {
    return `The total cost is ${euro(now.cost)} in both plans. ${range(pair, euro)}`;
  }
  const moved = changes(before.lines, now.lines);
  const along = moved.filter(({ by }) => by * mean > 0).slice(0, 2);
  const counter = moved.find(({ by }) => by * mean < 0);
  const amount = ({ by }) => `${euro(by)} ${by < 0 ? "less" : "more"}`;
  const costs = ({ key }) => `${COSTS[key]} ${SINGLE.includes(key) ? "costs" : "cost"}`;
  const texts = [
    `The total cost is ${euro(mean)} ${mean < 0 ? "lower" : "higher"}: ` +
      `${euro(now.cost)} instead of ${euro(before.cost)}.`,
    range(pair, euro) + (isOpen(pair) ? "." : ""),
  ];
  if (along.length) {
    const [first, second] = along;
    const rest = second ? `, ${COSTS[second.key]} ${amount(second)}` : "";
    texts.push(`${capital(costs(first))} ${amount(first)}${rest}.`);
  }
  if (counter) {
    // More packs need more materials. That is the reason only when both went the same way.
    const made = now.made - before.made;
    const because =
      counter.key === "materials" && made * counter.by > 0
        ? `, because ${made > 0 ? "more" : "fewer"} packs were made`
        : "";
    texts.push(`${capital(costs(counter))} ${amount(counter)}${because}.`);
  }
  return texts.join(" ");
}
