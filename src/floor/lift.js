// The forklift: how it drives, and the way from the robot's pallet to the rack.
import { MATERIALS } from "../engine/catalog.js";
import { AISLE, FORKS, FRONT_Z, LEVEL, RACK, RACK_FLOOR, REACH } from "./places.js";
import { NORTH, SOUTH, clamp, count, ease, mix, wayOf } from "./ways.js";

export const OUTFEED = { x: 8.65, y: 0.23, z: FRONT_Z }; // the pallet the robot fills
export const BATCH = 8; // packs on a full pallet
export const HOME = { x: 7.6, z: AISLE, turn: 0, h: 0 };
export const BAYS = RACK.packs;
/** From the lower side of a pallet on the forks to that of one on a level of the rack. */
export const heightOf = (y) => y - 0.21;

/** The finished products of a run: [0], or [0, 6] with two medicines. */
export const productsOf = (des) =>
  MATERIALS.flatMap((material, m) => (material.finished && m < des.units.length ? [m] : []));

export function slot(index) {
  const place = Math.min(index, 2 * BATCH - 1);
  return {
    x: place % 2 ? 0.35 : -0.35,
    y: Math.floor(place / 4) * 0.54,
    z: place % 4 > 1 ? 0.33 : -0.33,
  };
}

/** Where the forklift's load is. */
export const loadSpot = ({ x, z, turn, h }) => ({
  x: x + Math.cos(turn) * FORKS,
  y: h + 0.21,
  z: z - Math.sin(turn) * FORKS,
});

export const PACE = 0.11; // metres a second; like the belts, it is made to be watched at 60×
/**
 * Runs a list of steps from a start time and returns the keyframes. A step sets some of x, z, turn, h
 * and load, or it has `go`, the nodes of a way without a stop (see ways.js).
 */
export function drive(start, steps, from = { ...HOME, load: null }) {
  const keys = [{ t: start, ...from }];
  for (const { go, ...step } of steps) {
    const last = keys.at(-1);
    const way = go && wayOf(last, go);
    const next = { ...last, mark: null, ...step, ...way?.end, way };
    const rise = Math.abs(next.h - last.h) * 9;
    const seconds = way
      ? Math.max(way.length / PACE, rise)
      : Math.hypot(next.x - last.x, next.z - last.z) / PACE +
        (Math.abs(next.turn - last.turn) / (Math.PI / 2)) * 8 +
        rise;
    next.t = last.t + Math.max(0.01, seconds);
    keys.push(next);
  }
  return keys;
}
/** Where a forklift is that makes these trips. Between them it stays where the last one ended. */
export function liftAt(trips, time, home = HOME) {
  const trip = trips[count(trips, time, "from") - 1];
  if (!trip || time >= trip.to) {
    const { x, z, turn, h, load } = trip?.keys.at(-1) ?? { ...home, load: null };
    return { x, z, turn, h, load };
  }
  const at = count(trip.keys, time, "t");
  const from = trip.keys[at - 1];
  const to = trip.keys[at];
  const share = ease(clamp((time - from.t) / (to.t - from.t)));
  const [x, z, turn, h] = ["x", "z", "turn", "h"].map((key) => mix(from[key], to[key], share));
  return { x, z, turn, ...to.way?.at(share), h, load: from.load };
}

/**
 * The free place in the rack for a given number of packs. One product has the whole rack; with
 * two, antibiotic has the lower level and vitamin the upper one.
 */
export function rackPlace(des, m, packs) {
  const products = productsOf(des);
  const room = 48 / products.length;
  const share = Math.ceil((room * packs) / des.limit[m] - 1e-8);
  const box = products.indexOf(m) * room + Math.min(room - 1, Math.max(0, share));
  return { x: BAYS[Math.floor((box % 24) / 8)], h: heightOf(RACK_FLOOR + 0.12) + (box < 24 ? 0 : LEVEL) };
}
export const atRack = ({ x, h }) => [{ x }, { turn: NORTH, h: h + 0.12 }, { z: AISLE - REACH }];
/** In front of a place on the other side of the aisle. */
export const atFront = (x, h) => [{ x }, { turn: SOUTH, h }, { z: AISLE + REACH }];
export const fromRack = [{ z: AISLE }, { turn: 0, h: 0.12 }];

export function putAway(start, packs, place) {
  return drive(start, [
    ...atFront(OUTFEED.x, 0.02),
    { load: { kind: "pack", q: packs.length, packs } },
    { h: 0.12 },
    ...fromRack,
    ...atRack(place),
    { h: place.h },
    { load: null },
    ...fromRack,
    HOME,
  ]);
}
/** When the forklift has the packs of such a trip. */
export const grabbedAt = (keys) => keys.find(({ load }) => load).t;
