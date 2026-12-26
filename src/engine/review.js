import { MATERIALS } from "./catalog.js";
import { costs, customerBill } from "./costs.js";
import { arrivalAfter } from "./site.js";
import { hashText, minus, round6, sum } from "./util.js";

const DAY = 24 * 3600;
const EPS = 1e-6;
/** Lines of a plan that bring no new packs: stock that is there already, and orders that cannot run. */
const NO_PACKS = ["Quality release", "No source", "Invalid version"];

/** Why packs were late, in the order in which `causes` are listed everywhere. */
export const CAUSES = [
  "Never in the plan",
  "Removed when the plan changed",
  "Planned, not made in time",
  "Made, not delivered in time",
];

const clamp = (value, least, most) => Math.max(least, Math.min(most, value));
const products = (run) => run.config.mats.map((_, m) => m).filter((m) => MATERIALS[m].finished);

function packsUntil(orders, m, day) {
  const counts = (order) => order.m === m && order.d <= day && !NO_PACKS.includes(order.kind);
  // An order that was closed later still stood for its full quantity.
  return sum(orders, (order) => (counts(order) ? (order.closedFrom ?? order.q) : 0));
}

/** Packs due by the end of `day` in the plan as it was at `t`; without `t`, in the opening plan. */
export function plannedUntil(run, m, day, t) {
  if (t == null) {
    return round6(packsUntil(run.versions[0].lines, m, day));
  }
  const version = run.versions.findLast((entry) => entry.t <= t) ?? run.versions[0];
  // Between two plans the mornings can add orders. Dropped is 0 or more, or null.
  const added = run.orders.filter(
    ({ made, dropped }) => made > version.t && made <= t && !(dropped != null && dropped <= t),
  );
  return round6(packsUntil(version.lines, m, day) + packsUntil(added, m, day));
}

/** Good packs made (or bought) until `t`. Packs that came back from a customer do not count twice. */
export function goodUntil(run, m, t) {
  const isNew = ({ q, lot, why }) => q > 0 && lot && !why.startsWith("Returned") && why !== "Quality release";
  return round6(sum(run.des.series[m], (move) => (move.t <= t && isNew(move) ? move.q : 0)));
}

/**
 * Plan against result per product at the end of each week. Always counted from D01, so packs that were
 * made one week late are missing once and not twice; the rows must not be added up.
 *
 * Returns [{ m, day, opening, current, good, shortfall, removed, missed, added }]: `day` is the last day
 * of the week, `opening` and `current` the opening plan and the plan in force then.
 * shortfall = removed (by a replan) + missed (by the lines). `added` stands on its own.
 */
export function planAgainstResult(run) {
  return products(run).flatMap((m) =>
    [6, 13, 20, 27].map((day) => {
      const end = (day + 1) * DAY - EPS; // midnight belongs to the next day
      const opening = plannedUntil(run, m, day);
      const current = plannedUntil(run, m, day, end);
      const good = goodUntil(run, m, end);
      const shortfall = Math.max(0, minus(opening, good));
      const removed = Math.min(shortfall, Math.max(0, minus(opening, current)));
      return {
        m,
        day,
        opening,
        current,
        good,
        shortfall,
        removed,
        missed: minus(shortfall, removed),
        added: Math.max(0, minus(current, opening)),
      };
    }),
  );
}

/**
 * Why packs were late. Every late pack has exactly one cause. The customer orders of a product stand in
 * one queue by due day, and opening stock and production serve them in that order.
 *
 * Returns { total, orders }: `total` holds the packs per cause, in the order of CAUSES, and adds up to
 * kpi.late. orders: [{ id, m, d, q, late, causes }] for the customer orders with late packs.
 */
export function lateCauses(run) {
  const { config, des } = run;
  const total = CAUSES.map(() => 0);
  const orders = [];
  for (const m of products(run)) {
    const { stock, quality, release } = config.mats[m];
    let before = 0; // packs of the orders that are due earlier
    for (const { id, d, q, late = 0 } of run.sales.filter((sale) => sale.m === m)) {
      if (late > 0) {
        // The last truck that could have brought the packs in time, also if it stayed away.
        const reaches = ({ leave }) => arrivalAfter(leave, config.site.delivery) < (d + 1) * DAY;
        const cutOff = des.pickups.findLast(reaches)?.leave ?? 0;
        const opening = stock + (release >= 0 && release <= d ? quality : 0);
        const level = (packs) => clamp(opening + packs - before, 0, q);

        const onTime = minus(q, late);
        const planned = Math.max(onTime, level(plannedUntil(run, m, d, cutOff)));
        const made = Math.max(onTime, Math.min(planned, level(goodUntil(run, m, cutOff))));
        const removed = clamp(level(plannedUntil(run, m, d)) - planned, 0, q - planned);
        const causes = [q - planned - removed, removed, planned - made, made - onTime].map(round6);
        causes.forEach((packs, k) => (total[k] += packs));
        orders.push({ id, m, d, q, late, causes });
      }
      before += q;
    }
  }
  return { total: total.map(round6), orders };
}

/** What a piece of each material is worth: the first supplier's price, or its recipe at those prices. */
function values({ mats }) {
  const valueOf = (m) =>
    MATERIALS[m].level === 3
      ? mats[m].vendors[0].price
      : sum(mats[m].versions[0].bom, (item) => item.q * valueOf(item.m));
  return mats.map((_, m) => valueOf(m));
}

/** The world of a run as a short code. Two plans can only be compared if they had the same one. */
export function worldCode({ world, site }) {
  const { seed, dial, ...lists } = world ?? {};
  return hashText(JSON.stringify([lists, site.pickup.missed]));
}

/**
 * One finished run with a site in plain numbers, small enough to keep many of them.
 * value: material on the site, average of the 28 evenings = bought + process + packs
 * cost: the total of costs.js plus `lines.used`, the bulk, vials and packs that the plan took out of
 *   the stores and did not put back. Without it a plan that ends with empty stores would look cheap.
 * hours: what the lines lost, next to the causes and never added to them. world: see worldCode().
 */
export function scorecard(run) {
  const { kpi, snap, rules } = run;
  const { mats } = rules[0].config; // one price for all 28 days
  const worth = values(rules[0].config);
  const onSite = ({ stock, quarantine, dock }, m) => stock[m] + (quarantine?.[m] ?? 0) + dock[m];
  const average = (belongs) =>
    round6(
      sum(snap, (evening) =>
        sum(mats, (_, m) => (belongs(MATERIALS[m]) ? onSite(evening, m) * worth[m] : 0)),
      ) / snap.length,
    );
  const bought = average(({ level }) => level === 3);
  const process = average(({ level, finished }) => level < 3 && !finished);
  const packs = average(({ finished }) => finished);
  const last = snap.at(-1);
  const used = sum(mats, ({ stock, quality }, m) =>
    // Quality stock that is not released by D28 is still there.
    MATERIALS[m].level < 3 ? (stock + quality - onSite(last, m) - last.quality[m]) * worth[m] : 0,
  );
  const bill = costs(run).lines.map(({ key, amount }) => [key, round6(amount)]);
  const lines = { ...Object.fromEntries(bill), used: round6(used) };
  return {
    service: kpi.service,
    late: round6(kpi.late),
    causes: lateCauses(run).total,
    value: round6(bought + process + packs),
    bought,
    process,
    packs,
    cost: round6(sum(Object.values(lines), (amount) => amount)),
    lines,
    hours: {
      waiting: round6(kpi.starved),
      repair: round6(kpi.down),
      people: round6(kpi.noCrew ?? 0),
      blocked: round6(kpi.blocked),
    },
    ...(kpi.revenue !== undefined && {
      revenue: kpi.revenue,
      margin: round6(kpi.revenue - sum(Object.values(lines), (amount) => amount)),
      customers: customerBill(run).map(({ late, revenue, fees }) => ({ late, revenue, fees })),
    }),
    world: worldCode(run.config),
  };
}
