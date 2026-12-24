// The order boards in front of the plant: every card is one order, its colour says where it stands.
import { orderStatus } from "../engine/prepare.js";
import { LINE_NAMES } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";

const DAY = 86400;
export const CARDS = 5; // per board
export const BOARD_NAMES = ["Purchases", ...LINE_NAMES.slice(0, 3), "Customers"];

/**
 * The colour of an order's card, or null if it has no card.
 * planned: proposed for later · yours: it waits for the player · set: placed or released
 * busy: being made or unloaded · late: past its day, or known to arrive after it
 */
export function cardTone(order, manual, time) {
  const today = Math.floor(time / DAY);
  const status = orderStatus(order, time);
  if (status === "Proposal" || status === "Fixed proposal") {
    const byHand = order.ops ? manual.make : manual.buy;
    return byHand && (order.release ?? order.d) <= today ? "yours" : "planned";
  }
  if (!["Placed", "Released", "Running", "Put aside", "Unloading"].includes(status)) {
    return null;
  }
  if (today > order.d || (!order.ops && order.arrival > order.d)) {
    return "late";
  }
  return status === "Running" || status === "Unloading" ? "busy" : "set";
}

/** What customers are still waiting for, per due day. */
function customerCards(run, time) {
  const open = new Map();
  for (const sale of run.sales) {
    open.set(sale.d, (open.get(sale.d) ?? 0) + sale.q);
  }
  let shippingDay = -1; // the last day whose truck has been loaded
  for (const truck of run.des.trucks) {
    if (truck.kind === "Outbound" && truck.t <= time) {
      shippingDay = Math.floor(truck.t / DAY);
      truck.items.forEach((item) => open.set(item.d, open.get(item.d) - item.q));
    }
  }
  const lastDue = Math.max(shippingDay, Math.floor(time / DAY) - 1);
  return [...open]
    .filter(([, qty]) => qty > 1e-6)
    .sort(([a], [b]) => a - b)
    .map(([d, qty]) => ({ key: "due" + d, d, qty, tone: d <= lastDue ? "late" : "planned" }));
}

/** One line per board. It counts orders; what the machine itself does stands on the machine's label. */
function summary(cards, board, today) {
  const number = (tone) => cards.filter((card) => card.tone === tone).length;
  if (board === 4) {
    const late = cards.filter((card) => card.tone === "late");
    if (late.length) {
      return ["late", formatNumber(late.reduce((total, card) => total + card.qty, 0)) + " packs late"];
    }
    return cards.length
      ? ["planned", formatNumber(cards[0].qty) + " due " + dayCode(cards[0].d)]
      : ["planned", "All delivered"];
  }
  if (number("yours")) {
    return ["yours", number("yours") + (board ? " to release" : " to place")];
  }
  if (number("late")) {
    // Not past its day yet: it is only known that it will come after it.
    const allToCome = cards.every((card) => card.tone !== "late" || today <= card.due);
    return ["late", number("late") + (allToCome ? " will be late" : " late")];
  }
  if (number("busy")) {
    return ["busy", board ? number("busy") + " in progress" : "Unloading"];
  }
  if (number("set")) {
    return ["set", number("set") + (board ? " released" : " on the way")];
  }
  return ["planned", cards.length ? number("planned") + " planned" : "Nothing open"];
}

/** The five boards at a moment: { cards, tone, text }. `manual` says what waits for the player. */
export function boardsAt(run, manual, time) {
  const boards = BOARD_NAMES.map(() => []);
  for (const order of run.orders) {
    const tone = order.kind === "Quality release" ? null : cardTone(order, manual, time);
    if (tone) {
      const line = order.ops && order.ops[Math.min(order.ops.length - 1, order.step ?? 0)].line;
      boards[order.ops ? 1 + Math.min(line, 2) : 0].push({
        key: order.no,
        no: order.no,
        d: order.release ?? order.d,
        due: order.d,
        tone,
      });
    }
  }
  // Work under way first, then what comes next.
  const first = ({ tone }) => (tone === "planned" ? 1 : 0);
  boards.forEach((cards) => cards.sort((a, b) => first(a) - first(b) || a.d - b.d));
  boards[4] = customerCards(run, time);
  return boards.map((cards, board) => {
    const [tone, text] = summary(cards, board, Math.floor(time / DAY));
    return { cards: cards.slice(0, CARDS), tone, text };
  });
}
