// The stock/requirements list, SAP's MD04: every open need and supply of a material by date, and what is left
// after each. Read from the documents at a time; as in SAP, its messages change no plan.
import { forecastLines } from "./forecast.js";
import { fenceEnd } from "./planning.js";
import { componentsOf, rulesAt } from "./prepare.js";
import { byLevel, isBought, isPlannedAhead, isToOrder, minus, round6, salesAt, sum } from "./util.js";

const DAY = 86400;
const DAYS = 28;
const EPS = 1e-6;

/** The MRP elements: the short name on the list, what it means, and whether it brings (1) or needs (-1) stock. */
export const ELEMENTS = {
  stock: { short: "Stock", name: "Plant stock", sign: 1 },
  safety: { short: "SafeSt", name: "Safety stock", sign: -1 },
  sale: { short: "CusOrd", name: "Customer order", sign: -1 },
  delivery: { short: "Deliv.", name: "Delivery: on the dock for a customer", sign: -1 },
  forecast: { short: "IndReq", name: "Planned independent requirement, the forecast", sign: -1 },
  dependent: { short: "DepReq", name: "Dependent requirement of a planned order", sign: -1 },
  component: { short: "OrdRes", name: "Reservation of a process order", sign: -1 },
  byHand: { short: "MtlRes", name: "Reservation by hand", sign: -1 },
  planned: { short: "PldOrd", name: "Planned order", sign: 1 },
  process: { short: "PrcOrd", name: "Process order", sign: 1 },
  request: { short: "PurRqs", name: "Purchase requisition", sign: 1 },
  purchase: { short: "POitem", name: "Purchase order", sign: 1 },
  notice: { short: "ShpgNt", name: "Shipping notice", sign: 1 },
  lot: { short: "QM lot", name: "Inspection lot", sign: 1 },
};
const FIRM = new Set(["process", "purchase", "notice"]);

/** The part of the list that holds the forecast of a material planned with strategy 50. */
export const PLANNING = "planning";

/** The exception messages the list can give, with SAP's numbers. A day belongs to those that end in one. */
export const MESSAGES = {
  "06": "Start date is in the past",
  "07": "Finish date is in the past",
  10: "Bring forward to",
  15: "Postpone to",
  20: "Cancel, not needed in the 28 days",
  30: "Comes too late, needed on",
  56: "Nothing covers this need",
  96: "Stock is below the safety stock",
};

/** A day of the planning segment that has passed: no order will come for it, and it asks for nothing. */
const isOver = (order, today) => order.planning && order.d < today;

/** All that is open for material `m`, in no order yet: [{ d, type, q, doc, order, ref }], q never below 0. */
function openElements(run, m, time, { docs, picked }, rules) {
  const list = [];
  const add = (type, d, q, more) => q > 1e-3 && list.push({ type, d, q: round6(q), ...more });
  const mine = (items, key) => sum(items, (item) => (item.m === m ? item[key] : 0));
  const today = Math.floor(time / DAY);
  for (const doc of docs) {
    const order = run.orders[doc.order - 1];
    const own = { doc, order, ref: doc.ref };
    if (doc.m === m) {
      if (doc.type === "so") {
        const onDock = picked?.get(doc.ref) ?? 0;
        add("delivery", Math.min(doc.d, today), onDock, { ref: doc.ref });
        add("sale", doc.d, minus(doc.open, onDock), own);
      } else if (doc.type === "rs" && doc.center) {
        add("byHand", doc.d, doc.items[0].open, own);
      } else if (doc.type === "pl" && !doc.gone && !isOver(order, today)) {
        add("planned", doc.d, doc.q, own);
      } else if (doc.type === "pr" && doc.status === "Open") {
        add("request", order.arrival ?? doc.d, doc.q, own);
      } else if (doc.type === "mo") {
        add("process", doc.d, doc.open, own);
        const lot = docs.find(({ type, order: id }) => type === "il" && id === doc.order);
        add("lot", testedOn(run, doc, time), doc.inTest, { ...own, doc: lot ?? doc });
      } else if (doc.type === "po" || doc.type === "st") {
        const type = order.kind === "Shipping notice" ? "notice" : "purchase";
        add(type, order.arrival ?? doc.d, doc.open, own);
      }
    }
    // What an order takes, on the day it starts.
    if (doc.type === "pl" && !doc.gone && !isOver(order, today)) {
      add("dependent", order.release, mine(componentsOf(order, time, rules), "q"), own);
    } else if (doc.type === "rs" && !doc.center) {
      add("component", order.release, mine(doc.items, "open"), own);
    }
  }
  for (const { id, d, q } of forecastLines(rules.orders, salesAt(run, time), m, rules.mats[m], today)) {
    add("forecast", d, q, { ref: id, doc: docs.find(({ type, ref }) => type === "fc" && ref === id) });
  }
  // Opening stock in inspection has a day on which it is released, but no document.
  for (const order of run.orders) {
    if (order.kind === "Quality release" && order.m === m && !(order.finishAt <= time)) {
      add("lot", order.arrival, order.q, { order, ref: order.no });
    }
  }
  return list;
}

/** Make-to-order: what lies in the store for each customer order, order id → quantity. */
function ownStock(run, m, time) {
  const perLot = new Map();
  const add = (lot, q) => perLot.set(lot, (perLot.get(lot) ?? 0) + q);
  for (const { t, q, lot, inputs } of run.des.series[m]) {
    if (t > time) {
      break;
    }
    if (q > 0) {
      add(lot, q);
    }
    inputs?.forEach((input) => add(input.lot, -input.q));
  }
  const perSale = new Map();
  for (const [lot, q] of perLot) {
    const sale = run.orders[lot - 1]?.sale;
    if (sale && q > EPS) {
      perSale.set(sale, round6((perSale.get(sale) ?? 0) + q));
    }
  }
  return perSale;
}

/** The day a batch in its test can be used, as far as anybody knows. */
function testedOn(run, { order, d }, time) {
  const batch = run.batches?.find(({ id }) => id === order);
  const now = batch?.log.findLast(({ t }) => t <= time)?.state;
  const next = batch?.log.find(({ t }) => t > time);
  return next && ["Testing", "Rework"].includes(now) ? Math.floor(next.t / DAY) : d;
}

const workdaysBefore = (day, count) => {
  let date = day;
  for (let left = count; left > 0; ) {
    date--;
    left -= ((date % 7) + 7) % 7 < 5 ? 1 : 0;
  }
  return date;
};

/**
 * The list of material `m` at `time`: { rows, fence, lead, lasts }. rows, in order of date and receipts before
 * needs, are { d, type, q, left, doc, order, ref, message, to }: q with its sign, left the available quantity after it,
 * message a key of MESSAGES and to the day an order should move to. A material made to order has a part for each
 * customer order, whose rows name it in `sale` and have a balance of their own, after the rows of the plant.
 * `docs` are the documents at that time, `stock` is what lies in the plant and may be used, `picked` how much of
 * it stands on the dock for each customer order. lasts: the first day on which less than the safety stock is left,
 * counting only stock, also firm orders, and also proposals; null if there is none.
 */
export function stockList(run, m, time, { docs, stock, picked }) {
  const rules = rulesAt(run, time);
  const mat = rules.mats[m];
  const today = Math.floor(time / DAY);
  const toOrder = isToOrder(mat);
  const isPlanned = !byLevel(mat); // reorder point and buffer look at the level, not at the needs
  const elements = openElements(run, m, time, { docs, picked }, rules);
  // Make-to-order parts: each customer order's own, and with strategy 50 the planning segment of the forecast.
  const saleOf = ({ type, ref, order }) => {
    if (!toOrder) {
      return undefined;
    }
    if (type === "forecast" || order?.planning) {
      return isPlannedAhead(mat) ? PLANNING : undefined;
    }
    return type === "sale" || type === "delivery" ? ref : order?.sale;
  };
  const owned = toOrder ? ownStock(run, m, time) : new Map();
  for (const [sale, q] of picked ?? []) {
    if (toOrder && elements.some((one) => one.type === "delivery" && one.ref === sale)) {
      owned.set(sale, round6((owned.get(sale) ?? 0) + q));
    }
  }
  const segments = [
    undefined,
    ...new Set(
      elements
        .map(saleOf)
        .concat([...owned.keys()])
        .filter(Boolean),
    ),
  ];
  const parts = segments.map((sale) =>
    partOf({
      elements: elements.filter((element) => saleOf(element) === sale),
      stock: sale ? (owned.get(sale) ?? 0) : round6(Math.max(0, stock - sum([...owned.values()], (q) => q))),
      safety: isPlanned && !toOrder ? mat.ss : 0,
      sale,
      mat,
      today,
      isPlanned,
    }),
  );
  const leads = mat.usePIR
    ? mat.vendors.filter(({ allowed }) => allowed).map(({ lead }) => lead)
    : [mat.lead];
  const lasts = [[], FIRM, null].map((kinds) => {
    const days = parts.map(({ rows }) => firstShortage(rows, kinds)).filter((d) => d != null);
    return days.length ? Math.min(...days) : null;
  });
  return {
    rows: parts.flatMap(({ rows }) => rows),
    fence: mat.fence && !toOrder ? fenceEnd(mat, today) : null,
    lead: isBought(mat) ? today + Math.min(...leads) : null,
    lasts: { stock: lasts[0], firm: lasts[1], all: lasts[2] },
  };
}

/** The rows of the plant, or of one customer order made to order. */
function partOf({ elements, stock, safety, sale, mat, today, isPlanned }) {
  const place = ({ type }) => (ELEMENTS[type].sign > 0 ? 0 : 1);
  elements.sort((a, b) => a.d - b.d || place(a) - place(b));

  // Which need each receipt is there for, the earliest first: that is the day it should come.
  const early = isPlanned ? (mat.early ?? 0) : 0;
  const needs = elements
    .filter((element) => place(element))
    .map((element) => ({ element, d: early ? workdaysBefore(element.d, early) : element.d }))
    .sort((a, b) => a.d - b.d);
  const coming = elements.filter((element) => !place(element));
  let balance = minus(stock, safety);
  const wanted = new Map(); // receipt → the day of the first need it covers
  const pull = (day) => {
    while (balance < -EPS && coming.length) {
      const next = coming.shift();
      wanted.set(next, day);
      balance = round6(balance + next.q);
    }
  };
  pull(today);
  const uncovered = new Set();
  for (const { element, d } of needs) {
    balance = round6(balance - element.q);
    pull(d);
    if (balance < -EPS) {
      uncovered.add(element);
    }
  }
  function messageOf(element) {
    const { type, d, order } = element;
    if (ELEMENTS[type].sign < 0) {
      return isPlanned && uncovered.has(element) ? { message: "56" } : {};
    }
    if (FIRM.has(type) && d < today) {
      return { message: "07" };
    }
    const isLate = (type === "planned" || type === "request") && !order.planning;
    if (isLate && order.release != null && order.release < today) {
      return { message: "06" };
    }
    if (!isPlanned || type === "lot") {
      return {};
    }
    const to = wanted.get(element);
    if (to < d) {
      // The next MRP run makes a proposal again anyway, so it cannot be moved: it is as early as it can be.
      return { message: FIRM.has(type) || order.fixed ? "10" : "30", to: Math.max(today, to) };
    }
    if (!FIRM.has(type) && !order.fixed) {
      return {};
    }
    return to == null ? { message: "20" } : to > d ? { message: "15", to } : {};
  }

  const rows = [{ d: today, type: "stock", q: stock }];
  if (safety > 0) {
    rows.push({ d: today, type: "safety", q: safety, ...(stock < safety - EPS && { message: "96" }) });
  }
  rows.push(...elements.map((element) => ({ ...element, ...messageOf(element) })));
  let left = 0;
  for (const row of rows) {
    row.q = row.type === "stock" ? row.q : round6(row.q * ELEMENTS[row.type].sign);
    left = round6(left + row.q);
    row.left = left;
    if (sale) {
      row.sale = sale;
    }
  }
  return { rows };
}

/** The day of the first need that stock and these kinds of receipts leave open, null if there is none. */
function firstShortage(rows, kinds) {
  let left = 0;
  for (const { type, q, d } of rows) {
    if (q <= 0 || type === "stock" || !kinds || (kinds.has?.(type) ?? false)) {
      left = round6(left + q);
      if (left < -EPS && ELEMENTS[type].sign < 0) {
        return d;
      }
    }
  }
  return null;
}
