export const formatNumber = (value) =>
  Number.isFinite(value) ? Number(value.toFixed(2)).toLocaleString("en-US") : "—";

export const dayCode = (day) =>
  day >= 0 && day < 999 ? "D" + String(day + 1).padStart(2, "0") : day < 0 ? "Prior" : "—";

export const clone = (value) => JSON.parse(JSON.stringify(value));

export const round6 = (value) => Math.round(value * 1000000) / 1000000;

export const sum = (list, measure) => list.reduce((total, item, k) => total + measure(item, k), 0);

export const times = (count, make = () => 0) => Array.from({ length: count }, (_, k) => make(k));

export const minus = (a, b) => round6(a - b);
