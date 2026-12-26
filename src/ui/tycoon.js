// The crooked tycoon, a hidden mode. Type the word outside a field: what the plant was given can then be changed
// for a bribe instead of not counting. Each favour adds to the suspicion, and what is left of the budget goes
// into the player's pocket. It changes nothing in the run, and no star can be won with it.
import { crookedDeal } from "../engine/goals.js";
import { button, dialogEl } from "./dom.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { sound } from "./feel.js";
import { percent, signedMoney } from "./format.js";
import { pane, statRow, table, tableRow } from "./parts.js";
import { renderTimeline } from "./playback.js";
import { bestOf, recordDeal, standingNow } from "./stars.js";
import { state } from "./state.js";

const WORDS = ["tycoon", "verreux", "v\u00e9reux"];
const LONGEST = Math.max(...WORDS.map((word) => word.length));
const KEPT = "lineworks.tycoon";

let isOn = false;
export const isCrooked = () => isOn;

/** The deal on the screen, or null: nothing was bent, or the mode is off. */
export function dealNow() {
  const now = isOn ? standingNow() : null;
  return now?.bent.length ? { ...now, ...crookedDeal(now) } : null;
}

/** What stands in the corner of the plant instead of the goal. */
export function dealStatus() {
  const deal = dealNow();
  if (!deal) {
    return "Nothing bent yet";
  }
  return deal.isRaided ? "Raided" : `Suspicion ${deal.risk} of 100 · pocket ${signedMoney(deal.pocket)}`;
}

const RAIDS = [
  "The inspector counted the stock. Twice. Then the exits.",
  "The inspector asks who signed this. You look at the intern. You have no intern.",
  "The inspector likes your watch. It is now evidence.",
];
const DEALS = [
  "Nobody saw anything. Everybody was paid not to.",
  "The paperwork is perfect. That should have worried someone.",
  "The supplier sends regards. And an invoice for the regards.",
];
let turn = 0;
const nextOf = (lines) => lines[turn++ % lines.length];

/** The books that nobody else sees: what each favour cost, and what is left. */
export function dealDialog() {
  const deal = dealNow();
  if (!deal) {
    openDialog(
      "Crooked tycoon",
      "<p>Your plan is honest so far. Change something you were given: opening stock, a supplier's terms, a truck that stays away. Somebody will look away, for a price.</p>" +
        "<p>Reach the target, stay below 100 points of suspicion, and keep what is left of the budget.</p>" +
        dialogActions(button("goal:honest", "The honest goal", "link")),
      "deal",
    );
    return;
  }
  const { isRaided, isDone, isOnTime, goal, service, bent, bribes, risk, pocket } = deal;
  const record = isDone && recordDeal(pocket);
  const { pocket: best } = bestOf(state.scene);
  const verdict = isRaided
    ? nextOf(RAIDS)
    : isDone
      ? nextOf(DEALS)
      : isOnTime
        ? "A customer order is missing. Even you have to serve the customers."
        : `${percent(service)} on time, and the target is ${goal}%. A crook who delivers late is only a bad planner.`;
  openDialog(
    isRaided ? "Raided" : isDone ? "The deal is done" : "No deal yet",
    `<p>${verdict}</p><div class="suspicion" role="img" aria-label="Suspicion ${risk} of 100"><i style="width:${Math.min(100, risk)}%"></i></div>` +
      table(
        ["Favour", "Bribe", "Suspicion"],
        [
          ...bent.map((favour) => tableRow([favour.name, signedMoney(favour.bribe), "+" + favour.risk])),
          tableRow(["<b>Together</b>", `<b>${signedMoney(bribes)}</b>`, `<b>${risk} of 100</b>`]),
        ],
      ) +
      pane(
      statRow("Budget", signedMoney(deal.budget)) +
      statRow("Cost of the plan", signedMoney(-deal.cost)) +
      statRow("Bribes", signedMoney(-bribes)) +
      statRow(
        isRaided ? "Left after the raid" : pocket < 0 ? "Paid by yourself" : "In your pocket",
        signedMoney(isRaided ? 0 : pocket),
      ),
      ) +
      (record
        ? '<p class="good"><b>Your best deal here.</b></p>'
        : best != null
          ? `<p class="small">Your best deal here: ${signedMoney(best)}.</p>`
          : "") +
      dialogActions(button("fairPlay", "Go straight", "link"), "close", isDone ? "Get greedier" : "Try again"),
    "deal" + (isRaided ? " raided" : ""),
  );
  sound(isRaided ? "doom" : isDone ? "goal" : "worse");
}

/** After a run: true if the deal had something to say. */
export function closeDeal() {
  const deal = dealNow();
  if (!deal || !(deal.isDone || deal.isRaided)) {
    return false;
  }
  dealDialog();
  return true;
}

function switchTo(on, isLoud = true) {
  isOn = on;
  try {
    localStorage.setItem(KEPT, on ? "on" : "off");
  } catch {
    // It holds until the page is closed.
  }
  document.body.classList.toggle("crooked", on);
  renderTimeline();
  if (isLoud) {
    sound(on ? "doom" : "choir");
    openDialog(
      on ? "You know the right people" : "Honest again",
      on
        ? "<p>Nothing is forbidden now. It only has a price.</p><p>Change what the plant was given: opening stock, suppliers, recipes, trucks that stay away. Each favour costs a <b>bribe</b> and raises the <b>suspicion</b>. At 100 the inspector comes and takes everything.</p><p>Reach the target and what is left of the budget is <b>yours</b>. Stars are for honest people.</p>" +
            (state.scene ? "" : "<p>The Sandbox has no target. Choose a scenario first.</p>") +
            '<p class="small">Type tycoon again to go straight.</p>' +
            dialogActions("", state.scene ? "close" : "scenarios", state.scene ? "Open the envelope" : "Choose a scenario")
        : "<p>The envelopes are gone. Stars count again.</p>" + dialogActions(""),
      "deal",
    );
  }
}

/** Listens for the word, and comes back after a reload if it was on. */
export function initTycoon() {
  let typed = "";
  document.addEventListener("keydown", (event) => {
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (dialogEl.open || event.target.closest?.("input, select, textarea")) {
      typed = "";
      return;
    }
    typed = (typed + event.key.toLowerCase()).slice(-LONGEST);
    if (WORDS.some((word) => typed.endsWith(word))) {
      typed = "";
      switchTo(!isOn);
    }
  });
  try {
    if (localStorage.getItem(KEPT) === "on") {
      switchTo(true, false);
    }
  } catch {
    // Nothing was kept.
  }
}
