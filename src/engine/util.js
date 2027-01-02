export const formatNumber = (value) =>
  Number.isFinite(value) ? Number(value.toFixed(2)).toLocaleString("en-US") : "—";

/** An amount to the cent: "-€1,234.50". */
export function euros(value) {
  const cents = Math.round(value * 100) / 100;
  const text = Math.abs(cents).toLocaleString("en-US", { minimumFractionDigits: 2 });
  return (cents < 0 ? "-€" : "€") + text;
}

/** What one unit costs: "€2.40", or to a hundredth of a cent if it has parts of a cent: "€1.0773". */
export function unitPrice(value) {
  const isWhole = Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
  return isWhole ? euros(value) : "€" + value.toFixed(4);
}

export const dayCode = (day) =>
  day >= 0 && day < 999 ? "D" + String(day + 1).padStart(2, "0") : day < 0 ? "Prior" : "—";

export const clone = (value) => JSON.parse(JSON.stringify(value));

export const round6 = (value) => Math.round(value * 1000000) / 1000000;

export function sum(list, measure) {
  let total = 0;
  for (let k = 0; k < list.length; k++) {
    total += measure(list[k], k); // a plain loop, because the engine does this all the time
  }
  return total;
}

export const times = (count, make = () => 0) => Array.from({ length: count }, (_, k) => make(k));

/** Packs a customer still waits for. With a site a customer has only what has arrived, not what has left. */
export const openQty = (sale, site) => (site ? minus(sale.q, sale.arrived ?? 0) : (sale.left ?? 0));

/**
 * Customer orders that have come in by `t`. In a world more come in later: until then no screen that shows
 * the plant at the clock may name them. The results of the 28 days count all of `run.sales`.
 */
export const salesAt = (run, t) => run.sales.filter(({ known }) => known === undefined || known <= t);

/** The day since when a supplier has delivered nothing of a material, or null if he delivers at `t`. */
export function gapSince({ config }, m, vendor, t) {
  const isClosed = (day) =>
    !!config.world?.gaps.some(
      (gap) => gap.m === m && gap.v === vendor && day >= gap.d && day < gap.d + gap.days,
    );
  let day = Math.floor(t / 86400);
  if (!isClosed(day)) {
    return null;
  }
  while (isClosed(day - 1)) {
    day--;
  }
  return day;
}

/** The customer trucks as one can know them at `t`: in a world, nobody knows yet which one will not come. */
export const pickupsAt = (run, t) =>
  run.config.world
    ? run.des.pickups.map((truck) =>
        truck.state === "Missed" && truck.come > t ? { ...truck, state: "Due" } : truck,
      )
    : run.des.pickups;

export const minus = (a, b) => round6(a - b);

/** Procured from outside: always, or because the player prefers it. */
export const isBought = ({ source, buy }) => source === "F" || (source === "X" && !!buy);

/** Planned by its level, not by single needs: reorder level (VB) and buffer (DD). */
export const byLevel = ({ mrp }) => mrp === "VB" || mrp === "DD";

/** Short digest of a text (cyrb53). Detects differences; not meant for security. */
export function hashText(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let k = 0; k < text.length; k++) {
    const code = text.charCodeAt(k);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Repeatable numbers from 0 up to 1: the same start always gives the same row. Returns the next one. */
export function numbersFrom(state) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A row of its own for each subject of a seed, so that one subject never shifts another. */
export function dice(seed, key) {
  const start = [...key].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261);
  return numbersFrom(Math.imul(seed, 2654435761) ^ start);
}

/**
 * A product whose customer orders are each planned and supplied on their own: make-to-order, SAP's planning
 * strategy 20, and planning without final assembly, strategy 50.
 */
export const isToOrder = (mat) => ["20", "50"].includes(mat.strategy) && mat.mrp === "PD";

/** Strategy 50: the forecast already orders the parts, and only the last step waits for the customer. */
export const isPlannedAhead = (mat) => mat.strategy === "50" && mat.mrp === "PD";
