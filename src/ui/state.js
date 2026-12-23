import { clone } from "../engine/util.js";
import { createScenario } from "../engine/scenarios.js";
import { simulate } from "../engine/simulate.js";
import { DAY } from "./format.js";

/** Everything the interface shares. `config` is what last ran; `draft` holds unapplied edits. */
export const state = {
  config: createScenario(),
  baseConfig: null,
  draft: null,
  run: null,
  baseRun: null,
  floorView: null,
  view: 0, // 0 factory floor, 1 schedule, 2 stock ledger, 3 compare
  tab: 0, // 0 material, 1 orders, 2 lines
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
state.baseConfig = clone(state.config);

export const readPath = (source, path) => path.split(".").reduce((node, key) => node[key], source);

export function writePath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop();
  keys.reduce((node, key) => node[key], target)[last] = value;
}

export const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function saveSession() {
  try {
    localStorage.setItem("lineworks.4", JSON.stringify({ config: state.config, base: state.baseConfig }));
  } catch {}
}

export function recompute() {
  for (const config of [state.config, state.baseConfig]) {
    config.limits ??= [320, 720, 640];
  }
  state.draft = clone(state.config);
  state.run = simulate(state.config);
  state.baseRun = sameData(state.baseConfig, state.config) ? state.run : simulate(state.baseConfig);
  state.scene = state.config.scene;
}

export const secondsIntoDay = () => state.time - state.day * DAY;

export function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem("lineworks.4"));
    if (saved?.config && saved?.base) {
      state.config = saved.config;
      state.baseConfig = saved.base;
    }
  } catch {}
}
