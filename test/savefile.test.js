import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";

const opening = prepareConfig(createScenario());
const replans = Array.from({ length: 50 }, (_, k) => {
  const config = structuredClone(opening);
  config.mats[0].ss = k;
  return { t: k * 40000, type: "replan", config };
});
const game = {
  opening,
  decisions: [
    { t: 0, type: "place", orders: ["PK420-D03-1"] },
    { t: 0, type: "move", order: "PK420-D04-1", d: 9, q: 240 },
    { t: 0, type: "reject", orders: ["PK420-D05-1"] },
    ...replans,
  ],
};
const checkpoints = Array.from({ length: 56 }, (_, k) => ({
  t: k * 40000,
  opening,
  decisions: game.decisions.slice(0, k),
  fingerprint: "a" + k,
}));
const all = { game, base: { opening, decisions: [] }, checkpoints };
const file = () => JSON.parse(JSON.stringify(packGames(all)));

test("a saved game comes back unchanged", () =>
  assert.deepEqual(unpackGames(file()), { ...all, imports: [] }));

test("a full month with two replans and two checkpoints a day fits in the browser", () => {
  assert.ok(JSON.stringify(packGames(all)).length < 1_000_000);
});

test("a version 4 file still loads, as a game without decisions", () => {
  const config = createScenario(1);
  const saved = unpackGames(JSON.parse(JSON.stringify({ v: 4, config, base: config })));
  assert.deepEqual(saved.game.decisions, []);
  assert.equal(saved.game.opening.scene, 1);
  assert.ok(saved.game.opening.orders.every((line) => line.id));
});

test("damaged and malicious files are refused", () => {
  const bad = {
    "no switches": (saved) => delete saved.pool[saved.game.opening].manual,
    "no store limits": (saved) => delete saved.pool[saved.game.opening].limits,
    "markup in a line id": (saved) => (saved.pool[saved.game.opening].orders[0].id = "<img onerror=x>"),
    "markup in an order number": (saved) => (saved.pool[saved.game.decisions[0]].orders = ["<b>"]),
    "markup in a fingerprint": (saved) => (saved.checkpoints[0].fingerprint = "<b>"),
    "a line id used twice": ({ pool, game: { opening: k } }) => (pool[k].orders[1].id = pool[k].orders[0].id),
    "a counter behind its ids": (saved) => (saved.pool[saved.game.opening].lastLine = 1),
    "a checkpoint after day 28": (saved) => (saved.checkpoints[0].t = 1e9),
    "decisions out of order": (saved) => saved.game.decisions.reverse(),
    "an unknown decision": (saved) => (saved.pool[saved.game.decisions[0]].type = "constructor"),
    "an unknown field": (saved) => (saved.pool[saved.game.decisions[0]].extra = 1),
    "a missing pool entry": (saved) => (saved.game.opening = 999),
    "no checkpoints": (saved) => (saved.checkpoints = null),
  };
  for (const [name, damage] of Object.entries(bad)) {
    const saved = file();
    damage(saved);
    assert.throws(() => unpackGames(saved), undefined, name);
  }
  for (const saved of [null, {}, { v: 5 }, { v: 6 }, []]) assert.throws(() => unpackGames(saved));
});

test("a two-flavour game is saved and comes back; mismatched materials are refused", () => {
  const opening = prepareConfig(createScenario(4));
  Object.assign(opening.mats[0], { mrp: "M0", weeks: [600, 700, 800, 500] });
  const mixed = { opening, decisions: [] };
  const packed = () => JSON.parse(JSON.stringify(packGames({ game: mixed, base: mixed, checkpoints: [] })));
  assert.deepEqual(unpackGames(packed()).game, mixed);
  const bad = {
    "lemon materials in an orange scenario": (config) => (config.scene = 0),
    "a missing material": (config) => config.mats.pop(),
    "a limit on bought material": (config) => (config.limits[4] = 5),
    "no limit on lemon bottles": (config) => (config.limits[7] = null),
    "a recipe that uses itself": (config) => (config.mats[7].versions[0].bom[0].m = 7),
    "a recipe that uses its own product": (config) => (config.mats[8].versions[0].bom[0].m = 1),
    "a weekly schedule on a component": (config) =>
      Object.assign(config.mats[1], { mrp: "M0", weeks: [1, 1, 1, 1] }),
    "a weekly schedule without quantities": (config) => (config.mats[6].mrp = "M0"),
    "a week too few": (config) => (config.mats[6].weeks = [1, 2, 3]),
    "a broken weekly quantity": (config) => (config.mats[6].weeks = [1, 2, 3, "4"]),
    "an unknown material": (config) => (config.orders[0].m = 11),
    "a broken material number": (config) => (config.orders[0].m = 0.5),
  };
  for (const [name, damage] of Object.entries(bad)) {
    const saved = packed();
    damage(saved.pool[saved.game.opening]);
    assert.throws(() => unpackGames(saved), undefined, name);
  }
});

test("decisions made together stay together in a file", () => {
  const opening = prepareConfig(createScenario(5));
  const decisions = [0, 1].map((line) => ({ t: 36000, type: "sequence", line, orders: [], group: 1 }));
  const game = { opening, decisions };
  const saved = JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(saved).game.decisions, decisions);
  saved.pool.find((entry) => entry.group).group = "<b>";
  assert.throws(() => unpackGames(saved));
});
