// Odd things that people leave on the floor, only in an investigation (see src/enquete). They look the same whether
// they do harm or not. Each is a list of models with a place, for a thing that has stood there for `days` days.
import {
  BOARD_BLUE,
  CARD,
  CRIMP,
  GREEN,
  INK,
  LEAF,
  ORANGE,
  PEACH,
  PI,
  RED,
  SLATE,
  STEEL,
  TAPE,
  VIAL_GLASS,
  VITAMIN,
  WHITE,
  WOOD,
  YELLOW,
} from "./colors.js";
import { FLOOR, LINE, MACHINES } from "./places.js";

const FUR = 0x8d9aa3;
const DARK_FUR = 0x6f7c86;
const WET = 0xa9c3cf;
const EARTH = 0x8a5a3c;

const HOOD = 2.14; // the top of the filler
const EDGE = FLOOR.x1 - 0.52; // along the wall on the right
/** Where each of them is. */
const SPOTS = {
  note: [MACHINES.filler + 0.55, 1.98, LINE + 0.01],
  cat: [MACHINES.filler - 0.4, HOOD, LINE - 0.27],
  radio: [-9, 0.03, 1.75],
  torn: [MACHINES.packer + 0.1, 0.03, 2.45],
  carpet: [-8.6, 0.03, 3.25],
  garden: [EDGE, 0.03, 1.1],
  drums: [-3.2, 0.03, 3.5],
  pyramid: [3.7, 0, 4],
  suitcase: [EDGE - 0.1, 0.03, 2.35],
  house: [6.5, 0.03, 4.25],
  glasses: [1.15, 0.03, 2.45],
  goldfish: [-7.35, 0.03, 1.75],
};
const above = ([x, y, z], dx, dy, dz) => [x + dx, y + dy, z + dz];
/** Where a short text about each of them goes: over it. */
export const CLUE_SPOTS = {
  note: above(SPOTS.note, 0, 0.3, 0.08),
  cat: above(SPOTS.cat, 0, 0.35, 0),
  radio: above(SPOTS.radio, 0, 0.92, 0),
  torn: above(SPOTS.torn, 0, 0.52, 0.05),
  carpet: above(SPOTS.carpet, 1.1, 0.07, 0.3),
  garden: above(SPOTS.garden, 0, 0.77, -1.5),
  drums: above(SPOTS.drums, 1.25, 1.17, 0),
  pyramid: above(SPOTS.pyramid, 0, 1.6, 0),
  suitcase: above(SPOTS.suitcase, 0, 0.8, 0),
  house: above(SPOTS.house, 0, 1.45, 0),
  glasses: above(SPOTS.glasses, 0, 0.95, 0),
  goldfish: above(SPOTS.goldfish, 0, 0.95, 0),
};

export function buildClues({ part, box, cylinder, ball, rod, carton, drum }) {
  const note = part(() => {
    box(0, 0, 0, 0.42, 0.42, 0.012, YELLOW, 0, 0, 0, 0.09);
    for (const [y, width] of [
      [0.11, 0.26],
      [0.03, 0.3],
      [-0.05, 0.2],
    ]) {
      box(-0.02 + y * -0.09, y, 0.01, width, 0.03, 0.01, 0x3f63b8, 0, 0, 0, 0.09);
    }
    box(0.1, -0.12, 0.01, 0.06, 0.06, 0.01, RED, 0, 0, 0, 0.85);
    box(0, 0.2, 0.012, 0.16, 0.06, 0.01, TAPE, 0, 0, 0, 0.09);
  });
  const cat = part(() => {
    ball(0, 0.15, 0, 0.36, FUR, 0.17, 0.26);
    ball(0.02, 0.2, -0.02, 0.24, DARK_FUR, 0.13, 0.17);
    ball(0.3, 0.17, 0.12, 0.145, FUR, 0.13, 0.135);
    for (const z of [0.05, 0.19]) {
      cylinder(0.3, 0.31, z, 0.05, 0.1, DARK_FUR, 0, 0, 0.004, 6);
      box(0.42, 0.18, z + 0.0, 0.02, 0.014, 0.045, INK);
    }
    ball(0.435, 0.15, 0.12, 0.014, 0xd98f8f);
    // The tail lies around it.
    for (let k = 0; k < 26; k++) {
      const angle = PI * (0.98 - 0.04 * k);
      ball(0.36 * Math.cos(angle), 0.06, 0.29 * Math.sin(angle), 0.06, k > 19 ? DARK_FUR : FUR);
    }
  });
  const radio = part(() => {
    box(0, 0.21, 0, 0.62, 0.38, 0.22, WOOD, 0.035);
    box(-0.13, 0.21, 0.112, 0.28, 0.28, 0.012, 0xfbe7c0);
    for (let k = 0; k < 4; k++) {
      box(-0.13, 0.12 + 0.06 * k, 0.12, 0.24, 0.018, 0.01, 0x9a6a3e);
    }
    box(0.17, 0.3, 0.112, 0.18, 0.07, 0.012, 0xffe08a);
    for (const x of [0.11, 0.23]) {
      cylinder(x, 0.15, 0.12, 0.045, 0.03, INK, PI / 2);
    }
    rod(0.22, 0.4, -0.05, 0, 0.45, 0, 0.012, STEEL);
    ball(0.22, 0.86, -0.05, 0.025, STEEL);
  });
  const stool = part(() => {
    cylinder(0, 0.4, 0, 0.32, 0.05, SLATE);
    for (const [x, z] of [
      [0.2, 0.2],
      [-0.2, 0.2],
      [0.2, -0.2],
      [-0.2, -0.2],
    ]) {
      box(x, 0.2, z, 0.05, 0.38, 0.05, STEEL);
    }
  });
  /** One carton, torn open and thrown away. */
  const scrap = part(() => {
    box(0, 0.05, 0, 0.5, 0.05, 0.42, BOARD_BLUE, 0, 0.1, 0, 0.08);
    box(0.28, 0.13, 0.04, 0.24, 0.03, 0.36, BOARD_BLUE, 0, 0, 0.3, 0.75);
    box(-0.24, 0.11, -0.05, 0.2, 0.03, 0.3, 0xe5f0f4, 0, 0, -0.4, -0.7);
    box(0.02, 0.085, 0.02, 0.4, 0.015, 0.07, ORANGE, 0, 0.1, 0, 0.08);
  });
  const roll = part(() => {
    cylinder(0, 0.06, 0, 0.17, 0.12, TAPE);
    cylinder(0, 0.062, 0, 0.09, 0.124, CARD);
    box(0.2, 0.004, 0.13, 0.36, 0.006, 0.1, TAPE, 0, 0, -0.3);
  });
  const sheet = (color) =>
    part(() => {
      box(0, 0.012, 0, 0.86, 0.02, 0.62, color);
      box(0, 0.024, 0, 0.84, 0.004, 0.02, STEEL);
      box(0.2, 0.024, 0, 0.02, 0.004, 0.6, STEEL);
    });
  const [dry, wet] = [sheet(BOARD_BLUE), sheet(WET)];
  const steps = part(() => {
    for (const [x, z, turn] of [
      [-0.28, -0.1, 0.2],
      [0.02, 0.1, -0.1],
      [0.3, -0.08, 0.15],
    ]) {
      cylinder(x, 0.03, z, 0.055, 0.006, SLATE, 0, 0, 0.055, 10);
      cylinder(x + 0.11, 0.03, z + 0.11 * turn, 0.065, 0.006, SLATE, 0, 0, 0.065, 10);
    }
  });
  const plants = part(() => {
    box(0, 0.05, 0, 0.72, 0.08, 0.6, WOOD, 0.012);
    for (let k = 0; k < 12; k++) {
      const [x, z] = [-0.255 + 0.17 * (k % 4), -0.19 + 0.19 * Math.floor(k / 4)];
      const high = 0.2 + 0.05 * ((k * 5) % 4);
      cylinder(x, 0.16, z, 0.06, 0.16, VIAL_GLASS, 0, 0, 0.06, 10);
      cylinder(x, 0.12, z, 0.062, 0.07, EARTH, 0, 0, 0.062, 10);
      cylinder(x, 0.2 + high / 2, z, 0.011, high, LEAF, 0, 0, 0.011, 6);
      ball(x, 0.2 + high, z, 0.075, LEAF, 0.06, 0.075, true);
      if (k % 3 === 1) {
        ball(x + 0.05, 0.17 + high, z + 0.05, 0.035, RED);
      }
    }
  });
  const can = part(() => {
    cylinder(0, 0.15, 0, 0.13, 0.28, GREEN, 0, 0, 0.11);
    rod(0.1, 0.12, 0, 0.2, 0, 0, 0.018, GREEN);
    rod(0.29, 0.12, 0, 0, 0.18, 0, 0.018, GREEN);
  });
  const yellowDrum = part(() => {
    drum(0, 0, 0, VITAMIN);
    // The label is crooked, and what was there before looks out from under it.
    box(0.02, 0.45, 0.357, 0.3, 0.2, 0.012, PEACH);
    box(0, 0.48, 0.366, 0.3, 0.2, 0.012, YELLOW, 0, 0, 0, 0.2);
    box(0, 0.48, 0.374, 0.2, 0.03, 0.01, INK, 0, 0, 0, 0.2);
  });
  const smallPack = part(() => carton(0.42, 0.34, 0.4, ORANGE));
  const ribbon = part(() => {
    box(0, 0.03, 0, 0.46, 0.05, 0.07, RED);
    box(0, 0.03, 0, 0.07, 0.05, 0.44, RED);
    for (const side of [-1, 1]) {
      ball(side * 0.1, 0.11, 0, 0.1, RED, 0.06, 0.05);
    }
    ball(0, 0.1, 0, 0.045, 0xd04f38);
  });
  const card = part(() => {
    box(0, 0.2, 0, 0.6, 0.36, 0.02, WHITE, 0, -0.25);
    for (const y of [0.27, 0.2, 0.13]) {
      box(
        0,
        y,
        0.022 + (0.2 - y) * 0.25,
        y > 0.25 ? 0.4 : 0.3,
        0.03,
        0.01,
        y > 0.25 ? GREEN : CRIMP,
        0,
        -0.25,
      );
    }
  });
  const suitcase = part(() => {
    box(0, 0.27, 0, 0.72, 0.48, 0.24, 0xa86f45, 0.03);
    box(0, 0.27, 0, 0.735, 0.03, 0.25, 0x7d4f30);
    for (const x of [-0.2, 0.2]) {
      box(x, 0.27, 0, 0.05, 0.5, 0.26, 0x7d4f30);
    }
    box(0, 0.55, 0, 0.2, 0.04, 0.05, 0x7d4f30);
    box(-0.05, 0.36, 0.122, 0.16, 0.12, 0.01, YELLOW, 0, 0, 0, 0.2);
    box(0.08, 0.16, 0.122, 0.13, 0.1, 0.01, GREEN, 0, 0, 0, -0.15);
    box(-0.29, 0.15, 0.122, 0.1, 0.1, 0.01, RED, 0, 0, 0, 0.1);
  });
  const house = part(() => {
    box(0, 0.45, 0, 1.15, 0.9, 0.85, CARD);
    box(0, 1.02, 0.24, 1.3, 0.05, 0.64, BOARD_BLUE, 0, 0.62);
    box(0, 1.02, -0.24, 1.3, 0.05, 0.64, BOARD_BLUE, 0, -0.62);
    box(-0.24, 0.32, 0.43, 0.36, 0.62, 0.02, INK);
    box(-0.32, 0.34, 0.445, 0.19, 0.58, 0.02, RED);
    box(0.28, 0.52, 0.43, 0.28, 0.26, 0.02, 0xffe08a);
    box(0.28, 0.52, 0.442, 0.03, 0.26, 0.01, WOOD);
    box(0.28, 0.52, 0.442, 0.28, 0.03, 0.01, WOOD);
    box(0.75, 0.28, 0.4, 0.05, 0.54, 0.05, WOOD);
    box(0.75, 0.6, 0.4, 0.2, 0.15, 0.24, ORANGE);
  });
  const glasses = part(() => {
    box(0, 0.44, 0, 0.95, 0.05, 0.4, WOOD);
    for (const x of [-0.42, 0.42]) {
      box(x, 0.21, 0.15, 0.05, 0.42, 0.05, WOOD);
      box(x, 0.21, -0.15, 0.05, 0.42, 0.05, WOOD);
    }
    for (let k = 0; k < 7; k++) {
      const [x, high] = [-0.36 + 0.12 * k, 0.05 + 0.022 * k];
      cylinder(x, 0.57, -0.05, 0.048, 0.2, VIAL_GLASS, 0, 0, 0.048, 10);
      cylinder(x, 0.475 + high / 2, -0.05, 0.05, high, 0x58a9dd, 0, 0, 0.05, 10);
    }
    box(0.05, 0.475, 0.12, 0.34, 0.015, 0.03, STEEL, 0, 0.3);
    ball(0.22, 0.48, 0.07, 0.04, STEEL, 0.015, 0.03);
  });
  const fish = part(() => {
    // The fish is on the outside of the water, because nothing here can be looked through.
    ball(0, 0.2, 0, 0.2, 0xb8dff0, 0.19, 0.2);
    cylinder(0, 0.4, 0, 0.08, 0.12, VIAL_GLASS);
    cylinder(0, 0.46, 0, 0.1, 0.03, WHITE);
    ball(0.06, 0.2, 0.165, 0.075, ORANGE, 0.05, 0.05);
    ball(-0.03, 0.21, 0.175, 0.045, RED, 0.05, 0.03);
    ball(0.165, 0.2, -0.04, 0.05, ORANGE, 0.05, 0.075);
  });
  const [WIDE, LEVELS] = [3, 3];
  /** Places of a pyramid from the bottom up: 9, 4 and 1. */
  const pyramid = [];
  for (let level = 0; level < LEVELS; level++) {
    const side = WIDE - level;
    for (let k = 0; k < side * side; k++) {
      const at = (n) => (n - (side - 1) / 2) * 0.45;
      pyramid.push([at(k % side), 0.03 + 0.345 * level, at(Math.floor(k / side))]);
    }
  }
  const upTo = (most, days, first = 1) =>
    Array.from({ length: Math.min(most, first + Math.floor(days)) }, (_, k) => k);
  return {
    note: () => [[note, ...SPOTS.note]],
    /** It breathes while time goes on. */
    cat: (days) => [[cat, ...SPOTS.cat, 1 + 0.035 * Math.sin((days * 86400) / 45), [0.4, 0, 0]]],
    radio: () => [
      [stool, ...SPOTS.radio],
      [radio, ...above(SPOTS.radio, 0, 0.42, 0), 1, [0.25, 0, 0]],
    ],
    torn: (days) => [
      ...upTo(7, days, 2).map((k) => [
        scrap,
        ...above(
          SPOTS.torn,
          0.36 * Math.cos(k * 2.4) * (k ? 1 : 0),
          0.07 * Math.floor(k / 3),
          0.2 * Math.sin(k * 2.4),
        ),
        1,
        [k * 1.3, 0, 0],
      ]),
      [roll, ...above(SPOTS.torn, 0.7, 0, 0.1)],
    ],
    carpet: (days) => {
      const places = upTo(8, days, 3).map((k) =>
        above(SPOTS.carpet, 0.84 * (k % 4), 0, 0.6 * Math.floor(k / 4)),
      );
      return [
        ...places.map(([x, y, z], k) => [
          k % 3 === 1 ? wet : dry,
          x,
          y,
          z,
          1,
          [0.06 * Math.sin(k * 5), 0, 0],
        ]),
        ...places.filter((_, k) => k % 2 === 1).map(([x, y, z]) => [steps, x, y, z]),
      ];
    },
    garden: (days) => [
      ...upTo(5, days / 2).map((k) => [plants, ...above(SPOTS.garden, 0, 0, -0.72 * k), 1, [PI / 2, 0, 0]]),
      [can, ...above(SPOTS.garden, 0, 0, 0.55)],
    ],
    drums: (days) =>
      upTo(4, days / 2).map((k) => [
        yellowDrum,
        ...above(SPOTS.drums, 0.82 * k, 0, 0),
        1,
        [0.25 * Math.sin(k * 3), 0, 0],
      ]),
    suitcase: () => [[suitcase, ...SPOTS.suitcase, 1, [0.3, 0, 0]]],
    house: () => [[house, ...SPOTS.house, 1, [0.12, 0, 0]]],
    glasses: () => [[glasses, ...SPOTS.glasses]],
    goldfish: () => [
      [stool, ...SPOTS.goldfish],
      [fish, ...above(SPOTS.goldfish, 0, 0.42, 0)],
    ],
    pyramid: (days) => {
      const built = upTo(pyramid.length, 2 * days, 3);
      const [x, y, z] = pyramid[built.length - 1];
      return [
        ...built.map((k) => [smallPack, ...above(SPOTS.pyramid, ...pyramid[k])]),
        [ribbon, ...above(SPOTS.pyramid, x, y + 0.34, z)],
        [card, ...above(SPOTS.pyramid, -1.05, 0.03, 0.3)],
      ];
    },
  };
}
