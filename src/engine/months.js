import { LINE_NAMES, MATERIALS } from "./catalog.js";
import { createPlanner } from "./planning.js";
import { byLevel, clone, formatNumber, round6, sum, times } from "./util.js";

/**
 * The month plan: six months in one row of numbers each, checked against lines, people and power without
 * running the plant. Its family unit is the bottle, because both products are filled on the same line.
 *
 * row: { volume, make, mix, hours, crew }
 *   volume  bottles customers are expected to buy    make  bottles to make, null to follow demand
 *   mix     percent orange                           hours per day, on every line
 *
 * Month 1 is always read from the planning data, so there is one source. Months 2 to 6 are rows only.
 */
export const defaultMonths = () =>
  [21000, 24000, 30000, 28000, 20000].map((volume) => ({ volume, make: null, mix: 85, hours: 10, crew: 6 }));

const PACKING = 2;
const HAND_PACKING = 3; // the reserve: named when packing is over, never counted as open hours
const PACKS = MATERIALS.flatMap(({ finished }, m) => (finished ? [m] : []));
const packsOf = ({ mats }) => PACKS.filter((m) => m < mats.length);
const isForecast = (m) => (line) => line.type === 1 && line.m === m;
const byWeeks = ({ mrp }) => mrp === "M0";
/** The recipe says how many bottles are in a pack. */
const bottlesIn = ({ versions, version }) =>
  versions[version].bom.find(({ m }) => MATERIALS[m].level === 1)?.q ?? 1;

/** Whole parts in the proportions of the weights. They always add up to the total. */
export function split(total, weights) {
  const all = sum(weights, (weight) => weight);
  let weighed = 0;
  let given = 0;
  return weights.map((weight) => {
    weighed += weight;
    const until = all ? Math.round((total * weighed) / all) : 0;
    const part = until - given;
    given = until;
    return part;
  });
}

/** Month 1 as the planning data have it. */
export function monthOne(config) {
  const bottles = (qtyOf) => packsOf(config).map((m) => qtyOf(m) * bottlesIn(config.mats[m]));
  const total = (list) => Math.round(sum(list, (qty) => qty));
  const sold = bottles((m) => sum(config.orders.filter(isForecast(m)), ({ q }) => q));
  const planned = packsOf(config).every((m) => byWeeks(config.mats[m]));
  return {
    volume: total(sold),
    make: planned ? total(bottles((m) => sum(config.mats[m].weeks, (qty) => qty))) : null,
    mix: total(sold) ? Math.round((100 * sold[0]) / sum(sold, (qty) => qty)) : 85,
    hours: config.shifts[PACKING].hours,
    crew: config.plant.crew,
  };
}

/**
 * The planning data of one month, without the world. `start` is for months 2 to 6: the packs left at the
 * end of the month before, { material: packs }, below 0 when some are still owed.
 */
export function monthConfig(config, row, start = null) {
  const now = monthOne(config);
  const copy = clone(config);
  delete copy.world;
  copy.shifts.forEach((shift) => (shift.hours = row.hours));
  copy.plant.crew = row.crew;
  for (const m of packsOf(copy)) {
    const mat = copy.mats[m];
    const share = PACKS.indexOf(m) ? 100 - row.mix : row.mix;
    const packs = (bottles) => Math.round((bottles * share) / 100 / bottlesIn(mat));
    // A row has whole percents. What was not changed keeps its exact quantities instead of being rounded.
    if (row.volume !== now.volume || row.mix !== now.mix) {
      spreadForecast(copy, m, packs(row.volume));
    }
    if (row.make == null) {
      mat.mrp = byWeeks(mat) ? "PD" : mat.mrp;
    } else if (row.make !== now.make || row.mix !== now.mix) {
      Object.assign(mat, { mrp: "M0", weeks: split(packs(row.make), openDays(copy, mat)) });
    }
  }
  if (start) {
    startWith(copy, start);
  }
  return copy;
}

/** Over the forecast lines the product has, in their proportions. */
function spreadForecast(config, m, packs) {
  let lines = config.orders.filter(isForecast(m));
  if (!sum(lines, ({ q }) => q) && packs) {
    // None yet, or a month without this product was published before: one line every Friday.
    config.orders = config.orders.filter((line) => !lines.includes(line));
    lines = times(4, (week) => ({ type: 1, m, d: week * 7 + 4, q: 1, locked: true }));
    config.orders.push(...lines);
  }
  const parts = split(
    packs,
    lines.map(({ q }) => q),
  );
  lines.forEach((line, k) => (line.q = parts[k]));
  config.orders = config.orders.filter((line) => line.q > 0 || !lines.includes(line));
}

/** Per week, the days on which the last line of a product works. */
function openDays({ shifts }, { versions, version }) {
  const { weekend, out, span } = shifts[versions[version].ops.at(-1).line];
  const isOpen = (day) => (weekend || day % 7 < 5) && !(out >= 0 && day >= out && day < out + span);
  const open = times(4, (week) => times(7, (k) => week * 7 + k).filter(isOpen).length);
  return open.some((days) => days) ? open : times(4, () => 1);
}

/** A later month knows only its forecast: no orders, reservations or receipts of month 1. */
function startWith(config, start) {
  config.orders = config.orders.filter(({ type }) => type === 1);
  for (const m of packsOf(config)) {
    const left = round6(start[m] ?? 0);
    Object.assign(config.mats[m], { stock: Math.max(0, left), quality: 0 });
    if (left < 0) {
      // Packs still owed come on top of this month's demand. The forecast line of the same day is what
      // the customer order uses up; without it the order would use up the forecast of the days around it.
      for (const type of [0, 1]) {
        config.orders.push({ type, m, d: 0, q: -left, locked: true });
      }
    }
  }
}

const TIGHT = 0.85;
const OVER = 1;
/** Rounded first, so that the word never contradicts the percentage next to it. */
const wordFor = (share) => {
  const shown = Math.round(share * 100) / 100;
  return shown > OVER ? "Over" : shown > TIGHT ? "Tight" : "Fits";
};

/**
 * The rough check: MRP over the four weeks, without a run. Returns
 *   weeks  [{ lines: [{ line, hours, open, load }], people, power, stock: [{ m, low, high, places }] }]
 *          load, people and power are shares of 1; hand packing is not among the lines
 *   peak   { share, what, line, week }, the highest of them; line is null for people and power
 *   word   "Fits", "Tight" or "Over"
 *   text   "Packing 125% in week 3"
 *   reserve  hours hand packing is open in that week if packing is over, else null
 *   buy    [{ m, q, cost }] per bought material, at the price of supplier A; `spend` is their sum
 *   end    { material: packs } in stock when the month ends, the `start` of the next
 */
export function roughCheck(config) {
  const copy = clone(config);
  for (const [m, mat] of copy.mats.entries()) {
    // A reorder level orders only while the plant runs. Its jobs would be missing from the load.
    if (byLevel(mat) && MATERIALS[m].level < 3) {
      mat.mrp = "PD";
    }
  }
  const plan = createPlanner(copy, { numbered: true });
  const { plant, site, limits } = config;
  const inWeek = (row, week) => row.slice(week * 7, week * 7 + 7);
  const total = (row) => sum(row, (value) => value);
  const products = packsOf(config);
  const weeks = times(4, (week) => {
    const open = plan.capacity.map((row) => total(inWeek(row, week)));
    const hours = plan.load.map((row) => total(inWeek(row, week)));
    const longest = Math.max(...open);
    const used = (needs, most) =>
      shareOf(
        sum(hours, (worked, line) => worked * needs[line]),
        longest * most,
      );
    return {
      lines: times(PACKING + 1, (line) => ({
        line,
        hours: hours[line],
        open: open[line],
        load: isStuck(plan, line, week) ? Infinity : shareOf(hours[line], open[line]),
      })),
      people: used(plant.needs, plant.crew),
      power: site ? used(site.power.needs, site.power.limit) : 0,
      stock: products.map((m) => {
        const days = inWeek(plan.projected[m], week);
        return { m, low: Math.min(...days), high: Math.max(...days), places: limits[m] };
      }),
    };
  });
  const peak = weeks
    .flatMap(({ lines, people, power }, week) => [
      ...lines.map(({ line, load }) => ({ share: load, what: LINE_NAMES[line], line, week })),
      { share: people, what: "People", line: null, week },
      { share: power, what: "Power", line: null, week },
    ])
    .reduce((most, one) => (one.share > most.share ? one : most));
  const word = wordFor(peak.share);
  const buy = config.mats.flatMap(({ vendors }, m) => {
    const q = round6(total(plan.gross[m]));
    return MATERIALS[m].level === 3 ? [{ m, q, cost: round6(q * vendors[0].price) }] : [];
  });
  return {
    weeks,
    peak,
    word,
    text: sayPeak(peak),
    reserve:
      word === "Over" && peak.line === PACKING && plan.capacity[HAND_PACKING]
        ? total(inWeek(plan.capacity[HAND_PACKING], peak.week))
        : null,
    buy,
    spend: round6(sum(buy, ({ cost }) => cost)),
    end: Object.fromEntries(products.map((m) => [m, plan.projected[m][27]])),
  };
}

const shareOf = (used, open) => (open > 0 ? used / open : used > 0 ? Infinity : 0);

/** MRP drops the hours of a line that stays closed to the end of the month. Then there is work, but no load. */
const isStuck = ({ capacity, jobs }, line, week) =>
  capacity[line].slice(week * 7).every((hours) => !hours) &&
  jobs.some(({ release, ops }) => Math.floor(release / 7) === week && ops.some((op) => op.line === line));

const sayPeak = ({ share, what, week }) =>
  Number.isFinite(share)
    ? what + " " + formatNumber(Math.round(share * 100)) + "% in week " + (week + 1)
    : what + " is closed in week " + (week + 1) + " but has work";

/**
 * All months, each starting with the packs the one before leaves. `rows` holds month 1 too: monthOne() or
 * what the player has changed in it. Returns [{ row, start, check }], or { row, start, error } for a month
 * MRP refuses; the next one then starts with empty stores.
 */
export function planMonths(config, rows) {
  let start = null;
  return rows.map((row) => {
    const month = { row, start };
    try {
      month.check = roughCheck(monthConfig(config, row, start));
    } catch (error) {
      month.error = error.message;
    }
    start = month.check?.end ?? {};
    return month;
  });
}

/** The same month with another volume, and with as much more or less to make. */
export const scaleRow = (row, times) => ({
  ...row,
  volume: Math.round(row.volume * times),
  make: row.make == null ? null : Math.round(row.make * times),
});

/**
 * How many times its volume a month can take with nothing above `most` (0.85 or 1), between 0.2 and 3.
 * null if not even 0.2 times fits. What is full then: roughCheck() of the row scaled by the result.
 */
export function limitOf(config, row, most, start = null) {
  const fits = (factor) => {
    try {
      return roughCheck(monthConfig(config, scaleRow(row, factor), start)).peak.share <= most;
    } catch {
      return false; // more orders than MRP can plan
    }
  };
  let low = 0.2;
  let high = 3;
  for (let k = 0; k < 10; k++) {
    const middle = (low + high) / 2;
    if (fits(middle)) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low > 0.2 || fits(low) ? low : null;
}

/** The planning data with month 1 as in the row: exactly what was checked, in the same world as before. */
export function publishMonth(config, row) {
  return { ...monthConfig(config, row), ...(config.world && { world: clone(config.world) }) };
}
