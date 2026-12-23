// The four runs printed on page 2 of docs/Lineworks-Factory-Plan.pdf.
import assert from "node:assert/strict";
import { test } from "node:test";
import { simulate } from "../src/engine/simulate.js";
import { workedExample } from "./helpers.js";

const clock = (time) => new Date(Math.round(time) * 1000).toISOString().slice(11, 19);

for (const [lot, cartons, stop, shipped, buffer] of [
  ["EX", 0, "09:24:20", 40, 720],
  ["FX", 0, "09:24:20", 40, 720],
  ["EX", 180, null, 120, 0],
  ["FX", 180, null, 120, 480],
]) {
  test(`${lot} lots with ${cartons} cartons`, () => {
    const run = simulate(workedExample({ lot, cartons }));
    const block = run.des.blocks.find((period) => period.l === 1 && period.d === 0);
    const out = run.events.filter((event) => event.d === 0 && event.why === "Shipped");
    assert.equal(block ? clock(block.a) : null, stop, "first filler stop");
    assert.equal(-out.reduce((total, event) => total + event.q, 0), shipped, "packs shipped on day 1");
    assert.equal(run.snap[0].stock[1], buffer, "bottles stored at the end of day 1");
  });
}
