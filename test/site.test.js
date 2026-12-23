// Stage 5: the site around the lines. Deliveries wait in the yard until a forklift can store them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runFactory } from "../src/engine/simulate.js";
import { DAY, HOUR } from "./checks.js";
import { siteOpening } from "./helpers.js";

const TEN = 2 * DAY + 10 * HOUR;

test("opening stock has to fit in its store", () => {
  assert.throws(
    () => siteOpening(({ mats }) => (mats[4].stock = 4801)),
    /^Error: The opening stock of Empty bottle does not fit in its store\. Enter 4,800 or less\.$/,
  );
  assert.ok(siteOpening(({ mats }) => (mats[4].stock = 4800)));
});

test("a replan may change the forklifts and technicians, and nothing else about the site", () => {
  const replan = (change) =>
    runFactory(siteOpening(), { decisions: [{ t: TEN, type: "replan", config: siteOpening(change) }] });
  const more = replan(({ site }) => {
    site.forklifts = 2;
    site.repair.teams = 2;
  });
  assert.equal(more.config.site.forklifts, 2);
  const fixed = {
    "a truck hour": ({ site }) => (site.pickup.come = 14),
    "a missed truck": ({ site }) => (site.pickup.missed = [9]),
    "a dock place": ({ site }) => site.lanes++,
    "the power": ({ site }) => (site.power.limit = 100),
    "a price": ({ site }) => (site.rates.truck = 0),
    "a length of repair": ({ site }) => (site.repair.hours = 2),
    "no site at all": (config) => delete config.site,
  };
  for (const [name, change] of Object.entries(fixed)) {
    assert.throws(
      () => replan(change),
      /^Error: Trucks, dock, power and prices are fixed once the plant runs\. Run MRP from day 1 to change it\.$/,
      name,
    );
  }
});
