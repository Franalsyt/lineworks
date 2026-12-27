// The months a case can be played in: the same plant and other customer orders, so that "normal" has to be read from
// the plan each time. Nothing in a month depends on what is hidden in it, so a month is no clue. Each of them is on
// time, but for a few packs, as long as the floor does what the records say.
import { createScenario } from "../engine/scenarios.js";
import { dice } from "../engine/util.js";

/** `orders`: [day, packs] of the antibiotic and of the vitamin. Without them the orders of the scenario stay. */
export const MONTHS = {
  usual: {
    name: "An ordinary month",
    text: "Nothing special is expected. That is what people say before something special.",
  },
  flu: {
    name: "The flu month",
    text: "The hospital expects the flu in the second and third week and wants more antibiotic there. The rest of the month is quieter.",
    orders: [
      [
        [1, 155],
        [3, 180],
        [4, 140],
        [7, 115],
        [9, 290],
        [11, 310],
        [14, 275],
        [16, 250],
        [18, 305],
        [21, 135],
        [23, 290],
        [25, 155],
        [27, 115],
      ],
      [
        [2, 45],
        [5, 60],
        [8, 85],
        [10, 70],
        [15, 90],
        [17, 75],
        [22, 100],
        [24, 70],
      ],
    ],
  },
  holiday: {
    name: "The month with the town fair",
    text: "Half the town is at the fair in the middle of the month, and even the sick are too busy. The orders get smaller, and then they all come back.",
    orders: [
      [
        [1, 180],
        [3, 220],
        [4, 160],
        [7, 130],
        [9, 195],
        [10, 210],
        [15, 205],
        [16, 240],
        [18, 280],
        [21, 165],
        [23, 320],
        [25, 200],
        [27, 130],
      ],
      [
        [2, 60],
        [5, 75],
        [8, 105],
        [10, 70],
        [15, 85],
        [17, 95],
        [22, 130],
        [24, 95],
      ],
    ],
  },
  lumpy: {
    name: "The month of the new buyer",
    text: "The hospital has a new buyer, who orders a lot, then little, then a lot. The buyer calls it a rhythm.",
    orders: [
      [
        [1, 120],
        [3, 280],
        [4, 100],
        [7, 160],
        [9, 185],
        [11, 295],
        [14, 180],
        [16, 260],
        [18, 195],
        [21, 190],
        [23, 240],
        [25, 215],
        [27, 85],
      ],
      [
        [2, 60],
        [5, 75],
        [8, 115],
        [10, 100],
        [15, 125],
        [17, 95],
        [22, 125],
        [24, 90],
      ],
    ],
  },
  vitamin: {
    name: "The vitamin month",
    text: "A magazine has written about vitamins. The plant makes more of them than usual and a little less antibiotic, on the same lines.",
    orders: [
      [
        [1, 165],
        [3, 195],
        [4, 130],
        [7, 130],
        [9, 240],
        [11, 240],
        [14, 225],
        [16, 215],
        [18, 250],
        [21, 135],
        [23, 275],
        [25, 180],
        [27, 115],
      ],
      [
        [2, 80],
        [5, 115],
        [8, 145],
        [10, 110],
        [15, 175],
        [17, 145],
        [22, 165],
        [24, 130],
      ],
    ],
  },
};

const KEYS = Object.keys(MONTHS);
export const monthOf = (seed) => KEYS[Math.floor(dice(seed, "month")() * KEYS.length)];

/** "Batch and quality" with the orders of a month. */
export function openingOf(month) {
  const config = createScenario(6);
  const { orders } = MONTHS[month];
  [0, 6].forEach((m, k) => {
    const mine = config.orders.filter((order) => order.type === 0 && order.m === m);
    orders?.[k].forEach(([d, q], i) => Object.assign(mine[i], { d, q }));
  });
  return config;
}
