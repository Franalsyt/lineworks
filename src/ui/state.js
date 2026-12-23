import { clone } from "../engine/util.js";
import { configAt, orderStatus, prepareConfig } from "../engine/prepare.js";
import { createScenario } from "../engine/scenarios.js";
import { runFactory } from "../engine/simulate.js";
import { DAY } from "./format.js";

/**
 * Everything the interface shares. A game is its opening data plus the player's decisions.
 * `config` is the planning data now in force; `draft` holds unapplied edits.
 */
export const state = {
  opening: prepareConfig(createScenario()),
  decisions: [],
  base: null, // the baseline game: { opening, decisions }
  checkpoints: [], // { t, opening, decisions, fingerprint }
  config: null,
  draft: null,
  pending: null, // a change waiting for the player's confirmation
  run: null,
  baseRun: null,
  floorView: null,
  view: 0, // 0 factory floor, 1 schedule, 2 stock ledger, 3 compare
  tab: 0, // 0 material, 1 orders, 2 lines, 3 release
  material: 1,
  line: 1,
  day: 0,
  time: 7.5 * 3600, // seconds since the start of day 1
  now: null, // factory state at `time`
  speed: 60,
  playing: false,
  replay: null, // the blockage being replayed, if any
  showTags: true,
  scheduleMode: 0,
  orderTab: 0,
  orderFilter: -1,
  ledgerTab: 0,
  editing: null,
  scene: 0,
};
state.base = currentGame();

export const readPath = (source, path) => path.split(".").reduce((node, key) => node[key], source);

export function writePath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  keys.reduce((node, key) => node[key], target)[last] = value;
}

export const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function currentGame() {
  return clone({ opening: state.opening, decisions: state.decisions });
}

export const runGame = (game, capture) => runFactory(game.opening, { decisions: game.decisions, capture });

/** Shows a game that has already run. Pending edits are kept only if asked. */
export function adoptGame(game, run, keepDraft = false) {
  state.opening = game.opening;
  state.decisions = game.decisions;
  state.run = run;
  state.config = clone(configAt(game.opening, game.decisions, Infinity));
  if (!keepDraft) {
    state.draft = clone(state.config);
  }
  state.scene = state.config.scene;
}

/** What a save file and the browser session hold. */
export const savedGame = () => ({
  v: 5,
  game: currentGame(),
  base: state.base,
  checkpoints: state.checkpoints,
});

/** Reads version 5, and version 4 from before decisions existed. */
export function readSaved(saved) {
  const asGame = (config) => ({ opening: prepareConfig(config), decisions: [] });
  const {
    game,
    base,
    checkpoints = [],
  } = saved.v === 5 ? saved : { game: asGame(saved.config), base: asGame(saved.base) };
  return { game, base, checkpoints };
}

export function saveSession() {
  try {
    localStorage.setItem("lineworks.5", JSON.stringify(savedGame()));
  } catch {}
}

export function recompute() {
  adoptGame(currentGame(), runGame(currentGame()));
  state.baseRun = sameData(state.base, currentGame()) ? state.run : runGame(state.base);
}

export function startFresh(scene = 0) {
  state.opening = prepareConfig(createScenario(scene));
  state.decisions = [];
  state.base = currentGame();
  recompute();
}

export const secondsIntoDay = () => state.time - state.day * DAY;

/** Orders waiting for a decision at the clock position, the most urgent first. */
export const openProposals = () =>
  state.run.orders
    .filter((order) => ["Proposal", "Fixed proposal"].includes(orderStatus(order, state.time)))
    .sort((a, b) => (a.release ?? a.d) - (b.release ?? b.d) || a.d - b.d || a.id - b.id);

/** Whether this order waits for the player at the clock position. */
export function isManual(order) {
  const { manual } = configAt(state.opening, state.decisions, state.time);
  return order.ops ? manual.make : manual.buy;
}

export function loadSession() {
  try {
    const saved =
      JSON.parse(localStorage.getItem("lineworks.5")) ?? JSON.parse(localStorage.getItem("lineworks.4"));
    if (saved?.base) {
      const { game, base, checkpoints } = readSaved(saved);
      Object.assign(state, { ...game, base, checkpoints });
    }
  } catch {}
}
