// One batch on the screen: its master record with the where-used list, and the batch record of what was made here.
import { batchesAt, whereUsed, workLog } from "../engine/batches.js";
import { MATERIALS, MATERIAL_NAMES, VERSION_NAMES, versionCode } from "../engine/catalog.js";
import { DOC_TYPES } from "../engine/documents.js";
import { RESOURCES, operation, recipeGroup } from "../engine/masterdata.js";
import { locationOf, locationText } from "../engine/organisation.js";
import { dayCode, formatNumber, round6, sum } from "../engine/util.js";
import { traceBatch } from "../engine/trace.js";
import { batchLog } from "./batches.js";
import { customerName } from "./customers.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { documentLink, documentsNow } from "./docs.js";
import { button, chip } from "./dom.js";
import { oneDecimal, quantity, shortTime } from "./format.js";
import { amountTable, note, pane, statRow, tableRow, under } from "./parts.js";
import { saleLink } from "./sale.js";
import { state } from "./state.js";

const SHOWN = 12;
const amount = (m, q) => quantity(m, Math.round(q * 10) / 10);
const hours = (value) => oneDecimal(value) + " h";

let kept = null; // { run, time, list, byLot }: the batches at the clock, read once
function now() {
  const { run, time } = state;
  if (kept?.run !== run || kept.time !== time) {
    const list = batchesAt(run, time);
    kept = { run, time, list, byLot: new Map(list.map((batch) => [batch.m + "|" + batch.lot, batch])) };
  }
  return kept;
}

/** The batch of a material that an order made or brought, undefined if there is none at the clock. */
export const batchOf = (m, lot) => now().byLot.get(m + "|" + lot);
export const batchLink = (batch) => button("lot:" + batch.no, batch.no, "link");

function statusOf({ got, test, free, dock, scrapped }) {
  if (!got) {
    return ["Not received yet", "off"];
  }
  if (test) {
    return ["Quality inspection", "warn"];
  }
  return free + dock > 0 ? ["Unrestricted", "ok"] : scrapped ? ["Scrapped", "bad"] : ["Used up", "off"];
}

const isOpening = ({ lot, order }) => !lot || order.kind === "Quality release";
/** What the batch came with, as the game calls it. */
const originOf = (batch) => (isOpening(batch) ? "Opening stock" : batch.order.no);

/** The document of the order that made or brought the batch. */
const sourceOf = ({ lot }) =>
  documentsNow().find(({ order, type }) => order === lot && ["mo", "po", "st"].includes(type));

/** The batches of a material for its stock overview: those in stock in the order of their use, then the others. */
export function batchTable(m) {
  const all = now().list.filter((batch) => batch.m === m);
  const isHere = ({ free, test, dock }) => free + test + dock > 0;
  const here = all.filter(isHere);
  const rest = all.filter((batch) => !isHere(batch)).reverse();
  const shown = [...here, ...rest].slice(0, Math.max(SHOWN, here.length));
  return (
    '<div id="batches">' +
    amountTable(
      ["Batch", "Received", "In stock", "Status"],
      shown.map((batch) =>
        tableRow([
          under(batchLink(batch), originOf(batch) + (batch.order?.sale ? " · for " + batch.order.sale : "")),
          amount(m, batch.got),
          isHere(batch) ? amount(m, batch.free + batch.test + batch.dock) : "—",
          chip(...statusOf(batch)),
        ]),
      ),
      "No batch yet.",
    ) +
    '<div class="helper">The batch that was free to use first is used first.' +
    (all.length > shown.length ? ` ${all.length - shown.length} older ones are not shown.` : "") +
    "</div></div>"
  );
}

const PLACES = [
  ["free", "Free to use"],
  ["test", "In quality inspection"],
  ["dock", "On the dock"],
  ["used", "Used in production"],
  ["out", "Left for customers"],
  ["own", "For the plant's own use"],
  ["scrapped", "Scrapped"],
];

/** One side of the where-used list: every level, the nearest first. */
function usedTable(batch, way) {
  const isUp = way === "to";
  const list = whereUsed(batch, way);
  const materials = [...new Set(list.map((one) => one.batch.m))].sort(
    (a, b) => (MATERIALS[a].level - MATERIALS[b].level) * (isUp ? -1 : 1) || a - b,
  );
  const rows = materials.flatMap((m) => {
    const own = list.filter((one) => one.batch.m === m).sort((a, b) => a.batch.no.localeCompare(b.batch.no));
    const more = own.length - SHOWN;
    return [
      `<tr class="mark"><td colspan="3">${MATERIAL_NAMES[m]}</td></tr>`,
      ...own
        .slice(0, SHOWN)
        .map(({ batch: other, m: unit, q }) =>
          tableRow([
            under(batchLink(other), originOf(other)),
            amount(unit, q),
            isUp ? amount(m, other.got) : shortTime(other.t),
          ]),
        ),
      ...(more > 0 ? [`<tr><td colspan="3">${more} more</td></tr>`] : []),
    ];
  });
  return amountTable(isUp ? ["Batch", "Took", "Made"] : ["Batch", "Went in", "Created"], rows);
}

/** The pack batches with something of this one, itself included. */
const packsWith = (batch) =>
  [batch, ...whereUsed(batch, "to").map((one) => one.batch)].filter(
    ({ m, got }) => MATERIALS[m].finished && got,
  );

/** What a recall of the batch would mean, by whole batches and followed vial by vial. */
function recallText(batch, packs, count) {
  if (!packs.length) {
    return "No finished pack holds anything of it yet.";
  }
  const total = (key) => sum(packs, (one) => one[key]);
  const many = (n, one) => formatNumber(n) + " " + one + (n === 1 ? "" : "s");
  const held = round6(sum(traceBatch(state.run, batch.lot, state.time, batch.m).packs, ({ q }) => q));
  const name = (packs.length === 1 ? "1 batch" : packs.length + " batches") + " of packs";
  return (
    `A recall calls back ${name}, ${many(total("got"), "pack")} in all: ${formatNumber(total("free") + total("dock"))} are in the plant, ` +
    `${formatNumber(total("out"))} have left for ${many(count, "customer order")}.` +
    (held < total("got")
      ? ` The game follows every vial: only ${formatNumber(held)} of these packs hold something of it.`
      : "")
  );
}

function customersTable(sales) {
  const ends = ({ t, arrive }) =>
    arrive == null
      ? shortTime(t)
      : under(shortTime(t), (arrive > state.time ? "arrives " : "arrived ") + shortTime(arrive));
  return amountTable(
    ["Customer order", "Packs", "Left"],
    [...sales].slice(0, 2 * SHOWN).map(([id, left]) => {
      const sale = state.run.sales.find((one) => one.id === id);
      const buyer = state.config.customers ? " · for " + customerName(sale) : "";
      return tableRow([
        under(saleLink(id), "due " + dayCode(sale.d) + buyer),
        formatNumber(round6(left.q)),
        ends(left),
      ]);
    }),
  );
}

export function batchDialog(no) {
  const batch = now().list.find((one) => one.no === no);
  if (!batch) {
    return;
  }
  const { m, lot, t, got, back, rejected, order } = batch;
  const waits = round6(got - sum(PLACES, ([key]) => batch[key])); // opening stock without room in the store
  const packs = packsWith(batch);
  const sales = new Map();
  for (const one of packs) {
    for (const [id, left] of one.sales) {
      const known = sales.get(id);
      sales.set(id, {
        q: (known?.q ?? 0) + left.q,
        t: Math.min(known?.t ?? Infinity, left.t),
        ...(left.arrive != null && { arrive: Math.max(known?.arrive ?? 0, left.arrive) }),
      });
    }
  }
  const isMade = !!order?.ops;
  const source = lot && sourceOf(batch);
  openDialog(
    "Batch " + no,
    `<p>${MATERIAL_NAMES[m]} ${chip(...statusOf(batch))}</p>` +
      pane(
        statRow("Material", MATERIALS[m].code + " · " + MATERIAL_NAMES[m]) +
          statRow("Storage location", locationText(locationOf(m))) +
          (order?.sale ? statRow("Special stock", "E · sales order " + saleLink(order.sale)) : "") +
          (source
            ? statRow(DOC_TYPES[source.type].name, documentLink(source)) +
              statRow("In the game", button("order:" + order.no, order.no, "link"))
            : statRow("Comes from", "Opening stock")) +
          statRow(isMade ? "Created, with the release" : "Created", shortTime(t)),
      ) +
      pane(
        `<h3>Where it is · ${shortTime(state.time)}</h3>` +
          statRow("Received", amount(m, got)) +
          PLACES.filter(([key]) => batch[key])
            .map(([key, name]) => statRow(name, amount(m, batch[key])))
            .join("") +
          (waits > 0 ? statRow("Waits for room in the store", amount(m, waits)) : "") +
          (rejected ? statRow("Rejected at inspection, not received", amount(m, rejected)) : "") +
          (back ? statRow("Came back from customers", amount(m, back)) : ""),
      ) +
      `<p id="recall">${recallText(batch, packs, sales.size)}</p>` +
      (batch.to.size ? "<h3>It went into</h3>" + usedTable(batch, "to") : "") +
      (sales.size
        ? "<h3>It left for</h3>" +
          customersTable(sales) +
          (sales.size > 2 * SHOWN ? note(`${sales.size - 2 * SHOWN} more.`) : "")
        : "") +
      (batch.from.size ? "<h3>It is made of</h3>" + usedTable(batch, "from") : "") +
      note(
        "Tables MCH1 and MCHA. Transaction MSC3N shows a batch, MB56 its where-used list. SAP follows whole batches, so a recall always takes all of one.",
      ) +
      dialogActions(isMade ? button("history:" + no, "Batch record", "secondary") : ""),
    "wide",
  );
}

const STOPS = {
  Starved: (m) => "No " + MATERIAL_NAMES[m],
  Blocked: (m) => "No room for " + MATERIAL_NAMES[m],
};

/** The operations of the recipe with what the lines did for them. */
function workPart(order) {
  const log = workLog(state.run, order, state.time);
  const rows = order.ops.map((op, k) => {
    const own = log.find(({ line }) => line === op.line);
    const text = own?.a == null ? "Not started" : shortTime(own.a) + " to " + shortTime(own.b);
    const parts = (own?.work ?? []).map((one) => one.state.toLowerCase() + " " + hours(one.hours));
    return tableRow([
      under(operation(k) + " · " + RESOURCES[op.line], [text, ...parts].join("<br>")),
      hours(op.hrs),
      hours(sum(own?.work ?? [], (one) => one.hours)),
    ]);
  });
  const stops = log.flatMap((own) => own.stops).filter((stop) => stop.hours >= 0.05);
  return (
    "<h3>Operations and phases</h3>" +
    amountTable(["Phase", "Planned", "Worked"], rows) +
    "<h3>Stops</h3>" +
    (stops.length
      ? pane(
          stops.map((stop) => statRow(STOPS[stop.state]?.(stop.m) ?? stop.state, hours(stop.hours))).join(""),
        )
      : note("None in open hours."))
  );
}

/** Every component of the order with what was needed, what was used, and from which batches. */
function componentPart(batch, needs) {
  const rows = needs.items.flatMap(({ m, q, withdrawn }) => [
    tableRow([`<b>${MATERIAL_NAMES[m]}</b>`, amount(m, q), amount(m, withdrawn)]),
    ...[...batch.from]
      .filter(([other]) => other.m === m)
      .map(([other, used]) => tableRow([under(batchLink(other), originOf(other)), "", amount(m, used)])),
  ]);
  return "<h3>Components</h3>" + amountTable(["Component and batch", "Needed", "Used"], rows);
}

/** Everything that was planned and done for the batch of a process order. */
export function recordDialog(no) {
  const batch = now().list.find((one) => one.no === no);
  if (!batch?.order?.ops) {
    return;
  }
  const { m, order, got, rejected, test, t } = batch;
  const own = documentsNow().filter((doc) => doc.order === batch.lot);
  const head = own.find(({ type }) => type === "mo");
  const needs = own.find(({ type }) => type === "rs");
  const tests = own.filter(({ type }) => type === "il");
  const receipts = own.filter(({ type, movement }) => type === "md" && movement === "101");
  const steps = batchLog(order);
  const open = [!head.isDone && "The order is not finished.", test && "Its test is not decided."].filter(
    Boolean,
  );
  openDialog(
    "Batch record " + no,
    `<p>${MATERIAL_NAMES[m]} ${open.length ? chip("Open", "warn") : chip("Complete", "ok")} ${open.join(" ")}</p>` +
      pane(
        statRow("Batch", batchLink(batch)) +
          statRow("Process order", documentLink(head)) +
          statRow("Status", head.status) +
          statRow("Production version", versionCode(head.version) + " · " + VERSION_NAMES[head.version]) +
          statRow("Recipe group, recipe", recipeGroup(m) + " · " + (head.version + 1)) +
          statRow("Released", shortTime(t)) +
          statRow("Planned", amount(m, head.q)) +
          statRow("Received", amount(m, got)) +
          (rejected ? statRow("Rejected at inspection", amount(m, rejected)) : ""),
      ) +
      (needs ? componentPart(batch, needs) : "") +
      workPart(order) +
      (tests.length || steps
        ? "<h3>Test</h3>" +
          pane(
            tests
              .map((lot) => statRow("Inspection lot " + button("doc:" + lot.no, lot.no, "link"), lot.status))
              .join("") + steps,
          )
        : "") +
      "<h3>Goods receipts</h3>" +
      (receipts.length
        ? pane(
            receipts
              .map((doc) => statRow(shortTime(doc.t) + " · " + documentLink(doc), amount(m, doc.q)))
              .join(""),
          )
        : note("None yet.")) +
      note(
        "Transaction COEBR. In a medicine plant a person signs the record before the batch may be used. The game has no signature.",
      ) +
      dialogActions(button("order:" + order.no, "Open " + order.no, "secondary")),
    "wide",
  );
}
