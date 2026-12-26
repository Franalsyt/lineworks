// The way of the data at the clock position: from what is entered to what comes out, and one order followed.
import { chainOf } from "../engine/chain.js";
import { ELEMENT_NAMES, MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { orderStatus } from "../engine/prepare.js";
import { dayCode, formatNumber, salesAt, sum } from "../engine/util.js";
import { customerName } from "./customers.js";
import { accountingSheet } from "./accounting.js";
import { documentSheet } from "./docs.js";
import { masterSheet } from "./master.js";
import { processSheet } from "./process.js";
import { organisationSheet } from "./organisation.js";
import { NODES, figures, layout, links } from "./lineage.js";
import { button, iconButton } from "./dom.js";
import { DAY, money, percent, timestamp, quantity } from "./format.js";
import { daySelect, note, pageHeading, sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";

const count = (n, one, many = one + "s") => `${formatNumber(n)} ${n === 1 ? one : many}`;
const MADE = ["Planned order", "Production order", "Process order"];

/** What the plant has booked up to the clock. The movements stand in the order of time. */
function bookings() {
  const total = { received: 0, taken: 0, made: 0, shipped: 0, all: 0 };
  const { events } = state.run;
  for (const { t, m, q, why } of events) {
    if (t > state.time) {
      break;
    }
    total.all++;
    if (why === "Component issue") {
      total.taken++;
    } else if (MADE.includes(why)) {
      total.made += MATERIALS[m].finished ? q : 0;
    } else if (why === "Shipped" || why === "To the dock") {
      total.shipped += Math.abs(q);
    } else if (ELEMENT_NAMES.includes(why)) {
      total.received++;
    }
  }
  return total;
}

/** The orders known at the clock with their status, bought or made. */
function ordersNow() {
  const list = state.run.orders
    .filter(({ kind }) => kind !== "Quality release")
    .map((order) => ({ order, status: orderStatus(order, state.time) }))
    .filter(({ status }) => status && status !== "Invalid");
  const of = (made, ...states) =>
    list.filter(({ order, status }) => !!order.ops === made && states.includes(status)).length;
  return {
    wantBuy: of(false, "Proposal", "Fixed proposal"),
    wantMake: of(true, "Proposal", "Fixed proposal"),
    placed: of(false, "Placed", "Unloading"),
    arrived: of(false, "Received"),
    released: of(true, "Released", "Running", "Put aside"),
    finished: of(true, "Received"),
  };
}

const card = (action, name, value, detail = "") =>
  button(action, `<span>${name}</span><b>${value}</b>${detail ? `<small>${detail}</small>` : ""}`, "node");

function traceSheet() {
  const plant = { config: state.config, run: state.run };
  const list = figures(plant);
  const trace = state.trace;
  const figure = list.includes(trace.figure) ? trace.figure : list[0];
  const { cards, pipes, width, height, total } = layout(plant, figure, trace.steps, trace.open);
  const picked = cards.some(({ id }) => id === trace.node) ? trace.node : figure;
  const node = NODES[picked];
  const everything = layout(plant, figure, 99).cards.map(({ id }) => id);
  const { up, down, path } = links(plant, everything, picked);
  const replay = trace.replay;
  trace.replay = false;
  const lines = pipes
    .map(
      ({ from, to, d, level }) =>
        `<path d="${d}" style="--k:${level}" class="${NODES[from].kind === "You set" ? "set" : ""}${path.has(from) && path.has(to) ? (picked === figure ? "" : " hot") : " off"}"/>`,
    )
    .join("");
  const boxes = cards
    .map(({ id, x, y, level, hidden }) => {
      const { kind, name, value } = NODES[id];
      const tone = id === figure ? " figure" : kind === "You set" ? " set" : "";
      const mark = (id === picked ? " picked" : "") + (path.has(id) ? "" : " off");
      return (
        `<div class="trace" style="left:${x}px;top:${y}px;--k:${level}">` +
        button("traceNode:" + id, `<span>${name}</span><b>${value(plant)}</b>`, "gnode" + tone + mark) +
        (hidden ? button("traceOpen:" + id, `▲ +${hidden}`, "unfold", "Show what feeds " + name) : "") +
        "</div>"
      );
    })
    .join("");
  const jumps = (title, ids) =>
    ids.length
      ? `<h4>${title}</h4><div class="jumps">` +
        ids
          .map((id) => button("traceGo:" + id, `${NODES[id].name} <b>${NODES[id].value(plant)}</b>`))
          .join("") +
        "</div>"
      : "";
  return sheet(
    "Where a number comes from",
    '<div class="segments">' +
      list
        .map((id) => button("traceFigure:" + id, NODES[id].name, id === figure ? "selected" : ""))
        .join("") +
      "</div>" +
      `<div class="tracing${trace.node ? " open" : ""}"><div class="traced" id="traced"><div class="graph${replay ? " replay" : ""}" style="width:${width}px;height:${height}px">` +
      `<svg width="${width}" height="${height}" aria-hidden="true">${lines}</svg>${boxes}</div></div>` +
      `<div class="pane" id="tracedNode">` +
      button("traceClose", "Close", "link shut") +
      `<small>${node.kind}</small><h3>${node.name}</h3><p class="big">${node.value(plant)}</p><p>${node.text}</p>` +
      (node.expr ? `<p><b>Calculation:</b> ${node.expr}</p>` : "") +
      button(node.go, node.kind === "You set" ? "Change it" : "Show it", "secondary wide") +
      jumps("Fed by", up) +
      jumps("Goes into", down) +
      "</div></div>" +
      note("Dashed cards are yours to set, the dark one is the result. Totals are for the whole 28 days."),
    (cards.length < total ? button("traceAll", "Unfold all", "secondary") : "") +
      button("traceReplay", "Replay the flow", "secondary"),
  );
}

const days = () =>
  '<div class="row days">' +
  iconButton("prev", "ChevronLeft", "Day before") +
  daySelect() +
  iconButton("next", "ChevronRight", "Day after") +
  "</div>";

function pathSheet() {
  const { mats, orders, shifts } = state.config;
  const { run, time } = state;
  const books = bookings();
  const now = ordersNow();
  const made = mats.filter(({ versions, source }) => source !== "F" && versions.length);
  const lines = (type) => orders.filter((line) => line.type === type).length;
  const stages = [
    [
      "1 · Entered",
      "What you know",
      [
        card("wikiShow:demand", "Customer orders", salesAt(run, time).length, "known now"),
        card("wikiShow:demand", "Forecast", lines(1), count(lines(2), "reservation")),
        card(
          "materials",
          "Materials",
          mats.length,
          `${made.length} made, ${mats.length - made.length} bought`,
        ),
        card(
          "wikiShow:bom",
          "Recipes",
          sum(made, ({ versions }) => versions.length),
          "two versions each",
        ),
        card("wikiShow:workcenter", "Lines", shifts.length, "with hours and rates"),
        card("wikiShow:source", "Suppliers", 2, "per bought material"),
      ],
    ],
    [
      "2 · Planned",
      "MRP nets demand against stock",
      [
        card("wikiShow:release", "To buy", now.wantBuy, "open proposals"),
        card("wikiShow:release", "To make", now.wantMake, "open proposals"),
      ],
    ],
    [
      "3 · Ordered",
      "Placed or released",
      [
        card("ledger:4", "Purchases", now.placed, now.arrived + " arrived"),
        card("wikiShow:board", "Production", now.released, now.finished + " finished"),
      ],
    ],
    [
      "4 · Booked",
      count(books.all, "movement") + " so far",
      [
        card("flow", "Receipts", formatNumber(books.received), "from suppliers"),
        card("flow", "Issues", formatNumber(books.taken), "parts taken by the lines"),
        card("flow", "Packs made", formatNumber(books.made), "into the rack"),
        card(
          "flow",
          "Packs shipped",
          formatNumber(books.shipped),
          state.config.site ? "taken to the dock" : "left the plant",
        ),
      ],
    ],
    [
      "5 · Result",
      "At the end of day 28",
      [
        card("view:3", "On time", percent(run.kpi.service), count(run.kpi.late, "late pack")),
        run.kpi.siteCost == null
          ? card("view:3", "Purchase spend", money(run.kpi.cost))
          : card("wikiShow:costing", "Total cost", money(run.kpi.siteCost)),
      ],
    ],
  ];
  return sheet(
    "From input to result · " + timestamp(time),
    `<div class="path">${stages
      .map(
        ([title, text, cards]) =>
          `<section><h4>${title}</h4><p class="small">${text}</p><div>${cards.join("")}</div></section>`,
      )
      .join("")}</div>` +
      note(
        "Select a box to open its place. Move the clock and the numbers follow; steps 1 to 4 count up to it.",
      ),
  );
}

/** Which sale is followed: the chosen one, or the next one due that has orders. */
function chosenSale(sales) {
  const { run, time, flowSale } = state;
  const hasOrders = (sale) => chainOf(sale, run, time)[0].list.length > 0;
  return (
    sales.find(({ id }) => id === flowSale) ??
    sales.find((sale) => sale.d * DAY >= time && hasOrders(sale)) ??
    sales.find(hasOrders) ??
    sales[0]
  );
}

function chainSheet() {
  const sales = salesAt(state.run, state.time).toSorted((a, b) => a.d - b.d);
  const sale = chosenSale(sales);
  if (!sale) {
    return sheet("Follow one customer order", note("No customer order is known at this moment."), days());
  }
  const steps = chainOf(sale, state.run, state.time);
  // An order has the links of the last plan that touched it. After a replan two can name the same demand.
  const linked = sum(steps[0].list, ({ q }) => q);
  const planned = Math.min(sale.q, linked);
  const rest = Math.max(0, sale.q - planned);
  const unit = UNITS[sale.m];
  const item = ({ order, status, q }) =>
    button(
      "order:" + order.no,
      `<span>${order.no}</span><b>${quantity(order.m, Math.round(q * 10) / 10)}</b><small>${MATERIAL_NAMES[order.m]}</small><small>${status} · due ${dayCode(order.d)}</small>`,
      "node",
    );
  return sheet(
    "Follow one customer order",
    `<div class="field"><select data-flow aria-label="Customer order">${sales
      .map(
        ({ id, m, q, d }) =>
          `<option value="${id}"${id === sale.id ? " selected" : ""}>${id} · ${quantity(m, q)} · ${dayCode(d)}</option>`,
      )
      .join("")}</select></div>` +
      `<div class="path chain"><section><h4>${state.config.customers ? customerName(sale) : "Customer"}</h4><div><div class="node"><span>${sale.id}</span><b>${formatNumber(sale.q)} ${unit}</b><small>${MATERIAL_NAMES[sale.m]}</small><small>due ${dayCode(sale.d)}</small></div></div></section>` +
      steps
        .map(
          ({ name, list }) =>
            `<section><h4>${name}</h4><div>${list.map(item).join("") || '<p class="small">No linked order: from stock, used up earlier, or not planned yet</p>'}</div></section>`,
        )
        .join("") +
      "</div>" +
      note(
        (planned
          ? `The plan makes ${formatNumber(planned)} of ${formatNumber(sale.q)} ${unit} for this order` +
            (rest ? `; ${formatNumber(rest)} come from stock or are not covered yet.` : ".")
          : "No order is made for it now: it is served from stock, or the plan does not cover it yet.") +
          " Follow the arrows: each step needs the next. The quantity is the part for this customer order, not the whole order." +
          (linked > sale.q + 1e-6
            ? " Two plans overlap here, so the pack orders add up to more than the customer wants."
            : ""),
      ),
    days(),
  );
}

/** What stands in the game and what a real SAP system also holds. */
const DATA = [
  [
    "Company",
    "One company code and plant, storage locations, units for buying and selling",
    "More plants, MRP areas",
  ],
  ["Material", "Type, unit, MRP views, stock, store size", "Weights, shelf life, status"],
  [
    "Recipe and work steps",
    "Quantities, scrap, line, rate, setup, wait, two versions",
    "Tools, texts, change numbers, alternative components",
  ],
  ["Lines", "Hours, weekends, days out", "Holidays, single machines, shift teams"],
  ["Suppliers", "Two per bought material: price, lead time, dates, share", "Names, contracts, addresses"],
  [
    "Customers",
    "Orders with quantity and due date; in Who comes first also price, fees and turn",
    "Addresses, contracts, credit, invoices",
  ],
  [
    "Orders",
    "SAP documents with number, status and what led to each",
    "Confirmations by hand, change history",
  ],
  ["Stock movements", "Every one, as material documents with movement types", "Storage bins"],
  ["Batches and quality", "Status, test date, passed or failed", "Measured values, certificates"],
  [
    "Costs",
    "Standard and moving average prices, journal entries, order settlement; wages, power and trucks where there is a dock",
    "Payments, taxes, currencies, overhead rates",
  ],
  ["People", "How many are there", "Names, skills, holidays"],
];

export function flowView() {
  return (
    pageHeading("Data flow", "Where the data comes from, what it turns into, and what is not there.") +
    processSheet() +
    '<div id="trace">' +
    traceSheet() +
    "</div>" +
    chainSheet() +
    '<div id="organisation">' +
    organisationSheet() +
    "</div>" +
    '<div id="masterdata">' +
    masterSheet() +
    "</div>" +
    '<div id="documents">' +
    documentSheet() +
    "</div>" +
    '<div id="accounting">' +
    accountingSheet() +
    "</div>" +
    '<details id="stages"><summary>What the plant has done up to the clock, stage by stage</summary>' +
    pathSheet() +
    "</details>" +
    '<div id="dataList">' +
    sheet(
      "Which data is there",
      table(
        ["Data", "In the game", "Not in the game, but in a real SAP system"],
        DATA.map((row) => tableRow([`<b>${row[0]}</b>`, row[1], row[2]])),
      ) + note("All data is made up. Nothing comes from a real plant or a real SAP system."),
    ) +
    "</div>"
  );
}
