// The run as SAP would record it: one document for every step, with its number, table and predecessors.
// Read from a finished run; nothing here steers the plant.
import { journal } from "./accounting.js";
import { OWN_USE, PLANT, locationOf } from "./organisation.js";
import { partsCheck, shortOf } from "./partscheck.js";
import { componentsOf, quantityAt, rulesAt } from "./prepare.js";
import { manualIssues, takeLots } from "./reservations.js";
import { minus, round6, salesAt, sum } from "./util.js";

const DAY = 86400;
const HOUR = 3600;

/**
 * The kinds of document: name, table, transaction that shows it, and where its number range starts. The
 * ranges look like SAP's and keep the kinds apart; in a real system every company sets its own.
 * Medicine is made with process orders. SAP keeps them in the tables of production orders.
 */
export const DOC_TYPES = {
  so: { name: "Sales order", table: "VBAK / VBAP", code: "VA03", range: 5000000 },
  fc: { name: "Forecast (PIR)", table: "PBIM / PBED", code: "MD63", range: 2000000 },
  pl: { name: "Planned order", table: "PLAF", code: "MD13", range: 3000000 },
  pr: { name: "Purchase requisition", table: "EBAN", code: "ME53N", range: 10000000 },
  po: { name: "Purchase order", table: "EKKO / EKPO", code: "ME23N", range: 4500000000 },
  st: { name: "Stock transport order", table: "EKKO / EKPO", code: "ME23N", range: 4600000000 },
  mo: { name: "Process order", table: "AUFK / AFKO", code: "COR3", range: 60000000 },
  rs: { name: "Reservation", table: "RESB", code: "MB25", range: 7000000 },
  cf: { name: "Confirmation", table: "AFRU", code: "CORT", range: 8000000 },
  md: { name: "Material document", table: "MATDOC", code: "MB51", range: 4900000000 },
  il: { name: "Inspection lot", table: "QALS", code: "QA32", range: 89000000000 },
  dl: { name: "Outbound delivery", table: "LIKP / LIPS", code: "VL03N", range: 80000000 },
  iv: { name: "Supplier invoice", table: "RBKP / RSEG", code: "MIR4", range: 5100000000 },
  bl: { name: "Billing document", table: "VBRK / VBRP", code: "VF03", range: 90000000 },
  fi: { name: "Journal entry", table: "ACDOCA", code: "FB03", range: 100000000 },
};

/** Why the game moved stock → SAP movement type. What is not here is no posting of its own in SAP. */
const MOVEMENTS = {
  "Component issue": "261",
  "Returned from order": "262",
  "To the dock": "311",
  "Planned order": "101",
  "Production order": "101",
  "Process order": "101",
  "Into quarantine": "101",
  "Purchase req.": "101",
  "Purchase order": "101",
  "Shipping notice": "101",
  "Stock transfer": "101",
  "Quality release": "321",
  "Batch released": "321",
  "Back to quarantine": "322",
  Scrapped: "553",
  Returned: "653",
  "Count difference": "702",
};
export const MOVEMENT_NAMES = {
  101: "Goods receipt",
  201: "Goods issue to a cost center",
  261: "Goods issue to an order",
  262: "Goods return from an order",
  311: "Transfer between storage locations",
  321: "Quality stock released",
  322: "Stock taken back into quality",
  553: "Scrapping from quality stock",
  601: "Goods issue for a delivery",
  653: "Return from a customer",
  702: "Inventory difference, loss",
};

/** The documents that stand for goods in a store, so they name its storage location. */
const IN_STOCK = new Set(["pl", "pr", "po", "st", "mo", "cf", "md", "il"]);

const MADE = new Set(["Planned order", "Production order", "Process order"]);
const BOUGHT = new Set(["Purchase req.", "Purchase order", "Shipping notice", "Stock transfer"]);
const INSPECTED = { Released: "Accepted", Scrapped: "Rejected, scrapped", Rework: "Rejected, rework" };

/**
 * The status line of a process order, which SAP builds up: released, or closed early (TECO), confirmed, goods
 * moved, components checked, delivered. The game releases an order as it creates it, and books its receipt
 * with the confirmation. `parts` is what the availability check says, none once the order is finished.
 */
function orderStatuses({ closedAt }, isDone, stocked, hasIssues, parts, time) {
  const isClosed = closedAt <= time;
  const isFull = isDone && !isClosed;
  const some = stocked > 0;
  const isCommitted = isFull || parts?.every((item) => !shortOf(item));
  return [
    isClosed ? "TECO" : "REL",
    isFull ? "CNF" : some ? "PCNF" : "",
    hasIssues || some ? "GMPS" : "",
    isClosed ? "" : isCommitted ? "MACM" : "MSPT",
    isFull ? "DLV" : some ? "PDLV" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const WORK = ["Cleaning", "Setup", "Running"];

/**
 * The work on orders up to `time`, one entry a day for each order: { lot, day, t, setup, machine, labor, work }.
 * setup and machine are hours of the line, labor hours of its people where the plant counts them, and work the
 * hours by line and by the planning data that was in force, [{ line, config, hours }].
 */
function workOf({ des, planningData }, time) {
  const days = new Map();
  const rules = planningData();
  des.periods.forEach((list, line) => {
    let own = null; // the periods of an order follow one another, so it is looked up only once
    let stretch = null;
    for (const { state, a, b, job } of list) {
      if (a >= time) {
        break;
      }
      if (!WORK.includes(state)) {
        continue;
      }
      const day = Math.floor(a / DAY);
      if (own?.lot !== job || own.day !== day) {
        const key = job + "|" + day;
        own = days.get(key) ?? { lot: job, day, t: a, setup: 0, machine: 0, labor: 0, work: [] };
        own.t = Math.min(own.t, a);
        days.set(key, own);
        stretch = null;
      }
      const { config } = rules.findLast(({ t }) => t <= a);
      if (stretch?.config !== config) {
        stretch = { line, config, hours: 0 };
        own.work.push(stretch);
      }
      const hours = (Math.min(b, time) - a) / HOUR;
      const { plant } = config;
      own[state === "Running" ? "machine" : "setup"] += hours;
      own.labor += plant ? hours * Math.min(plant.needs[line], plant.crew) : 0;
      stretch.hours += hours;
    }
  });
  return [...days.values()];
}

/**
 * The work on orders as it is booked. What the player confirms by hand has its hours booked then: all that was
 * worked before the confirmation, and nothing before there is one.
 */
function bookedWork(run, time) {
  const held = new Set(); // order ids whose output waits to be confirmed
  const confirmed = new Map(); // order id → when it was confirmed
  for (const { t, why, lot } of run.des.events) {
    if (t > time) {
      break;
    }
    if (why === "Output") {
      held.add(lot);
    } else if (why === "Confirmed") {
      confirmed.set(lot, [...(confirmed.get(lot) ?? []), t]);
    }
  }
  return workOf(run, time).flatMap((entry) => {
    if (!held.has(entry.lot)) {
      return [entry];
    }
    const at = confirmed.get(entry.lot)?.find((t) => t >= entry.t);
    return at == null ? [] : [{ ...entry, t: at, day: Math.floor(at / DAY) }];
  });
}

/** How far the goods of a reservation have been taken. */
function withdrawal(items) {
  const isDone = items.every(({ open }) => open <= 1e-3);
  return isDone ? "Withdrawn" : items.some(({ withdrawn }) => withdrawn) ? "Partly withdrawn" : "Open";
}

/**
 * All documents that exist at `time`, in the order of their dates:
 * { no, type, t, m, q, status, from, to, ref, order?, movement?, amount?, version?, center?, lines? }. from and to
 * hold the numbers of the documents before and after. ref is what the game calls the thing: an order or a sales
 * order; order is the id of that order. version is the production version of an order, center the cost center that
 * takes the goods, and lines what a journal entry posts, see accounting.js. For orders and sales orders, open is
 * what is still to come or to be delivered; isDone tells of an order that nothing more will come from, and inTest
 * how much of a batch is in quality inspection. A goods movement and a delivery name their batches in lots,
 * [{ lot, q }], each by the id of the order it comes from, 0 for opening stock.
 */
export function documents(run, time) {
  const list = [];
  const count = {};
  const make = (type, doc, from = []) => {
    count[type] = (count[type] ?? 0) + 1;
    const no = String(DOC_TYPES[type].range + count[type]);
    const sloc = doc.sloc ?? (IN_STOCK.has(type) ? locationOf(doc.m) : undefined);
    const full = { no, type, plant: PLANT.code, ...doc, ...(sloc && { sloc }), from: [], to: [] };
    list.push(full);
    link(full, ...from);
    return full;
  };
  const link = (doc, ...from) => {
    for (const before of from) {
      if (before && !doc.from.includes(before.no)) {
        doc.from.push(before.no);
        before.to.push(doc.no);
      }
    }
  };
  const orderOf = (lot) => run.orders[lot - 1];

  const rules = run.planningData().filter(({ t }) => t <= time);
  const enteredAt = (id) => rules.find(({ config }) => config.orders.some((line) => line.id === id)).t;

  // ---- Demand ----
  const demand = new Map(); // game number → document
  for (const sale of salesAt(run, time)) {
    const { id, m, q, d, known = 0 } = sale;
    demand.set(id, make("so", { t: known, m, q, d, ref: id }));
  }
  const byHand = []; // reservations that belong to no order
  for (const { id, type, m, q, d } of rules.at(-1).config.orders) {
    if (type === 1) {
      demand.set(id, make("fc", { t: enteredAt(id), m, q, d, ref: id, status: "Planned" }));
    } else if (type === 2) {
      const items = [{ m, q, sloc: locationOf(m), withdrawn: 0, open: q }];
      const doc = make("rs", { t: enteredAt(id), m, q, d, ref: id, items, center: OWN_USE });
      demand.set(id, doc);
      byHand.push(doc);
    }
  }

  // ---- What MRP proposed, and what became of it ----
  const proposal = new Map(); // order id → planned order or requisition
  const firm = new Map(); // order id → process order or purchase order
  const isDropped = ({ dropped }) => dropped != null && dropped <= time;
  const wasMade = run.orders.filter((order) => order.made <= time && !order.invalid);
  const exists = wasMade.filter((order) => !isDropped(order));
  for (const order of wasMade) {
    if (isDropped(order)) {
      // It is gone, but its numbers are used up: SAP does not give them to another document.
      const base = { m: order.m, q: 0, order: order.id, isVoid: true };
      if (order.ops || order.kind === "Purchase req.") {
        make(order.ops ? "pl" : "pr", { ...base, t: order.made });
      }
      if (order.placed != null && order.placed <= order.dropped) {
        make(order.ops ? "mo" : order.kind === "Stock transfer" ? "st" : "po", { ...base, t: order.placed });
      }
      continue;
    }
    const { id, m, d, no, ops, kind, placed, made, fixed, finishAt, version = 0 } = order;
    const isFirm = placed != null && placed <= time;
    const base = { m, q: quantityAt(order, time), d, ref: no, order: id };
    const isDone = finishAt != null && finishAt <= time;
    if (ops) {
      // Converting a planned order deletes it: the process order only keeps its number.
      const status = order.planning
        ? "Planning segment: parts only"
        : isFirm
          ? "Deleted at conversion"
          : fixed
            ? "Firmed"
            : "Open";
      const planned = make("pl", { ...base, t: made, status, version, ...(isFirm && { gone: true }) });
      proposal.set(id, planned);
      if (isFirm) {
        firm.set(id, make("mo", { ...base, t: placed, status: "REL", version }, [planned]));
      }
    } else if (BOUGHT.has(kind)) {
      if (kind === "Purchase req.") {
        proposal.set(id, make("pr", { ...base, t: made, status: isFirm ? "Ordered" : "Open" }));
      }
      if (isFirm) {
        // A transfer from another plant is ordered with a stock transport order.
        const type = kind === "Stock transfer" ? "st" : "po";
        const status = isDone ? "Received" : "Open";
        firm.set(id, make(type, { ...base, t: placed, status }, [proposal.get(id)]));
      }
    }
  }
  // Why each proposal exists: the order that needs it, or else the demand it covers.
  const latest = new Map(exists.map((order) => [order.no, order]));
  for (const order of exists) {
    const doc = proposal.get(order.id) ?? firm.get(order.id);
    if (!doc) {
      continue;
    }
    const parents = (order.feeds ?? []).map(({ id }) => latest.get(id)).filter(Boolean);
    const causes = parents.length
      ? parents.map((parent) => {
          // What the parent was when this one came to be: its process order, or before that its proposal.
          const made = firm.get(parent.id);
          return made && made.t <= doc.t ? made : (proposal.get(parent.id) ?? made);
        })
      : (order.covers ?? []).map(({ id }) => demand.get(id));
    link(doc, ...causes);
  }

  // ---- What happened: confirmations and material documents, one a day for each order and material ----
  const reservation = new Map(); // order id
  for (const [id, order] of firm) {
    const { bom, placed } = orderOf(id);
    if (order.type === "mo" && bom.length) {
      const parts = componentsOf(orderOf(id), time, rulesAt(run, time));
      const items = parts.map(({ m, q }) => ({ m, q, sloc: locationOf(m), withdrawn: 0 }));
      const base = { t: placed, m: order.m, q: order.q, ref: order.ref, order: id, items };
      reservation.set(id, make("rs", base, [order]));
    }
  }
  const postings = new Map();
  const moves = []; // every single goods movement with the posting it belongs to: values need them in order
  const scrap = new Map(); // order id and day → rejected pieces
  const rejects = new Map(); // order id → the same in all
  const inTest = new Map(); // order id → bulk of it in a tank that may not be used yet
  let last = null;
  for (const event of run.des.events) {
    const { t, m, q, why, lot, inputs, quarantined, rejected } = event;
    if (t > time) {
      break;
    }
    if (quarantined) {
      inTest.set(lot, (inTest.get(lot) ?? 0) + quarantined);
    }
    // A released batch that is taken back goes into the tank a second time: 322 says that already.
    const isBack = last?.why === "Back to quarantine" && last.lot === lot && last.t === t;
    last = event;
    if (isBack && why === "Into quarantine") {
      continue;
    }
    const day = Math.floor(t / DAY);
    if (why === "Rejected at inspection") {
      scrap.set(lot + "|" + day, (scrap.get(lot + "|" + day) ?? 0) + (rejected ?? 1));
      rejects.set(lot, (rejects.get(lot) ?? 0) + (rejected ?? 1));
    }
    const movement = MOVEMENTS[why];
    const amount = why === "Into quarantine" || why === "Scrapped" ? Math.abs(quarantined ?? q) : Math.abs(q);
    if (!movement || !amount) {
      continue;
    }
    const own = movement === "262" ? event.order : lot; // a return names the batch it goes back to
    const key = [movement, own, m, day].join("|");
    const posting = postings.get(key) ?? { movement, lot: own, m, day, why, t, q: 0, lots: new Map() };
    posting.q += amount;
    moves.push({ t, q: amount, posting });
    const isIssue = ["261", "311", "702"].includes(movement);
    for (const piece of isIssue ? inputs : [{ lot, q: amount }]) {
      posting.lots.set(piece.lot, (posting.lots.get(piece.lot) ?? 0) + piece.q);
    }
    postings.set(key, posting);
  }
  const receipts = new Map(); // order id → its goods receipts
  const issues = new Map(); // order id → its goods issues
  const keep = (map, id, doc) => map.set(id, [...(map.get(id) ?? []), doc]);
  /** The goods receipts of these batches that were there on that day, the last one of each. */
  const receiptsOf = (lots, day) =>
    [...lots.keys()].map((id) => (receipts.get(id) ?? []).findLast(({ t }) => t < (day + 1) * DAY));
  const listOf = (lots) => [...lots].map(([lot, q]) => ({ lot, q: round6(q) }));
  const confirmations = new Map(); // order id and day → what the line reported on that day
  function confirm(lot, day, t) {
    const key = lot + "|" + day;
    if (!confirmations.has(key)) {
      const { m, no } = orderOf(lot);
      const base = { t, m, q: 0, ref: no, order: lot, scrap: scrap.get(key) ?? 0, status: "Time only" };
      const hours = { setup: 0, machine: 0, labor: 0, work: [] };
      confirmations.set(key, make("cf", { ...base, ...hours }, [firm.get(lot)]));
    }
    return confirmations.get(key);
  }
  for (const entry of [...bookedWork(run, time), ...postings.values()].sort((a, b) => a.t - b.t)) {
    const { movement, lot, m, day, why, t, q } = entry;
    if (!movement) {
      const done = confirm(lot, day, t);
      done.setup += entry.setup;
      done.machine += entry.machine;
      done.labor += entry.labor;
      done.work.push(...entry.work);
      continue;
    }
    const source = firm.get(lot);
    const ref = orderOf(lot)?.no ?? "";
    const lots = listOf(entry.lots);
    const posting = { t, m, q, ref, order: lot, movement, status: MOVEMENT_NAMES[movement], lots };
    if (movement === "311") {
      const at = { ref: "", sloc: locationOf(m), toSloc: "SH01" };
      entry.doc = make("md", { ...posting, ...at }, receiptsOf(entry.lots, day));
    } else if (movement === "261") {
      const needs = reservation.get(lot);
      const item = needs?.items.find((one) => one.m === m);
      if (item) {
        item.withdrawn += q;
      }
      entry.doc = make("md", posting, [needs, ...receiptsOf(entry.lots, day)]);
      keep(issues, lot, entry.doc);
    } else if (movement === "262") {
      const needs = reservation.get(lot);
      const item = needs?.items.find((one) => one.m === m);
      if (item) {
        item.withdrawn = minus(item.withdrawn, q);
      }
      entry.doc = make("md", posting, [needs]);
    } else if (MADE.has(why) || why === "Into quarantine") {
      const done = confirm(lot, day, t);
      done.q += q;
      done.status = "Yield";
      entry.doc = make("md", posting, [done]);
      keep(receipts, lot, entry.doc);
    } else if (movement === "101") {
      const receipt = make("md", posting, [source]);
      entry.doc = receipt;
      keep(receipts, lot, receipt);
      const { price, kind } = orderOf(lot) ?? {};
      // Nobody sends an invoice for stock that only changes plant.
      if (price != null && kind !== "Stock transfer") {
        // Evaluated receipt settlement: SAP writes the invoice from the receipt and the price of the order.
        make("iv", { t, m, q, ref, order: lot, amount: q * price, status: "Posted" }, [receipt, source]);
      }
    } else {
      entry.doc = make("md", posting, [source]);
    }
  }
  for (const [key, done] of confirmations) {
    const [lot, day] = key.split("|").map(Number);
    link(done, ...(issues.get(lot) ?? []).filter(({ t }) => t < (day + 1) * DAY)); // what went into it
  }
  const checks = partsCheck(run, time);
  for (const [id, order] of firm) {
    const stocked = sum(receipts.get(id) ?? [], ({ movement, q }) => (movement === "101" ? q : 0));
    const { finishAt } = orderOf(id);
    order.isDone = finishAt != null && finishAt <= time;
    order.open = order.isDone ? 0 : Math.max(0, minus(order.q, stocked));
    if (order.type === "mo") {
      order.inTest = Math.max(0, round6(inTest.get(id) ?? 0));
      order.status = orderStatuses(orderOf(id), order.isDone, stocked, issues.has(id), checks.get(id), time);
    }
  }
  for (const [id, needs] of reservation) {
    const parts = checks.get(id);
    const { isDone, status } = firm.get(id);
    const isClosed = status.includes("TECO"); // technical completion deletes what is still reserved
    const taken = (m) => needs.items.find((item) => item.m === m).withdrawn;
    const left = componentsOf(orderOf(id), time, rulesAt(run, time), taken, rejects.get(id));
    needs.items.forEach((item, k) => {
      item.confirmed = parts ? parts[k].confirmed : item.withdrawn;
      item.open = isDone || isClosed ? 0 : left[k].left;
    });
    needs.status = isClosed ? "Deleted at TECO" : withdrawal(needs.items);
  }
  for (const { t, m, q, d, lots } of manualIssues(run, time).issues) {
    let left = q;
    // For its own day; a replan can have moved the reservation since the stock was set aside.
    const open = byHand
      .filter((doc) => doc.m === m && doc.items[0].open > 1e-3)
      .sort((a, b) => Number(b.d === d) - Number(a.d === d) || a.d - b.d);
    for (const doc of open) {
      const [item] = doc.items;
      const part = Math.min(left, item.open);
      if (part > 1e-6) {
        item.withdrawn += part;
        item.open = minus(item.q, item.withdrawn);
        left -= part;
        const posting = {
          t,
          m,
          q: part,
          ref: doc.ref,
          movement: "201",
          status: MOVEMENT_NAMES[201],
          lots: takeLots(lots, part),
        };
        moves.push({ t, q: part, posting: { doc: make("md", { ...posting, center: OWN_USE }, [doc]) } });
      }
    }
  }
  for (const doc of byHand) {
    doc.status = withdrawal(doc.items);
  }

  // ---- Quality ----
  for (const batch of run.batches ?? []) {
    const log = batch.log.filter((entry) => entry.t <= time);
    const tested = log.find(({ state }) => state === "Testing");
    if (tested) {
      const { state } = log.at(-1);
      const status = INSPECTED[state] ?? "In inspection";
      const base = { t: tested.t, m: batch.m, q: batch.made, ref: batch.no, order: batch.id, status };
      make("il", base, [firm.get(batch.id)]);
    }
  }

  // ---- To the customer ----
  const delivered = new Map();
  for (const truck of run.des.trucks) {
    if (truck.kind !== "Outbound" || truck.t > time) {
      continue;
    }
    const sales = new Map(); // one delivery for each sales order on the truck
    for (const { sale, m, q, src } of truck.items) {
      const item = sales.get(sale) ?? { m, q: 0, from: new Map() };
      item.q += q;
      src.forEach((piece) => item.from.set(piece.lot, (item.from.get(piece.lot) ?? 0) + piece.q));
      sales.set(sale, item);
    }
    for (const [sale, { m, q, from }] of sales) {
      const lots = listOf(from);
      const delivery = make("dl", { t: truck.t, m, q, ref: sale, status: "Goods issued", lots }, [
        demand.get(sale),
        ...receiptsOf(from, Math.floor(truck.t / DAY)),
      ]);
      const sloc = run.config.site ? "SH01" : locationOf(m);
      const posting = {
        t: truck.t,
        m,
        q,
        ref: sale,
        movement: "601",
        status: MOVEMENT_NAMES[601],
        sloc,
        lots,
      };
      moves.push({ t: truck.t, q, posting: { doc: make("md", posting, [delivery]) } });
      delivered.set(sale, (delivered.get(sale) ?? 0) + q);
      const buyer = run.sales.find(({ id }) => id === sale)?.c ?? 0;
      const price = run.config.customers?.[buyer].price[m];
      if (price != null) {
        make("bl", { t: truck.t, m, q, ref: sale, amount: q * price, status: "Posted" }, [delivery]);
      }
    }
  }
  for (const [id, doc] of demand) {
    if (doc.type === "so") {
      const q = delivered.get(id) ?? 0;
      doc.status = q >= doc.q - 1e-6 ? "Delivered" : q > 0 ? "Partly delivered" : "Open";
      doc.open = Math.max(0, minus(doc.q, q));
    }
  }

  // ---- What it means in money ----
  const booked = moves.map(({ t, q, posting }) => ({ t, q, doc: posting.doc })).sort((a, b) => a.t - b.t);
  for (const { from, ...entry } of journal(run, time, list.filter(({ isVoid }) => !isVoid), booked)) {
    make("fi", entry, from);
  }
  return numbered(list.sort((a, b) => a.t - b.t));
}

/** Numbers follow the order in which documents are created, so a later one never changes those before it. Leaves out the void ones. */
function numbered(list) {
  const count = {};
  const names = new Map();
  for (const { type, no } of list) {
    count[type] = (count[type] ?? 0) + 1;
    names.set(no, String(DOC_TYPES[type].range + count[type]));
  }
  const rename = (no) => names.get(no);
  for (const doc of list) {
    doc.no = rename(doc.no);
    doc.from = doc.from.map(rename);
    doc.to = doc.to.map(rename);
  }
  return list.filter(({ isVoid }) => !isVoid);
}
