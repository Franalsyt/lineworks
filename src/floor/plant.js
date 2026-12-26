import { BoxGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  ANTIBIOTIC,
  BOARD_BLUE,
  BOX,
  BULK,
  BULK_WAITS,
  CARD,
  COAT,
  CRIMP,
  FROST,
  GLASS,
  GLOVE,
  GOWN,
  GREEN,
  INK,
  LEAF,
  MINT,
  ORANGE,
  PALE,
  PEACH,
  PI,
  RED,
  SKIN,
  SLATE,
  STEEL,
  STEEL_BLUE,
  TAPE,
  TYRE,
  VIAL_GLASS,
  VITAMIN,
  VITAMIN_WAITS,
  WASH_BLUE,
  WHITE,
  WOOD,
  YELLOW,
} from "./colors.js";
import { createMeshBuilder } from "./mesh.js";
import { buildClues } from "./clues.js";
import { DOOR_SILL, GOODS, LANE, PARKING } from "./dock.js";
import { storePick } from "./loads.js";
import { PER_DAY, ROAD_DAYS } from "./setup.js";
import { OUTFEED, ROBOT, slot } from "./motion.js";

const ROAD = 0xa6c2c8;
const YARD = 0xc7d8d9;
/** Where the two purification columns stand, and between which heights their resin is. */
export const COLUMNS = [
  { x: -5.32, z: 0.42 },
  { x: -4.72, z: 0.42 },
];
export const COLUMN_FOOT = 0.65;
export const COLUMN_TOP = 1.95;
/** The order boards lean back a little; their middle is at this height. */
export const BOARD = { y: 0.62, tilt: -0.45 };

export function buildPlant() {
  let mesh = createMeshBuilder();
  const shapes = new Map();
  function shape(key, make) {
    if (!shapes.has(key)) {
      shapes.set(key, make());
    }
    return shapes.get(key);
  }
  function box(x, y, z, w, h, d, color, radius = 0, turnX = 0, turnY = 0, turnZ = 0) {
    const key = [w, h, d, radius].join();
    mesh.add(
      shape(key, () => (radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new BoxGeometry(w, h, d))),
      color,
      x,
      y,
      z,
      turnX,
      turnY,
      turnZ,
    );
  }
  function cylinder(x, y, z, radius, height, color, turnX = 0, turnZ = 0, topRadius = radius, segments = 20) {
    mesh.add(
      shape(
        "c" + [radius, height, topRadius, segments].join(),
        () => new CylinderGeometry(topRadius, radius, height, segments),
      ),
      color,
      x,
      y,
      z,
      turnX,
      0,
      turnZ,
    );
  }
  function ball(x, y, z, radiusX, color, radiusY = radiusX, radiusZ = radiusX, faceted = false) {
    mesh.add(
      shape("s" + [radiusX, radiusY, radiusZ, faceted].join(), () =>
        (faceted ? new IcosahedronGeometry(1, 1) : new SphereGeometry(1, 14, 9)).scale(
          radiusX,
          radiusY,
          radiusZ,
        ),
      ),
      color,
      x,
      y,
      z,
    );
  }
  function rod(x, y, z, dx, dy, dz, radius, color) {
    const length = Math.hypot(dx, dy, dz);
    cylinder(
      x + dx / 2,
      y + dy / 2,
      z + dz / 2,
      radius,
      length,
      color,
      dz ? PI / 2 : 0,
      dx ? PI / 2 : 0,
      radius,
      12,
    );
  }
  function pipe(points, radius, color) {
    points.forEach(([x, y, z], k) => {
      if (k) {
        const [px, py, pz] = points[k - 1];
        rod(px, py, pz, x - px, y - py, z - pz, radius, color);
      }
      if (k > 0 && k < points.length - 1) {
        ball(x, y, z, radius, color);
      }
    });
  }
  function railing(x, y, z, length, height = 0.61, color = YELLOW) {
    for (let k = 0; k <= Math.ceil(length / 1.1); k++) {
      const postX = x + (k * length) / Math.ceil(length / 1.1);
      box(postX, y + 0.05, z, 0.118, 0.1, 0.118, SLATE);
      rod(postX, y, z, 0, height, 0, 0.033, color);
    }
    for (const level of [0.47, 1]) {
      pipe(
        [
          [x, y + level * height, z],
          [x + length, y + level * height, z],
        ],
        0.032,
        color,
      );
    }
  }
  /** A pack of vials, standing on y = 0: a white box with a band and a cross. */
  function carton(w, h, d, color) {
    box(0, h / 2, 0, w, h, d, BOX, 0.025);
    box(0, h * 0.24, 0, w + 0.008, h * 0.3, d + 0.008, color, 0.012);
    box(0, h + 0.002, 0, w * 0.9, 0.006, d * 0.2, color);
    // The cross on the front and on the side, and lines of text beside it.
    for (const [along, up] of [
      [0.15, 0.05],
      [0.05, 0.15],
    ]) {
      box(-w * 0.2, h * 0.67, d / 2 + 0.003, along, up, 0.008, GREEN);
      box(w / 2 + 0.003, h * 0.67, d * 0.2, 0.008, up, along, GREEN);
    }
    for (const line of [0.73, 0.62]) {
      box(w * 0.2, h * line, d / 2 + 0.002, w * 0.36, 0.028, 0.006, STEEL);
      box(w / 2 + 0.002, h * line, -d * 0.2, 0.006, 0.028, d * 0.36, STEEL);
    }
  }
  function pallet(x, y, z) {
    for (let k = -1; k <= 1; k++) {
      box(x + k * 0.58, y + 0.066, z, 0.135, 0.13, 1.26, WOOD);
    }
    for (let k = -2; k <= 2; k++) {
      box(x, y + 0.158, z + k * 0.263, 1.42, 0.066, 0.235, CARD);
    }
  }
  /** A steel container of broth with a band in the colour of its medicine. */
  function drum(x, y, z, color) {
    cylinder(x, y + 0.46, z, 0.34, 0.92, 0xd7e3e8);
    for (const band of [0.04, 0.89]) {
      cylinder(x, y + band, z, 0.357, 0.044, STEEL);
    }
    cylinder(x, y + 0.47, z, 0.352, 0.3, color);
    cylinder(x, y + 0.924, z, 0.31, 0.02, PALE);
    cylinder(x, y + 0.96, z, 0.1, 0.07, STEEL);
    cylinder(x, y + 1, z, 0.13, 0.03, SLATE);
    box(x, y + 0.47, z + 0.35, 0.2, 0.16, 0.02, WHITE);
  }
  function tree(x, z, size) {
    box(x, 0.15, z, size * 1.6, 0.3, size * 1.65, PALE, 0.065);
    box(x, 0.312, z, size * 1.44, 0.032, size * 1.5, LEAF, 0.016);
    cylinder(x, 0.79, z, 0.085, 1.04, WOOD);
    ball(x, 1.51, z, size, LEAF, size * 1.38, size, true);
    ball(x - 0.17, 1.91, z, size * 0.77, 0x88cc91, size * 1.09, size * 0.79, true);
    ball(x + 0.24, 1.64, z + 0.16, size * 0.55, 0x76c999, size * 0.68, size * 0.55, true);
  }
  function bollard(x, z) {
    box(x, 0.045, z, 0.23, 0.09, 0.23, INK, 0.02);
    cylinder(x, 0.35, z, 0.084, 0.68, YELLOW);
    cylinder(x, 0.49, z, 0.086, 0.14, INK);
    ball(x, 0.69, z, 0.084, YELLOW, 0.048);
  }
  function stackLight(x, y, z) {
    cylinder(x, y + 0.18, z, 0.035, 0.36, INK);
    for (let k = 0; k < 3; k++) {
      cylinder(x, y + 0.35 + k * 0.09, z, 0.066, 0.087, [GREEN, YELLOW, RED][k]);
    }
    cylinder(x, y + 0.59, z, 0.067, 0.044, INK);
  }
  function controlPanel(x, y, z, w = 0.52) {
    box(x, y, z, w, 0.53, 0.145, WHITE, 0.032);
    box(x, y + 0.068, z + 0.074, w * 0.8, 0.25, 0.033, INK, 0.015);
    for (let k = 0; k < 3; k++) {
      box(x - w * 0.27 + k * w * 0.2, y + 0.055, z + 0.094, w * 0.1, 0.065 + k * 0.045, 0.015, MINT);
    }
    for (let k = 0; k < 3; k++) {
      cylinder(x - 0.15 + 0.143 * k, y - 0.14, z + 0.084, 0.038, 0.036, [GREEN, YELLOW, RED][k], PI / 2);
    }
  }
  /** A worker without arms and legs, standing on y = 0. */
  function torso(color, hat = YELLOW) {
    box(0, 0.55, 0, 0.36, 0.42, 0.252, color, 0.069);
    box(0, 0.545, 0, 0.37, 0.06, 0.259, TAPE, 0.018);
    cylinder(0, 0.843, 0, 0.147, 0.219, SKIN);
    box(0, 0.86, 0.121, 0.254, 0.073, 0.06, INK, 0.018);
    ball(0, 0.958, 0, 0.182, hat, 0.139, 0.182);
    cylinder(0, 0.934, 0.025, 0.202, 0.048, hat);
  }
  /** The same in clean-room clothes: hood, goggles and mask. The stripe tells the lines apart. */
  function gowned(color, stripe) {
    box(0, 0.55, 0, 0.38, 0.44, 0.27, color, 0.08);
    box(0, 0.635, 0, 0.388, 0.055, 0.278, stripe, 0.018);
    ball(0, 0.9, 0, 0.182, color, 0.2, 0.18);
    box(0, 0.905, 0.125, 0.22, 0.15, 0.1, SKIN, 0.04);
    box(0, 0.94, 0.15, 0.25, 0.066, 0.08, INK, 0.02);
    box(0, 0.86, 0.15, 0.18, 0.082, 0.075, 0x9fd3ea, 0.02);
  }
  /** A floor from x0 to x1 and from z0 to z1, like that of the plant. */
  function slab(x0, x1, z0, z1, top = ROAD) {
    const [x, z, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0];
    box(x, -0.38, z, w - 0.1, 0.38, d - 0.1, 0xaac7c7, 0.1);
    box(x, -0.19, z, w, 0.39, d, WHITE, 0.1);
    box(x, 0.008, z, w - 0.16, 0.02, d - 0.16, top);
  }
  /** White lines around a place on the floor. */
  function outline(x, z, w, d) {
    for (const side of [-1, 1]) {
      box(x + (side * w) / 2, 0.042, z, 0.045, 0.01, d + 0.045, WHITE);
      box(x, 0.042, z + (side * d) / 2, w, 0.01, 0.045, WHITE);
    }
  }
  /** What a plant with a dock has more: the dock behind the bay, the gate, the yard, bought goods. */
  function dockSide() {
    const [west, east] = [LANE - 2.2, LANE + 2.2];
    slab(west, east + 0.45, DOOR_SILL, -4.9);
    slab(8.4, 11.6, -5.3, -0.7);
    box(5.95, 0.024, -3.45, 4.78, 0.032, 2.75, ROAD); // over the edge of the old floor
    box(8.6, 0.024, -3, 0.9, 0.032, 1.5, ROAD);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 9; k++) {
        box(LANE + side * 0.66, 0.042, -3.75 - k * 0.7, 0.05, 0.01, 0.4, WHITE); // the lane to the gate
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
    for (const [x0, x1, z0, z1] of [
      [-4.6, west, -20.5, -5.04],
      [west, 8.9, -20.5, DOOR_SILL - 0.05],
      [8.9, 27, -20.5, -14.2],
    ]) {
      box((x0 + x1) / 2, -0.17, (z0 + z1) / 2, x1 - x0, 0.36, z1 - z0, FROST);
      box((x0 + x1) / 2, 0.015, (z0 + z1) / 2, x1 - x0 - 0.05, 0.02, z1 - z0 - 0.05, YARD);
    }
    for (let k = 0; k < 4; k++) {
      box(4.15 - 2.5 * k - (k ? 0 : 0.75), 0.03, -8.7, 0.06, 0.012, 5, WHITE);
    }
    for (let k = 0; k < 12; k++) {
      box(-3.4 + 2.6 * k, 0.03, -17.35, 1.2, 0.012, 0.06, WHITE);
    }
    for (const [m, x, z] of [3, 5, 9, 10].map((m) => [m, GOODS[m].x, GOODS[m].z])) {
      mesh.tag(storePick(m));
      box(x, 0.026, z, 1.24, 0.03, 1.4, { 3: PEACH, 5: BOARD_BLUE, 9: 0xfbec7a, 10: BOARD_BLUE }[m]);
      outline(x, z, 1.28, 1.44);
    }
    mesh.tag(20);
    bollard(11.36, -5.05);
    bollard(11.36, -0.95);
    bollard(8.35, -5.5);
  }
  /** Everything that never moves. With `site`, the dock, the yard and the place for goods that came. */
  function scenery(site) {
    mesh = createMeshBuilder();
    box(0, -0.38, 0, 16.9, 0.38, 9.86, 0xaac7c7, 0.16);
    box(0, -0.19, 0, 17, 0.39, 10, WHITE, 0.15);
    box(0, -0.03, 0, 16.87, 0.072, 9.87, 0xe2ece9, 0.036);
    for (let gridX = -8; gridX <= 8; gridX++) {
      box(gridX, 0.008, 0, 0.014, 0.006, 9.74, 0xc3d6d4);
    }
    for (let gridZ = -4; gridZ <= 4; gridZ++) {
      box(0, 0.008, gridZ, 16.76, 0.006, 0.014, 0xc3d6d4);
    }
    for (const [x, z, w, d, color] of [
      [-5.01, 0.17, 5.67, 5.81, 0xc1e0d8],
      [0.08, 0.54, 3.98, 4.7, 0xc9dfe4],
      [5.16, 0.6, 5.6, 4.55, 0xe3e6e2],
    ]) {
      box(x, 0.017, z, w, 0.013, d, color);
      for (const side of [-1, 1]) {
        box(x, 0.028, z + (d * 0.5 - 0.07) * side, w - 0.1, 0.012, 0.05, WHITE);
        box(x + (w * 0.5 - 0.07) * side, 0.028, z, 0.052, 0.012, d - 0.1, WHITE);
      }
    }
    for (const z of [3.23, 4.47, -2.16]) {
      for (let k = 0; k < 21; k++) {
        box(-7.65 + 0.76 * k, 0.029, z, 0.44, 0.01, 0.055, WHITE);
      }
    }
    for (const side of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        box(side * 5.7 + k * 0.22 - 0.65, 0.035, 3.84, 0.12, 0.02, 0.84, WHITE);
      }
    }
    box(-2.37, 1.02, -4.76, 11.8, 2.1, 0.24, FROST, 0.055);
    for (let k = 0; k < 6; k++) {
      const x = -7.19 + k * 1.917;
      box(x, 1.55, -4.619, 1.78, 0.78, 0.062, WHITE);
      box(x, 1.55, -4.578, 1.64, 0.639, 0.044, GLASS);
      for (const offset of [-0.42, 0.42]) {
        box(x + offset, 1.55, -4.539, 0.038, 0.64, 0.04, PALE);
      }
      box(x - 0.614, 1.57, -4.549, 0.095, 0.57, 0.014, 0xb1d6e0, 0, 0, 0, -0.4);
    }
    box(-2.37, 2.12, -4.76, 11.89, 0.135, 0.35, WHITE, 0.042);
    for (let k = 0; k < 7; k++) {
      box(-8.16 + k * 1.92, 1.07, -4.56, 0.135, 2.13, 0.185, WHITE);
    }
    mesh.tag(10);
    for (let k = 0; k <= 3; k++) {
      box(-2.55 + k * 1.74, 1.37, -4.26, 0.105, 2.73, 0.11, SLATE);
      box(-2.55 + k * 1.74, 1.37, -2.91, 0.105, 2.73, 0.11, SLATE);
    }
    for (const level of [0.09, 1.31]) {
      box(0.06, level, -3.59, 5.33, 0.102, 1.52, STEEL);
      box(0.06, level, -2.836, 5.33, 0.128, 0.09, ORANGE);
      for (let k = 0; k < 3; k++) {
        pallet(-1.68 + 1.74 * k, level + 0.062, -3.61);
      }
    }
    mesh.tag(1);
    box(-5.23, 0.23, -0.52, 4.72, 0.4, 3.76, SLATE, 0.1);
    box(-5.23, 0.446, -0.52, 4.89, 0.11, 3.89, PALE, 0.044);
    for (let k = 0; k < 4; k++) {
      box(-4.05, 0.059 + k * 0.11, 1.988 - k * 0.166, 1.49, 0.114, 0.27, STEEL, 0.018);
    }
    for (const x of [-4.82, -3.28]) {
      pipe(
        [
          [x, 0, 2.12],
          [x, 0.58, 2.12],
          [x, 0.999, 2.12],
        ],
        0.034,
        YELLOW,
      );
      rod(x, 0.963, 2.12, 0, 0, -0.83, 0.031, YELLOW);
    }
    function tank(x, z, radius, height, color) {
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          cylinder(x + side * radius * 0.57, 0.71, z + end * radius * 0.57, 0.08, 0.42, SLATE);
        }
      }
      cylinder(x, 0.5 + 0.42, z, radius * 0.64, 0.32, STEEL, 0, 0, radius, 32);
      cylinder(
        x,
        0.5 + 0.58 + height * 0.5,
        z,
        radius,
        height,
        height > 1 ? 0xc1ddd9 : WHITE,
        0,
        0,
        radius,
        40,
      );
      if (height < 1) {
        cylinder(
          x,
          0.5 + 0.59 + height * 0.47,
          z,
          radius + 0.012,
          height * 0.48,
          color,
          0,
          0,
          radius + 0.012,
          40,
        );
      } else {
        for (const at of [0.07, 0.94]) {
          cylinder(x, 0.5 + 0.59 + height * at, z, radius + 0.025, 0.115, WHITE, 0, 0, radius + 0.025, 40);
        }
      }
      for (const at of [0, 0.975]) {
        cylinder(x, 0.5 + 0.612 + height * at, z, radius + 0.024, 0.081, STEEL, 0, 0, radius + 0.024, 40);
      }
      ball(x, 0.5 + height + 0.626, z, radius, PALE, 0.29, radius);
      cylinder(x, 0.5 + height + 0.93, z, 0.31, 0.069, STEEL);
      cylinder(x, 0.5 + height + 1.025, z, 0.194, 0.14, SLATE);
      cylinder(x, 0.5 + height + 1.15, z, 0.169, 0.17, color);
      box(x, 0.5 + height * 0.55 + 0.57, z + radius, 0.24, height * 0.69, 0.086, SLATE, 0.026);
      box(x, 0.5 + height * 0.55 + 0.57, z + radius + 0.05, 0.14, height * 0.61, 0.026, WHITE);
      if (height < 1) {
        box(x, 0.5 + height * 0.48 + 0.57, z + radius + 0.07, 0.11, height * 0.42, 0.015, ORANGE);
      }
      for (let k = -2; k <= 2; k++) {
        box(x + 0.054, 0.5 + height * 0.55 + 0.57 + k * 0.158, z + radius + 0.088, 0.045, 0.02, 0.013, INK);
      }
      cylinder(x + 0.42, 0.5 + height * 0.78 + 0.6, z + radius * 0.93, 0.129, 0.125, INK, PI / 2);
      cylinder(x + 0.42, 0.5 + height * 0.78 + 0.6, z + radius * 0.93 + 0.074, 0.107, 0.041, WHITE, PI / 2);
      box(
        x + 0.43,
        0.5 + height * 0.78 + 0.621,
        z + radius * 0.93 + 0.1,
        0.013,
        0.104,
        0.018,
        INK,
        0,
        0,
        0,
        -0.7,
      );
    }
    /** A purification column: resin between two steel plates, held by four rods. */
    function column({ x, z }) {
      cylinder(x, 0.54, z, 0.27, 0.08, SLATE);
      cylinder(x, 0.62, z, 0.24, 0.07, STEEL);
      cylinder(x, (COLUMN_FOOT + COLUMN_TOP) / 2, z, 0.175, COLUMN_TOP - COLUMN_FOOT, 0xeef3ee);
      cylinder(x, COLUMN_TOP, z, 0.24, 0.07, STEEL);
      cylinder(x, COLUMN_TOP + 0.06, z, 0.09, 0.07, SLATE);
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          rod(x + side * 0.15, COLUMN_FOOT, z + end * 0.15, 0, COLUMN_TOP - COLUMN_FOOT, 0, 0.018, SLATE);
        }
      }
    }
    for (const [x, height, color] of [
      [-6.38, 1.84, MINT],
      [-4.12, 1.84, MINT],
    ]) {
      tank(x, -0.95, 0.927, height, color);
    }
    tank(-6.34, 0.88, 0.697, 0.991, STEEL);
    column(COLUMNS[0]);
    column(COLUMNS[1]);
    pipe(
      [COLUMNS[0], COLUMNS[1]].flatMap(({ x, z }, k) => {
        const top = [x, COLUMN_TOP + 0.22, z];
        return k ? [top, [x, COLUMN_TOP, z]] : [[x, COLUMN_TOP, z], top];
      }),
      0.045,
      SLATE,
    );
    railing(-7.6, 0.53, 1.52, 2.56, 0.59);
    railing(-7.46, 0.51, -2.22, 4.51, 0.61);
    pipe(
      [
        [-6.38, 3.16, -1.34],
        [-6.38, 3.76, -1.34],
        [-4.12, 3.76, -1.34],
        [-4.12, 3.19, -1.34],
      ],
      0.079,
      SLATE,
    );
    pipe(
      [
        [-6.98, 2.31, 0.87],
        [-6.98, 2.66, 0.87],
        [-6.98, 2.66, -0.42],
      ],
      0.09,
      GREEN,
    );
    pipe(
      [
        [-3.38, 1.51, -0.89],
        [-2.52, 1.51, -0.89],
        [-2.52, 2.94, -0.89],
        [-0.65, 2.94, -0.89],
        [-0.65, 2.94, 0.27],
        [-0.65, 2.5, 0.27],
      ],
      0.105,
      GREEN,
    );
    pipe(
      [
        [-4.12, 1.21, -0.16],
        [-4.12, 1.21, 0.69],
        [-2.23, 1.21, 0.69],
        [-2.23, 0.34, 0.69],
        [-1.42, 0.34, 0.69],
      ],
      0.098,
      ORANGE,
    );
    for (let k = 0; k < 5; k++) {
      box(-2.65, 0.43 + k * 0.375, -0.863, 0.33, 0.045, 0.31, SLATE);
    }
    controlPanel(-5.02, 1.15, 1.54);
    function conveyor(x, z, length) {
      box(x, 0.648, z, length, 0.21, 0.92, SLATE, 0.056);
      box(x, 0.769, z, length - 0.04, 0.065, 0.855, INK, 0.021);
      for (let at = 0.1; at < length; at += 0.17) {
        cylinder(x - length * 0.5 + at, 0.817, z, 0.063, 0.804, STEEL, PI / 2, 0, 0.063, 10);
      }
      for (const side of [-1, 1]) {
        for (let at = 0.18; at < length; at += 1.05) {
          box(x - length * 0.5 + at, 0.362, z + side * 0.343, 0.104, 0.72, 0.125, SLATE);
          box(x - length * 0.5 + at, 0.079, z + side * 0.343, 0.193, 0.094, 0.216, INK);
          box(x - length * 0.5 + at, 0.904, z + side * 0.461, 0.051, 0.365, 0.061, STEEL);
        }
        box(x, 0.752, z + side * 0.452, length, 0.132, 0.071, WHITE);
        box(x, 1.049, z + side * 0.45, length, 0.061, 0.045, PALE);
      }
    }
    mesh.tag(2);
    conveyor(1.035, 1.31, 6.7);
    mesh.tag(3);
    conveyor(5.89, 1.31, 3.71);
    mesh.tag(2);
    box(-0.49, 0.487, 0.311, 2.325, 0.92, 1.682, WHITE, 0.09);
    box(-0.49, 0.984, 0.287, 2.325, 0.149, 1.74, SLATE, 0.053);
    box(-0.49, 1.639, 0.121, 2.13, 1.4, 0.639, STEEL_BLUE, 0.09);
    for (const x of [-1.559, 0.577]) {
      for (const z of [-0.386, 1.937]) {
        box(x, 1.194, z, 0.154, 2.272, 0.174, PALE, 0.042);
        box(x, 0.523, z, 0.223, 0.907, 0.231, MINT, 0.038);
      }
    }
    for (let k = 0; k < 5; k++) {
      const x = -1.24 + 0.38 * k;
      box(x, 1.95, 0.858, 0.198, 0.145, 1.019, FROST, 0.021);
      cylinder(x, 1.848, 1.31, 0.106, 0.363, GREEN);
      cylinder(x, 1.57, 1.31, 0.03, 0.26, STEEL);
    }
    box(-0.491, 2.3, 0.784, 2.49, 0.412, 2.57, 0xe4eff3, 0.109);
    box(-0.491, 2.2, 0.784, 2.51, 0.11, 2.59, GREEN, 0.05);
    box(-0.491, 2.536, 0.784, 2.43, 0.101, 2.501, WHITE, 0.041);
    box(-0.491, 2.277, 2.064, 1.27, 0.063, 0.026, WHITE);
    cylinder(-0.07, 2.657, 0.477, 0.523, 0.184, SLATE);
    cylinder(-0.07, 2.791, 0.477, 0.445, 0.13, PALE);
    for (let k = 0; k < 6; k++) {
      box(-0.995, 2.596, 0.327 + 0.156 * k, 0.409, 0.022, 0.061, SLATE);
    }
    box(-0.491, 0.391, 1.952, 2.15, 0.709, 0.178, WHITE, 0.044);
    for (const x of [-0.985, -0.012]) {
      box(x, 0.409, 2.042, 0.912, 0.531, 0.04, FROST, 0.019);
    }
    controlPanel(0.639, 1.433, 2.073, 0.571);
    mesh.tag(11);
    for (const x of [1.32, 2.77, 4.22]) {
      pallet(x, 0.04, -0.73);
    }
    mesh.tag(3);
    box(4.128, 0.391, 1.29, 1.84, 0.76, 1.408, PALE, 0.058);
    box(4.127, 1.268, 0.712, 1.81, 1.115, 0.273, STEEL_BLUE, 0.05);
    for (const x of [3.382, 4.874]) {
      box(x, 1.108, 1.872, 0.163, 1.721, 0.162, WHITE, 0.04);
      box(x, 0.602, 1.872, 0.17, 0.821, 0.173, GLASS, 0.04);
    }
    box(4.125, 1.983, 1.299, 1.951, 0.415, 1.684, 0xd3e6f0, 0.118);
    box(4.125, 1.89, 1.299, 1.965, 0.11, 1.698, WASH_BLUE, 0.05);
    box(4.125, 2.21, 1.299, 1.78, 0.108, 1.409, WHITE, 0.044);
    for (let k = 0; k < 5; k++) {
      box(4.371 + k * 0.091, 2.266, 1.28, 0.046, 0.023, 0.765, SLATE);
    }
    box(4.12, 0.411, 2.005, 1.334, 0.524, 0.071, FROST, 0.03);
    controlPanel(3.76, 1.28, 1.981);
    cylinder(5.65, 0.33, -0.148, 0.571, 0.639, WHITE);
    cylinder(5.65, 0.721, -0.148, 0.49, 0.156, INK);
    cylinder(5.65, 0.91, -0.148, 0.382, 0.314, YELLOW);
    railing(5.15, 0.04, 2.371, 2.638, 0.618);
    mesh.tag(10);
    pallet(OUTFEED.x, 0.04, OUTFEED.z);
    mesh.tag(20);
    if (site) {
      dockSide();
    } else {
      box(5.71, 0.022, -3.339, 5.244, 0.031, 2.569, ROAD);
      for (const z of [-4.559, -2.146]) {
        box(5.75, 0.057, z, 5.04, 0.02, 0.063, WHITE);
      }
      // The road outside, level with the wheels. It is not part of what the camera fits to the screen.
      box(15.02, -0.15, -3.339, 13, 0.36, 2.72, STEEL, 0.05);
      box(15.02, 0.025, -3.339, 12.96, 0.03, 2.569, ROAD);
      for (const z of [-4.559, -2.146]) {
        box(15.02, 0.043, z, 12.9, 0.01, 0.063, WHITE);
      }
    }
    mesh.tag(0);
    railing(-2.841, 0.018, 3.12, 1.58);
    railing(-4.79, 0.018, 4.671, 4.023);
    for (const x of [-7.87, -5.551, 5.31, 7.877]) {
      bollard(x, 3.2);
    }
    if (!site) {
      bollard(2.95, -2.62); // clear of the forklift's aisle
      bollard(7.842, -2.62);
    }
    tree(-7.614, 3.939, 0.553);
    tree(-6.41, 4.004, 0.429);
    tree(7.716, 3.981, 0.523);
    if (!site) {
      mesh.tag(15);
      pallet(-7.089, 0.046, 2.392);
    }
    mesh.tag(14);
    pallet(-1.6, 0.04, -1.304);
    return mesh.finish();
  }
  const main = scenery(false);
  function part(draw) {
    mesh = createMeshBuilder();
    draw();
    return mesh.finish();
  }
  /** Glass, standing on y = 0, up to where the stopper sits. */
  const glassware = () => {
    cylinder(0, 0.15, 0, 0.12, 0.3, VIAL_GLASS, 0, 0, 0.12, 14);
    cylinder(0, 0.33, 0, 0.12, 0.06, VIAL_GLASS, 0, 0, 0.066, 14);
    cylinder(0, 0.385, 0, 0.062, 0.06, VIAL_GLASS, 0, 0, 0.062, 12);
  };
  /** The neck with the stopper, its metal ring and the cap in the colour of the medicine. */
  const seal = (x, y, z, radius, color) => {
    cylinder(x, y, z, radius, 0.06, CRIMP, 0, 0, radius, 12);
    cylinder(x, y + 0.05, z, radius * 0.96, 0.045, color, 0, 0, radius * 0.9, 12);
  };
  const vialOf = (color, liquid) =>
    part(() => {
      glassware();
      cylinder(0, 0.105, 0, 0.123, 0.2, liquid, 0, 0, 0.123, 14);
      cylinder(0, 0.15, 0, 0.126, 0.13, WHITE, 0, 0, 0.126, 14);
      cylinder(0, 0.105, 0, 0.128, 0.04, color, 0, 0, 0.128, 14);
      seal(0, 0.43, 0, 0.085, color);
    });
  const vial = vialOf(ANTIBIOTIC, BULK);
  const vitaminVial = vialOf(VITAMIN, 0xfbec7a);
  const pack = part(() => carton(0.677, 0.538, 0.649, ANTIBIOTIC));
  const vitaminPack = part(() => carton(0.47, 0.538, 0.649, VITAMIN)); // four vials instead of six
  const drawTruck = (cab, sign) => {
    box(0, 0.481, 0, 4.588, 0.362, 1.464, INK, 0.055);
    for (const x of [-1.611, -0.786, 1.533]) {
      for (const side of [-1, 1]) {
        cylinder(x, 0.392, side * 0.762, 0.391, 0.245, TYRE, PI / 2);
        cylinder(x, 0.392, side * 0.902, 0.206, 0.061, PALE, PI / 2);
        cylinder(x, 0.392, side * 0.948, 0.112, 0.058, SLATE, PI / 2);
      }
    }
    box(-0.784, 1.553, 0, 3.158, 1.786, 1.816, WHITE, 0.104);
    box(-0.784, 1.082, 0, 3.185, 0.186, 1.836, MINT, 0.033);
    for (const side of [-1, 1]) {
      cylinder(-0.744, 1.788, 0.922 * side, 0.4, 0.021, sign, PI / 2);
      box(-0.744, 1.788, 0.934 * side, 0.5, 0.16, 0.02, WHITE);
      box(-0.744, 1.788, 0.934 * side, 0.16, 0.5, 0.02, WHITE);
    }
    box(1.615, 0.994, 0, 1.494, 0.807, 1.744, cab, 0.117);
    box(1.586, 1.602, 0, 1.323, 0.64, 1.652, STEEL_BLUE, 0.134);
    box(1.553, 1.982, 0, 1.469, 0.18, 1.758, MINT, 0.074);
    for (const z of [-0.77, 0.77]) {
      box(1.092, 1.607, z, 0.28, 0.654, 0.119, cab);
      box(2.069, 1.637, z, 0.076, 0.658, 0.109, cab, 0, 0, 0, 0.152);
      box(2.123, 1.531, 1.24 * z, 0.129, 0.264, 0.141, INK, 0.024);
      box(2.365, 0.891, 0.77 * z, 0.041, 0.18, 0.324, TAPE);
    }
    box(2.365, 1.095, 0, 0.11, 0.232, 0.73, INK, 0.024);
    box(2.357, 0.656, 0, 0.181, 0.18, 1.809, PALE, 0.028);
  };
  const truck = part(() => mesh.group(5.607, 0.04, -3.375, 0, () => drawTruck(GREEN, GREEN)));
  // ---- Only with a dock ----
  const made = new Map();
  /** A model that is built when it is needed first. */
  const once = (key, draw) => made.get(key) ?? made.set(key, part(draw)).get(key);
  const CAB = { Outbound: GREEN, Inbound: 0x3f8fd0, Returns: YELLOW };
  const SIGN = { ...CAB, Returns: RED };
  const site = {
    scenery: () => made.get("site") ?? made.set("site", scenery(true)).get("site"),
    truck: (kind) =>
      once("truck" + kind, () => mesh.group(0, 0.04, 0, 0, () => drawTruck(CAB[kind], SIGN[kind]))),
    /** The open end of a truck that stands at the gate: dark inside, both doors folded back. */
    opening: once("opening", () => {
      box(-2.372, 1.55, 0, 0.03, 1.6, 1.62, INK);
      for (const side of [-1, 1]) {
        box(-2.03, 1.55, side * 0.95, 0.68, 1.62, 0.05, PALE);
      }
    }),
    /** A pallet with so many cartons of a medicine. */
    stack: (m, cartons) =>
      once("stack" + m + "." + cartons, () => {
        pallet(0, 0, 0);
        for (let k = 0; k < cartons; k++) {
          const { x, y, z } = slot(k);
          mesh.group(x, 0.19 + y, z, 0, () =>
            m === 0 ? carton(0.677, 0.538, 0.649, ANTIBIOTIC) : carton(0.47, 0.538, 0.649, VITAMIN),
          );
        }
      }),
    /** One load of a bought material, as it comes and as it stands. */
    load: (m) =>
      once("load" + m, () => {
        if (m === 4) {
          trays(0.24);
        } else if (m === 5 || m === 10) {
          pallet(0, 0, 0);
          mesh.group(0, 0.19, 0, 0, () => flatCartons(0.29, m === 5 ? ANTIBIOTIC : VITAMIN));
        } else if (m === 1 || m === 7) {
          pallet(0, 0, 0);
          for (const x of [-0.337, 0.337]) {
            for (const z of [-0.3, 0.3]) {
              mesh.group(x, 0.19, z, 0, () => tray(m === 1 ? ANTIBIOTIC : VITAMIN));
            }
          }
        } else {
          for (const x of [-0.36, 0.36]) {
            drum(x, 0, 0, m > 6 ? VITAMIN : PEACH);
          }
        }
      }),
    place: once("place", () => outline(0, 0, 1.36, 1.2)),
    /** Shelves for a dock with more than eight places: a frame around one place. */
    shelf: once("shelf", () => {
      for (const x of [-0.72, 0.72]) {
        for (const z of [-0.63, 0.63]) {
          box(x, 0.7, z, 0.07, 1.4, 0.07, SLATE);
        }
      }
      box(0, 1.37, 0, 1.44, 0.05, 1.26, STEEL);
      box(0, 1.37, 0.63, 1.44, 0.08, 0.05, ORANGE);
    }),
    /** Hangs at the gate on a day whose truck did not come: a crossed-out truck on red. */
    noTruck: once("noTruck", () => {
      box(0, 0, 0, 1.62, 0.92, 0.08, WHITE, 0.03);
      box(0, 0, 0.02, 1.5, 0.8, 0.07, RED, 0.03);
      box(-0.16, 0.06, 0.06, 0.6, 0.36, 0.02, WHITE);
      box(0.32, 0, 0.06, 0.24, 0.24, 0.02, WHITE);
      for (const x of [-0.32, 0.3]) {
        cylinder(x, -0.17, 0.06, 0.085, 0.03, WHITE, PI / 2);
      }
      for (const turn of [0.52, -0.52]) {
        box(0, 0, 0.085, 1.2, 0.075, 0.02, INK, 0, 0, 0, turn);
      }
    }),
    /** Hangs at a line that gets no power: a flash on yellow. */
    noPower: once("noPower", () => {
      box(0, 0, 0, 0.4, 0.46, 0.03, YELLOW, 0.014);
      box(0.035, 0.085, 0.02, 0.07, 0.2, 0.012, INK, 0, 0, 0, -0.45);
      box(0, 0, 0.02, 0.17, 0.055, 0.012, INK);
      box(-0.035, -0.085, 0.02, 0.07, 0.2, 0.012, INK, 0, 0, 0, -0.45);
    }),
    parking: once("parking", () => {
      slab(11.4, 13, -4, 3);
      for (const z of [-1.2, 0.5, 2.2]) {
        outline(PARKING, z, 1.2, 1.5);
      }
    }),
    technician: once("technician", () => torso(RED, WHITE)),
    sleeve: once("sleeve", () => {
      cylinder(0, -0.15, 0, 0.061, 0.32, RED);
      ball(0, -0.32, 0, 0.064, 0xc9855c);
    }),
    toolbox: once("toolbox", () => {
      box(0, 0.14, 0, 0.46, 0.24, 0.24, RED, 0.03);
      box(0, 0.27, 0, 0.48, 0.05, 0.26, INK, 0.02);
      box(0, 0.34, 0, 0.2, 0.05, 0.05, INK);
      box(0.4, 0.05, 0.08, 0.3, 0.05, 0.06, STEEL, 0, 0, 0.5);
    }),
  };
  // ---- Only while the plant is being set up, see setup.js ----
  const PRODUCT = [GREEN, ANTIBIOTIC, WASH_BLUE];
  const setup = {
    /** The weekend is free. */
    parasol: part(() => {
      cylinder(0, 0.62, 0, 0.028, 1.24, WHITE);
      cylinder(0, 0.03, 0, 0.17, 0.06, SLATE);
      cylinder(0, 1.24, 0, 0.62, 0.3, ORANGE, 0, 0, 0.03, 10);
      cylinder(0, 1.1, 0, 0.625, 0.04, WHITE, 0, 0, 0.625, 10);
      box(0.12, 0.2, 0.36, 0.95, 0.05, 0.36, WASH_BLUE, 0.02);
      box(-0.42, 0.34, 0.36, 0.38, 0.05, 0.36, WASH_BLUE, 0.02, 0, 0, -0.8);
      for (const x of [-0.24, 0.5]) {
        box(x, 0.1, 0.36, 0.05, 0.18, 0.32, WHITE);
      }
    }),
    /** The weekend is worked. */
    floodlight: part(() => {
      for (const turn of [0.3, -0.3]) {
        box(turn * 0.6, 0.3, 0, 0.05, 0.62, 0.05, SLATE, 0, 0, 0, turn);
      }
      cylinder(0, 0.85, 0, 0.032, 0.9, SLATE);
      box(0, 1.34, 0.02, 0.66, 0.3, 0.12, INK, 0.03);
      for (const x of [-0.16, 0.16]) {
        box(x, 1.34, 0.09, 0.26, 0.21, 0.02, YELLOW, 0.01);
      }
    }),
    cart: part(() => {
      box(0, 0.13, 0, 0.78, 0.07, 0.66, SLATE, 0.02);
      for (const x of [-0.27, 0.27]) {
        for (const z of [-0.25, 0.25]) {
          cylinder(x, 0.06, z, 0.06, 0.06, TYRE, PI / 2);
        }
      }
      pipe(
        [
          [-0.37, 0.15, -0.24],
          [-0.37, 0.78, -0.24],
          [-0.37, 0.78, 0.24],
          [-0.37, 0.15, 0.24],
        ],
        0.022,
        STEEL,
      );
    }),
    /** One layer of a lot, in the colour of what the line makes. */
    slab: PRODUCT.map((color) =>
      part(() => {
        box(0.02, 0.09, 0, 0.66, 0.175, 0.58, BOX, 0.02);
        box(0.02, 0.09, 0, 0.67, 0.06, 0.59, color, 0.01);
      }),
    ),
    fan: part(() => {
      cylinder(0, 0.07, 0, 0.23, 0.14, SLATE);
      cylinder(0, 0.16, 0, 0.18, 0.05, PALE);
    }),
    /** The booster of the high-speed version. */
    turbo: part(() => {
      box(0, 0.1, 0, 0.74, 0.2, 0.62, INK, 0.04);
      for (const x of [-0.19, 0.19]) {
        cylinder(x, 0.42, 0, 0.17, 0.5, ORANGE, 0, 0, 0.13);
        cylinder(x, 0.7, 0, 0.17, 0.09, YELLOW);
        cylinder(x, 0.752, 0, 0.12, 0.02, INK);
      }
      box(0, 0.33, 0.21, 0.6, 0.09, 0.08, RED, 0.02);
    }),
    pole: part(() => cylinder(0, 0.5, 0, 0.055, 1, GREEN)),
    poleRed: part(() => cylinder(0, 0.5, 0, 0.075, 1, RED)),
    tank: part(() => {
      cylinder(0, 0.5, 0, 0.32, 1, 0xc1ddd9, 0, 0, 0.32, 28);
      cylinder(0, 1.01, 0, 0.33, 0.03, STEEL, 0, 0, 0.33, 28);
      cylinder(0, 0.45, 0, 0.327, 0.5, BULK, 0, 0, 0.327, 28);
    }),
    /** A road with one mark per day of delivery. */
    road: part(() => {
      const long = PER_DAY * ROAD_DAYS + 2.1;
      box(0, -0.14, long / 2, 1.3, 0.28, long, WHITE, 0.05);
      box(0, 0.005, long / 2, 1.18, 0.02, long - 0.12, ROAD);
      for (let day = 1; day <= ROAD_DAYS; day++) {
        box(0.5, 0.02, 0.1 + day * PER_DAY, 0.16, 0.012, 0.05, WHITE);
      }
    }),
    /** A small van per supplier, its front towards +x. */
    van: [GREEN, 0x3f8fd0].map((color) =>
      part(() => {
        box(0, 0.2, 0, 1.26, 0.14, 0.6, INK, 0.03);
        box(-0.2, 0.58, 0, 0.84, 0.64, 0.68, WHITE, 0.05);
        box(-0.2, 0.42, 0, 0.85, 0.12, 0.69, color, 0.02);
        box(0.43, 0.44, 0, 0.4, 0.38, 0.64, color, 0.05);
        box(0.38, 0.68, 0, 0.3, 0.24, 0.6, STEEL_BLUE, 0.04);
        for (const x of [-0.36, 0.38]) {
          for (const side of [-1, 1]) {
            cylinder(x, 0.15, side * 0.3, 0.15, 0.1, TYRE, PI / 2);
            cylinder(x, 0.15, side * 0.36, 0.07, 0.02, PALE, PI / 2);
          }
        }
      }),
    ),
    /** Marks what is being set. */
    mark: part(() => {
      for (let k = 0; k < 14; k++) {
        const angle = (k * PI) / 7;
        box(Math.sin(angle) * 0.62, 0.012, Math.cos(angle) * 0.62, 0.17, 0.016, 0.06, GREEN, 0, 0, angle);
      }
    }),
  };
  /** One more level of the pack rack, standing on the one below. */
  const rackLevel = part(() => {
    for (let k = 0; k <= 3; k++) {
      for (const z of [-4.26, -2.91]) {
        box(-2.55 + k * 1.74, 0.55, z, 0.105, 1.24, 0.11, SLATE);
      }
    }
    box(0.06, 0, -3.59, 5.33, 0.102, 1.52, STEEL);
    box(0.06, 0, -2.836, 5.33, 0.128, 0.09, ORANGE);
    for (let k = 0; k < 3; k++) {
      pallet(-1.68 + 1.74 * k, 0.062, -3.61);
    }
  });
  const lift = part(() => {
    box(-0.075, 0.366, 0, 1.298, 0.422, 0.863, YELLOW, 0.074);
    box(-0.533, 0.615, 0, 0.456, 0.356, 0.823, ORANGE, 0.075);
    for (const x of [-0.45, 0.378]) {
      for (const side of [-0.425, 0.425]) {
        cylinder(x, 0.217, side, 0.219, 0.164, TYRE, PI / 2);
        cylinder(x, 0.217, side * 1.2, 0.104, 0.035, PALE, PI / 2);
      }
    }
    box(-0.044, 0.661, 0, 0.361, 0.162, 0.452, INK, 0.044);
    box(-0.32, 0.791, 0, 0.09, 0.337, 0.44, INK, 0.04);
    for (const z of [-0.362, 0.362]) {
      for (const x of [-0.367, 0.339]) {
        box(x, 1.045, z, 0.063, 1.1, 0.061, INK);
      }
    }
    box(-0.04, 1.6, 0, 0.933, 0.095, 0.873, YELLOW, 0.043);
    for (const side of [-1, 1]) {
      box(0.6, 0.93, side * 0.233, 0.069, 1.78, 0.071, INK);
    }
    mesh.group(-0.09, 0.4, 0, PI / 2, () => {
      torso(GREEN);
      for (const side of [-1, 1]) {
        cylinder(side * 0.2, 0.56, 0.13, 0.058, 0.3, GREEN, 1.25);
      }
    });
  });
  const forks = part(() => {
    for (const side of [-1, 1]) {
      box(1.083, 0.177, side * 0.233, 0.91, 0.066, 0.081, INK);
    }
    box(0.668, 0.3, 0, 0.083, 0.3, 0.723, SLATE);
  });
  const palletObj = part(() => pallet(0, 0, 0));
  /** A robot arm segment along x, turning around its thick end. */
  const armSegment = (length, width) =>
    part(() => {
      box(length / 2, 0, 0, length, width, 0.355, ORANGE, 0.079);
      cylinder(0, 0, 0, width * 0.626, 0.428, YELLOW, PI / 2);
      for (const side of [-1, 1]) {
        cylinder(0, 0, side * 0.237, width * 0.333, 0.076, INK, PI / 2);
      }
    });
  const upperArm = armSegment(ROBOT.upper, 0.421);
  const foreArm = armSegment(ROBOT.fore, 0.346);
  const grip = part(() => {
    cylinder(0, 0, 0, 0.195, 0.42, INK, PI / 2);
    cylinder(0, -0.2, 0, 0.099, 0.441, INK);
    box(0, -0.44, 0, 0.7, 0.118, 0.591, ORANGE, 0.043);
    for (const side of [-1, 1]) {
      box(side * 0.375, -0.57, 0, 0.061, 0.3, 0.522, INK);
    }
  });
  // One worker per line: in white where the medicine is open to the air, in blue where it is packed.
  const CLOTHES = [
    [GOWN, GREEN],
    [GOWN, ORANGE],
    [COAT, GREEN],
    [COAT, 0x3f8fd0],
  ];
  const bodies = CLOTHES.map(([color, stripe]) => part(() => gowned(color, stripe)));
  const arms = CLOTHES.map(([color]) =>
    part(() => {
      cylinder(0, -0.15, 0, 0.063, 0.32, color);
      ball(0, -0.32, 0, 0.066, GLOVE);
    }),
  );
  const legOf = (trousers, shoe) =>
    part(() => {
      box(0, -0.17, 0, 0.132, 0.36, 0.15, trousers, 0.029);
      box(0, -0.31, 0.03, 0.146, 0.11, 0.21, shoe, 0.026);
    });
  const leg = legOf(INK, TYRE);
  const legs = CLOTHES.map(([color]) => legOf(color, GLOVE));
  const bench = part(() => {
    for (const x of [-0.6, 0.6]) {
      for (const z of [-0.24, 0.24]) {
        box(x, 0.4, z, 0.07, 0.8, 0.07, SLATE);
      }
    }
    box(0, 0.82, 0, 1.36, 0.07, 0.62, WHITE, 0.015);
    box(0, 0.25, 0, 1.22, 0.04, 0.48, STEEL);
    box(-0.48, 1.0, -0.12, 0.28, 0.28, 0.24, BOARD_BLUE, 0.02);
    box(0, 1.12, -0.29, 1.3, 0.05, 0.05, SLATE);
    box(0.52, 0.99, -0.29, 0.05, 0.28, 0.05, SLATE);
    box(-0.62, 0.99, -0.29, 0.05, 0.28, 0.05, SLATE);
  });
  const board = part(() => {
    for (const x of [-0.72, 0.72]) {
      box(x, 0.24, -0.02, 0.07, 0.48, 0.07, SLATE);
      box(x, 0.03, 0, 0.12, 0.05, 0.42, SLATE);
    }
    mesh.group(0, BOARD.y, 0, 0, () => {
      box(0, 0, -0.045, 1.72, 0.52, 0.06, INK, 0.028, BOARD.tilt);
    });
  });
  const cards = Object.fromEntries(
    Object.entries({ planned: WHITE, yours: YELLOW, set: GREEN, busy: 0x3f8fd0, late: RED }).map(
      ([tone, color]) => [
        tone,
        part(() => {
          box(0, 0, 0, 0.27, 0.38, 0.035, color, 0.017);
          box(0, 0.1, 0.02, 0.19, 0.045, 0.01, tone === "planned" ? STEEL : WHITE);
          box(-0.03, 0.01, 0.02, 0.13, 0.035, 0.01, tone === "planned" ? STEEL : WHITE);
        }),
      ],
    ),
  );
  const bulkOf = (color) =>
    part(() => {
      cylinder(0, 0.5, 0, 0.941, 1, color, 0, 0, 0.941, 40);
    });
  const bulk = bulkOf(BULK);
  const bulkWait = bulkOf(BULK_WAITS); // in test or on hold
  // The medicine on its way down a column.
  const [bulkBand, vitaminBand] = [BULK, VITAMIN].map((color) =>
    part(() => cylinder(0, 0, 0, 0.18, 0.16, color)),
  );
  // With both medicines the small tank in front holds the vitamin; its band becomes a window.
  const smallTank = part(() => {
    cylinder(0, 0.5, 0, 0.711, 1, 0xc1ddd9, 0, 0, 0.711, 40);
    box(0, 0.5, 0.774, 0.13, 0.9, 0.02, WHITE);
  });
  const vitaminBulkOf = (color, window) =>
    part(() => {
      cylinder(0, 0.5, 0, 0.717, 1, color, 0, 0, 0.717, 40);
      box(0, 0.5, 0.788, 0.09, 0.9, 0.02, window);
    });
  const vitaminBulk = vitaminBulkOf(VITAMIN, 0xd9b800);
  const vitaminBulkWait = vitaminBulkOf(VITAMIN_WAITS, 0xe9dd9a);
  const gaugeOf = (color) => part(() => box(0, 0.5, 0, 0.125, 1, 0.024, color));
  const gauge = gaugeOf(0xef791d);
  const gaugeWait = gaugeOf(0xf7c391);
  /** Hangs in front of a tank with bulk that nobody may use yet: a pause sign on yellow. */
  const waitPlate = part(() => {
    box(0, 0, 0, 0.36, 0.36, 0.03, YELLOW, 0.014);
    for (const x of [-0.065, 0.065]) {
      box(x, 0, 0.018, 0.055, 0.19, 0.012, INK);
    }
  });
  /** Six filled vials in a tray; their caps look out of it. */
  function tray(color) {
    box(0, 0.17, 0, 0.635, 0.33, 0.571, BOARD_BLUE, 0.027);
    box(0, 0.315, 0, 0.651, 0.05, 0.582, WHITE);
    box(0, 0.17, 0.287, 0.24, 0.12, 0.012, color);
    for (const x of [-0.2, 0, 0.2]) {
      for (const z of [-0.139, 0.139]) {
        cylinder(x, 0.365, z, 0.09, 0.05, VIAL_GLASS, 0, 0, 0.06, 10);
        seal(x, 0.42, z, 0.07, color);
      }
    }
  }
  const vialTray = part(() => tray(ANTIBIOTIC));
  const vitaminTray = part(() => tray(VITAMIN));
  const cases = part(() => carton(0.63, 0.52, 0.57, ANTIBIOTIC));
  const vitaminCases = part(() => carton(0.5, 0.52, 0.57, VITAMIN));
  const drumObj = part(() => drum(0, 0, 0, PEACH));
  const vitaminDrum = part(() => drum(0, 0, 0, VITAMIN));
  /** Folding boxes that lie flat, in two straps. */
  function flatCartons(height, strap) {
    box(0, height / 2, 0, 1.23, height, 1.09, BOX, 0.02);
    for (const x of [-0.34, 0.34]) {
      box(x, height / 2, 0, 0.07, height + 0.015, 1.106, strap);
    }
  }
  const cartons = part(() => flatCartons(0.163, ANTIBIOTIC));
  const vitaminCartons = part(() => flatCartons(0.163, VITAMIN));
  /** Empty vials, wrapped and sterile. */
  function trays(height) {
    box(0, height / 2, 0, 1.32, height, 1.12, VIAL_GLASS, 0.05);
    box(0, height * 0.72, 0, 1.345, 0.06, 1.135, WHITE);
  }
  const empties = part(() => trays(0.483));
  const beacons = [GREEN, RED, YELLOW, SLATE, WASH_BLUE].map((color) =>
    part(() => {
      cylinder(0, 0.153, 0, 0.041, 0.302, INK);
      cylinder(0, 0.386, 0, 0.103, 0.221, color);
      cylinder(0, 0.51, 0, 0.094, 0.035, INK);
    }),
  );
  const washCart = part(() => {
    box(0, 0.3, 0, 0.5, 0.34, 0.36, WASH_BLUE, 0.04);
    box(0, 0.485, 0, 0.53, 0.04, 0.39, WHITE);
    for (const side of [-1, 1]) {
      cylinder(-0.14, 0.13, side * 0.2, 0.13, 0.05, TYRE, PI / 2);
      cylinder(-0.14, 0.13, side * 0.23, 0.06, 0.02, PALE, PI / 2);
    }
    box(0.2, 0.07, 0, 0.05, 0.14, 0.28, SLATE);
    cylinder(-0.11, 0.6, 0.03, 0.095, 0.2, YELLOW, 0, 0, 0.12, 14); // the bucket
    cylinder(-0.11, 0.697, 0.03, 0.105, 0.015, WASH_BLUE, 0, 0, 0.105, 14);
    pipe(
      [
        [0.24, 0.5, -0.15],
        [0.24, 0.86, -0.15],
        [0.24, 0.86, 0.15],
        [0.24, 0.5, 0.15],
      ],
      0.022,
      SLATE,
    );
    // The hose hangs over the handle and ends on the floor.
    pipe(
      [
        [0.29, 0.3, 0.02],
        [0.29, 0.84, 0.02],
        [0.33, 0.84, 0.09],
        [0.33, 0.05, 0.09],
        [0.33, 0.05, 0.4],
      ],
      0.026,
      GREEN,
    );
  });
  /** An empty place: a dashed ring on the floor. */
  const ring = part(() => {
    for (let k = 0; k < 10; k++) {
      const angle = (k * PI) / 5;
      box(Math.sin(angle) * 0.3, 0, Math.cos(angle) * 0.3, 0.115, 0.014, 0.05, ORANGE, 0, 0, angle);
    }
  });
  /** What a way through the plant is made of, see route.js. */
  const route = (tone) => {
    const color = { bad: RED, yours: YELLOW }[tone] ?? 0x3f8fd0;
    return {
      dot: once("dot" + tone, () => ball(0, 0, 0, 0.085, color, 0.085, 0.085)),
      tip: once("tip" + tone, () => cylinder(0, 0, 0, 0.21, 0.42, color, 0, 0, 0.004, 14)),
    };
  };
  const empty = part(glassware);
  let clues;
  /** A vial that got more than it should. */
  const fullVial = () =>
    once("fullVial", () => {
      glassware();
      cylinder(0, 0.15, 0, 0.123, 0.29, BULK, 0, 0, 0.123, 14);
      cylinder(0, 0.15, 0, 0.126, 0.13, WHITE, 0, 0, 0.126, 14);
      cylinder(0, 0.33, 0, 0.123, 0.06, BULK, 0, 0, 0.069, 14);
      seal(0, 0.43, 0, 0.085, ANTIBIOTIC);
    });
  const motor = part(() => {
    box(0, 0, 0, 0.115, 0.058, 0.072, YELLOW);
  });
  return {
    main,
    site,
    fullVial,
    clues: () => (clues ??= buildClues({ part, box, cylinder, ball, rod, carton, drum })),
    setup,
    rackLevel,
    vial,
    vitaminVial,
    vitaminPack,
    vitaminTray,
    vitaminCases,
    vitaminDrum,
    vitaminCartons,
    vitaminBulk,
    smallTank,
    empty,
    pack,
    motor,
    truck,
    lift,
    forks,
    palletObj,
    upperArm,
    foreArm,
    grip,
    bodies,
    bench,
    board,
    cards,
    arms,
    leg,
    legs,
    bulk,
    bulkWait,
    bulkBand,
    vitaminBand,
    vitaminBulkWait,
    gauge,
    gaugeWait,
    waitPlate,
    vialTray,
    cases,
    drumObj,
    cartons,
    empties,
    beacons,
    washCart,
    ring,
    route,
  };
}
