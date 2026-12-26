import { MATERIALS } from "./catalog.js";
import { formatNumber, minus, round6 } from "./util.js";

const PREFIXES = ["SO", "FC", "RS", "PO", "PR", "ST", "SN", "PL", "MO", "PC"];

/** What is wrong with the smallest, largest and rounded lot of a material together, or null. */
export function lotProblem({ least = 0, most = 0, round = 0 }) {
  if (!most) {
    return null;
  }
  if (round > most) {
    return "The rounding value is larger than the largest lot.";
  }
  const [low, high] = round
    ? [Math.ceil(least / round) * round, Math.floor(most / round) * round]
    : [least, most];
  return low > high ? "The smallest lot, rounded up, is larger than the largest one." : null;
}

/**
 * Completes a config for runFactory: every demand line and fixed receipt gets a lasting id
 * (SO-1, FC-2, PO-3...), never reused. Changes the config in place and returns it.
 */
export function prepareConfig(config) {
  config.limits ??= [320, 720, 640];
  config.manual ??= { buy: false, make: false };
  config.lastLine ??= 0;
  const { quality } = config;
  config.mats.forEach((mat, m) => {
    const problem = lotProblem(mat);
    if (problem) {
      throw Error(MATERIALS[m].name + ": " + problem);
    }
  });
  if (quality && quality.least > quality.most) {
    throw Error("The smallest batch is larger than the largest one.");
  }
  if (quality?.rejectEvery === 1) {
    throw Error("If every vial is rejected, no order can finish. Reject at most one in two.");
  }
  if (config.site) {
    // Everything that enters a store comes by forklift, so nothing may wait outside on day 1.
    config.mats.forEach(({ stock }, m) => {
      const limit = config.limits[m] ?? Infinity;
      if (stock > limit) {
        const what = "The opening stock of " + MATERIALS[m].name + " does not fit in its store.";
        throw Error(what + " Enter " + formatNumber(limit) + " or less.");
      }
      if (config.site.pallet[m] > limit) {
        const what = "The store for " + MATERIALS[m].name + " holds less than one pallet.";
        throw Error(what + " Enter " + formatNumber(config.site.pallet[m]) + " or more.");
      }
    });
  }
  for (const line of config.orders) {
    line.id ??= PREFIXES[line.type] + "-" + ++config.lastLine;
  }
  return config;
}

/** Decisions still valid when the player acts at `time`: everything up to that moment. */
export const decisionsUntil = (decisions, time) => decisions.filter((decision) => decision.t <= time);

/** The planning data in force at `time`. */
export const configAt = (opening, decisions, time) =>
  decisionsUntil(decisions, time).findLast((decision) => decision.config)?.config ?? opening;

/** The quantity of an order at `time`: what it was planned for, unless it has been closed early by then. */
export const quantityAt = ({ q, closedFrom, closedAt }, time) => (closedAt > time ? closedFrom : q);

/** The planning data in force at `time` of a run. */
export const rulesAt = (run, time) => run.planningData().findLast(({ t }) => t <= time).config;

/**
 * Component scrap: how many components the plan counts for each one it needs. With an inspection it expects that
 * some vials are rejected and made again.
 */
export const scrapFactor = (quality, { m, ops }) =>
  quality && MATERIALS[m].level === 1 && ops.length === 1 ? 1 + quality.allowance / 100 : 1;

/**
 * What an order needs of each component at `time`, scrap included: [{ m, q, left }]. left is what it still takes
 * once `taken(m)` has been issued and `rejected` pieces have to be made again.
 */
export function componentsOf(order, time, { quality }, taken = () => 0, rejected = 0) {
  const scrap = scrapFactor(quality, order);
  return order.bom.map(({ m, q }) => {
    const each = q / order.q;
    const need = round6(each * quantityAt(order, time) * scrap);
    return { m, q: need, left: Math.max(0, minus(need, (taken(m) - rejected * each) * scrap)) };
  });
}

/**
 * Goods issue by hand: what a released order still has to get of each component, [{ m, q }]. That is what it
 * needs with its component scrap, or what its rejects ask for if that is more, less what has left stock for it.
 * `quantity` is what the order is to make, `taken(m)` what has left stock. Pieces are rounded up.
 */
export function openIssues(order, quantity, taken, rejected, { quality }) {
  const scrap = scrapFactor(quality, order);
  return order.bom.flatMap(({ m, q }) => {
    const each = q / order.q;
    const open = minus(Math.max(each * quantity * scrap, each * (quantity + rejected)), taken(m));
    return open > 1e-4 ? [{ m, q: MATERIALS[m].whole ? Math.ceil(open - 1e-4) : round6(open) }] : [];
  });
}

/** Where an order stands at `time`. Orders not yet proposed, or already dropped, give null. */
export function orderStatus(order, time) {
  if (order.made > time || (order.dropped != null && order.dropped <= time)) {
    return null;
  }
  if (order.invalid) {
    return "Invalid";
  }
  if (order.planning) {
    return "Planning segment"; // strategy 50: it orders the parts, and is never released
  }
  if (order.finishAt != null && order.finishAt <= time) {
    return "Received";
  }
  if (order.placed == null || order.placed > time) {
    return order.fixed ? "Fixed proposal" : "Proposal";
  }
  if (order.ops) {
    if (order.aside?.some(({ from, to }) => from <= time && time < (to ?? Infinity))) {
      return "Put aside"; // the line works on the other medicine meanwhile
    }
    return order.startAt != null && order.startAt <= time ? "Running" : "Released";
  }
  return order.docked != null && order.docked <= time ? "Unloading" : "Placed";
}
