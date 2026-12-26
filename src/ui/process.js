// "The SAP process, live": every step from customer order to accounting as a station. A document that is created
// travels along the line from the step before. It reads the documents of the run and steers nothing.
import { chainOf } from "../engine/chain.js";
import { MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { DOC_TYPES, documents } from "../engine/documents.js";
import { dayCode, euros, formatNumber, salesAt } from "../engine/util.js";
import { ICONS } from "./icons.js";
import { button, byId } from "./dom.js";
import { documentLink, documentsNow } from "./docs.js";
import { DAY, HORIZON, quantity, shortTime } from "./format.js";
import { note, sheet, table, tableRow } from "./parts.js";
import { refreshLive, renderTimeline, stopPlayback } from "./playback.js";
import { renderReport } from "./reports.js";
import { state } from "./state.js";

const HOUR = 3600;
const PACE = 650; // milliseconds from one step to the next while it plays

const [CARD_W, CARD_H, STEP_X, STEP_Y, LEFT, TOP] = [112, 56, 134, 88, 10, 26];
const WIDTH = 944;
const HEIGHT = TOP + 3 * STEP_Y + CARD_H + 10;
const LANES = ["Sell", "Plan", "Make", "Buy"]; // inspection lots lie in the second, where a scenario has them

/** Fields of a document: [SAP field, meaning, value, where the value comes from]. */
const item = (field, doc, from) => [field, "Material", MATERIALS[doc.m].code + " · " + MATERIAL_NAMES[doc.m], from];
const much = (field, doc, from) => [field, "Quantity", amount(doc) + soFar(doc), from];
const posted = (doc) => dayCode(Math.floor(doc.t / DAY));
const amount = ({ q, m }) => quantity(m, Math.round(q * 10) / 10);
const goods = (doc, ref, refName, refNo, from) => [
  ["MATDOC-MBLNR", "Material document", doc.no, "New number"],
  item("MATDOC-MATNR", doc, from),
  much("MATDOC-MENGE", doc, "What really moved"),
  ["MATDOC-BWART", "Movement type", doc.movement, "Says what kind of movement it is"],
  [ref, refName, refNo, from],
  ["MATDOC-BUDAT", "Posting date", posted(doc), "The day of the movement"],
];

/**
 * The stations: place, name, transaction, who does it, what happens and what it changes. `is` picks its documents,
 * `fields` shows one of them. `books` marks a step that also writes to accounting.
 */
export const STATIONS = {
  so: {
    at: [0, 0],
    name: "Sales order",
    code: "VA01",
    who: "Sales",
    text: "A customer asks for packs on a day. This demand starts everything else.",
    is: ({ type }) => type === "so",
    fields: (doc) => [
      ["VBAK-VBELN", "Sales order", doc.no, "New number"],
      item("VBAP-MATNR", doc, "Entered from the customer's order"),
      much("VBAP-KWMENG", doc, "Entered from the customer's order"),
      ["VBEP-EDATU", "Delivery date", dayCode(doc.d), "Entered from the customer's order"],
    ],
  },
  fc: {
    at: [0, 1],
    name: "Forecast",
    code: "MD61",
    who: "Demand planner",
    text: "What sales expects before customers order. Customer orders use it up.",
    is: ({ type }) => type === "fc",
    fields: (doc) => [
      item("PBIM-MATNR", doc, "Entered by the planner"),
      much("PBED-PLNMG", doc, "Entered by the planner"),
      ["PBED-PDATU", "Day of the need", dayCode(doc.d), "Entered by the planner"],
    ],
  },
  mrp: {
    at: [1, 1],
    name: "MRP run",
    code: "MD01N",
    who: "MRP controller",
    text: "Takes the demand, subtracts stock and open orders, and proposes what is still missing: how much and for which day. It goes down the bill of materials, from packs to vials to bulk. It only proposes.",
  },
  pl: {
    at: [2, 2],
    name: "Planned order",
    code: "MD04",
    who: "Created by MRP",
    text: "A proposal to make something. It costs nothing and can still change with the next MRP run.",
    is: ({ type }) => type === "pl",
    fields: (doc) => [
      ["PLAF-PLNUM", "Planned order", doc.no, "New number"],
      item("PLAF-MATNR", doc, "Demand, or the order that needs it"),
      much("PLAF-GSMNG", doc, "Missing quantity, raised to the lot size"),
      ["PLAF-PEDTR", "Finish date", dayCode(doc.d), "The day of the need"],
    ],
  },
  mo: {
    at: [3, 2],
    name: "Process order",
    code: "COR7",
    who: "Production planner",
    text: "The planned order becomes a real order for a line and is released. The recipe is copied into it, and the components are reserved.",
    is: ({ type }) => type === "mo",
    fields: (doc) => [
      ["AUFK-AUFNR", "Process order", doc.no, "New number"],
      ["AFPO-PLNUM", "Planned order", doc.from[0], "Planned order, deleted by this step"],
      item("AFPO-MATNR", doc, "Planned order"),
      much("AFKO-GAMNG", doc, "Planned order"),
      ["AFKO-GLTRP", "Finish date", dayCode(doc.d), "Planned order"],
    ],
  },
  gi: {
    at: [4, 2],
    name: "Goods issue",
    code: "MIGO",
    movement: "261",
    books: true,
    who: "Warehouse, or the line itself",
    text: "The components leave the stock and go into the process order. Its costs begin to run.",
    is: ({ movement }) => movement === "261",
    fields: (doc, orderNo) => goods(doc, "MATDOC-AUFNR", "Process order", orderNo, "Reservation of the process order"),
  },
  cf: {
    at: [5, 2],
    name: "Confirmation",
    code: "COR6N",
    books: true,
    who: "Operator",
    text: "The line reports how much it made and how long it took. The hours are charged to the order.",
    is: ({ type }) => type === "cf",
    fields: (doc, orderNo) => [
      ["AFRU-RUECK", "Confirmation", doc.no, "New number"],
      ["AFRU-AUFNR", "Process order", orderNo, "Process order"],
      ["AFRU-LMNGA", "Good quantity", amount(doc) + soFar(doc), "Reported by the line"],
      ["AFRU-XMNGA", "Scrap", formatNumber(doc.scrap ?? 0), "Reported by the line"],
      ["AFRU-BUDAT", "Posting date", posted(doc), "The day of the work"],
    ],
  },
  gr: {
    at: [6, 2],
    name: "Goods receipt",
    code: "MIGO",
    movement: "101",
    books: true,
    who: "Posted with the confirmation",
    text: "What was made goes into stock. Bulk and vials go into the next process order, packs to the customer.",
    is: (doc, isBought) => doc.movement === "101" && !isBought(doc),
    fields: (doc, orderNo) => goods(doc, "MATDOC-AUFNR", "Process order", orderNo, "Process order"),
  },
  il: {
    at: [5, 1],
    name: "Inspection lot",
    code: "QA32",
    who: "Quality",
    needs: ({ quality }) => quality,
    text: "Bulk waits in quality stock for its test. Only after the usage decision (QA11) may the filler use it, with movement 321.",
    is: ({ type }) => type === "il",
    fields: (doc, orderNo) => [
      ["QALS-PRUEFLOS", "Inspection lot", doc.no, "New number"],
      item("QALS-MATNR", doc, "Goods receipt"),
      much("QALS-LOSMENGE", doc, "Goods receipt"),
      ["QALS-AUFNR", "Process order", orderNo, "Goods receipt"],
    ],
  },
  pr: {
    at: [2, 3],
    name: "Purchase requisition",
    short: "Requisition",
    code: "ME53N",
    who: "Created by MRP",
    text: "A proposal to buy something. The buyer still has to order it.",
    is: ({ type }) => type === "pr",
    fields: (doc) => [
      ["EBAN-BANFN", "Requisition", doc.no, "New number"],
      item("EBAN-MATNR", doc, "Bill of material of the order that needs it"),
      much("EBAN-MENGE", doc, "Missing quantity, raised to the lot size"),
      ["EBAN-LFDAT", "Delivery date", dayCode(doc.d), "The day of the need"],
    ],
  },
  po: {
    at: [3, 3],
    name: "Purchase order",
    code: "ME21N",
    who: "Buyer",
    text: "The requisition becomes an order to a supplier. Price and lead time come from the info record.",
    is: ({ type }) => type === "po" || type === "st",
    fields: (doc) => [
      ["EKKO-EBELN", "Purchase order", doc.no, "New number"],
      ["EKPO-BANFN", "Requisition", doc.from[0] ?? "None: it was open on day 1", "Requisition"],
      item("EKPO-MATNR", doc, "Requisition"),
      much("EKPO-MENGE", doc, "Requisition"),
      ["EKET-EINDT", "Delivery date", dayCode(doc.d), "Requisition"],
    ],
  },
  grb: {
    at: [4, 3],
    name: "Goods receipt",
    code: "MIGO",
    movement: "101",
    books: true,
    who: "Warehouse",
    text: "The truck is unloaded and the goods go into stock. Production can use them now.",
    is: (doc, isBought) => doc.movement === "101" && isBought(doc),
    fields: (doc, orderNo) => goods(doc, "MATDOC-EBELN", "Purchase order", orderNo, "Purchase order"),
  },
  iv: {
    at: [5, 3],
    name: "Supplier invoice",
    code: "MIRO",
    books: true,
    who: "Accounts payable",
    text: "What is owed to the supplier: received quantity times ordered price. Here SAP writes it itself from the goods receipt (evaluated receipt settlement).",
    is: ({ type }) => type === "iv",
    fields: (doc, orderNo) => [
      ["RBKP-BELNR", "Invoice", doc.no, "New number"],
      ["RSEG-EBELN", "Purchase order", orderNo, "Purchase order"],
      much("RSEG-MENGE", doc, "Goods receipt"),
      ["RBKP-RMWWR", "Amount", euros(doc.amount), "Goods receipt × price of the purchase order"],
    ],
  },
  dl: {
    at: [4, 0],
    name: "Outbound delivery",
    short: "Delivery",
    code: "VL10A",
    who: "Shipping",
    text: "Packs from stock are put together for a sales order that is due.",
    is: ({ type }) => type === "dl",
    fields: (doc) => [
      ["LIKP-VBELN", "Delivery", doc.no, "New number"],
      ["LIPS-VGBEL", "Sales order", doc.from[0], "Sales order"],
      item("LIPS-MATNR", doc, "Sales order"),
      much("LIPS-LFIMG", doc, "Sales order, as far as there is stock"),
    ],
  },
  pgi: {
    at: [5, 0],
    name: "Goods issue",
    code: "VL02N",
    movement: "601",
    books: true,
    who: "Shipping",
    text: "The truck leaves. The packs are no longer in stock, and their value becomes cost of goods sold.",
    is: ({ movement }) => movement === "601",
    fields: (doc) => goods(doc, "MATDOC-VBELN_IM", "Delivery", doc.from[0], "Delivery"),
  },
  bl: {
    at: [6, 0],
    name: "Customer invoice",
    short: "Invoice",
    code: "VF01",
    books: true,
    who: "Billing",
    needs: ({ customers }) => customers,
    text: "The customer is charged for what was delivered.",
    is: ({ type }) => type === "bl",
    fields: (doc) => [
      ["VBRK-VBELN", "Billing document", doc.no, "New number"],
      ["VBRP-VGBEL", "Delivery", doc.from[0], "Delivery"],
      ["VBRP-FKIMG", "Quantity", amount(doc), "Delivery"],
      ["VBRK-NETWR", "Net value", euros(doc.amount), "Quantity × price for this customer"],
    ],
  },
  fi: {
    at: [6, 3],
    name: "Journal entry",
    code: "FB03",
    who: "Posted by SAP itself",
    text: "Nobody types this. Each step marked € writes its value here in the same moment, debit and credit.",
    is: ({ type }) => type === "fi",
    fields: (doc) => [
      ["ACDOCA-BELNR", "Journal entry", doc.no, "New number"],
      ["ACDOCA-AWREF", "Caused by", doc.from[0] ?? "None", "The document of the step before"],
      ["ACDOCA-HSL", "Amount", euros(doc.amount), "Quantity × price"],
    ],
  },
};

/** What leads where. A line without `via` is a curve; the others go round the stations in between. */
const LINKS = [
  ["so", "mrp"],
  ["so", "dl"],
  ["fc", "mrp"],
  ["mrp", "pl"],
  ["mrp", "pr"],
  ["pl", "mo"],
  ["mo", "gi"],
  ["gi", "cf"],
  ["cf", "gr"],
  ["gr", "il"],
  ["il", "gi"],
  ["gr", "dl", "gap"],
  ["pr", "po"],
  ["po", "grb"],
  ["grb", "gi"],
  ["grb", "iv"],
  ["iv", "fi"],
  ["gr", "fi"],
  ["dl", "pgi"],
  ["pgi", "bl"],
];

const isThere = (id) => !STATIONS[id].needs || !!STATIONS[id].needs(state.config);

const boxOf = (id) => {
  const [column, row] = STATIONS[id].at;
  const [left, top] = [LEFT + column * STEP_X, TOP + row * STEP_Y];
  return { left, top, right: left + CARD_W, bottom: top + CARD_H, x: left + CARD_W / 2, y: top + CARD_H / 2 };
};

function lineOf([from, to, via]) {
  const [a, b] = [boxOf(from), boxOf(to)];
  if (via) {
    const y = b.bottom + 9; // between the first two rows, and beside what else leaves the station
    const x = a.x + 36;
    return `M${x} ${a.top}V${y + 10}Q${x} ${y} ${x - 10} ${y}H${b.x + 10}Q${b.x} ${y} ${b.x} ${b.bottom}`;
  }
  if (a.left < b.left) {
    const bend = a.y === b.y ? 0 : 14;
    return `M${a.right} ${a.y}C${a.right + bend} ${a.y} ${b.left - bend} ${b.y} ${b.left} ${b.y}`;
  }
  const isDown = a.top < b.top;
  const [start, end] = isDown ? [a.bottom, b.top] : [a.top, b.bottom];
  const middle = (start + end) / 2;
  return `M${a.x} ${start}C${a.x} ${middle} ${b.x} ${middle} ${b.x} ${end}`;
}

// ---- Which documents ----

/** The customer order that is followed, or undefined for all documents. */
const followed = () => salesAt(state.run, state.time).find(({ id }) => id === state.process.sale);

/** Of a list of documents those that work for one customer order. */
function ofSale(list, sale, time) {
  if (!sale) {
    return list;
  }
  const orders = new Set(chainOf(sale, state.run, time).flatMap(({ list }) => list.map(({ order }) => order.id)));
  const kept = new Set(
    list.filter(({ type, order, ref }) => type !== "fi" && (orders.has(order) || ref === sale.id)),
  );
  const numbers = new Set([...kept].map(({ no }) => no));
  return list.filter((doc) => kept.has(doc) || (doc.type === "fi" && doc.from.some((no) => numbers.has(no))));
}

/** The documents by station at the clock, and how to find the one before. */
function sorted() {
  const all = documentsNow();
  const byNo = new Map(all.map((doc) => [doc.no, doc]));
  const bought = new Set(all.filter(({ type }) => type === "po" || type === "st").map(({ order }) => order));
  const isBought = ({ order }) => bought.has(order);
  const lists = Object.fromEntries(Object.keys(STATIONS).map((id) => [id, []]));
  const placeOf = (doc) => Object.keys(STATIONS).find((id) => STATIONS[id].is?.(doc, isBought));
  const mine = ofSale(all, followed(), state.time);
  for (const doc of mine) {
    lists[placeOf(doc)]?.push(doc);
  }
  const orderNo = new Map(
    all.filter(({ type }) => ["mo", "po", "st"].includes(type)).map((doc) => [doc.order, doc.no]),
  );
  return { mine, byNo, lists, placeOf, orderNo };
}

const runsOfMrp = () => state.run.planningData().filter(({ t }) => t <= state.time);

let coming = null; // { run, sale, times }: when documents will be written, so that empty hours are skipped

/** The next moment at which something is written, or null. Only the moment is used, nothing is shown of it. */
function nextTime() {
  const sale = followed();
  if (coming?.run !== state.run || coming.sale !== sale?.id) {
    const list = ofSale(documents(state.run, HORIZON - 1), sale, HORIZON - 1);
    coming = { run: state.run, sale: sale?.id, times: list.map(({ t }) => t).sort((a, b) => a - b) };
  }
  return coming.times.find((t) => t > state.time) ?? null;
}

// ---- The screen ----

let fresh = new Map(); // document number → true: written in the last step
let told = ""; // the last step in words

function card(id, { lists }) {
  const { name, short = name, code, movement, books } = STATIONS[id];
  const { left, top } = boxOf(id);
  const count = id === "mrp" ? runsOfMrp().length : lists[id].length;
  const added = lists[id].filter(({ no }) => fresh.has(no)).length;
  const mark = (id === state.process.station ? " picked" : "") + (count ? "" : " idle") + (added ? " new" : "");
  return (
    `<div class="trace" style="left:${left}px;top:${top}px">` +
    button(
      "processAt:" + id,
      `<span>${short}</span><b>${formatNumber(count)}</b><small>${code}${movement ? " · " + movement : ""}${books ? " · €" : ""}</small>${added ? `<em>+${added}</em>` : ""}`,
      "gnode" + mark,
      name + ": " + formatNumber(count),
    ) +
    "</div>"
  );
}

function mapHtml(data) {
  const lines = LINKS.filter(([from, to]) => isThere(from) && isThere(to))
    .map((link) => `<path id="way-${link[0]}-${link[1]}" d="${lineOf(link)}"/>`)
    .join("");
  const bands = LANES.map(
    (name, row) =>
      `<div class="lane-band" style="top:${TOP + row * STEP_Y - 18}px;height:${STEP_Y - 4}px">${row === 1 && isThere("il") ? "Plan and check" : name}</div>`,
  ).join("");
  const cards = Object.keys(STATIONS)
    .filter(isThere)
    .map((id) => card(id, data))
    .join("");
  return (
    `<div class="graph" style="width:${WIDTH}px;height:${HEIGHT}px">${bands}` +
    `<svg width="${WIDTH}" height="${HEIGHT}" aria-hidden="true">${lines}</svg>${cards}<div id="travel"></div></div>`
  );
}

/** The chosen station: what it does, and its newest document field by field. */
function detailHtml(data) {
  const id = isThere(state.process.station) ? state.process.station : "so";
  const { name, code, movement, who, text, fields, is } = STATIONS[id];
  const list = data.lists[id];
  const doc = list.findLast(({ no }) => fresh.has(no)) ?? list.at(-1);
  const type = doc && DOC_TYPES[doc.type];
  const about =
    `<div><h3>${name}${movement ? " · movement " + movement : ""}</h3><p>${text}</p>` +
    `<div class="row"><span>Who</span><b>${who}</b></div><div class="row"><span>Transaction</span><b>${code}</b></div>` +
    (type ? `<div class="row"><span>Table</span><b>${type.table}</b></div>` : "") +
    "</div>";
  if (!is) {
    const runs = runsOfMrp().map(({ t }) => shortTime(t));
    return (
      about +
      `<div><h3>Runs so far</h3><p>${runs.join(", ")}</p>${note("The first run plans all 28 days. Replan, below on the right, starts another one from the clock position.")}</div>`
    );
  }
  if (!doc) {
    return about + `<div><h3>No document yet</h3>${note("Press Next step or Play, and this step gets its first one.")}</div>`;
  }
  const rows = fields(doc, data.orderNo.get(doc.order) ?? "None").map(([field, meaning, value, from]) =>
    tableRow([`<b>${meaning}</b><small>${field}</small>`, data.byNo.has(value) ? documentLink({ no: value }) : value, from]),
  );
  return (
    about +
    `<div><div class="row"><h3>${type.name} ${documentLink(doc)}</h3><small>${shortTime(doc.t)}</small></div>` +
    table(["Field", "Value", "Comes from"], rows) +
    "</div>"
  );
}

let playing = null; // the timer while it plays

const innerHtml = () => {
  const data = sorted();
  const sales = salesAt(state.run, state.time).toSorted((a, b) => a.d - b.d);
  const now = followed();
  const isOver = nextTime() == null;
  return (
    `<div class="process-bar">` +
    button(
      "processPlay",
      playing ? ICONS.Pause + " Pause" : ICONS.Play + (isOver ? " Play again" : " Play"),
      "primary",
    ) +
    button("processStep", ICONS.StepForward + " Next step", "secondary") +
    button("processStart", ICONS.RotateCcw + " From day 1", "secondary") +
    `<select data-process aria-label="Which documents"><option value="">All documents</option>${sales
      .map(
        ({ id, m, q, d }) =>
          `<option value="${id}"${id === now?.id ? " selected" : ""}>Follow ${id} · ${quantity(m, q)} · ${dayCode(d)}</option>`,
      )
      .join("")}</select><b class="process-clock">${shortTime(state.time)}</b></div>` +
    `<p class="process-told" role="status">${told || "Press Next step to see the next document being written, or Play to watch the whole month."}</p>` +
    `<div class="scroll process-map">${mapHtml(data)}</div>` +
    `<div class="process-detail">${detailHtml(data)}</div>`
  );
};

/** For the top of the Data flow view. */
export function processSheet() {
  return sheet(
    "The SAP process, live",
    `<div id="process">${innerHtml()}</div>` +
      note(
        "Each number counts the documents of that step up to the clock. € marks steps that also post to accounting. " +
          "Goods movements and confirmations are one document a day for each order and material.",
      ),
  );
}

/** Draws only the map: the rest of the view follows when it stops. */
function redraw() {
  const box = byId("process");
  const map = box.querySelector(".process-map").scrollLeft;
  box.innerHTML = innerHtml();
  box.querySelector(".process-map").scrollLeft = map;
}

/** A dot goes along a line, as long as the line has its place on the screen. */
function send(from, to, k) {
  const line = byId(`way-${from}-${to}`);
  if (!line || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const dot = document.createElement("i");
  byId("travel").append(dot);
  const length = line.getTotalLength();
  const frames = Array.from({ length: 13 }, (_, step) => {
    const { x, y } = line.getPointAtLength((length * step) / 12);
    return { transform: `translate(${x}px, ${y}px)` };
  });
  dot.animate(frames, { duration: 520, delay: 80 * k, easing: "ease-in-out", fill: "backwards" }).onfinish = () =>
    dot.remove();
}

/** Every new document comes from the steps that led to it. At most three dots go along one line. */
function sendAll(docs, { byNo, placeOf }) {
  const sent = new Map();
  const add = (from, to) => {
    const key = from + ">" + to;
    const count = sent.get(key) ?? 0;
    if (count < 3) {
      send(from, to, count);
      sent.set(key, count + 1);
    }
  };
  for (const doc of docs) {
    const place = placeOf(doc);
    if (place === "so" || place === "fc") {
      add(place, "mrp");
    } else if (place === "pl" || place === "pr") {
      add("mrp", place);
    } else if (place === "bl") {
      add("pgi", "bl");
    } else if (doc.movement === "321") {
      add("il", "gi");
    } else {
      const before = doc.from.map((no) => byNo.get(no)).filter(Boolean);
      // A reservation is part of its process order.
      new Set(before.map((one) => (one.type === "rs" ? "mo" : placeOf(one)))).forEach((from) => {
        if (from && place) {
          add(from, place);
        }
      });
    }
  }
}

/** Movements and confirmations of an order are one document a day, which grows until the day is over. */
const soFar = ({ type, movement, t }) =>
  (type === "cf" || movement === "261" || movement === "101") && Math.floor(t / DAY) === state.day
    ? " so far today"
    : "";

/** "Goods issue 4900000012: 320 vials of Antibiotic vial", for a few documents. */
function tell(docs, { placeOf }) {
  const shown = docs.filter((doc) => placeOf(doc) && doc.type !== "fi");
  const words = shown.slice(0, 3).map((doc) => {
    const { name, short = name } = STATIONS[placeOf(doc)];
    const what = doc.type === "cf" && !doc.q ? "time only" : amount(doc) + soFar(doc);
    return `<b>${short}</b> ${documentLink(doc)} ${what}, ${MATERIAL_NAMES[doc.m]}`;
  });
  const more = shown.length - words.length;
  return `${shortTime(state.time)} · ${words.join(" · ")}${more > 0 ? ` · and ${more} more` : ""}`;
}

/** Goes to the next hour in which something is written, and shows it. False at the end of the month. */
function advance() {
  const before = new Set(sorted().mine.map(({ no }) => no));
  let data;
  let docs;
  // Hours in which only accounting or a reservation was written are not worth a stop.
  do {
    const next = nextTime();
    if (next == null) {
      return false;
    }
    // One order is followed document by document, everything hour by hour.
    state.time = Math.min(HORIZON - 1, followed() ? next + 1 : (Math.floor(next / HOUR) + 1) * HOUR - 1);
    state.day = Math.floor(state.time / DAY);
    data = sorted();
    docs = data.mine.filter(({ no }) => !before.has(no));
  } while (!docs.some((doc) => doc.type !== "fi" && data.placeOf(doc)));
  fresh = new Map(docs.map(({ no }) => [no, true]));
  told = tell(docs, data);
  const place = followed() && docs.filter(({ type }) => type !== "fi").map(data.placeOf).findLast(Boolean);
  if (place) {
    state.process.station = place; // the details go along with the order
  }
  redraw();
  refreshLive(true);
  sendAll(docs, data);
  return true;
}

/** Stops, and brings the rest of the page to the clock. */
export function stopProcess() {
  if (playing) {
    clearTimeout(playing);
    playing = null;
    renderTimeline();
    renderReport();
  }
}

function loop(expected) {
  // Another view, a dialog or a jump of the clock ends it.
  if (state.view !== 4 || !byId("process") || state.time !== expected || byId("dialog").open) {
    stopProcess();
    return;
  }
  if (advance()) {
    const { time } = state;
    playing = setTimeout(() => loop(time), PACE);
  } else {
    stopProcess();
  }
}

function toStart() {
  state.time = 0;
  state.day = 0;
  fresh = new Map();
  told = "";
}

/** The buttons of the map. True if the action was one of them. */
export function processAction(action, value) {
  if (!action.startsWith("process")) {
    return false;
  }
  stopPlayback();
  if (action === "processPlay" && !playing) {
    if (nextTime() == null) {
      toStart();
    }
    playing = setTimeout(() => {}, 0); // the first step already shows the button as Pause
    loop(state.time);
    return true;
  }
  const wasPlaying = !!playing;
  if (action === "processAt") {
    state.process.station = value;
    redraw(); // while it plays, it goes on
    return true;
  }
  stopProcess();
  if (action === "processStep") {
    advance();
  } else if (action === "processStart") {
    toStart();
    renderTimeline();
    renderReport();
  } else if (!wasPlaying) {
    renderReport();
  }
  return true;
}

export function processFollow(sale) {
  stopProcess();
  state.process.sale = sale;
  fresh = new Map();
  told = "";
  renderReport();
}
