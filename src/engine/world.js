import { MATERIALS } from "./catalog.js";
import { clone, dice, times } from "./util.js";

const HOUR = 3600;
const DAY = 24 * HOUR;

/**
 * The world: everything that happens outside the plant's own plan in one game. Customer orders come in
 * late, suppliers stop delivering, lines break down and trucks stay away.
 *
 * Chance is used here only, before a run. What was drawn is plain data in `config.world`, and the event
 * loop reads those lists. The draw knows the dial and the seed, never the player's plan: so every plan
 * can be played in the same world.
 *
 * dial: { demand: [[m, d, q]], swing, level, notice, gapOf, gapChance, gapDays, gapFrom, stops, missed }
 *   demand   what customers want on average, which the forecast may or may not say
 *   swing    percent by which one order can differ, `level` percent for all orders of a product
 *   notice   days before the due day on which an order comes in, from and to
 *   gapOf    materials whose suppliers can stop; gapChance percent per week for supplier A and B;
 *            gapDays from and to; gapFrom the first week with gaps
 *   customers  only with config.customers: the share of the orders of each one, in percent
 *   stops    number of breakdowns, `missed` number of customer trucks that stay away
 *
 * Returns { world: { seed, dial, sales, gaps, stops }, missed }:
 *   sales  [{ id, t, m, d, q }], known from t on    gaps  [{ m, v, d, days }], supplier v delivers nothing
 *   stops  [{ line, t }]                            missed  days, for site.pickup.missed
 *
 * Each subject has its own row of numbers and always takes the same count of them, also for what does
 * not happen. So a change of one dial leaves the other subjects as they were.
 */
export function drawWorld(dial, seed) {
  dial = clone(dial);
  const { missed, stops } = drawTroubles(dial, seed);
  return { world: { seed, dial, sales: drawSales(dial, seed), gaps: drawGaps(dial, seed), stops }, missed };
}

/** The same planning data in another world. */
export function withWorld(config, { world, missed }) {
  const copy = clone(config);
  copy.world = clone(world);
  copy.site.pickup.missed = [...missed];
  return copy;
}

/** Draws from one row: whole numbers with both ends, and around() from -1 to 1, mostly near 0. */
function row(seed, key) {
  const next = dice(seed, key);
  return {
    next,
    whole: (from, to) => from + Math.floor(next() * (to - from + 1)),
    around: () => next() + next() - 1,
  };
}

function drawSales({ demand, swing, level, notice, customers }, seed) {
  const sales = [];
  MATERIALS.forEach(({ finished }, product) => {
    if (!finished) {
      return;
    }
    const { whole, around } = row(seed, "sales" + product);
    const buyer = row(seed, "customers" + product);
    const lift = 1 + (level / 100) * around();
    for (const [m, d, mean] of demand.filter(([m]) => m === product)) {
      const q = Math.max(1, Math.round(mean * lift * (1 + (swing / 100) * around())));
      const t = Math.max(0, (d - whole(...notice)) * DAY + 8 * HOUR);
      sales.push({ t, m, d, q, ...(customers && { c: pick(customers, buyer.next()) }) });
    }
  });
  return sales
    .sort((a, b) => a.t - b.t || a.d - b.d || a.m - b.m)
    .map((sale, k) => ({ id: "SO-W" + (k + 1), ...sale }));
}

/** The place in a list of shares in percent that a number from 0 to 1 falls on. */
function pick(shares, at) {
  let left = at * 100;
  const place = shares.findIndex((share) => (left -= share) < 0);
  return place < 0 ? shares.length - 1 : place;
}

function drawGaps({ gapOf, gapChance, gapDays, gapFrom }, seed) {
  return gapOf.flatMap((m) =>
    gapChance.flatMap((chance, v) => {
      const { next, whole } = row(seed, "gap" + m + "/" + v);
      const weeks = times(4, (week) => ({
        hit: next() * 100 < chance && week >= gapFrom,
        d: week * 7 + whole(0, 4),
        days: whole(...gapDays),
      }));
      return weeks.filter(({ hit }) => hit).map(({ d, days }) => ({ m, v, d, days }));
    }),
  );
}

const MOST = 5; // breakdowns, and trucks that stay away: always all of them are drawn

function drawTroubles({ stops, missed }, seed) {
  const breakdown = row(seed, "stops");
  const truck = row(seed, "miss");
  const weekday = ({ whole }) => whole(0, 3) * 7 + whole(0, 4);
  const allStops = times(MOST, () => ({
    line: breakdown.whole(1, 2),
    t: weekday(breakdown) * DAY + breakdown.whole(7, 14) * HOUR,
  }));
  const days = times(MOST, () => weekday(truck));
  return {
    stops: allStops.slice(0, stops).sort((a, b) => a.t - b.t || a.line - b.line),
    missed: [...new Set(days.slice(0, missed))].sort((a, b) => a - b),
  };
}
