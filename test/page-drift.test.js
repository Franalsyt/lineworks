// "System and floor" in a real browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { driftMonth } from "../src/engine/drift.js";
import { open } from "./page.js";

test("a month of drift is played from the brief to what really happened", async (t) => {
  const app = await open(t);
  await app.press("scenarios");
  await app.press("drift");
  assert.match(await app.dialog(), /one store loses far more than is booked[\s\S]*Never counted/);
  await app.close();
  await app.healthy("after the brief");

  await app.clock(7, 12 * 3600);
  await app.press("twin");
  await app.press("count:5");
  assert.equal(await app.decisions(), 1);
  await app.press("twin");
  assert.match(await app.dialog(), /Count done D08 · 13:00/);
  assert.doesNotMatch(await app.dialog(), /What really happened/);
  await app.close();
  await app.clock(7, 13 * 3600 + 60);
  await app.press("twin");
  assert.match(await app.dialog(), /missing|the record was right/);
  await app.close();

  for (const view of [1, 2, 3, 4, 0]) {
    await app.press("view:" + view);
    await app.healthy("view " + view);
    assert.doesNotMatch(await app.page.evaluate(() => document.body.innerText), /Unseen/);
  }
  await app.press("twin");
  await app.press("twinEnd");
  assert.match(await app.dialog(), /What really happened[\s\S]*If every record had been right\s+95\.2%/);
  await app.healthy("at the end");
});

test("a kept month opens again, can be reset, and leads back to a scenario", async (t) => {
  const app = await open(t, 420, driftMonth(7));
  assert.match(await app.page.evaluate(() => document.querySelector("#scene").innerText), /System and floor/);
  await app.press("reset");
  await app.press("driftNow:7");
  assert.match(await app.dialog(), /System and floor/);
  await app.close();
  await app.press("scenarios");
  await app.press("scene:1");
  assert.match(await app.dialog(), /Rush order[\s\S]*Service goal/);
  await app.healthy("back in Rush order");
});
