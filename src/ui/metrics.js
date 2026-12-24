import { formatNumber } from "../engine/util.js";
import { money, oneDecimal, percent } from "./format.js";

export const METRICS = [
  ["Target", "On-time delivery", "service", percent, ""],
  ["PackageCheck", "Output", "packed", formatNumber, "packs"],
  ["Clock3", "Blocked time", "blocked", oneDecimal, "h"],
  ["Wallet", "Purchase spend", "cost", money, ""],
];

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
];

export const SERVICE_GOALS = [0, 95, 90, 90, 95, 90, 90, 90];
