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
import { DARK_INOX, FREE, REJECTED, TESTED, drawScenery } from "./scenery.js";
import { PARKS } from "./dock.js";
import { PER_DAY, ROAD_DAYS } from "./setup.js";
import { ROBOT, slot } from "./motion.js";
import { BAY, LEVEL, PARKING, RACK, RACK_Z, SMALL_TANK } from "./places.js";

const ROAD = 0xa6c2c8;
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
  /** Everything that never moves, see scenery.js. */
  function scenery(site) {
    mesh = createMeshBuilder();
    const tag = (number) => mesh.tag(number);
    const kit = { tag, box, cylinder, ball, rod, pipe, pallet, slab, outline, tree, bollard, controlPanel };
    drawScenery(kit, site);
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
  /**
   * A filled vial on the line: before the capper it has only its stopper, after it a ring and a cap in the colour
   * of its medicine. Its label comes with the carton. `level` is how high the liquid stands.
   */
  const vialOf = (color, liquid, isCapped, level = 0.2) =>
    part(() => {
      glassware();
      cylinder(0, 0.005 + level / 2, 0, 0.123, level, liquid, 0, 0, 0.123, 14);
      if (level > 0.28) {
        cylinder(0, 0.33, 0, 0.123, 0.06, liquid, 0, 0, 0.069, 14);
      }
      if (isCapped) {
        seal(0, 0.43, 0, 0.085, color);
      } else {
        cylinder(0, 0.43, 0, 0.075, 0.05, SLATE, 0, 0, 0.075, 12);
      }
    });
  const bothVials = (...looks) =>
    [false, true].map((isCapped) => vialOf(looks[0], looks[1], isCapped, looks[2]));
  const [vial, vitaminVial] = [bothVials(ANTIBIOTIC, BULK), bothVials(VITAMIN, 0xfbec7a)];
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
      slab(PARKING - 2.1, PARKING + 0.8, PARKS[0] - 2.9, PARKS.at(-1) + 0.9);
      for (const z of PARKS) {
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
  /** One more level of the rack for packs, standing on the one below. Its floor is at y = 0. */
  const rackLevel = part(() => {
    const [left, long] = [RACK.packs.at(-1) - BAY / 2, RACK.packs.length * BAY];
    for (let k = 0; k <= RACK.packs.length; k++) {
      for (const z of [-0.68, 0.68]) {
        box(left + k * BAY, LEVEL / 2 - 0.04, RACK_Z + z, 0.08, LEVEL, 0.09, SLATE);
      }
    }
    box(left + long / 2, -0.04, RACK_Z, long, 0.07, 1.36, DARK_INOX);
    box(left + long / 2, -0.04, RACK_Z + 0.72, long, 0.13, 0.05, FREE);
    for (const x of RACK.packs) {
      pallet(x, 0, RACK_Z);
    }
  });
  /** What the plate at a store or a vessel says about its goods. */
  const statusCards = Object.fromEntries(
    Object.entries({ test: TESTED, free: FREE, rejected: REJECTED }).map(([status, color]) => [
      status,
      part(() => {
        box(0, 0, 0, 0.34, 0.3, 0.025, WHITE);
        box(0, 0.045, 0.014, 0.31, 0.17, 0.012, color);
        for (const k of [0, 1]) {
          box(-0.035 * k, -0.075 - 0.04 * k, 0.014, 0.24 - 0.07 * k, 0.018, 0.01, SLATE);
        }
        if (status === "test") {
          for (const x of [-0.035, 0.035]) {
            box(x, 0.045, 0.022, 0.03, 0.1, 0.01, INK); // a pause sign
          }
        } else {
          for (const turn of status === "free" ? [0.75] : [0.75, -0.75]) {
            box(status === "free" ? 0.015 : 0, 0.045, 0.022, 0.03, 0.13, 0.01, WHITE, 0, 0, 0, -turn);
          }
          if (status === "free") {
            box(-0.05, 0.02, 0.022, 0.03, 0.06, 0.01, WHITE, 0, 0, 0, 0.75); // a tick
          }
        }
      }),
    ]),
  );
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
    [COAT, ORANGE], // the warehouse, only seen in an investigation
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
  // The medicine on its way down a column.
  const [bulkBand, vitaminBand] = [BULK, VITAMIN].map((color) =>
    part(() => cylinder(0, 0, 0, 0.18, 0.16, color)),
  );
  /** What the window of a vessel shows: one metre of the medicine, free or still in its test. */
  const gaugeOf = (color) => part(() => box(0, 0.5, 0, 0.46, 1, 0.024, color));
  const [gauge, gaugeWait, vitaminGauge, vitaminGaugeWait] = [
    0xf59a25,
    BULK_WAITS,
    VITAMIN,
    VITAMIN_WAITS,
  ].map(gaugeOf);
  /** With both medicines the small vessel holds the vitamin: a band in its colour. */
  const vitaminBadge = part(() => {
    const { radius, high } = SMALL_TANK;
    cylinder(0, 0.62 + 0.985 * high, 0, radius + 0.02, 0.07, VITAMIN, 0, 0, radius + 0.02, 40);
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
  /** Folding boxes that lie flat, in two straps. */
  function flatCartons(height, strap) {
    box(0, height / 2, 0, 1.23, height, 1.09, BOX, 0.02);
    for (const x of [-0.34, 0.34]) {
      box(x, height / 2, 0, 0.07, height + 0.015, 1.106, strap);
    }
  }
  /** Empty vials, wrapped and sterile. */
  function trays(height) {
    box(0, height / 2, 0, 1.32, height, 1.12, VIAL_GLASS, 0.05);
    box(0, height * 0.72, 0, 1.345, 0.06, 1.135, WHITE);
  }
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
  /** What somebody carries: a closed box, the same for everything. */
  const parcel = part(() => {
    box(0, 0.14, 0, 0.44, 0.3, 0.34, CARD, 0.02);
    box(0, 0.292, 0, 0.1, 0.01, 0.345, TAPE);
  });
  let clues;
  let full;
  /** Vials that got more than they should. */
  const fullVial = () => (full ??= bothVials(ANTIBIOTIC, BULK, 0.29));
  const motor = part(() => {
    box(0, 0, 0, 0.26, 0.05, 0.05, YELLOW, 0.012);
  });
  return {
    main,
    site,
    fullVial,
    box: parcel,
    clues: () => (clues ??= buildClues({ part, box, cylinder, ball, rod, carton, drum })),
    setup,
    rackLevel,
    vial,
    vitaminVial,
    vitaminPack,
    vitaminTray,
    vitaminCases,
    vitaminBadge,
    empty,
    pack,
    motor,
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
    bulkBand,
    vitaminBand,
    gauge,
    gaugeWait,
    vitaminGauge,
    vitaminGaugeWait,
    statusCards,
    vialTray,
    cases,
    beacons,
    washCart,
    ring,
    route,
  };
}
