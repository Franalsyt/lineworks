// The domino effect: what the plan in force set in motion against the baseline, one effect after the other,
// as a list and at its place in the plant. Everything is counted in src/engine/ripple.js.
import { runFactory } from "../engine/simulate.js";
import { configAt } from "../engine/prepare.js";
import { dominoes, editsBetween, without } from "../engine/ripple.js";
import { dayCode, formatNumber } from "../engine/util.js";
import { button, byId, dialogEl, iconButton, keepFocus } from "./dom.js";
import { sound } from "./feel.js";
import { money, oneDecimal } from "./format.js";
import { ICONS } from "./icons.js";
import { note } from "./parts.js";
import { renderTimeline, stopPlayback } from "./playback.js";
import { showSetup } from "./setup.js";
import { state } from "./state.js";

const STEP = 700; // milliseconds between two dominoes
const MOST_EDITS = 6; // taking one back is a run of its own
let timer;

/** Others can add a part to the list and speak when the last domino lies: { done(), footer() }. */
export const onRipple = { done: null, footer: () => "" };

const boxEl = () => byId("ripple");
const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const read = (value, unit) =>
  unit === "€" ? money(value) : (unit === "h" ? oneDecimal(value) : formatNumber(Math.round(value))) + (unit && " " + unit);
/** "+152 h", or "no change" if both read the same. */
export function changeText({ from, to, unit }) {
  if (read(from, unit) === read(to, unit)) {
    return "no change";
  }
  const round = (value) => (unit === "h" ? Math.round(value * 10) / 10 : Math.round(value));
  return (to > from ? "+" : "-") + read(Math.abs(round(to) - round(from)), unit); // the difference as it reads
}
const toneOf = ({ change, good }) => (!good || !change ? "" : change * good > 0 ? "good" : "bad");

/** The edits that made this plan out of the baseline. */
export const editsNow = () =>
  editsBetween(configAt(state.base.opening, [], 0), configAt(state.opening, [], 0));

function sharesPart({ edits, shares, list, byHand }) {
  if (edits.length < 2) {
    return "";
  }
  if (byHand) {
    return note("Decisions by hand are part of this plan, so the edits are not taken back one by one.");
  }
  if (edits.length > MOST_EDITS) {
    return note(`With ${edits.length} edits this is their joint effect. Set a baseline and change less at once.`);
  }
  const late = list.find(({ key }) => key === "late").to;
  const row = (name, facts) =>
    `<tr><td>${name}</td><td>${facts ? formatNumber(facts.late) : "…"}</td><td>${facts ? oneDecimal(facts.blocked) + " h" : "…"}</td></tr>`;
  return (
    "<h4>If you take one edit back</h4><table><tr><th>Without</th><th>Late packs</th><th>Blocked</th></tr>" +
    row("<b>Nothing taken back</b>", { late, blocked: state.run.kpi.blocked }) +
    edits.map(({ name, to }, k) => row(`${name}: ${to}`, shares[k])).join("") +
    "</table>"
  );
}

function draw() {
  const box = boxEl();
  const { ripple } = state;
  box.hidden = !ripple;
  byId("stage").classList.toggle("rippling", !!ripple);
  if (!ripple) {
    box.innerHTML = "";
    state.floorView?.pin?.(null);
    return;
  }
  const { list, edits, shown, byHand } = ripple;
  const isDone = shown >= list.length;
  const start = [
    ...edits.map(({ name, from, to }) => `<li class="cause"><b>${name}</b><span>${from ? from + " → " : ""}${to}</span></li>`),
    ...(byHand ? ['<li class="cause"><b>Decisions by hand</b><span>changed</span></li>'] : []),
  ].join("");
  const rows = list.slice(0, shown).map((effect, k) => {
    const { key, name, from, to, unit, day } = effect;
    return (
      `<li class="domino ${toneOf(effect)}${k === shown - 1 ? " falls" : ""}"><i>${k + 1}</i><div><b>${name}</b>` +
      `<small>${day == null ? "" : "from " + dayCode(day) + " · "}${key === "stock" ? "average " : ""}${read(from, unit).split(" ")[0]} → ${read(to, unit)}</small></div>` +
      `<strong>${changeText(effect)}</strong></li>`
    );
  });
  const { scrollTop } = box;
  keepFocus(box, () => {
    box.innerHTML =
      `<div class="row"><h3>Domino effect</h3>${iconButton("rippleClose", "X", "Close")}</div>` +
      `<p>Your changes against the baseline</p><ol>${start}${rows.join("")}</ol>` +
      (isDone
        ? onRipple.footer() +
          sharesPart(ripple) +
          (edits.length === 1 && !byHand
            ? note("All of it comes from this one change. The days, customers and suppliers are the same in both plans.")
            : "") +
          `<div class="next">${button("rippleNext", "Change one more thing", "primary")}${button("rippleAgain", ICONS.RotateCcw + " Again", "secondary")}${button("pin", "Set as baseline", "secondary", "The next domino effect then starts from this plan")}</div>`
        : "");
  });
  box.scrollTop = isDone ? scrollTop : box.scrollHeight;
  const payer = box.querySelector(".pays");
  if (payer && ripple.isNew) {
    ripple.isNew = false;
    box.scrollTop = payer.offsetTop - 60;
  }
  state.floorView?.pin?.(
    list
      .slice(0, shown)
      .map((effect, k) => ({ place: effect, text: `${k + 1} · ${changeText(effect)}`, tone: toneOf(effect), key: effect.key }))
      .filter(({ key }) => key !== "money"),
  );
}

export const redrawRipple = () => draw();

/** One run per edit, with a pause between them, so that the page stays awake. */
function takeBack(k = 0) {
  const { ripple } = state;
  if (!ripple || ripple.byHand || ripple.edits.length < 2 || k >= Math.min(ripple.edits.length, MOST_EDITS + 1)) {
    return;
  }
  if (ripple.edits.length > MOST_EDITS) {
    return;
  }
  timer = setTimeout(() => {
    try {
      const { kpi } = runFactory(without(state.opening, ripple.edits[k]));
      ripple.shares[k] = { late: kpi.late ?? 0, blocked: kpi.blocked };
    } catch {
      // This edit cannot be missed by the others: its row stays open.
    }
    draw();
    takeBack(k + 1);
  }, 60);
}

function fall() {
  const { ripple } = state;
  if (!ripple) {
    return;
  }
  ripple.shown = isCalm() ? ripple.list.length : ripple.shown + 1;
  const effect = ripple.list[ripple.shown - 1];
  sound({ good: "up", bad: "down" }[toneOf(effect)] ?? "pick");
  const isDone = ripple.shown >= ripple.list.length;
  if (isDone) {
    onRipple.done?.(); // before the last picture, which can hold what they say
  }
  draw();
  if (isDone) {
    takeBack();
  } else {
    timer = setTimeout(fall, STEP);
  }
}

/** Plays the domino effect of the plan in force, if it differs from the baseline. */
export function openRipple() {
  clearTimeout(timer);
  if (state.run === state.baseRun) {
    return false;
  }
  const edits = editsNow();
  stopPlayback();
  if (state.setup) {
    state.setup.open = null;
    showSetup();
  }
  state.ripple = {
    run: state.run,
    baseRun: state.baseRun,
    list: dominoes(state.baseRun, state.run, edits),
    edits,
    byHand: state.decisions.length + state.base.decisions.length > 0,
    shares: [],
    shown: 0,
    isNew: true,
  };
  renderTimeline();
  draw();
  timer = setTimeout(fall, isCalm() ? 0 : 450);
  return true;
}

let waiting = false;
export const isRippleWaiting = () => waiting;
/** Plays it once the window that is open now is closed, unless the player went elsewhere from there. */
export function rippleAfterDialog() {
  const { run } = state;
  waiting = true;
  const goOn = () => {
    waiting = false;
    if (state.run === run && !state.view && !dialogEl.open) {
      openRipple();
    }
  };
  dialogEl.addEventListener("close", () => setTimeout(goOn, 50), { once: true });
}

export function closeRipple() {
  clearTimeout(timer);
  if (state.ripple) {
    state.ripple = null;
    draw();
  }
}

/** The list belongs to two runs: it goes when one of them does, or when the next edit is made. */
export function checkRipple() {
  if (state.ripple && (state.ripple.run !== state.run || state.ripple.baseRun !== state.baseRun)) {
    closeRipple();
  }
}

export function rippleAction(action) {
  if (action === "ripple" || action === "rippleAgain") {
    openRipple();
    return true;
  }
  if (action === "rippleClose") {
    closeRipple();
    return true;
  }
  if (action === "rippleNext") {
    closeRipple();
    state.setup ??= { open: null };
    renderTimeline();
    showSetup();
    return true;
  }
  return false;
}
