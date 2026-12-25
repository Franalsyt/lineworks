import { LINE_NAMES, MATERIALS, MATERIAL_NAMES } from "./catalog.js";
import { round6 } from "./util.js";
import { drawWorld, withWorld } from "./world.js";

const VITAMIN_SALES = [
  [2, 60],
  [5, 80],
  [8, 110],
  [10, 90],
  [15, 120],
  [17, 100],
  [22, 130],
  [24, 90],
];
const VITAMIN_FORECAST = [
  [4, 80],
  [11, 90],
  [18, 110],
  [25, 80],
];

export function createScenario(scene = 0) {
  const stock = [72, 650, 560, 240, 2350, 345];
  const safety = [30, 120, 45, 20, 180, 48];
  const lots = [120, 720, 360, 200, 1200, 240];
  const rates = [24, 180, 95, 85, 200, 65];
  const prices = [5, 0.75, 0.95, 2.4, 0.16, 0.32];
  const leads = [4, 3, 3, 4, 3, 2];
  const mats = MATERIAL_NAMES.slice(0, 6).map((_, material) => {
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
  const shifts = LINE_NAMES.slice(0, 3).map(() => ({ hours: 8, out: -1, span: 1, weekend: false }));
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
  const config = { mats, orders, shifts, scene, limits: [320, 720, 640] };
  if (scene >= 4) {
    addVitamin(config, addOrder);
  }
  if (scene >= 5) {
    addScarceLines(config);
  }
  if (scene >= 6) {
    addQuality(config);
  }
  if (scene >= 7) {
    addSite(config);
  }
  if (scene === 9) {
    addCustomers(config);
  }
  return scene >= 8 ? addWorld(config, addOrder) : config;
}

/**
 * The second medicine. Each vitamin material starts as a copy of its antibiotic counterpart, so both
 * follow the same rules; only the figures below differ. Empty vials are shared.
 */
function addVitamin({ mats, limits }, addOrder) {
  const VIAL = 4;
  const rows = [
    // like, stock, safety, lot, rate, price, recipe
    [
      0,
      60,
      20,
      80,
      36,
      3.6,
      () => [
        [7, 4],
        [10, 1],
      ],
    ],
    [
      1,
      240,
      40,
      480,
      180,
      0.75,
      () => [
        [8, 0.5],
        [VIAL, 1],
      ],
    ],
    [2, 160, 20, 200, 95, 0.95, (fast) => [[9, fast ? 0.21 : 0.25]]],
    [3, 90, 10, 100, 85, 2.7, () => []],
    [5, 130, 24, 160, 65, 0.27, () => []],
  ];
  for (const [like, stock, ss, size, rate, price, recipe] of rows) {
    const mat = structuredClone(mats[like]);
    Object.assign(mat, { stock, ss, size, quality: 0, rop: size * 1.3 });
    mat.versions.forEach((version, fast) => {
      version.bom = recipe(fast).map(([m, q]) => ({ m, q }));
      version.ops[0].rate = Math.round(rate * (fast ? 1.4 : 1));
    });
    mat.vendors.forEach((vendor, second) => (vendor.price = round6(price * (second ? 1.25 : 1))));
    mats.push(mat);
  }
  limits.push(null, null, null, 320, 480, 320); // only made materials have a store of their own
  const vitamin = MATERIALS.findIndex((material) => material.medicine === "Vitamin" && material.finished);
  VITAMIN_SALES.forEach(([day, qty]) => addOrder(0, vitamin, day, qty));
  VITAMIN_FORECAST.forEach(([day, qty]) => addOrder(1, vitamin, day, qty));
}

/**
 * Stage 3: what the lines share. `plant` holds the cleaning hours per line (from this medicine, to
 * that one), the number of cleaning units, the crew on site and the people each line needs. A
 * fourth line packs by hand: slower, with a short setup, and one person is enough.
 */
function addScarceLines(config) {
  config.shifts.push({ hours: 8, out: -1, span: 1, weekend: false });
  config.plant = {
    clean: [
      [
        [0, 0.75],
        [1, 0],
      ],
      [
        [0, 0.5],
        [0.75, 0],
      ],
      [
        [0, 0.25],
        [0.25, 0],
      ],
      [
        [0, 0],
        [0, 0],
      ],
    ],
    cleaners: 1,
    crew: 5,
    needs: [1, 2, 2, 1],
  };
  config.mats.forEach((mat, m) => {
    if (MATERIALS[m].finished) {
      for (const version of mat.versions) {
        version.ops[0].alt = { line: 3, rate: Math.round(version.ops[0].rate * 0.4), setup: 0.25 };
      }
    }
  });
}

/**
 * Stage 4: bulk is made in batches that stay in quarantine until their test is over, every so
 * many batches one fails, and every so many vials one is rejected and made again.
 */
function addQuality(config) {
  config.plant.crew = 6;
  // The vessel is cleaned after every batch, also between two of the same medicine.
  config.plant.clean[0] = [
    [0.25, 0.75],
    [1, 0.25],
  ];
  config.quality = {
    most: 320, // grams per batch
    least: 80,
    hours: 4, // from the end of the batch to the result of its test
    failEvery: 5,
    onFail: "Rework",
    reworkHours: 6,
    rejectEvery: 40,
    allowance: 2.5, // percent of extra components the plan expects for rejects
  };
  for (const m of [2, 8]) {
    config.mats[m].make = 2; // the test takes part of a day
  }
}

/**
 * Stage 5: the site around the lines. One door, a dock with few places, forklifts that move one
 * pallet at a time, customer trucks with fixed hours, technicians, a power connection and prices.
 * Bought materials get a store of their own here. Hours of a day are clock hours; `pallet` and
 * `limits` have one entry per material, `after` and `needs` one per line.
 */
function addSite(config) {
  config.shifts.forEach((shift) => (shift.hours = 10));
  config.limits = config.mats.map(
    (_, m) => ({ 0: 160, 3: 800, 4: 4800, 5: 960, 6: 200, 9: 400, 10: 640 })[m] ?? config.limits[m],
  );
  config.site = {
    lanes: 8, // pallet places on the dock
    pallet: [40, 0, 0, 200, 600, 240, 40, 0, 0, 100, 160], // vials and bulk stay on the lines
    forklifts: 1,
    minutes: 6, // per move
    hours: [6, 18], // dock and technicians
    // A regular truck at `come`, a booked second one at `extra`. `missed`: days the regular one stays away.
    pickup: { come: 15, stay: 1.5, extra: 8, room: 8, missed: [9, 10] },
    // `early`: days before the due day on which customers accept goods
    delivery: { drive: 3, window: [7, 20], early: 1 },
    returns: { every: 25, days: 2 }, // every so many pallets, one comes back
    // Running hours until a line stops for repair, 0 for never; hours of a repair and of a planned service.
    repair: { teams: 1, after: [0, 40, 40, 0], hours: 4, service: 1.5 },
    power: { limit: 70, needs: [30, 25, 15, 5] }, // kW
    rates: {
      wage: 28, // per person and hour
      kwh: 0.25,
      kw: 4, // of the connection, per working day
      forklift: 120, // per working day, as the next one
      team: 160,
      repair: 350,
      service: 90,
      truck: 180,
      extra: 260,
      room: 0.12, // per rented place and day
      hold: 0.04, // per pack in stock and day
      late: 1.5, // per late pack and day
      missing: 8, // per pack not delivered at the end
      returned: 4, // per pack
    },
  };
}

/**
 * Who buys: a price per pack, and what a late pack costs per day and an undelivered one at the end. These
 * replace the two rates of the site. `site.rank` says who gets packs first; at first nobody goes before
 * another, so the oldest due day decides.
 */
function addCustomers(config) {
  config.customers = [
    { price: { 0: 24, 6: 19 }, late: 4, missing: 16 }, // the hospital group fines every late pack
    { price: { 0: 31, 6: 25 }, late: 0.5, missing: 4 }, // clinics pay well and wait
    { price: { 0: 25, 6: 20 }, late: 1, missing: 8 },
  ];
  config.site.rank = [1, 1, 1];
}

/**
 * Stage 6: the customers, suppliers and breakdowns of a month nobody knows beforehand. The plan has only a
 * forecast, which is right on average; the real orders come in a few days ahead. Lines no longer stop after
 * so many running hours: the breakdown is drawn too, so that every plan meets the same one.
 * Returns the config in future 1.
 */
function addWorld(config, addOrder) {
  const weekly = [
    // product, day of the week, packs
    [0, 1, 210],
    [0, 3, 250],
    [0, 4, 240],
    [6, 2, 90],
    [6, 4, 100],
  ];
  const busy = [0.9, 1, 1.15, 0.95]; // per week
  const demand = busy
    .flatMap((share, week) => weekly.map(([m, day, qty]) => [m, week * 7 + day, Math.round(qty * share)]))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // In place: addOrder writes into this list.
  config.orders.splice(0, Infinity, ...config.orders.filter(({ type }) => type > 1));
  demand.forEach(([m, day, qty]) => addOrder(1, m, day, qty));
  for (const m of [0, 6]) {
    Object.assign(config.mats[m], { back: 2, ahead: 2 });
  }
  config.site.repair.after = [0, 0, 0, 0];
  const dial = {
    demand,
    swing: 35, // percent, one order
    level: 10, // percent, all orders of a product
    notice: [2, 7], // days before the due day
    gapOf: [4], // empty vials
    gapChance: [60, 20], // percent per week, supplier A and B
    gapDays: [3, 5],
    gapFrom: 1, // the first week is calm
    stops: 1,
    missed: 1,
    ...(config.customers && { customers: [45, 25, 30] }), // percent of the orders
  };
  return withWorld(config, drawWorld(dial, 1));
}
