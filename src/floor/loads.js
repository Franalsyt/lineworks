// What the floor shows of bought materials, and how a click on the floor names a store.
import { MATERIALS } from "../engine/catalog.js";
import { mostLoads } from "./places.js";

/** The most loads the racks show of a bought material, and how much one load stands for. */
export const floorLoads = (material, mixed) => ({
  loads: mostLoads(material, mixed),
  size: MATERIALS[material].unit === "vials" ? 800 : mixed ? 200 : 100,
});

// Pick numbers: 1-3 lines, 10-15 antibiotic stores, 20 trucks, 36-40 vitamin stores, 99 and up single items.
export const storePick = (material) => (material < 6 ? 10 : 30) + material;
export const pickedStore = (pick) =>
  pick >= 10 && pick <= 15 ? pick - 10 : pick >= 36 && pick <= 40 ? pick - 30 : null;

const marks = new WeakMap(); // per run
const marksOf = (des) => {
  if (!marks.has(des)) {
    const of = (reason) => des.events.filter(({ why }) => why === reason);
    marks.set(des, { released: of("Quality release"), rejected: of("Rejected at inspection") });
  }
  return marks.get(des);
};
/** Opening stock that is still in its test: quality inspection stock, which nobody may use yet. */
export function inTestAt(des, config, m, time) {
  const { quality } = config.mats[m];
  return quality && !marksOf(des).released.some((event) => event.m === m && event.t <= time) ? quality : 0;
}
/** How many vials of a kind the inspection has rejected so far. */
export const rejectedAt = (des, m, time) =>
  marksOf(des).rejected.reduce(
    (all, event) => (event.m === m && event.t <= time ? all + event.rejected : all),
    0,
  );
