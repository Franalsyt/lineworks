// What a run with a dock costs, in words and rows for the screens. Only reads; costs.js does the counting.
import { LINE_NAMES, UNITS } from "../engine/catalog.js";
import { costs } from "../engine/costs.js";
import { formatNumber, sum } from "../engine/util.js";
import { duration, euroGap, money } from "./format.js";

const EPS = 1e-6;
const HOUR = 3600;
const BY_HAND = LINE_NAMES.indexOf("Hand packing");

const bills = new WeakMap(); // the bill of a run never changes
export function billOf(run) {
  if (!bills.has(run)) {
    bills.set(run, costs(run));
  }
  return bills.get(run);
}

/** "+€145", "-€20" or "€0". */
export function moneyChange(value) {
  const whole = Math.round(value);
  return (whole > 0 ? "+" : whole < 0 ? "-" : "") + money(Math.abs(whole));
}

/** "€0.62": for amounts of a few cents, which money() would round away. */
export const cents = (value) => "€" + value.toFixed(2);

/** The bill in two or three sentences. `base` is the baseline, or null if this run is the baseline. */
export function billText(run, base) {
  const { total, lines } = billOf(run);
  const amount = (...keys) => sum(lines, (line) => (keys.includes(line.key) ? line.amount : 0));
  const change = base && euroGap(total, billOf(base).total);
  const against =
    change == null
      ? ""
      : !change
        ? ", as much as the baseline"
        : `, ${money(Math.abs(change))} ${change < 0 ? "less" : "more"} than the baseline`;
  const lost = amount("late", "missing");
  return (
    `The 28 days cost ${money(total)}${against}. ` +
    (lost >= 0.5
      ? `${money(lost)} of it is for packs that came late or not at all.`
      : "No pack came late, so nothing is charged for that.")
  );
}

/** True once an order has made its whole quantity. Before that its standard cannot be compared. */
export const isWhole = ({ made, q }) => made >= q - EPS;

/** The production orders with the largest cost above their standard, the largest first. */
export const furthestAbove = (run) =>
  billOf(run)
    .orders.filter((order) => isWhole(order) && order.total - order.standard >= 0.5)
    .sort((a, b) => b.total - b.standard - (a.total - a.standard));

/** The bill of one production order, or undefined before its first work. */
export const orderBill = (run, id) => billOf(run).orders.find((order) => order.id === id);

/**
 * Why an order did not cost its standard: { more, free }. more: what the standard does not hold, such as
 * ["1.5 h of cleaning", "41 bottles made again"]. free: some of its materials had no price.
 */
export function extras(run, id) {
  const { m, ops, rejected = 0 } = run.orders[id - 1];
  const hours = (state, only = () => true) =>
    sum(run.des.periods, (list, line) =>
      sum(list, ({ job, state: doing, a, b }) => (job === id && doing === state && only(line) ? b - a : 0)),
    ) / HOUR;
  const isByHand = (line) => line === BY_HAND;
  const planned = sum(ops, (op) => (isByHand(op.line) && op.alt ? op.alt : op).setup);
  const more = [
    [hours("Cleaning"), (h) => duration(h * HOUR) + " of cleaning"],
    [hours("Setup") - planned, (h) => duration(h * HOUR) + " more setup"],
    [hours("Running", isByHand), (h) => duration(h * HOUR) + " of packing by hand"],
    [rejected, (n) => `${formatNumber(n)} ${UNITS[m] === "btls" ? "bottles" : UNITS[m]} made again`],
  ];
  const free = run.des.events.some(
    ({ why, lot, inputs }) =>
      why === "Component issue" &&
      lot === id &&
      inputs.some((input) => {
        const from = run.orders[input.lot - 1];
        return from && !from.ops && from.price === 0;
      }),
  );
  return { more: more.filter(([amount]) => amount > 0.05).map(([amount, text]) => text(amount)), free };
}

/** "a, b and c" */
export const listed = (words) =>
  words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words.at(-1) : (words[0] ?? "");
