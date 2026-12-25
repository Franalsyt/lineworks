// What the floor shows of bought materials, and how a click on the floor names a store.
import { MATERIALS } from "../engine/catalog.js";

const ALONE = { 3: 5, 4: 4, 5: 6 };
const MIXED = { 3: 3, 4: 4, 5: 4, 9: 2, 10: 3 }; // both medicines share the same corner

/** The most loads the floor shows of a bought material, and how much one load stands for. */
export const floorLoads = (material, mixed) => ({
  loads: (mixed ? MIXED : ALONE)[material],
  size: MATERIALS[material].unit === "vials" ? 800 : 100,
});

// Pick numbers: 1-3 lines, 10-15 antibiotic stores, 20 trucks, 36-40 vitamin stores, 99 and up single items.
export const storePick = (material) => (material < 6 ? 10 : 30) + material;
export const pickedStore = (pick) =>
  pick >= 10 && pick <= 15 ? pick - 10 : pick >= 36 && pick <= 40 ? pick - 30 : null;
