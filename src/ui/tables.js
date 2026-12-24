// The tables a run with a dock can be exported as: rows of plain values, the headings first. Only reads.
import { MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { billOf } from "./bill.js";
import { loadText, placeName } from "./dock.js";
import { DAY, clock } from "./format.js";

const at = (t) => (t == null ? ["", ""] : [Math.floor(t / DAY) + 1, clock(t)]);
const euros = (value) => (value == null ? "" : value.toFixed(2));

/** Moves of forklifts and what waited, in order of time. */
export function moveTable(run) {
  const moves = run.des.moves.map((move) => {
    const { a, b, lift, m, q, from, to } = move;
    return {
      a,
      row: ["Move", ...at(a), ...at(b), lift + 1, MATERIAL_NAMES[m], q, UNITS[m], placeName(from, m)].concat(
        placeName(to, m),
        loadText(move, run.orderNo),
        "",
      ),
    };
  });
  const waits = run.des.waits.map(({ a, b, what, m, q, why }) => {
    const goods = m == null ? ["", "", ""] : [MATERIAL_NAMES[m], q, UNITS[m]];
    return { a, row: ["Wait", ...at(a), ...at(b), "", ...goods, "", "", what, why] };
  });
  const heading = "Kind,Start day,Start,End day,End,Forklift,Material,Quantity,Unit,From,To,For,Reason".split(
    ",",
  );
  return [heading, ...[...moves, ...waits].sort((x, y) => x.a - y.a).map(({ row }) => row)];
}

/** `base`: the baseline, which can be a run without a bill. */
export function costTable(run, base) {
  const [bill, before] = [run, base].map((one) => (one.config.site ? billOf(one) : null));
  return [
    ["Cost", "EUR", "Baseline EUR"],
    ...bill.lines.map(({ name, amount }, k) => [name, euros(amount), euros(before?.lines[k].amount)]),
    ["Total", euros(bill.total), euros(before?.total)],
  ];
}

export function orderTable(run) {
  const { orders, rest, total } = billOf(run);
  const empty = Array(7).fill("");
  return [
    "Order,Material,Unit,Quantity,Made by D28,Materials EUR,People EUR,Energy EUR,Total EUR,Standard EUR".split(
      ",",
    ),
    ...orders.map(({ no, m, q, made, materials, people, energy, total: sum, standard }) => [
      no,
      MATERIAL_NAMES[m],
      UNITS[m],
      q,
      made,
      ...[materials, people, energy, sum, standard].map(euros),
    ]),
    ["Not on an order", ...empty, euros(rest), ""],
    ["Total", ...empty, euros(total), ""],
  ];
}
