// "System and floor": what the records say, what was counted, and at the end of the month what was really there.
import { MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { countedIn, ghostHours, lostIn, recordsAt } from "../engine/drift.js";
import { runFactory } from "../engine/simulate.js";
import { clone, formatNumber, sum, times } from "../engine/util.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { button } from "./dom.js";
import { DAY, HORIZON, duration, oneDecimal, percent, quantity, shortTime } from "./format.js";
import { lineChart, note, pane, statRow } from "./parts.js";
import { goToTime, stopPlayback } from "./playback.js";
import { decide } from "./run.js";
import { state } from "./state.js";

const [SYSTEM, FLOOR] = ["#3f8fd0", "#ff8a30"];
const isOver = () => state.time >= HORIZON - 60;

/** What a count found, in words. */
function found({ m, b, booked, real }) {
  const gap = booked - real;
  return (
    `${shortTime(b)}: ` +
    (gap > 0.05 ? `<b class="bad">${quantity(m, gap)} missing</b> of ${formatNumber(booked)}` : "<b>the record was right</b>")
  );
}

/** One store per row. That a line waited for it is not said here: that is for the player to notice. */
function recordRows() {
  return recordsAt(state.run.floor, state.time)
    .map(({ m, booked, last, coming }) => {
      const order = coming
        ? `<small>${coming.a > state.time ? "Count starts " + shortTime(coming.a) : "Count done " + shortTime(coming.b)}</small>`
        : button("count:" + m, "Count", "secondary", "Count " + MATERIAL_NAMES[m]);
      return `<div class="listitem"><div><b>${MATERIAL_NAMES[m]}</b><small>System says ${quantity(m, booked)}</small><small>${last ? found(last) : "Never counted"}</small></div>${order}</div>`;
    })
    .join("");
}

/** The same month with perfect records, and with the player's other decisions but without a count. */
function compare() {
  const { opening, decisions } = state;
  const { hidden, ...honest } = opening;
  const others = decisions.filter(({ type }) => type !== "count");
  const play = (config) => {
    try {
      return percent(runFactory(clone(config), { decisions: clone(others) }).kpi.service);
    } catch {
      return "—"; // a decision names an order that this month does not have
    }
  };
  return { uncounted: play(opening), honest: play(honest) };
}

/** After the last day the floor is no secret any more. */
function reveal() {
  const { floor } = state.run;
  const lost = lostIn(floor, state.opening).sort((a, b) => b.share - a.share);
  const [{ m, q, share }] = lost;
  const counts = floor.counts.filter(({ real }) => real !== undefined);
  const mine = counts.filter((count) => count.m === m);
  const waited = ghostHours(floor, m, HORIZON);
  const { uncounted, honest } = compare();
  const perDay = (read) => times(28, (day) => read(m, (day + 1) * DAY - 1));
  return (
    `<h3>What really happened</h3><p>The ${MATERIAL_NAMES[m].toLowerCase()} store lost ${quantity(m, q)} that nobody booked, ${percent(100 * share)} of what the month needed. The other stores lost about 1%. ` +
    (mine.length
      ? `You counted it ${mine.length === 1 ? "once" : mine.length + " times"}, first on ${shortTime(mine[0].b)}.`
      : "You never counted it.") +
    (waited >= 0.1 ? ` A line waited ${oneDecimal(waited)} h for stock that only the system had.` : "") +
    "</p>" +
    lineChart([
      ["System", perDay(floor.des.bookedAt), SYSTEM],
      ["Floor", perDay(floor.des.stockAt), FLOOR],
    ]) +
    pane(
      statRow("On time, as you played", percent(state.run.kpi.service)) +
        statRow("Without any count", uncounted) +
        statRow("If every record had been right", honest) +
        statRow("Counts", `${counts.length}, ${formatNumber(sum(counts, ({ a, b }) => (b - a) / 3600))} h with a store closed`),
    )
  );
}

/** The window of the mode. isNew: it opens with the brief. */
export function twinDialog(isNew = false) {
  const { floor } = state.run;
  openDialog(
    "System and floor",
    (isNew
      ? "<p>The plan for this month is good enough, as long as the records are right. They are not: one store loses far more than is booked. MRP orders by the record, so it notices nothing.</p>" +
        "<p>The 3D plant shows what is really there. Every other screen shows what is booked. A line that waits for something the system has in stock is a clue. Find the store, and keep its record right with as few counts as you can.</p>"
      : "") +
      `<p class="small">${shortTime(state.time)}</p>` +
      (isOver()
        ? reveal()
        : recordRows() +
          note(
            `A count takes ${duration(floor.config.hidden.countHours * 3600)} while the line that uses the material has people there. Nothing leaves the store meanwhile. What is missing is posted, and MRP orders it again the next morning. In SAP: MI01, MI04 and MI07, movement 702.`,
          )) +
      dialogActions(
        isOver() ? button("drift", "Another month", "secondary") : button("twinEnd", "Go to the end of D28", "link"),
        isOver() ? "close" : "twinPlay",
        isOver() ? "Close" : "Watch the floor",
      ),
  );
}

/** True if the action belongs to this mode. */
export function twinAction(action, value) {
  if (!state.opening.hidden || !["twin", "twinEnd", "twinPlay", "count"].includes(action)) {
    return false;
  }
  if (action === "twin") {
    stopPlayback();
    twinDialog();
  } else if (action === "twinEnd") {
    goToTime(HORIZON - 1);
    twinDialog();
  } else if (action === "twinPlay") {
    document.querySelector("dialog[open]")?.close();
  } else if (countedIn(state.opening).includes(Number(value))) {
    decide({ type: "count", m: Number(value) }, `Count of ${MATERIALS[value].name.toLowerCase()} ordered`);
  }
  return true;
}
