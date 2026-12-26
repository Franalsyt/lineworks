// The plant as a set of controls: every main setting is a thing that stands on the floor. This says what
// stands where for a plan. It reads planning data only, so it can show edits that no run has used yet.
import { LINE_NAMES, MATERIALS, madeOn } from "../engine/catalog.js";
import { createScenario } from "../engine/scenarios.js";
import { formatNumber } from "../engine/util.js";
import { BAY, FLOOR, FRONT_Z, LEVEL, LINE, MACHINES, RACK, RACK_Z, TANKS, TRAY, VIALS } from "./places.js";

const FRONT = 4.45; // z of the row in front of the rooms
const YARD = FLOOR.z1 + 0.3; // z where the roads of the suppliers begin
export const ROAD_DAYS = 8;
export const PER_DAY = 0.44; // metres of road per day of delivery
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

const usual = new Map();
/** The store sizes a scenario begins with: what the racks of the model were built for. */
export function usualLimits(scene) {
  if (!usual.has(scene)) {
    usual.set(scene, createScenario(scene).limits);
  }
  return usual.get(scene);
}
const ratioOf = ({ scene, limits }, m) => (limits[m] ?? 1) / (usualLimits(scene)[m] ?? limits[m] ?? 1);

/** Layers of trays in the vial buffer: two for the size a scenario begins with. */
export const trayLayers = (config, m) => clamp(Math.round(2 * ratioOf(config, m)), 1, 5);

/** Which levels of the rack hold a product. The two lower levels are built in; more go on top. */
export function rackLevels(config) {
  const products = config.mats.length > 6 ? [0, 6] : [0];
  const own = products.length > 1 ? 1 : 2;
  const count = products.map((m) => clamp(Math.round(own * ratioOf(config, m)), 1, 4 / products.length));
  let next = 2;
  return new Map(
    products.map((m, k) => {
      const first = own === 2 ? [0, 1] : [k];
      return [m, Array.from({ length: count[k] }, (_, n) => first[n] ?? next++)];
    }),
  );
}

/** How many days before the goods come, per supplier in use: [{ vendor, days }]. */
export function deliveriesOf(mat) {
  const used = { A: [0], B: [1], Split: [0, 1] }[mat.allocation] ?? [0];
  return used.map((vendor) => ({ vendor, days: mat.usePIR ? mat.vendors[vendor].lead : mat.lead }));
}

/** The lot sizes a drag goes through, from "only what is needed" up. */
export const lotLadder = (config, m) =>
  [0, 0.5, 1, 1.5, 2, 3].map((times) => Math.round(times * usualSize(config, m)));

const LOT_WORDS = { WB: "Weekly", MB: "Monthly" };

/**
 * Everything that can be set, as things on the floor: { key, name, value, chip: [x, y, z], items, far }.
 * An item is [model, x, y, z, stretch, turn]. `far`: dragging down, away from the plant, means more.
 */
export function settingsOf(config, models) {
  const list = [];
  const count = config.mats.length;
  const lines = config.shifts.length;
  const wide = 12.5 / lines;
  const unitOf = (m) => MATERIALS[m].unit;
  config.shifts.forEach(({ hours, weekend }, line) => {
    const left = -5.45 + wide * line;
    const name = LINE_NAMES[line];
    // One person per eight hours: a day shift, an evening shift, a night shift.
    const people = clamp(Math.ceil(hours / 8), 1, 3);
    const crew = [];
    for (let k = 0; k < people; k++) {
      const x = left + 0.47 * k;
      crew.push([models.bodies[line], x, 0.02, FRONT, 1, null]);
      for (const side of [-1, 1]) {
        crew.push([models.legs[line], x + side * 0.09, 0.39, FRONT, 1, null]);
        crew.push([models.arms[line], x + side * 0.23, 0.7, FRONT, 1, null]);
      }
    }
    list.push({
      key: "crew:" + line,
      name: name + " shifts",
      value: formatNumber(hours) + " h",
      chip: [left + 0.23 * (people - 1), 0, FRONT + 0.3],
      items: crew,
    });
    const rest = left + wide - 0.85;
    list.push({
      key: "weekend:" + line,
      name: name + " weekend",
      value: weekend ? "Works" : "Closed",
      chip: [rest, 0, FRONT + 0.3],
      items: [[weekend ? models.setup.floodlight : models.setup.parasol, rest, 0.02, FRONT, 1, null]],
    });
    const made = madeOn(line, count);
    if (line === 3) {
      return; // hand packing makes the same packs as the packing line
    }
    const [m] = made;
    const mat = config.mats[m];
    const lotX = left + (lines > 3 ? 1.62 : 1.95);
        const tall = mat.lot === "FX" ? clamp(Math.round((3 * mat.size) / usualSize(config, m)), 1, 9) : { WB: 5, MB: 8 }[mat.lot] ?? 1;
    list.push({
      key: "lot:" + m,
      name: MATERIALS[m].name + " lot",
      value:
        mat.lot === "FX" ? formatNumber(mat.size) + " " + unitOf(m) : (LOT_WORDS[mat.lot] ?? "As needed"),
      chip: [lotX, 0, FRONT + 0.3],
      items: [
        [models.setup.cart, lotX, 0.02, FRONT, 1, null],
        ...Array.from({ length: tall }, (_, k) => [models.setup.slab[line], lotX, 0.2 + 0.2 * k, FRONT, 1, null]),
      ],
    });
    const fast = mat.version === 1;
    const [x, y, z] = [
      [(TANKS[0].x + TANKS[1].x) / 2, 2.78, TANKS[0].z],
      [MACHINES.filler - 0.5, 2.14, LINE - 0.27],
      [MACHINES.packer + 0.12, 1.62, LINE + 0.18],
    ][line];
    list.push({
      key: "speed:" + line,
      name: name + " speed",
      value: fast ? "High speed" : "Standard",
      chip: [x, y + 0.5, z],
      items: [[fast ? models.setup.turbo : models.setup.fan, x, y, z, 1, null]],
    });
  });
  // The stores: how much fits, and the red part that is never planned to be used.
  const tops = [
    [0, [RACK.packs[0] + BAY / 2 + 0.25, RACK_Z + 0.75], LEVEL * [...rackLevels(config).get(0)].length + 0.2],
    [1, [VIALS[0] - 0.82, FRONT_Z + 0.5], TRAY.high * trayLayers(config, 1) + 0.6],
    [2, [-8.9, 3.45], clamp(0.95 * ratioOf(config, 2), 0.35, 2.6)],
  ];
  for (const [m, [x, z], height] of tops) {
    const limit = config.limits[m];
    const share = clamp(config.mats[m].ss / limit, 0, 1);
    list.push({
      key: "store:" + m,
      name: (count > 6 ? MATERIALS[m].medicine + ", " : "") + MATERIALS[m].store,
      value: formatNumber(limit) + " " + unitOf(m),
      chip: [x, height + 0.25, z],
      items: [
        ...(m === 2 ? [[models.setup.tank, x, 0.05, z, height, null]] : []),
        ...(share ? [[models.setup.poleRed, x + (m === 2 ? 0.42 : 0), 0.04, z, height * share, null]] : []),
        [models.setup.pole, x + (m === 2 ? 0.42 : 0), 0.04 + height * share, z, Math.max(0.01, height * (1 - share)), null],
      ],
    });
  }
  const bought = config.mats.flatMap((mat, m) => (MATERIALS[m].level === 3 ? [m] : []));
  bought.forEach((m, k) => {
    const mat = config.mats[m];
    const x = (bought.length > 3 ? -7.2 : -6.2) + (bought.length > 3 ? 1.7 : 2.4) * k;
    const vans = deliveriesOf(mat);
    const at = (days) => YARD + 0.75 + PER_DAY * Math.min(ROAD_DAYS, days);
    const same = vans.length > 1 && vans[0].days === vans[1].days;
    const last = Math.max(...vans.map(({ days }) => at(days))) + (same ? 1.35 : 0);
    list.push({
      key: "van:" + m,
      name: MATERIALS[m].name + " supplier",
      value:
        vans.map(({ vendor }) => "AB"[vendor]).join(" and ") +
        " · " +
        [...new Set(vans.map(({ days }) => days))].join(" and ") +
        (vans.every(({ days }) => days === 1) ? " day" : " days"),
      chip: [x, 0, last + 0.75],
      far: true,
      items: [
        [models.setup.road, x, 0, YARD, 1, null],
        ...vans.map(({ vendor, days }, n) => [
          models.setup.van[vendor],
          x,
          0.02,
          at(days) + (same ? 1.35 * n : 0),
          1,
          [Math.PI / 2, 0, 0],
        ]),
      ],
    });
  });
  return list;
}

const sizes = new Map();
/** The lot size a scenario begins with for a material. */
export function usualSize({ scene }, m) {
  if (!sizes.has(scene)) {
    sizes.set(
      scene,
      createScenario(scene).mats.map(({ size }) => size),
    );
  }
  return sizes.get(scene)[m];
}
