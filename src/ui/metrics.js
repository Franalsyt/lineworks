import { formatNumber } from "../engine/util.js";
import { money, oneDecimal, percent, euroGap } from "./format.js";

export const METRICS = [
  ["Target", "On-time delivery", "service", percent, ""],
  ["PackageCheck", "Output", "packed", formatNumber, "packs"],
  ["Clock3", "Blocked time", "blocked", oneDecimal, "h"],
  ["Wallet", "Purchase spend", "cost", money, ""],
];

/** What changed in one number: { text: "-4.3 h", better, size }, or null if it reads the same. */
export function changeOf([, , key, format, unit], from, to) {
  if (from[key] == null || to[key] == null || format(from[key]) === format(to[key])) {
    return null;
  }
  const share = key === "service";
  const change = share
    ? Math.round(to[key] * 10) / 10 - Math.round(from[key] * 10) / 10 // as the figures read
    : key === "siteCost"
      ? euroGap(to[key], from[key])
      : to[key] - from[key];
  const amount = share ? oneDecimal(Math.abs(change)) : format(Math.abs(change));
  const name = share ? (amount === "1" ? "point" : "points") : unit;
  return {
    up: change > 0,
    amount: amount + (name ? " " + name : ""),
    text: (change > 0 ? "+" : "-") + amount + (name ? " " + name : ""),
    better: key === "packed" ? null : change > 0 === share, // more output is not better by itself
    size: Math.abs(change) / Math.max(1, Math.abs(from[key])),
  };
}

/** What a run brought, in a sentence or two. On-time delivery comes first. */
export function resultText(from, to) {
  if (to.service == null) {
    return "This plan has no customer orders.";
  }
  const [service, ...others] = METRICS.map((metric) => [metric[1], changeOf(metric, from, to)]);
  const direction = ({ up, amount }) => (up ? "up " : "down ") + amount;
  const start = percent(to.service) + " on time";
  // Only a plant with a dock has a total cost.
  const cost = changeOf([, , "siteCost", money, ""], from, to);
  const total = cost ? " Total cost " + direction(cost) + "." : "";
  if (service[1]) {
    return start + ", " + direction(service[1]) + "." + total;
  }
  if (total) {
    return start + (from.service == null ? "." : ", unchanged.") + total;
  }
  const [name, change] = others
    .filter(([, entry]) => entry)
    .reduce((best, entry) => (best[1]?.size >= entry[1].size ? best : entry), []);
  return (
    start + (from.service == null ? "." : ", unchanged.") + (change ? ` ${name} ${direction(change)}.` : "")
  );
}

export const COMPARE_MEASURES = [
  ...METRICS.map(([_icon, title, key, format]) => [title, key, format]),
  ["Peak backlog", "peak", formatNumber],
  ["Late at due date", "late", formatNumber],
  ["End backlog", "backlog", formatNumber],
  ["Mean pack stock", "avgStock", oneDecimal],
  ["Planned overload (h)", "overload", oneDecimal],
  ["Waiting for components (h)", "starved", oneDecimal],
  ["Receipt count", "orders", formatNumber],
  // These exist only in scenarios that have them.
  ["Cleaning (h)", "clean", oneDecimal],
  ["Waiting for people (h)", "noCrew", oneDecimal],
  ["Bottles rejected", "rejected", formatNumber],
  ["Blend scrapped (L)", "scrapped", formatNumber],
  ["Repair and service (h)", "down", oneDecimal],
  ["Waiting for power (h)", "noPower", oneDecimal],
  ["Returned packs", "returned", formatNumber],
  ["Customer trucks", "trucks", formatNumber],
  ["Total cost", "siteCost", money],
  ["Sales", "revenue", money],
  ["Margin", "margin", money],
];

export const SERVICE_GOALS = [0, 95, 90, 90, 95, 90, 90, 90, 90, 90];
