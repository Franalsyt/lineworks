import { readFileSync } from "node:fs";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { drawWorld, withWorld } from "../src/engine/world.js";

/** The engine exactly as shipped in the original minified file. */
export function loadOriginalEngine() {
  const html = readFileSync(new URL("../reference/Lineworks-original.html", import.meta.url), "utf8");
  const start = html.indexOf('var fs=["Mon"');
  const end = html.indexOf("var ue={Boxes:");
  if (start < 0 || end < start) throw Error("Engine not found in the reference file");
  return new Function(`${html.slice(start, end)};return{createScenario:sr,simulate:Un}`)();
}

/** The worked example from page 2 of the factory plan. */
export function workedExample({ lot, cartons }) {
  const config = createScenario();
  config.orders = [
    { type: 0, m: 0, d: 0, q: 120, locked: true },
    { type: 1, m: 0, d: 0, q: 200, locked: true },
  ];
  const stock = [40, 120, 800, 0, 2000, cartons];
  config.mats.forEach((mat, material) => {
    mat.stock = stock[material];
    mat.quality = 0;
    mat.ss = material === 0 ? 20 : 0;
    mat.lot = "EX";
    mat.versions.forEach((version) => version.ops.forEach((op) => (op.setup = 0)));
  });
  Object.assign(config.mats[1], { lot, size: 720 });
  config.mats[5].lead = config.mats[5].vendors[0].lead = 2;
  config.shifts.forEach((shift) => (shift.hours = 12));
  config.limits = [320, 720, 1000];
  return config;
}

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A varied but repeatable configuration that touches most planning options. */
export function randomConfig(seed) {
  const next = random(seed);
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (...items) => items[int(0, items.length - 1)];
  const config = createScenario(int(0, 3));
  config.limits = [int(60, 500), int(150, 1500), int(150, 1200)];
  config.shifts.forEach((shift) => {
    shift.hours = pick(5, 8, 12, 16, 24);
    shift.weekend = next() < 0.3;
    shift.out = next() < 0.3 ? int(0, 27) : -1;
    shift.span = int(1, 4);
  });
  config.mats.forEach((mat, material) => {
    mat.stock = Math.round(mat.stock * next() * 2);
    mat.quality = next() < 0.3 ? int(1, 400) : 0;
    mat.release = int(0, 28);
    mat.mrp = pick("PD", "PD", "PD", "VB");
    mat.lot = pick("EX", "FX");
    mat.schedule = pick("Basic", "Routing");
    mat.allocation = pick("A", "B", "Split");
    mat.quota = int(0, 100);
    mat.usePIR = next() < 0.5;
    mat.version = int(0, 1);
    if (material < 3 && next() < 0.15) Object.assign(mat, { source: "X", buy: true });
    mat.vendors.forEach((vendor) => {
      vendor.delay = next() < 0.2 ? int(1, 8) : 0;
      vendor.allowed = next() < 0.9;
    });
    mat.versions.forEach((version) => {
      if (next() < 0.2) version.ops[0].wait = int(1, 12);
      if (next() < 0.1) version.ops.push({ line: int(0, 2), rate: 200, setup: 0.5, wait: 0 });
    });
  });
  for (let k = int(0, 6); k > 0; k--) {
    const type = pick(0, 1, 2, 3, 4, 5, 6, 7);
    const m = type < 2 ? 0 : type === 7 ? int(0, 2) : int(3, 5);
    config.orders.push({ type, m, d: int(0, 27), q: int(1, 400), locked: true });
  }
  return config;
}

/** The scenario "Missed pickup", which has a dock, trucks and forklifts, changed by `change`. */
export function siteOpening(change = () => {}) {
  const config = createScenario(7);
  change(config);
  return prepareConfig(config);
}

/** What the futures of "Plan the month" are drawn from. */
export const { dial: DIAL } = createScenario(8).world;
/** More of everything that can go wrong. */
export const HARSH = {
  ...DIAL,
  swing: 80,
  level: 40,
  gapOf: [3, 4, 5, 9, 10],
  gapChance: [60, 40],
  gapDays: [1, 7],
  stops: 4,
  missed: 3,
};

/** "Plan the month" in one future. `change` acts on the planning data, before the world is added. */
export function worldOpening({ seed = 1, dial = DIAL, change = () => {} } = {}) {
  const { world, ...config } = createScenario(8);
  change(config);
  return withWorld(prepareConfig(config), drawWorld(dial, seed));
}
