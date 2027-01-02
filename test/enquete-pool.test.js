// Cases are drawn beside the page, several attempts at once. That must not change which case a number has.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeCase, packCase, unpackCase } from "../src/enquete/draw.js";
import { open } from "./page.js";

/** What a player can see or learn of a case, as text. */
const printOf = ({ run, honest, ...rest }) =>
  JSON.stringify([rest, run.sales, run.snap, run.des.events, run.config.hidden, honest.kpi]);

test("a case is the same after the way from the worker to the page", async () => {
  for (const level of ["apprentice", "detective"]) {
    const found = await makeCase(3, undefined, level);
    const sent = unpackCase(structuredClone(packCase(found)));
    assert.deepEqual(JSON.parse(printOf(sent)), JSON.parse(printOf(found)));
  }
});

test("the page draws the same case with workers and without them", async (t) => {
  const [seed, level] = [43, "planner"]; // not good at the first attempt
  const { first } = await makeCase(seed, undefined, level);
  const letters = [];
  for (const hasWorkers of [true, false]) {
    const app = await open(t);
    await app.page.addInitScript(
      ([seed, level, hasWorkers]) => {
        localStorage.setItem("lineworks.enquete", JSON.stringify({ v: 2, seed, level }));
        window.made = 0;
        const Real = window.Worker;
        window.Worker = class extends Real {
          constructor(...of) {
            if (!hasWorkers) {
              throw Error("no workers here");
            }
            super(...of);
            window.made++;
          }
        };
      },
      [seed, level, hasWorkers],
    );
    await app.page.reload(); // the page begins to draw soon after it opens
    await app.page.waitForSelector("#seek");
    await app.close();
    await app.press("scenarios");
    await app.press("enquete");
    await app.page.waitForSelector("#enquete:not(.busy) .week", { timeout: 60000 });
    assert.equal((await app.page.evaluate(() => window.made)) > 0, hasWorkers);
    await app.page.locator('#enquete [data-enq="tab:case"]').first().click();
    letters.push(await app.page.evaluate(() => document.querySelector(".enqbody").innerText));
    assert.ok(first.every(({ id }) => letters.at(-1).includes(id)));
    assert.deepEqual(app.errors, []);
  }
  assert.equal(letters[0], letters[1]);
});
