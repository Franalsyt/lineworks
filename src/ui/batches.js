// Batches of blend on the screens: where each one stands, what the player can do, where it went.
import { MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { traceBatch } from "../engine/trace.js";
import { formatNumber, dayCode } from "../engine/util.js";
import { button, chip } from "./dom.js";
import { dialogActions, lotsLeft, openDialog } from "./dialogs.js";
import { timestamp } from "./format.js";
import { note, pane, sheet, statRow, table, tableRow } from "./parts.js";
import { decide } from "./run.js";
import { saleLink } from "./sale.js";
import { state } from "./state.js";

const TEXT = {
  Filling: ["Filling", "warn"],
  Testing: ["In test", "warn"],
  Held: ["On hold", "bad"],
  Failed: ["Failed the test", "bad"],
  Rework: ["In rework", "warn"],
  Released: ["Released", "ok"],
  Scrapped: ["Scrapped", "off"],
};
const DONE = { hold: "on hold", release: "released from hold", rework: "sent to rework", scrap: "scrapped" };

/** The state of a batch at the clock position, null before its first litre. */
export function batchState(batch) {
  const entry = batch.log.findLast(({ t }) => t <= state.time);
  return entry ? { ...entry, name: entry.state } : null;
}

/** True once the player has put it on hold, also while it still fills. */
const isHeld = (batch) =>
  state.decisions.findLast(({ t, type, order }) => type === "batch" && order === batch.no && t <= state.time)
    ?.action === "hold";

/** When the state it is in now ends, if that is known. */
function until(batch, now) {
  const next = batch.log.find(({ t }) => t > state.time);
  return now.name === "Testing" || now.name === "Rework"
    ? next && "until " + timestamp(next.t).slice(0, -3)
    : "";
}

function actions(batch) {
  const now = batchState(batch);
  const held = isHeld(batch);
  const act = (action, label, tone = "link") => button(`batch:${action}:${batch.no}`, label, tone);
  const list = [];
  if (held) {
    list.push(act("release", "Release"));
  } else if (
    ["Filling", "Testing", "Rework"].includes(now.name) ||
    (now.name === "Released" && lotsLeft(batch.m).some(([lot]) => lot === batch.id))
  ) {
    list.push(act("hold", "Hold"));
  }
  if (now.name === "Failed") {
    list.push(act("rework", "Rework"));
  }
  if (now.name === "Failed" || now.name === "Held") {
    list.push(act("scrap", "Scrap", "link bad"));
  }
  return list.join("");
}

const stateChip = (batch) => {
  const [text, tone] = TEXT[batchState(batch).name];
  return chip(text + (isHeld(batch) && batchState(batch).name === "Filling" ? ", then hold" : ""), tone);
};

/** The latest batches, the open ones first. */
export function batchSheet() {
  const { batches } = state.run;
  if (!batches) {
    return "";
  }
  const open = ({ name }) => name !== "Released" && name !== "Scrapped";
  const known = batches.filter(batchState).reverse();
  known.sort((a, b) => open(batchState(b)) - open(batchState(a)));
  const { quality } = state.config;
  return sheet(
    "Batches of blend at " + timestamp(state.time).slice(0, -3),
    `<div class="helper">A batch takes up its tank from the first litre, but the filler can only use it once its test of ${formatNumber(quality.hours)} hours is over. Hold a batch to keep it back.</div>` +
      table(
        ["Batch", "Blend", "Litres", "State", "", "Trace"],
        known
          .slice(0, 10)
          .map((batch) =>
            tableRow([
              button("order:" + batch.no, batch.no, "link"),
              MATERIALS[batch.m].flavour,
              formatNumber(state.run.orders[batch.id - 1].q),
              stateChip(batch) + `<small class="until">${until(batch, batchState(batch)) || ""}</small>`,
              actions(batch),
              button("trace:" + batch.no, "Where it went", "link"),
            ]),
          ),
        "No batch has been started yet.",
      ) +
      (known.length > 10 ? note(`${known.length - 10} older batches are not shown.`) : ""),
  );
}

/** For the order dialog. */
export function batchPane(order) {
  const { batch } = order;
  if (!batch || !batchState(batch)) {
    return "";
  }
  return (
    pane(
      batch.log
        .filter(({ t }) => t <= state.time)
        .map(({ t, state: name }) => statRow(TEXT[name][0], timestamp(t)))
        .join(""),
    ) +
    '<div class="actions">' +
    button("trace:" + batch.no, "Where it went", "link") +
    actions(batch) +
    "</div>"
  );
}

/** With a dock: how much of what left for a customer has arrived. */
function whereabouts({ q, road, arrive }) {
  const until = timestamp(arrive).slice(0, -3);
  return road
    ? (road < q ? formatNumber(road) + " of them " : "") + "on the road until " + until
    : "arrived " + until;
}

function traceDialog(no) {
  const batch = state.run.batches.find((one) => one.no === no);
  const trace = traceBatch(state.run, batch.id, state.time);
  const orders = (list, unit) =>
    list.length
      ? pane(
          list
            .map(({ no: other, q }) =>
              statRow(button("order:" + other, other, "link"), formatNumber(q) + " " + unit),
            )
            .join(""),
        )
      : note("None yet.");
  openDialog(
    "Batch " + no,
    `<p>${MATERIAL_NAMES[batch.m]} · ${formatNumber(state.run.orders[batch.id - 1].q)} L · ${TEXT[batchState(batch).name][0].toLowerCase()} · seen at ${timestamp(state.time)}</p>` +
      "<h3>Customer orders</h3>" +
      (trace.sales.length
        ? pane(
            trace.sales
              .map((sale) =>
                statRow(
                  `<b>${saleLink(sale.id)}</b> · due ${dayCode(sale.d)}`,
                  `${formatNumber(sale.q)} packs · ${sale.arrive == null ? "left " + timestamp(sale.t).slice(0, -3) : whereabouts(sale)}`,
                ),
              )
              .join(""),
          )
        : note("No pack with this blend has left the plant yet.")) +
      (trace.inStock
        ? note(formatNumber(trace.inStock) + " packs with this blend are still in the plant.")
        : "") +
      (trace.returned
        ? note(formatNumber(trace.returned) + " packs with this blend were sent back by customers.")
        : "") +
      "<h3>Packed in</h3>" +
      orders(trace.packs, "packs") +
      "<h3>Filled in</h3>" +
      orders(trace.bottles, "bottles") +
      (trace.rejected
        ? note(formatNumber(trace.rejected) + " more bottles were rejected at inspection.")
        : "") +
      note("A pack counts when at least one of its bottles holds blend of this batch.") +
      dialogActions(""),
  );
}

/** True if the action belonged to a batch or to closing a job. */
export function batchAction(action, first, rest) {
  if (action === "batch") {
    decide({ type: "batch", order: rest[0], action: first }, `Batch ${rest[0]} ${DONE[first]}`);
  } else if (action === "trace") {
    traceDialog(first);
  } else if (action === "closeOrder") {
    decide({ type: "close", order: first }, first + " closed at what it has made");
  } else {
    return false;
  }
  return true;
}
