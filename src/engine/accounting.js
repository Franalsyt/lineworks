// The books of the plant: the journal entries that follow from its documents, as finance sees them in SAP.
// Read-only: nothing here steers the plant. The account numbers are made up; every company has its own.
import { LINE_NAMES, MATERIALS, materialType } from "./catalog.js";
import { activityPrices, costs } from "./costs.js";
import { OWN_USE, lineCenter } from "./organisation.js";
import { versionFor } from "./planning.js";
import { isBought, sum } from "./util.js";

const DAY = 86400;
const EVENING = DAY - 60; // the costs of a day are booked a minute before midnight
const LAST_EVENING = 27 * DAY + EVENING;
const EPS = 1e-6;

/**
 * number → { name, key }. key is the transaction key of SAP: with it and the valuation class of the material
 * the system finds the account of a goods movement by itself. Accounts from 400000 on are profit and loss.
 */
export const ACCOUNTS = {
  110000: { name: "Receivables from customers" },
  130000: { name: "Stock, raw materials", key: "BSX" },
  130500: { name: "Stock, packaging", key: "BSX" },
  137900: { name: "Stock, semifinished products", key: "BSX" },
  137920: { name: "Stock, finished products", key: "BSX" },
  138000: { name: "Work in process" },
  139000: { name: "Stock of other plants", key: "BSX" },
  200000: { name: "Equity, opening balance" },
  210000: { name: "Payables to suppliers" },
  211000: { name: "GR/IR clearing", key: "WRX" },
  220000: { name: "Accrued costs, not paid yet" },
  400000: { name: "Revenue" },
  510000: { name: "Raw materials and packaging used", key: "GBB-VBR" },
  511000: { name: "Semifinished products used", key: "GBB-VBR" },
  520000: { name: "Cost of goods sold", key: "GBB-VAX" },
  530000: { name: "Factory output", key: "GBB-AUF" },
  531000: { name: "Change in work in process" },
  540000: { name: "Price differences", key: "PRD" },
  550000: { name: "Scrap", key: "GBB-VNG" },
  560000: { name: "Inventory differences", key: "GBB-INV" },
  610000: { name: "Wages" },
  620000: { name: "Energy" },
  621000: { name: "Power connection" },
  630000: { name: "Forklifts and technicians" },
  640000: { name: "Repairs and services" },
  650000: { name: "Trucks" },
  660000: { name: "Rented places" },
  661000: { name: "Stock keeping" },
  670000: { name: "Penalties for late packs" },
  671000: { name: "Penalties for missing packs" },
  680000: { name: "Handling of returned packs" },
  900000: { name: "Labor charged to orders" },
  910000: { name: "Energy charged to orders" },
};
/** Profit and loss, not balance sheet. */
export const isResult = (account) => Number(account) >= 400000;

/** The account of each cost of costs.js. */
const COST_ACCOUNTS = {
  people: 610000,
  energy: 620000,
  power: 621000,
  staff: 630000,
  repairs: 640000,
  trucks: 650000,
  rooms: 660000,
  stock: 661000,
  late: 670000,
  missing: 671000,
  returned: 680000,
};

/** The kinds of journal entry, as SAP codes them. */
export const ENTRY_KINDS = {
  WE: "Goods receipt",
  WA: "Goods issue",
  WL: "Goods issue for a delivery",
  RE: "Supplier invoice",
  RV: "Billing",
  CO: "Controlling",
  SA: "General ledger",
};

const VALUATION = {
  ROH: ["3000", 130000],
  VERP: ["3050", 130500],
  HALB: ["7900", 137900],
  FERT: ["7920", 137920],
};
export const valuationClass = (m) => VALUATION[materialType(m)][0];
export const stockAccount = (m) => VALUATION[materialType(m)][1];
const usedAccount = (m) => (MATERIALS[m].level < 3 ? 511000 : 510000);

/** S: valued at a fixed standard price, for what is made here. V: at the moving average of the prices paid. */
export const priceControl = (m) => (MATERIALS[m].level < 3 ? "S" : "V");

/**
 * What a material should cost by the data of `config`, rolled up from the bottom as a cost estimate in SAP: the
 * components at their own cost, and with a site the hours of the lines, for one lot of the costing lot size. A
 * bought material costs what its first supplier asks. Returns { price, lot, version, items }, price for one
 * unit and items for the lot: [{ m, q, price, amount }] and [{ line, activity, q, price, amount }].
 */
export function costEstimate(config, m) {
  const mat = config.mats[m];
  const lot = mat.size;
  if (isBought(mat)) {
    return { price: mat.vendors[0].price, lot, items: [] };
  }
  const { index } = versionFor(mat, 0, lot);
  const { bom, ops } = mat.versions[index];
  const isVial = !!config.quality && MATERIALS[m].level === 1 && ops.length === 1;
  const scrap = isVial ? 1 + config.quality.allowance / 100 : 1; // the plan expects some to be rejected
  const item = (what, q, price) => ({ ...what, q, price, amount: q * price });
  const items = [
    ...bom.map((part) => item({ m: part.m }, part.q * lot * scrap, costEstimate(config, part.m).price)),
    ...ops.flatMap(({ line, setup, rate }) => {
      const prices = config.site ? activityPrices(config, line) : {}; // without a site nobody is paid
      return Object.entries(prices).map(([activity, price]) =>
        item({ line, activity }, setup + lot / rate, price),
      );
    }),
  ];
  return { price: sum(items, ({ amount }) => amount) / lot, lot, version: index, items };
}

/** What a unit costs by origin, through all levels below it: { materials, labor, energy }. */
export function costComponents(config, m) {
  const { price, lot, items } = costEstimate(config, m);
  const own = { materials: items.length ? 0 : price, labor: 0, energy: 0 };
  for (const { m: part, activity, q, amount } of items) {
    const below = part == null ? { [activity]: amount } : costComponents(config, part);
    for (const [origin, value] of Object.entries(below)) {
      own[origin] += (part == null ? value : value * q) / lot;
    }
  }
  return own;
}

/** The share of the standard price that stands for the hours of the lines, 0 to 1. The rest is materials. */
export function hoursShare(config, m) {
  const { items } = costEstimate(config, m);
  const hours = items.filter(({ activity }) => activity);
  return sum(hours, ({ amount }) => amount) / (sum(items, ({ amount }) => amount) || 1);
}

/** Which way a movement changes the value of the stock. Moves inside the plant change none. */
const SIGN = { 101: 1, 262: 1, 653: 1, 201: -1, 261: -1, 553: -1, 601: -1, 702: -1 };
const TEXTS = {
  101: ["WE", "Goods receipt"],
  201: ["WA", "Goods issue to a cost center"],
  261: ["WA", "Goods issue to an order"],
  262: ["WA", "Goods return from an order"],
  553: ["WA", "Scrapping"],
  601: ["WL", "Goods issue for a delivery"],
  653: ["WL", "Return from a customer"],
  702: ["WI", "Inventory difference"],
};

/**
 * The journal entries at `time`, in order of time: [{ t, kind, status, lines, amount, m, q, ref, from }]. docs are
 * the documents of that moment, and moves their single goods movements in order of time, [{ q, doc }]. A line is
 * { account, amount, m?, q?, order?, center? }: a debit is positive, a credit negative, and the lines of an entry
 * add up to 0. order is the id of the process order that carries the amount, center the cost center.
 */
export function journal(run, time, docs, moves) {
  const [{ config: opening }] = run.planningData();
  const entries = [];
  const enter = (t, kind, status, lines, doc) => {
    const kept = lines.filter(({ amount }) => Math.abs(amount) > EPS);
    if (kept.length) {
      const amount = sum(kept, (line) => Math.max(0, line.amount));
      const { m, q, ref = "" } = doc ?? {};
      entries.push({ t, kind, status, lines: kept, amount, m, q, ref, from: doc ? [doc] : [] });
    }
  };

  // ---- The stock, movement by movement ----
  const store = opening.mats.map(({ stock, quality }, m) => ({
    q: stock + quality,
    price: costEstimate(opening, m).price,
  }));
  const worth = store.map(({ q, price }, m) => ({ account: stockAccount(m), amount: q * price, m, q }));
  const equity = { account: 200000, amount: -sum(worth, ({ amount }) => amount) };
  enter(0, "SA", "Opening balance", [...worth, equity]);

  /** What a supplier is paid for a piece. Nobody is paid for stock that only changes plant. */
  const paidFor = ({ movement, order }) => {
    const source = run.orders[order - 1];
    return movement === "101" && !source.ops && source.kind !== "Stock transfer" ? source.price : null;
  };
  const changes = new Map(); // material document → change in the value of the stock
  for (const { q, doc } of moves) {
    const { m, movement } = doc;
    if (SIGN[movement]) {
      const own = store[m];
      const before = own.q * own.price;
      const paid = paidFor(doc);
      if (paid != null && priceControl(m) === "V") {
        own.price = (before + q * paid) / (own.q + q);
      }
      own.q += SIGN[movement] * q;
      changes.set(doc, (changes.get(doc) ?? 0) + own.q * own.price - before);
    }
  }
  function goodsLines(doc, value) {
    const { m, q, movement, order, center } = doc;
    const source = run.orders[order - 1];
    const stock = { account: stockAccount(m), amount: value, m, q: SIGN[movement] * q };
    const against = (account, more) => [stock, { account, amount: -value, ...more }];
    const paid = paidFor(doc);
    if (paid != null) {
      const cost = q * paid; // what differs from the standard price of a material is a price difference
      return [stock, { account: 211000, amount: -cost }, { account: 540000, amount: cost - value, m }];
    }
    return {
      101: () => (source.ops ? against(530000, { order }) : against(139000)),
      201: () => against(usedAccount(m), { center }),
      261: () => against(usedAccount(m), { order }),
      262: () => against(usedAccount(m), { order }),
      553: () => against(550000, { center: lineCenter(source.ops[0].line) }),
      601: () => against(520000),
      653: () => against(520000),
      702: () => against(560000, { center: OWN_USE }),
    }[movement]();
  }

  // ---- One entry for every document that changes a value ----
  function workLines({ work, order }) {
    const amounts = LINE_NAMES.map(() => ({ labor: 0, energy: 0 }));
    for (const { line, config, hours } of work) {
      const { labor, energy } = activityPrices(config, line);
      amounts[line].labor += hours * labor;
      amounts[line].energy += hours * energy;
    }
    return amounts.flatMap(({ labor, energy }, line) =>
      [
        [900000, labor],
        [910000, energy],
      ].flatMap(([account, amount]) => [
        { account, amount, order },
        { account, amount: -amount, center: lineCenter(line) },
      ]),
    );
  }
  for (const doc of docs) {
    const { t, type, movement, amount } = doc;
    if (changes.has(doc)) {
      enter(t, ...TEXTS[movement], goodsLines(doc, changes.get(doc)), doc);
    } else if (type === "iv") {
      const lines = [
        { account: 211000, amount },
        { account: 210000, amount: -amount },
      ];
      enter(t, "RE", "Supplier invoice", lines, doc);
    } else if (type === "bl") {
      const lines = [
        { account: 110000, amount },
        { account: 400000, amount: -amount },
      ];
      enter(t, "RV", "Billing", lines, doc);
    } else if (type === "cf" && opening.site) {
      enter(t, "CO", "Work charged to an order", workLines(doc), doc);
    }
  }
  if (opening.site) {
    const { centers } = costsOf(run);
    for (let day = 0; day * DAY + EVENING <= time; day++) {
      const lines = centers.map(({ key, center, days }) => ({
        account: COST_ACCOUNTS[key],
        amount: days[day],
        ...(center && { center }),
      }));
      const total = { account: 220000, amount: -sum(lines, ({ amount }) => amount) };
      enter(day * DAY + EVENING, "SA", "Costs of the day", [...lines, total]);
    }
  }

  // ---- Settlement: an order that is complete passes on what it still carries ----
  const carried = new Map(); // order id → its costs less what it was credited for
  for (const { order, amount } of entries.flatMap(({ lines }) => lines)) {
    if (order) {
      carried.set(order, (carried.get(order) ?? 0) + amount);
    }
  }
  for (const doc of docs.filter(({ type }) => type === "mo")) {
    const { order } = doc;
    const { finishAt } = run.orders[order - 1];
    const rest = carried.get(order) ?? 0;
    if (finishAt != null && finishAt <= time) {
      const lines = [
        { account: 540000, amount: rest, m: doc.m },
        { account: 530000, amount: -rest, order },
      ];
      enter(finishAt, "SA", "Settlement", lines, doc);
    } else if (time >= LAST_EVENING) {
      const lines = [
        { account: 138000, amount: rest },
        { account: 531000, amount: -rest },
      ];
      enter(LAST_EVENING, "SA", "Work in process", lines, doc);
    }
  }
  return entries.sort((a, b) => a.t - b.t);
}

const bills = new WeakMap(); // the costs of a finished run never change
function costsOf(run) {
  if (!bills.has(run)) {
    bills.set(run, costs(run));
  }
  return bills.get(run);
}

// ---- Reports: each one only adds up the lines of the journal entries ----

const linesOf = (docs) =>
  docs.flatMap(({ type, lines, status }) =>
    type === "fi" ? lines.map((line) => ({ ...line, status })) : [],
  );

/** Adds up amounts per key: [key, sums], in the order of the keys. */
function gather(lines, keyOf, start, count) {
  const found = new Map();
  for (const line of lines) {
    const key = keyOf(line);
    if (key != null) {
      if (!found.has(key)) {
        found.set(key, start());
      }
      count(found.get(key), line);
    }
  }
  return [...found].sort(([a], [b]) => a - b);
}

/** [{ account, balance }]: a debit balance is positive. The balances add up to 0. */
export const accountBalances = (docs) =>
  gather(
    linesOf(docs),
    ({ account }) => account,
    () => ({ balance: 0 }),
    (own, { amount }) => (own.balance += amount),
  ).map(([account, own]) => ({ account, ...own }));

/** [{ m, q, value, price }]: the stock of each material in the books. Without stock the last price stays. */
export const stockValues = (docs) =>
  gather(
    linesOf(docs).filter(({ q }) => q != null),
    ({ m }) => m,
    () => ({ q: 0, value: 0, price: 0 }),
    (own, { q, amount }) => {
      own.q += q;
      own.value += amount;
      own.price = own.q > EPS ? own.value / own.q : amount / q;
    },
  ).map(([m, own]) => ({ m, ...own }));

/**
 * [{ order, materials, activities, credit, settled }] for each process order with costs: what it was charged
 * with, what it was credited for at the standard price, and the difference that its settlement passed on.
 */
export const orderCosts = (docs) =>
  gather(
    linesOf(docs),
    ({ order }) => order,
    () => ({ materials: 0, activities: 0, credit: 0, settled: 0 }),
    (own, { account, amount, status }) => {
      if (status === "Settlement") {
        own.settled -= amount;
      } else if (account === 530000) {
        own.credit -= amount;
      } else {
        own[account < 600000 ? "materials" : "activities"] += amount;
      }
    },
  ).map(([order, own]) => ({ order, ...own }));

/** [{ center, costs, charged }]: what each cost center cost, and what it passed on to orders. */
export const centerCosts = (docs) =>
  gather(
    linesOf(docs),
    ({ center }) => center,
    () => ({ costs: 0, charged: 0 }),
    (own, { account, amount }) => {
      if (account >= 900000) {
        own.charged -= amount;
      } else {
        own.costs += amount;
      }
    },
  ).map(([center, own]) => ({ center, ...own }));
