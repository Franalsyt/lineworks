// The stars of a scenario: on time, within the budget (or with the margin, where customers have prices), and in 20 other months. Kept in this browser.
import { billMargin, holdsUp, otherMonths, standing } from "../engine/goals.js";
import { sum } from "../engine/util.js";
import { byId, button } from "./dom.js";
import { sound } from "./feel.js";
import { money, percent, signedMoney } from "./format.js";
import { ICONS } from "./icons.js";
import { playAll } from "./player.js";
import { currentGame, state } from "./state.js";

const KEPT = "lineworks.stars";
export const ON_TIME = 1;
export const PAYING = 2;
export const STURDY = 4;
const ALL = [ON_TIME, PAYING, STURDY];

/** Per scenario { stars, cost, margin, service, pocket }: the best plan on time, and the best deal of the hidden mode. */
function memory() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT));
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

const number = (value) => (Number.isFinite(value) ? value : null);

export function bestOf(scene) {
  const kept = memory()[scene] ?? {};
  return {
    stars: Number.isInteger(kept.stars) ? kept.stars & 7 : 0,
    cost: number(kept.cost),
    margin: number(kept.margin),
    service: number(kept.service),
    pocket: number(kept.pocket),
  };
}

function keepBest(scene, change) {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ ...memory(), [scene]: { ...bestOf(scene), ...change } }));
  } catch {
    // They last until the page is closed.
  }
}

export const starCount = (stars) => sum(ALL, (star) => (stars & star ? 1 : 0));

/** Three stars, filled or empty. */
export const starRow = (stars) =>
  `<span class="stars" role="img" aria-label="${starCount(stars)} of 3 stars">${ALL.map((star) => `<i class="${stars & star ? "won" : ""}">★</i>`).join("")}</span>`;

const standings = new WeakMap(); // per run
/** How the game on the screen stands against its goal, see standing(). null in the Sandbox. */
export function standingNow() {
  const { run, opening, decisions } = state;
  if (!standings.has(run)) {
    standings.set(run, standing({ opening, decisions }, run));
  }
  return standings.get(run);
}

/** Keeps what the run on the screen won. Returns { isNew, saved }: a star more, or how many euros better than the best. */
export function recordRun() {
  const now = standingNow();
  if (!now?.isWon) {
    return { isNew: false, saved: 0 };
  }
  const best = bestOf(state.scene);
  const stars = best.stars | ON_TIME | (now.isPaying ? PAYING : 0);
  const byMargin = now.marginGoal != null; // there the best plan is the one that earns most
  const known = byMargin ? best.margin : best.cost;
  const gain = byMargin ? Math.round(now.margin) - Math.round(known) : Math.round(known) - Math.round(now.cost);
  const saved = known == null ? 0 : Math.max(0, gain);
  const isBest = known == null || saved > 0;
  const { cost, margin, service } = now;
  keepBest(state.scene, { stars, ...(isBest && { cost, service, ...(byMargin && { margin }) }) });
  return { isNew: stars !== best.stars, saved };
}

/** Keeps the best deal of the hidden mode. True if this one beats it. */
export function recordDeal(pocket) {
  const best = bestOf(state.scene).pocket;
  if (best != null && best >= pocket) {
    return false;
  }
  keepBest(state.scene, { pocket });
  return true;
}

const months = () => (state.config.world ? "20 other futures" : "20 other months, each order up to 20% smaller or larger");

/** The three stars of the scenario, each with what it asks for. */
export function starList() {
  const now = standingNow();
  const { stars } = bestOf(state.scene);
  const row = (star, title, text) =>
    `<li class="${stars & star ? "won" : ""}"><i>★</i><div><b>${title}</b><small>${text}</small></div></li>`;
  return (
    '<ul class="starlist">' +
    row(ON_TIME, "On time", `${now.goal}% or more. This plan: ${percent(now.service)}`) +
    (now.marginGoal == null
      ? row(PAYING, "Within the budget", `On time for ${money(now.budget)} or less. This plan: ${money(now.cost)}`)
      : row(
          PAYING,
          "A margin that pays",
          `On time with a margin of ${money(now.marginGoal)} or more. This plan: ${signedMoney(now.margin)}`,
        )) +
    row(
      STURDY,
      "Not just luck",
      `${now.goal}%${now.marginGoal == null ? "" : ` and a margin of ${money(now.marginGoal)}`} on average in ${months()}`,
    ) +
    `</ul><div id="sturdy">${
      now.isWon && !(stars & STURDY) ? button("sturdy", ICONS.CirclePlay + " Try it in 20 other months", "secondary wide") : ""
    }</div>`
  );
}

/** Plays the plan on the screen in 20 other months, for the third star. */
export function checkSturdy() {
  const { run } = state;
  const now = standingNow();
  if (!now?.isWon) {
    return;
  }
  const games = otherMonths(currentGame());
  const services = [];
  const margins = [];
  const box = byId("sturdy");
  const isShown = () => state.run === run && box?.isConnected;
  let k = 0;
  playAll({
    next() {
      if (!isShown() || k === games.length) {
        return null;
      }
      box.innerHTML = `<div class="playing"><b>Month ${k + 1} of ${games.length}</b><progress max="1" value="${k / games.length}"></progress></div>`;
      return { key: k, ...games[k] };
    },
    take(_, { card }) {
      services.push(card?.service ?? 0); // a plan that cannot run there does not stand it
      margins.push(card?.customers ? billMargin(card) : 0);
      k++;
    },
    done() {
      if (!isShown()) {
        return;
      }
      const mean = (values) => sum(values, (value) => value) / values.length;
      const isWon = holdsUp(services, now.goal, margins, now.marginGoal);
      const earned =
        now.marginGoal == null
          ? ""
          : ` Margin <b>${signedMoney(mean(margins))} on average</b>, from ${signedMoney(Math.min(...margins))} to ${signedMoney(Math.max(...margins))}.`;
      const isLate = mean(services) < now.goal;
      const short = isLate
        ? `That is below ${now.goal}%: here it was lucky. It needs more reserve.`
        : `The packs are on time, but the margin is below ${money(now.marginGoal)}.`;
      if (isWon) {
        keepBest(state.scene, { stars: bestOf(state.scene).stars | STURDY });
        document.querySelector(".starlist li:last-child")?.classList.add("won");
      }
      sound(isWon ? "goal" : "worse");
      box.innerHTML = `<p class="${isWon ? "good" : "bad"}"><b>${percent(mean(services))} on average</b>, from ${percent(Math.min(...services))} to ${percent(Math.max(...services))}.${earned} ${isWon ? "The plan holds." : short}</p>`;
    },
  });
}

/** What was changed that is given, as a list with a way back. "" if nothing was. */
export function bentList() {
  const { bent } = standingNow();
  return bent.length
    ? `<div class="bent"><b>This plan does not count for the stars.</b><p>You changed what the plant was given:</p><ul>${bent.map(({ name }) => `<li>${name}</li>`).join("")}</ul>${button("fairPlay", ICONS.RotateCcw + " Put it back, keep my plan", "secondary")}<p class="small">Some planners never put it back. People call them tycoon.</p></div>`
    : "";
}
