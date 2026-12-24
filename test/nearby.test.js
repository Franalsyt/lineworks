import assert from "node:assert/strict";
import { test } from "node:test";
import { compareNearby, nearbyStarts } from "../src/engine/nearby.js";
import { VERDICTS } from "../src/engine/study.js";
import { siteOpening } from "./helpers.js";

test("twenty starts differ from the game in the packs of day 1 only, and never go below nothing", () => {
  for (const [stock, least] of [
    [30, 20],
    [3, 0],
  ]) {
    const opening = siteOpening((config) => (config.mats[0].stock = stock));
    const starts = nearbyStarts(opening);
    const stocks = starts.map(({ mats }) => mats[0].stock);
    assert.equal(new Set(stocks).size, 20);
    assert.equal(Math.min(...stocks), least);
    assert.ok(!stocks.includes(stock));
    for (const start of starts) {
      start.mats[0].stock = stock;
      assert.deepEqual(start, opening);
    }
  }
});

test("the best on average is named, and a start that one choice cannot play counts for none", () => {
  const cards = (list) => list.map((service) => service && { service, late: 100 - service });
  const nothing = { name: "As now", cards: cards([70, 70, 70, 70, 70, 70, 70]) };
  const truck = { name: "Truck", cards: cards([90, 91, 92, 91, 90, 92, null]) };
  const storage = { name: "Storage", cards: cards([95, 80, 81, 80, 79, 81, 99]) };
  const result = compareNearby([nothing, truck, storage], 90);
  assert.equal(result.count, 6);
  assert.deepEqual([result.best.name, result.second.name], ["Truck", "Storage"]);
  assert.equal(result.best.reached, 6);
  assert.equal(result.rows[2].reached, 1);
  assert.deepEqual([result.rows[2].low, result.rows[2].high], [79, 95]);
  assert.equal(result.word, VERDICTS.better);
  assert.equal(compareNearby([{ name: "a", cards: [null, null] }, truck], 90), null);
});
