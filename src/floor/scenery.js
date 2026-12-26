// Everything in the plant that never moves: the building with its clean rooms, the machines, the racks and, for a
// plant with a dock, the dock and the yard. The walls are cut off low, so that one can look in.
import {
  BOX,
  FROST,
  GLASS,
  GLOVE,
  GREEN,
  INK,
  ORANGE,
  PALE,
  PI,
  RED,
  SLATE,
  STEEL,
  VIAL_GLASS,
  WASH_BLUE,
  WHITE,
  YELLOW,
} from "./colors.js";
import { LANE } from "./dock.js";
import { OUTFEED, ROBOT } from "./motion.js";
import {
  AISLE,
  BAY,
  COLUMNS,
  COLUMN_FOOT,
  COLUMN_TOP,
  DOORS,
  DOOR_IN,
  DOOR_OUT,
  DOOR_SILL,
  FLOOR,
  FRONT_Z,
  LEVEL,
  LINE,
  MACHINES,
  RACK,
  RACK_FLOOR,
  RACK_Z,
  ROOMS,
  ROOM_BACK,
  ROOM_FRONT,
  SMALL_TANK,
  TANKS,
  VIALS,
  WALL,
  windowOf,
} from "./places.js";

/** What a colour on a place means, as in the stock of SAP: in quality inspection, free, blocked. */
export const [TESTED, FREE, REJECTED] = [YELLOW, GREEN, RED];
const ROAD = 0xa6c2c8;
const YARD = 0xc7d8d9;
const INOX = 0xcfdde2; // stainless steel
export const DARK_INOX = 0xb3c7cf;
// The floor of each room, bluer the cleaner it is, and of the store.
const [BULK_ROOM, WASH_ROOM, FILLING, CAPPING, PACKING, STORE] = [
  0xc9e4dc, 0xdbe9e4, 0xb9dcf0, 0xdbe9e4, 0xe6e9e4, 0xdfe5e4,
];
const [HIGH, LOW] = [0.92, 0.34]; // of a cut-off wall at the back, and in front

/** `kit` holds the tools that draw, see plant.js. With `site`, the plant has a dock. */
export function drawScenery(kit, site) {
  const { tag, box, cylinder, ball, rod, pipe, pallet, slab, outline, tree, bollard, controlPanel } = kit;
  const zone = (x0, x1, z0, z1, color) =>
    box((x0 + x1) / 2, 0.016, (z0 + z1) / 2, x1 - x0, 0.02, z1 - z0, color);

  // ---- The ground ----
  const { x0, x1, z0, z1 } = FLOOR;
  const [midX, midZ, wide, deep] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0];
  box(midX, -0.38, midZ, wide - 0.1, 0.38, deep - 0.14, 0xaac7c7, 0.16);
  box(midX, -0.19, midZ, wide, 0.39, deep, WHITE, 0.15);
  box(midX, -0.03, midZ, wide - 0.13, 0.072, deep - 0.13, 0xeaf0ed, 0.036);
  const [west, east] = [x0 + 0.25, x1 - 0.2];
  zone(west, east, WALL + 0.1, AISLE - 0.72, STORE);
  zone(west, east, AISLE - 0.7, ROOM_BACK - 0.05, 0xcfdad9);
  [west, ...ROOMS, east].forEach((from, room, edges) => {
    if (room < 5) {
      zone(
        from,
        edges[room + 1],
        ROOM_BACK,
        ROOM_FRONT,
        [BULK_ROOM, WASH_ROOM, FILLING, CAPPING, PACKING][room],
      );
    }
  });
  for (let k = 0; k < 25; k++) {
    box(west + 0.4 + 0.77 * k, 0.03, AISLE, 0.42, 0.01, 0.05, WHITE);
  }
  // The way of the people: footprints.
  zone(west, east, ROOM_FRONT + 0.05, 4.05, 0xf1f4f0);
  for (let k = 0; k < 14; k++) {
    for (const side of [0, 1]) {
      box(west + 0.5 + 1.42 * k + 0.24 * side, 0.03, 3.38 + 0.24 * side, 0.17, 0.01, 0.08, GREEN);
    }
  }

  // ---- Walls and doors ----
  function wall(x, z, w, d, high) {
    box(x, high / 2, z, w, high, d, WHITE);
    if (high > 0.6) {
      const alongX = w > d;
      box(
        x,
        high * 0.66,
        z,
        alongX ? w - 0.14 : w + 0.012,
        high * 0.4,
        alongX ? d + 0.012 : d - 0.14,
        0xa9cfe0,
      );
    }
    box(x, high + 0.02, z, w + 0.03, 0.05, d + 0.03, SLATE);
  }
  /** The pieces of a wall from a to b between its openings [from, to]. */
  const pieces = (a, b, gaps) => {
    const starts = [a, ...gaps.map(([, to]) => to)];
    const ends = [...gaps.map(([from]) => from), b];
    return starts.map((from, k) => [from, ends[k]]).filter(([from, to]) => to - from > 0.05);
  };
  const wallX = (a, b, z, high, gaps = []) =>
    pieces(a, b, gaps).forEach(([from, to]) => wall((from + to) / 2, z, to - from, 0.09, high));
  const wallZ = (x, a, b, high, gaps = []) =>
    pieces(a, b, gaps).forEach(([from, to]) => wall(x, (from + to) / 2, 0.09, to - from, high));
  const around = (x, half) => [x - half, x + half];
  function door(x, z, width, color) {
    box(x, 0.62, z, width, 1.2, 0.07, PALE, 0.02);
    box(x, 0.85, z, width * 0.6, 0.42, 0.09, GLASS);
    box(x, 1.27, z, width + 0.1, 0.1, 0.13, color, 0.02);
  }
  const lock = 0.85; // x of the material lock into the filling room
  wallX(west, ROOMS[0], ROOM_BACK, HIGH, [around(-4.6, 0.55)]);
  wallX(ROOMS[0], ROOMS[1], ROOM_BACK, HIGH, [around(-1.55, 0.42)]);
  wallX(ROOMS[1], ROOMS[2], ROOM_BACK, HIGH, [around(lock, 0.4)]);
  wallX(6.4, east, ROOM_BACK, HIGH, [around(OUTFEED.x, 0.85)]);
  wallZ(west, ROOM_BACK, ROOM_FRONT, HIGH);
  wallZ(east, ROOM_BACK, ROOM_FRONT, LOW);
  wallZ(ROOMS[0], ROOM_BACK, ROOM_FRONT, HIGH);
  wallZ(ROOMS[1], ROOM_BACK, ROOM_FRONT, HIGH, [around(LINE - 0.05, 0.42)]);
  wallZ(ROOMS[2], ROOM_BACK, ROOM_FRONT, HIGH, [around(LINE, 0.24)]);
  wallZ(ROOMS[3], -0.6, ROOM_FRONT, LOW, [around(LINE, 0.4)]);
  wallX(west, ROOMS[1], ROOM_FRONT, LOW, [around(DOORS[0], 0.42), around(-2.1, 0.42)]);
  wallX(ROOMS[1], ROOMS[2], ROOM_FRONT, LOW, [around(DOORS[1], 0.4)]);
  wallX(ROOMS[2], east, ROOM_FRONT, LOW, [around(3.1, 0.42), around(DOORS[2], 0.42), around(DOORS[3], 0.42)]);
  // Goods come into the filling room through a lock whose two doors are never open together.
  for (const side of [-1, 1]) {
    wallZ(lock + side * 0.62, ROOM_BACK, -1.35, HIGH);
    wallX(...(side < 0 ? [lock - 0.62, lock - 0.4] : [lock + 0.4, lock + 0.62]), -1.35, HIGH);
  }
  door(lock, ROOM_BACK, 0.8, RED);
  door(lock, -1.35, 0.8, GREEN);
  box(lock, 0.26, -1.9, 0.62, 0.05, 0.5, DARK_INOX);
  box(lock, 0.44, -1.9, 0.52, 0.3, 0.4, VIAL_GLASS, 0.03);
  // People change their clothes in a lock too. The bench divides street shoes from clean ones.
  const change = DOORS[1];
  zone(change - 0.7, change + 0.7, 2.1, 2.5, 0xcfe6f5);
  zone(change - 0.7, change + 0.7, 2.5, ROOM_FRONT, 0xf6efd9);
  wallZ(change + 0.72, 2.1, ROOM_FRONT, LOW);
  wallZ(change - 0.72, 2.1, ROOM_FRONT, LOW);
  box(change - 0.33, 0.22, 2.5, 0.7, 0.07, 0.2, DARK_INOX, 0.02);
  box(change + 0.55, 0.45, 2.5, 0.24, 0.9, 0.5, PALE, 0.02);

  // The back wall, with a door where the trucks stand.
  const back = pieces(x0 + 0.1, x1 - 0.1, [...(site ? [] : [around(DOOR_IN, 0.85)]), around(DOOR_OUT, 0.95)]);
  for (const [from, to] of back) {
    box((from + to) / 2, 0.95, WALL, to - from, 1.9, 0.14, FROST);
    box((from + to) / 2, 1.93, WALL, to - from + 0.02, 0.08, 0.22, WHITE);
  }
  for (const x of site ? [DOOR_OUT] : [DOOR_IN, DOOR_OUT]) {
    const half = x === DOOR_IN ? 0.85 : 0.95;
    for (const side of [-1, 1]) {
      box(x + side * half, 1.25, WALL, 0.14, 2.5, 0.24, SLATE, 0.03);
      box(x + side * half, 0.4, WALL + 0.02, 0.18, 0.8, 0.28, YELLOW, 0.03);
    }
    box(x, 2.5, WALL, 2 * half + 0.24, 0.34, 0.3, PALE, 0.04); // the shutter, rolled up
    box(x, 2.27, WALL, 2 * half - 0.1, 0.16, 0.08, STEEL);
  }

  // ---- Bulk: closed steel vessels, columns and pipes ----
  tag(1);
  function vessel(spot) {
    const { x, z, radius, high } = spot;
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        cylinder(x + a * radius * 0.6, 0.2, z + b * radius * 0.6, 0.05, 0.4, SLATE);
      }
    }
    cylinder(x, 0.48, z, radius * 0.45, 0.24, DARK_INOX, 0, 0, radius, 32);
    cylinder(x, 0.6 + high / 2, z, radius, high, INOX, 0, 0, radius, 40);
    for (const share of [0.03, 0.97]) {
      cylinder(x, 0.6 + high * share, z, radius + 0.014, 0.05, DARK_INOX, 0, 0, radius + 0.014, 40);
    }
    ball(x, 0.6 + high, z, radius, PALE, 0.2);
    cylinder(x, high + 0.86, z, 0.13, 0.16, SLATE);
    cylinder(x, high + 1, z, 0.1, 0.16, DARK_INOX);
    ball(x - 0.45 * radius, high + 0.73, z + 0.25 * radius, 0.1, DARK_INOX, 0.06);
    const glass = windowOf(spot);
    box(x, glass.y + glass.high / 2, glass.z - 0.05, 0.55, glass.high + 0.12, 0.07, SLATE, 0.02);
    box(x, glass.y + glass.high / 2, glass.z - 0.012, 0.46, glass.high, 0.02, WHITE);
    for (let k = 1; k < 5; k++) {
      box(x + 0.2, glass.y + (glass.high * k) / 5, glass.z + 0.012, 0.09, 0.018, 0.02, INK);
    }
  }
  tag(12);
  TANKS.forEach(vessel);
  tag(1);
  vessel(SMALL_TANK);
  const [first, second] = TANKS;
  const top = first.high + 1.05;
  pipe(
    [
      [first.x, top, first.z],
      [first.x, top + 0.3, first.z],
      [second.x, top + 0.3, second.z],
      [second.x, top, second.z],
    ],
    0.05,
    DARK_INOX,
  );
  /** A purification column: resin between two steel plates, held by four rods. */
  for (const { x, z } of COLUMNS) {
    cylinder(x, 0.12, z, 0.26, 0.2, SLATE);
    cylinder(x, COLUMN_FOOT - 0.04, z, 0.25, 0.08, DARK_INOX);
    cylinder(x, (COLUMN_FOOT + COLUMN_TOP) / 2, z, 0.175, COLUMN_TOP - COLUMN_FOOT, 0xeef3ee);
    cylinder(x, COLUMN_TOP, z, 0.25, 0.08, DARK_INOX);
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        rod(x + side * 0.16, COLUMN_FOOT, z + end * 0.16, 0, COLUMN_TOP - COLUMN_FOOT, 0, 0.018, SLATE);
      }
    }
  }
  pipe(
    [
      [COLUMNS[0].x, COLUMN_TOP, LINE - 0.1],
      [COLUMNS[0].x, COLUMN_TOP + 0.22, LINE - 0.1],
      [COLUMNS[1].x, COLUMN_TOP + 0.22, LINE - 0.1],
      [COLUMNS[1].x, COLUMN_TOP, LINE - 0.1],
    ],
    0.035,
    DARK_INOX,
  );
  pipe(
    [
      [COLUMNS[1].x, 0.2, LINE - 0.1],
      [-7.4, 0.2, LINE - 0.1],
      [-7.4, 0.2, first.z],
    ],
    0.035,
    DARK_INOX,
  );
  box(-6.9, 0.5, 0.75, 0.75, 0.9, 0.5, PALE, 0.04);
  controlPanel(-6.9, 1.15, 0.8, 0.62);
  rod(-7.35, 0, 0.75, 0, 1.5, 0, 0.03, SLATE); // the lamp stands on it
  // The released bulk goes through two filters to the needles.
  tag(2);
  const high = 1.75;
  pipe(
    [
      [SMALL_TANK.x, 0.42, SMALL_TANK.z],
      [SMALL_TANK.x + 0.85, 0.42, SMALL_TANK.z],
      [SMALL_TANK.x + 0.85, high, SMALL_TANK.z],
      [MACHINES.filler - 0.28, high, SMALL_TANK.z],
      [MACHINES.filler - 0.28, high, LINE - 0.1],
      [MACHINES.filler - 0.28, 1.45, LINE - 0.1],
    ],
    0.04,
    DARK_INOX,
  );
  for (const x of [-0.55, -0.02]) {
    cylinder(x, high, SMALL_TANK.z, 0.12, 0.36, WHITE, 0, PI / 2);
  }

  // ---- The line ----
  function belt(a, b) {
    box((a + b) / 2, 0.775, LINE, b - a, 0.07, 0.34, SLATE);
    for (const side of [-1, 1]) {
      box((a + b) / 2, 0.86, LINE + side * 0.19, b - a, 0.035, 0.025, DARK_INOX);
    }
    for (let x = a + 0.15; x < b; x += 0.9) {
      box(x, 0.38, LINE, 0.07, 0.76, 0.2, DARK_INOX);
    }
  }
  // Empty vials turn on a table and go through the washer. Hot air in the tunnel makes them sterile.
  const { washer, tunnel, filler, capper, booth, packer } = MACHINES;
  cylinder(washer - 0.66, 0.4, LINE, 0.29, 0.78, PALE);
  cylinder(washer - 0.66, 0.82, LINE, 0.32, 0.05, DARK_INOX);
  for (let k = 0; k < 7; k++) {
    const angle = (k * PI) / 3.5;
    cylinder(
      washer - 0.66 + 0.2 * Math.cos(angle),
      0.99,
      LINE + 0.2 * Math.sin(angle),
      0.07,
      0.28,
      VIAL_GLASS,
    );
  }
  box(washer, 0.62, LINE - 0.1, 0.72, 1.2, 1, PALE, 0.05);
  box(washer, 0.92, LINE + 0.41, 0.52, 0.4, 0.03, GLASS);
  box(washer, 1.25, LINE - 0.1, 0.74, 0.08, 1.02, WASH_BLUE, 0.02);
  box(tunnel, 0.68, LINE - 0.05, 1.5, 1.05, 0.8, INOX, 0.05);
  box(tunnel, 1.24, LINE - 0.05, 1.25, 0.12, 0.66, DARK_INOX, 0.03);
  for (const x of [-0.42, 0, 0.42]) {
    cylinder(tunnel + x, 1.36, LINE - 0.05, 0.13, 0.16, SLATE);
  }
  box(tunnel, 0.9, LINE + 0.36, 0.9, 0.1, 0.02, RED);
  box(tunnel, 0.62, LINE + 0.36, 1.25, 0.22, 0.02, PALE);
  // Filling and stoppering behind glass, with gloves to reach in, under air that comes from above.
  belt(filler - 0.95, booth + 0.8);
  box(filler, 0.36, LINE, 1.9, 0.72, 1, PALE, 0.04);
  box(filler, 0.73, LINE, 1.96, 0.05, 1.06, DARK_INOX);
  for (const x of [-0.95, 0.95]) {
    for (const z of [-0.5, 0.5]) {
      box(filler + x, 1.35, LINE + z, 0.055, 1.2, 0.055, SLATE);
    }
    box(filler + x, 1.94, LINE, 0.05, 0.05, 1, SLATE);
  }
  for (const z of [-0.5, 0.5]) {
    for (const y of [0.8, 1.94]) {
      box(filler, y, LINE + z, 1.96, 0.05, 0.05, SLATE);
    }
  }
  box(filler, 1.4, LINE - 0.49, 1.86, 1.08, 0.02, 0xc4e0ec);
  box(filler, 2.04, LINE - 0.27, 1.96, 0.2, 0.52, WHITE, 0.03);
  for (let k = 0; k < 4; k++) {
    cylinder(filler - 0.58 + 0.2 * k, 1.32, LINE, 0.016, 0.22, SLATE);
    cylinder(filler - 0.58 + 0.2 * k, 1.45, LINE, 0.035, 0.08, DARK_INOX);
  }
  box(filler - 0.28, 1.5, LINE - 0.1, 0.8, 0.06, 0.3, DARK_INOX);
  cylinder(filler + 0.62, 1.5, LINE - 0.18, 0.1, 0.2, DARK_INOX, 0, 0, 0.22);
  cylinder(filler + 0.62, 1.61, LINE - 0.18, 0.2, 0.03, INK); // stoppers
  box(filler + 0.5, 1.36, LINE, 0.08, 0.05, 0.3, DARK_INOX);
  for (const x of [-0.7, -0.3, 0.3, 0.7]) {
    cylinder(filler + x, 1.02, LINE + 0.51, 0.1, 0.05, SLATE, PI / 2);
    cylinder(filler + x, 1.02, LINE + 0.45, 0.065, 0.24, GLOVE, PI / 2);
  }
  box(filler + 1.12, 0.6, LINE + 0.62, 0.12, 1.2, 0.12, SLATE);
  controlPanel(filler + 0.98, 1.3, LINE + 0.62, 0.4);
  // The capper presses a metal ring on each stopper.
  box(capper, 0.36, LINE - 0.05, 0.8, 0.72, 0.9, PALE, 0.04);
  box(capper, 1.4, LINE - 0.4, 0.8, 1.3, 0.14, INOX, 0.03);
  cylinder(capper, 1.56, LINE, 0.17, 0.3, DARK_INOX);
  cylinder(capper, 1.36, LINE, 0.07, 0.14, SLATE);
  cylinder(capper + 0.24, 1.9, LINE - 0.2, 0.13, 0.2, DARK_INOX, 0, 0, 0.24);
  cylinder(capper + 0.24, 2.01, LINE - 0.2, 0.22, 0.03, ORANGE);
  box(capper, 2.05, LINE - 0.4, 0.86, 0.07, 0.2, ORANGE, 0.02);
  // Each vial is looked at in a dark booth, in front of black and white. What fails goes into the red box.
  box(booth, 1.42, LINE - 0.35, 1.15, 0.98, 0.1, INK, 0.02);
  box(booth - 0.26, 1.38, LINE - 0.29, 0.5, 0.62, 0.02, 0x1e2f39);
  box(booth + 0.26, 1.38, LINE - 0.29, 0.5, 0.62, 0.02, 0xffffff);
  box(booth, 1.94, LINE - 0.12, 1.2, 0.09, 0.56, INK, 0.02);
  box(booth, 1.885, LINE - 0.1, 1, 0.03, 0.12, 0xffffff);
  box(booth + 0.85, 0.22, LINE + 0.62, 0.34, 0.4, 0.34, REJECTED, 0.03);
  box(booth + 0.85, 0.43, LINE + 0.62, 0.27, 0.02, 0.27, INK);

  // ---- Vials wait on shelves between inspection and packing ----
  zone(VIALS[0] - 0.85, VIALS[2] + 0.85, ROOM_BACK, -0.62, 0x9fd0ee);
  tag(11);
  wallX(ROOMS[2], VIALS[2] + 0.88, ROOM_BACK, LOW);
  wallX(ROOMS[2], VIALS[2] + 0.88, -0.6, LOW, [around(4.7, 0.4)]);
  wallZ(VIALS[2] + 0.88, ROOM_BACK, -0.6, HIGH);
  for (const x of VIALS) {
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        box(x + side * 0.68, 0.72, FRONT_Z + end * 0.63, 0.05, 1.44, 0.05, DARK_INOX);
      }
      box(x + side * 0.68, 1.44, FRONT_Z, 0.05, 0.05, 1.3, DARK_INOX);
    }
    box(x, 0.19, FRONT_Z, 1.36, 0.07, 1.26, INOX);
    box(x, 0.19, FRONT_Z + 0.65, 1.42, 0.12, 0.04, FREE);
    box(x, 0.19, FRONT_Z + 0.675, 0.3, 0.09, 0.02, WHITE);
  }

  // ---- Packing: label, carton with a leaflet, pallet ----
  tag(3);
  belt(booth + 0.8, packer + 0.3);
  box(packer - 0.38, 0.4, LINE - 0.45, 0.6, 0.8, 0.45, PALE, 0.04);
  box(packer - 0.38, 0.95, LINE - 0.5, 0.64, 0.5, 0.06, DARK_INOX);
  cylinder(packer - 0.5, 1.15, LINE - 0.42, 0.2, 0.09, WHITE, PI / 2); // labels
  cylinder(packer - 0.5, 1.15, LINE - 0.36, 0.07, 0.04, SLATE, PI / 2);
  cylinder(packer - 0.16, 1.05, LINE - 0.42, 0.12, 0.09, ORANGE, PI / 2);
  box(packer + 0.12, 0.36, LINE, 0.8, 0.72, 1, PALE, 0.04);
  for (const x of [-0.26, 0.5]) {
    for (const z of [-0.45, 0.45]) {
      box(packer + x, 1.05, LINE + z, 0.06, 0.9, 0.06, SLATE);
    }
  }
  box(packer + 0.12, 1.15, LINE - 0.46, 0.76, 0.7, 0.02, 0xc4e0ec);
  box(packer + 0.12, 1.55, LINE, 0.86, 0.14, 1.04, 0x3f8fd0, 0.03);
  box(packer + 0.02, 1.78, LINE - 0.2, 0.46, 0.32, 0.4, BOX);
  box(packer + 0.02, 1.7, LINE - 0.2, 0.47, 0.06, 0.41, ORANGE);
  controlPanel(packer + 0.34, 1.05, LINE + 0.55, 0.4);
  const [from, to] = [packer + 0.5, 9.1];
  box((from + to) / 2, 0.78, LINE, to - from, 0.1, 0.8, SLATE);
  for (let x = from + 0.1; x < to; x += 0.17) {
    cylinder(x, 0.817, LINE, 0.05, 0.72, STEEL, PI / 2, 0, 0.05, 10);
  }
  for (const side of [-1, 1]) {
    box((from + to) / 2, 0.84, LINE + side * 0.42, to - from, 0.1, 0.05, WHITE);
    for (const x of [from + 0.25, 7.4, to - 0.2]) {
      box(x, 0.37, LINE + side * 0.32, 0.08, 0.74, 0.08, DARK_INOX);
    }
  }
  cylinder(ROBOT.x, 0.33, ROBOT.z, 0.42, 0.62, PALE);
  cylinder(ROBOT.x, 0.7, ROBOT.z, 0.34, 0.14, SLATE);
  cylinder(ROBOT.x, 0.88, ROBOT.z, 0.27, 0.26, PALE);
  box(ROBOT.x - 0.8, 0.55, ROBOT.z, 0.04, 1.1, 1.3, YELLOW); // a screen, so that nobody walks into the arm
  box(ROBOT.x - 0.8, 0.55, ROBOT.z, 0.06, 0.9, 1.16, 0xe9f3f5);
  tag(10);
  outline(OUTFEED.x, OUTFEED.z, 1.62, 1.4);
  pallet(OUTFEED.x, 0.04, OUTFEED.z);

  // ---- The store: every bay has an address and a colour ----
  const front = RACK_Z + 0.68;
  /** Bays side by side with the same status, from x of the first. */
  function rack(x, color, bays = 1) {
    const [left, long] = [x - BAY / 2, bays * BAY];
    box(left + long / 2, 0.03, front + 0.5, long - 0.1, 0.012, 0.66, color);
    box(left + long / 2, 0.034, front + 0.5, long - 0.24, 0.012, 0.52, 0xeef2f0);
    for (let k = 0; k <= bays; k++) {
      for (const z of [-0.68, 0.68]) {
        box(left + k * BAY, 1.25, RACK_Z + z, 0.08, 2.5, 0.09, SLATE);
      }
    }
    for (const y of [RACK_FLOOR - 0.04, RACK_FLOOR - 0.04 + LEVEL]) {
      box(left + long / 2, y, RACK_Z, long, 0.07, 1.36, DARK_INOX);
      box(left + long / 2, y, front + 0.04, long, 0.13, 0.05, color);
      for (let k = 0; k < bays; k++) {
        address(left + (k + 0.5) * BAY, y, front + 0.075);
      }
    }
  }
  function address(x, y, z) {
    box(x, y, z, 0.34, 0.1, 0.02, WHITE);
    box(x, y, z + 0.015, 0.2, 0.03, 0.02, INK);
  }
  const both = [0, LEVEL].map((up) => RACK_FLOOR + up);
  tag(14);
  rack(RACK.arrived, TESTED);
  both.forEach((y) => pallet(RACK.bought[1], y, RACK_Z));
  [13, 14, 15].forEach((pick, k) => {
    tag(pick);
    rack(RACK.bought[k], FREE);
  });
  tag(10);
  rack(RACK.waiting, TESTED);
  rack(RACK.packs.at(-1), FREE, RACK.packs.length);
  for (const x of [RACK.waiting, ...RACK.packs]) {
    both.forEach((y) => pallet(x, y, RACK_Z));
  }
  // What was rejected is locked away. The cage is red.
  tag(11);
  const [cageX, cageW, cageD, cageH] = [RACK.rejected, 1.06, 1.36, 1.6];
  box(cageX, 0.03, front + 0.5, cageW, 0.012, 0.66, REJECTED);
  box(cageX, 0.034, front + 0.5, cageW - 0.14, 0.012, 0.52, 0xeef2f0);
  pallet(cageX, 0.04, RACK_Z);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      box(cageX + (side * cageW) / 2, cageH / 2, RACK_Z + (end * cageD) / 2, 0.06, cageH, 0.06, REJECTED);
    }
    for (const y of [0.12, cageH]) {
      box(cageX, y, RACK_Z + (side * cageD) / 2, cageW, 0.05, 0.05, REJECTED);
      box(cageX + (side * cageW) / 2, y, RACK_Z, 0.05, 0.05, cageD, REJECTED);
    }
  }
  for (let k = 1; k < 8; k++) {
    box(cageX - cageW / 2 + (k * cageW) / 8, cageH / 2, RACK_Z + cageD / 2, 0.016, cageH, 0.016, REJECTED);
    box(cageX + cageW / 2, cageH / 2, RACK_Z - cageD / 2 + (k * cageD) / 8, 0.016, cageH, 0.016, REJECTED);
  }
  box(cageX + 0.3, 0.8, RACK_Z + cageD / 2 + 0.04, 0.14, 0.16, 0.06, YELLOW, 0.02);
  // Samples of what has come are taken in a booth.
  tag(0);
  const samples = -7.45;
  box(samples, 0.95, RACK_Z - 0.55, 0.9, 1.9, 0.08, PALE);
  for (const side of [-1, 1]) {
    box(samples + side * 0.45, 0.95, RACK_Z - 0.05, 0.06, 1.9, 1, PALE);
  }
  box(samples, 1.86, RACK_Z - 0.05, 0.96, 0.12, 1.06, WHITE, 0.03);
  box(samples, 0.75, RACK_Z - 0.15, 0.8, 0.06, 0.6, DARK_INOX);
  cylinder(samples - 0.17, 0.92, RACK_Z - 0.1, 0.09, 0.26, 0xffac41);
  cylinder(samples + 0.16, 0.89, RACK_Z - 0.1, 0.05, 0.2, VIAL_GLASS);
  outline(DOOR_IN, RACK_Z + 0.2, 1.5, 1.5); // goods stand here until somebody has checked the papers

  // ---- Outside ----
  tag(20);
  if (site) {
    drawDock();
  } else {
    for (const x of [DOOR_IN, DOOR_OUT]) {
      // The road, level with the wheels. It is not part of what the camera fits to the screen.
      box(x, -0.15, z0 - 9.55, 2.6, 0.36, 19, STEEL, 0.05);
      box(x, 0.025, z0 - 9.55, 2.46, 0.03, 18.96, ROAD);
      for (const side of [-1, 1]) {
        box(x + side * 1.16, 0.043, z0 - 9.55, 0.06, 0.01, 18.9, WHITE);
      }
    }
  }
  tag(0);
  tree(west + 0.25, 4.5, 0.42);
  bollard(-7.8, 4.35);
  bollard(8, 4.35);

  /** What a plant with a dock has more: the dock behind the wall, the gate and the yard. */
  function drawDock() {
    const [left, right] = [LANE - 2.2, LANE + 2.2];
    slab(left, right + 0.45, DOOR_SILL, WALL - 0.1, ROAD);
    box(LANE, 0.024, WALL, 1.76, 0.032, 0.5, ROAD); // over the edge of the old floor
    for (const side of [-1, 1]) {
      for (let k = 0; k < 10; k++) {
        box(LANE + side * 0.66, 0.042, WALL - 0.4 - k * 0.68, 0.05, 0.01, 0.4, WHITE); // the lane to the gate
      }
    }
    // The gate, open to the yard.
    for (const side of [-1, 1]) {
      box(LANE + side * 1.16, 1.4, DOOR_SILL + 0.1, 0.17, 2.8, 0.2, SLATE, 0.03);
      box(LANE + side * 1.16, 0.42, DOOR_SILL + 0.12, 0.23, 0.84, 0.25, YELLOW, 0.03);
      box(LANE + side * 0.8, 0.3, DOOR_SILL - 0.02, 0.3, 0.32, 0.12, INK, 0.03);
    }
    box(LANE, 2.9, DOOR_SILL + 0.1, 2.62, 0.32, 0.26, GREEN, 0.05);
    // The yard: places for three trucks behind the wall, and the road.
    const [far, near] = [DOOR_SILL - 10.6, DOOR_SILL - 4.3];
    for (const [a, b, c, d] of [
      [left - 8.1, left, far, z0 - 0.02],
      [left, right + 1, far, DOOR_SILL - 0.05],
      [right + 1, 30.2, far, near],
    ]) {
      box((a + b) / 2, -0.17, (c + d) / 2, b - a, 0.36, d - c, FROST);
      box((a + b) / 2, 0.015, (c + d) / 2, b - a - 0.05, 0.02, d - c - 0.05, YARD);
    }
    for (let k = 0; k < 4; k++) {
      box(LANE - 1.57 - 2.5 * k - (k ? 0 : 0.75), 0.03, DOOR_SILL + 1.2, 0.06, 0.012, 5, WHITE);
    }
    for (let k = 0; k < 12; k++) {
      box(LANE - 9.1 + 2.6 * k, 0.03, DOOR_SILL - 7.45, 1.2, 0.012, 0.06, WHITE);
    }
    bollard(right + 0.2, WALL - 0.4);
    bollard(right + 0.2, DOOR_SILL + 0.4);
  }
}
