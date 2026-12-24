export const formatNumber = (value) =>
  Number.isFinite(value) ? Number(value.toFixed(2)).toLocaleString("en-US") : "—";

export const dayCode = (day) =>
  day >= 0 && day < 999 ? "D" + String(day + 1).padStart(2, "0") : day < 0 ? "Prior" : "—";

export const clone = (value) => JSON.parse(JSON.stringify(value));

export const round6 = (value) => Math.round(value * 1000000) / 1000000;

export const sum = (list, measure) => list.reduce((total, item, k) => total + measure(item, k), 0);

export const times = (count, make = () => 0) => Array.from({ length: count }, (_, k) => make(k));

/** Packs a customer still waits for. With a site a customer has only what has arrived, not what has left. */
export const openQty = (sale, site) => (site ? minus(sale.q, sale.arrived ?? 0) : (sale.left ?? 0));

export const minus = (a, b) => round6(a - b);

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
