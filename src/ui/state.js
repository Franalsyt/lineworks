import { LINE_NAMES, MATERIAL_NAMES, SCENARIO_NAMES, madeOn } from "../engine/catalog.js";
import { clone } from "../engine/util.js";
import { configAt, orderStatus, prepareConfig } from "../engine/prepare.js";
import { asBooked } from "../engine/drift.js";
import { createScenario } from "../engine/scenarios.js";
import { runFactory } from "../engine/simulate.js";
import { withWorld } from "../engine/world.js";
import { DAY } from "./format.js";
import { packGames, unpackGames } from "./savefile.js";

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
  change: null, // { from }: the results before the last run, for as long as the difference is shown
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
  docType: "so", // the kind of SAP document listed in Data flow
  books: 0, // the report of the accounting shown there, see accounting.js
  master: { kind: "material", id: null }, // the record of master data shown there, see master.js
  trace: { figure: "service", steps: 8, open: [], node: null, replay: false }, // see dataflow.js
  process: { station: "so", sale: "" }, // the step and the customer order shown there, see process.js
  ripple: null, // the domino effect on the floor, see ripple.js
  setup: null, // while the plant is being set up: { open: the setting that is open, or null }, see setup.js
  editing: null,
  scene: 0,
  policies: [], // plans kept for "Which plan is better?": planning data only, two at most
  months: null, // months 2 to 6 of the month plan, null as long as they are untouched
  imports: [], // tables the player loaded: source text, column choice, steps, resulting lines
};
state.base = currentGame();

/** What is being played, by name. */
export const sceneName = () => (state.opening.hidden ? "System and floor" : SCENARIO_NAMES[state.scene]);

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

/** Runs a game. Where the records drift, the screens get the run as it is booked, and the plant gets `floor`. */
export function runGame({ opening, decisions }, capture) {
  const run = runFactory(opening, { decisions, capture });
  return run.counts ? asBooked(run) : run;
}

/** Shows a game that has already run. Pending edits are kept only if asked. */
export function adoptGame(game, run, keepDraft = false) {
  state.opening = game.opening;
  state.decisions = game.decisions;
  state.run = run;
  state.change = null;
  state.config = clone(configAt(game.opening, game.decisions, Infinity));
  for (const mat of state.config.mats) {
    mat.back ??= 0; // games saved before consumption windows existed
    mat.ahead ??= 0;
  }
  if (!keepDraft) {
    state.draft = clone(state.config);
  }
  state.scene = state.config.scene;
  if (state.material >= state.config.mats.length) {
    state.material = 1; // the scenario before this one had more materials
  }
  if (state.line >= state.config.shifts.length) {
    state.line = 1;
  }
  if (state.orderFilter >= state.config.mats.length) {
    state.orderFilter = -1;
  }
}

/** A challenge keeps the sales it came with. Those the player adds can be changed. */
export const isChallengeSale = (line) =>
  state.scene > 0 &&
  line.type === 0 &&
  prepareConfig(createScenario(state.scene)).orders.some(({ type, id }) => type === 0 && id === line.id);

/** The names of the materials in this scenario, by index. */
export const materialNames = () => MATERIAL_NAMES.slice(0, state.config.mats.length);

/** The names of the lines in this scenario, by index. */
export const lineNames = () => LINE_NAMES.slice(0, state.config.shifts.length);

/** The stores a line fills, one per product. */
export const storesOf = (line) => madeOn(line, state.config.mats.length);

/** The store a line is working for now; the first product's when it has no job. */
export function currentStore(line) {
  const { job } = state.now.stations[line];
  const stores = storesOf(line);
  const made = job && state.run.orders[job - 1].m;
  return stores.includes(made) ? made : stores[0];
}

/** Everything that a saved file holds. */
export function packState() {
  const { base, checkpoints, imports, policies, months } = state;
  return packGames({ game: currentGame(), base, checkpoints, imports, policies, months });
}

/** Says whether the game was kept: "" if so, "storage" if the browser refuses, else "invalid". */
export function saveSession() {
  try {
    const saved = JSON.stringify(packState());
    try {
      unpackGames(JSON.parse(saved)); // never keep something that cannot be read back
    } catch {
      return "invalid";
    }
    localStorage.setItem("lineworks.5", saved);
    return "";
  } catch {
    return "storage";
  }
}

/**
 * The baseline has to fit the game. In another future it keeps its plan, but decisions belong to the future
 * they were made in. Two plants with different products cannot be compared: then this one's opening plan is
 * the baseline.
 */
export function matchBaseline() {
  const [old, now] = [state.base.opening, state.opening];
  if (
    old.mats.length !== now.mats.length ||
    old.shifts.length !== now.shifts.length ||
    !old.world !== !now.world ||
    !sameData([old.hidden], [now.hidden])
  ) {
    state.base = { opening: clone(now), decisions: [] };
    state.baseRun = null;
  } else if (now.world && !sameData(old.world, now.world)) {
    const plan = configAt(old, state.base.decisions, Infinity);
    const opening = withWorld(plan, { world: now.world, missed: now.site.pickup.missed });
    opening.manual = { buy: false, make: false };
    state.base = { opening: prepareConfig(opening), decisions: [] };
    state.baseRun = null;
  }
  state.baseRun ??= runGame(state.base);
}

export function recompute() {
  adoptGame(currentGame(), runGame(currentGame()));
  matchBaseline();
  state.baseRun = sameData(state.base, currentGame()) ? state.run : runGame(state.base);
}

export function startFresh(scene = 0, opening = prepareConfig(createScenario(scene))) {
  state.opening = opening;
  state.decisions = [];
  state.base = currentGame();
  state.policies = [];
  state.months = null;
  recompute();
}

export const secondsIntoDay = () => state.time - state.day * DAY;

/** Orders waiting for a decision at the clock position, the most urgent first. */
export const openProposals = () =>
  state.run.orders
    .filter((order) => ["Proposal", "Fixed proposal"].includes(orderStatus(order, state.time)))
    .sort((a, b) => (a.release ?? a.d) - (b.release ?? b.d) || a.d - b.d || a.id - b.id);

/** Which orders wait for the player at the clock position: { buy, make }. */
export const manualNow = () => configAt(state.opening, state.decisions, state.time).manual;

export function isManual(order) {
  const manual = manualNow();
  return order.ops ? manual.make : manual.buy;
}

/** False if there was a session that this version cannot read. A copy of it is set aside. */
export function loadSession() {
  try {
    const saved =
      JSON.parse(localStorage.getItem("lineworks.5")) ?? JSON.parse(localStorage.getItem("lineworks.4"));
    if (saved) {
      const { game, ...rest } = unpackGames(saved);
      Object.assign(state, { ...game, ...rest });
    }
    return true;
  } catch {
    setAside();
    return false;
  }
}

/** Keeps a copy of a session that cannot be opened, before a new game takes its place. */
export function setAside() {
  try {
    localStorage.setItem("lineworks.unread", localStorage.getItem("lineworks.5"));
  } catch {}
  Object.assign(state, { checkpoints: [], imports: [] });
}
