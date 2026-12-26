// The built page in a real browser: plans played in many futures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { open, saved, studyText } from "./page.js";

/** Plan the month with a buffer on the empty vials as the current plan. */
async function withBuffer(app) {
  await app.scene(8);
  await app.press("tab:0");
  await app.press("materials");
  await app.press("choose:4");
  await app.press("pick:mats.4.mrp:DD");
  await app.press("run");
  await app.close();
  await app.press("view:3");
}
const played = (app) =>
  app.page.waitForFunction(() => document.querySelectorAll(".futures button").length, null, {
    timeout: 60000,
  });

test("plans are played in ten futures while the page is used, and one future can be opened", async (t) => {
  const app = await open(t);
  await withBuffer(app);
  assert.match(await studyText(app), /Empty vial: Buffer instead of Demand/);
  await app.press("futureCount:0");
  await app.press("playStudy");
  await app.page.waitForFunction(() =>
    /Run [3-9] of 20/.test(document.querySelector("#studyProgress")?.innerText),
  );
  await app.press("stopStudy");
  assert.match(await studyText(app), /Stopped after \d+ of 20 runs/);
  assert.doesNotMatch(await studyText(app), /points|Better|Worse/, "no verdict before the end");
  await app.press("continueStudy");
  await app.press("view:0"); // another screen, and the clock runs
  await app.press("play");
  await app.page.waitForFunction(
    () => /futures are played/.test(document.querySelector("#toast").innerText),
    null,
    { timeout: 60000 },
  );
  await app.press("view:3");
  await played(app);
  assert.equal(await app.page.locator(".futures button").count(), 10);
  assert.match(await studyText(app), /The true difference is probably|could go either way/);
  await app.healthy("the result");

  await app.press("future:1:6");
  assert.match(await app.dialog(), /Future 7/);
  await app.press("openFuture:1:6");
  assert.equal(await app.dialog(), "", "the dialog has gone");
  const { pool, game, base } = await saved(app);
  assert.equal(pool[game.opening].world.seed, 7);
  assert.deepEqual(pool[base.opening].world, pool[game.opening].world);
  assert.deepEqual(pool[base.opening].site.pickup, pool[game.opening].site.pickup);
  assert.equal(pool[base.opening].mats[4].mrp, "PD");
  assert.equal(pool[game.opening].mats[4].mrp, "DD");
  assert.equal(await app.page.locator(".futures button").count(), 10, "the study is still about these plans");
  await app.healthy("future 7");
});

test("without a worker the page plays the futures itself", async (t) => {
  const app = await open(t);
  await app.page.evaluate(() => {
    window.Worker = function () {
      throw Error("not here");
    };
  });
  await withBuffer(app);
  await app.press("futureCount:0");
  await app.press("playStudy");
  await played(app);
  await app.healthy("played on the page");
});

test("a kept plan and the month plan survive a reload, and month 1 goes into the edits", async (t) => {
  const app = await open(t);
  await withBuffer(app);
  await app.press("keepPlan");
  await app.press("tab:1");
  await app.press("months");
  const type = async (at, value) => {
    await app.page.fill(`[data-month="${at}"]`, String(value));
    await app.page.keyboard.press("Tab");
  };
  const load = () => app.page.evaluate(() => document.querySelector("#monthPlan").innerText);
  await type("3:hours", 14);
  await type("0:volume", 26000);
  assert.match(await load(), /Packing 109% in week 3/);
  await type("2:make", 25000);
  await app.healthy("the month plan");
  await app.press("publishMonth");
  await app.press("run");
  await app.close();
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  const { pool, game, policies, months } = await saved(app);
  const vials = pool[game.opening].orders
    .filter(({ type: kind }) => kind === 1)
    .reduce((sum, { m, q }) => sum + q * (m ? 4 : 6), 0);
  assert.ok(Math.abs(vials - 26000) < 12, `${vials} vials`);
  assert.equal(policies.length, 1);
  assert.deepEqual([months[2].hours, months[1].make, months[0].make], [14, 25000, null]);
  await app.press("view:3");
  assert.match(await studyText(app), /Plan C/);
  await app.press("dropPlan:0");
  assert.doesNotMatch(await studyText(app), /Plan C/);
  await app.press("scenarios");
  await app.press("scene:0");
  await app.act("sceneNow:0");
  await app.close();
  assert.equal((await saved(app)).months, undefined, "another scenario starts without them");
  await app.healthy("back in the sandbox");
});

test("the choices after a missed truck can be checked from almost equal starts", async (t) => {
  const app = await open(t, 390);
  await app.scene(7);
  await app.press("goal");
  await app.press("waysMiss");
  await app.page.waitForSelector('#nearby [data-action="nearby"]', { timeout: 20000 });
  await app.press("nearby");
  await app.page.waitForFunction(() => /Run [3-9] of 80/.test(document.querySelector("#nearby").innerText));
  assert.doesNotMatch(await app.page.evaluate(() => document.querySelector("#nearby").innerText), /Best/);
  await app.page.waitForSelector("#nearby table", { timeout: 90000 });
  const text = await app.page.evaluate(() => document.querySelector("#nearby").innerText);
  assert.match(text, /From 20 almost equal starts/);
  assert.match(text, /Best on average: Both/);
  await app.healthy("nearby starts");
});
