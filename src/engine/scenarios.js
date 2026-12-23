import { LINE_NAMES, MATERIAL_NAMES } from "./catalog.js";
import { round6 } from "./util.js";

export function createScenario(scene = 0) {
  const stock = [72, 650, 560, 240, 2350, 345];
  const safety = [30, 120, 45, 20, 180, 48];
  const lots = [120, 720, 360, 200, 1200, 240];
  const rates = [24, 180, 95, 85, 200, 65];
  const prices = [5, 0.75, 0.95, 2.4, 0.16, 0.32];
  const leads = [4, 3, 3, 4, 3, 2];
  const mats = MATERIAL_NAMES.map((_, material) => {
    const versions = [0, 1].map((fast) => ({
      from: 0,
      to: 27,
      min: 1,
      max: 999999,
      bom: (
        [
          [
            [1, 6],
            [5, 1],
          ],
          [
            [2, 0.5],
            [4, 1],
          ],
          [[3, fast ? 0.21 : 0.25]],
        ][material] || []
      ).map(([input, perUnit]) => ({ m: input, q: perUnit })),
      ops: [
        {
          line: [2, 1, 0, 0, 1, 2][material],
          setup: fast ? 1.5 : 0.5,
          rate: Math.round(rates[material] * (fast ? 1.4 : 1)),
          wait: 0,
        },
      ],
    }));
    return {
      stock: stock[material],
      quality: material === 4 ? 600 : 0,
      release: 3,
      ss: safety[material],
      mrp: "PD",
      rop: lots[material] * 1.3,
      lot: material >= 3 ? "FX" : "EX",
      size: lots[material],
      source: material < 3 ? "E" : "F",
      buy: false,
      lead: leads[material],
      make: 1,
      schedule: "Basic",
      version: 0,
      versions,
      allocation: "A",
      quota: 60,
      usePIR: false,
      vendors: ["A", "B"].map((_name, second) => ({
        allowed: true,
        from: 0,
        to: 27,
        price: round6(prices[material] * (second ? 1.25 : 1)),
        lead: leads[material] - (second ? 1 : 0),
        delay: 0,
      })),
    };
  });
  const orders = [];
  const addOrder = (type, material, day, qty) =>
    orders.push({ type, m: material, d: day, q: qty, locked: true });
  [
    [1, 180],
    [3, 220],
    [4, 154],
    [7, 135],
    [9, 255],
    [11, 265],
    [14, 265],
    [16, 230],
    [18, 288],
    [21, 160],
    [23, 330],
    [25, 195],
    [27, 130],
  ].forEach(([day, qty]) => addOrder(0, 0, day, qty));
  [
    [3, 245],
    [8, 160],
    [16, 245],
    [22, 80],
  ].forEach(([day, qty]) => addOrder(1, 0, day, qty));
  addOrder(2, 4, 4, 180);
  addOrder(3, 4, 2, 900);
  addOrder(6, 5, 4, 320);
  addOrder(5, 3, 7, 160);
  const shifts = LINE_NAMES.map(() => ({ hours: 8, out: -1, span: 1, weekend: false }));
  if (scene === 1) {
    addOrder(0, 0, 8, 425);
  }
  if (scene === 2) {
    mats[4].vendors[0].delay = 5;
    mats[4].stock = 900;
    orders.find((order) => order.type === 3).d = 8;
  }
  if (scene === 3) {
    shifts[2].hours = 5;
    shifts[1].out = 8;
    shifts[1].span = 3;
  }
  return { mats, orders, shifts, scene, limits: [320, 720, 640] };
}
