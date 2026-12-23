// Stage 2, first part: forecast consumption windows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const DAY = 86400;
/** Six-packs only: `lines` are [type, day, quantity], type 0 for sales and 1 for forecasts. */
function plant(lines, window = {}) {
  const config = createScenario();
  config.orders = lines.map(([type, d, q]) => ({ type, m: 0, d, q, locked: true }));
  Object.assign(config.mats[0], window);
  return prepareConfig(config);
}
const net = (run) => run.req.filter((need) => need.why === "Net forecast").map((need) => [need.d, need.q]);
const total = (run) => run.gross[0].reduce((sum, qty) => sum + qty, 0);
const FRIDAY = 4;
const MONDAY = 7;

test("a sale moved across a week boundary consumes its forecast once", () => {
  const forecast = [1, FRIDAY, 100];
  const before = runFactory(plant([forecast, [0, FRIDAY, 60]], { back: 3 }));
  const after = runFactory(plant([forecast, [0, MONDAY, 60]], { back: 3 }));
  assert.deepEqual(net(before), [[FRIDAY, 40]]);
  assert.deepEqual(net(after), [[FRIDAY, 40]]);
  assert.equal(total(after), 100);
  const noWindow = runFactory(plant([forecast, [0, MONDAY, 60]]));
  assert.equal(total(noWindow), 160);
});

test("the same holds when the sale moves during the run, also after the forecast day", () => {
  const config = plant(
    [
      [1, FRIDAY, 100],
      [0, FRIDAY, 60],
    ],
    { back: 3 },
  );
  const moved = structuredClone(config);
  moved.orders[1].d = MONDAY;
  const early = { t: DAY, type: "replan", config: moved };
  const again = { t: 6 * DAY, type: "replan", config: moved };
  const open = (decisions, t) =>
    runFactory(config, { decisions, capture: [t] }).captured[0].state.requirements;
  const forecastLeft = (needs, from) =>
    needs.filter((need) => need.why === "Net forecast" && need.d >= from).map((need) => need.q);
  assert.deepEqual(forecastLeft(open([early], DAY), 1), [40]);
  assert.deepEqual(forecastLeft(open([early, again], 6 * DAY), 6), []);
});

test("own day first, then earlier, then later, the nearest first, within the window", () => {
  const lines = [
    [1, 1, 50],
    [1, 3, 50],
    [1, 4, 50],
    [1, 5, 50],
    [1, 9, 50],
  ];
  const left = (sold, window) => net(runFactory(plant([...lines, [0, 4, sold]], window)));
  const window = { back: 2, ahead: 1 };
  assert.deepEqual(left(80, window), [
    [1, 50],
    [3, 20],
    [5, 50],
    [9, 50],
  ]);
  assert.deepEqual(left(120, window), [
    [1, 50],
    [5, 30],
    [9, 50],
  ]);
  assert.deepEqual(left(500, window), [
    [1, 50],
    [9, 50],
  ]);
});

test("a sale does not take the forecast that another sale needs on its own day", () => {
  const run = runFactory(
    plant(
      [
        [1, 3, 50],
        [0, 3, 50],
        [0, 4, 30],
      ],
      { back: 5, ahead: 5 },
    ),
  );
  assert.deepEqual(net(run), []);
  assert.equal(total(run), 80);
});

test("demand links show what is left of each forecast", () => {
  const run = runFactory(
    plant(
      [
        [1, FRIDAY, 400],
        [0, MONDAY, 60],
      ],
      { back: 3 },
    ),
  );
  const linked = run.orders
    .filter((order) => order.m === 0)
    .flatMap((order) => order.covers)
    .filter((piece) => piece.id === "FC-1")
    .reduce((sum, piece) => sum + piece.q, 0);
  assert.ok(linked > 0 && linked <= 340, String(linked));
});
