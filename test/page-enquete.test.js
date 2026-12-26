// The investigation in a browser: a whole case, and nothing that gives it away before the end.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES } from "../src/enquete/causes.js";
import { makeCase } from "../src/enquete/draw.js";
import { cutOff, open } from "./page.js";

const SEED = 7;
const BOXES = "#enquete .enqbody, #enquete .enqbar, #enquete table";

async function begin(t, width) {
  const app = await open(t, width);
  await app.page.evaluate(
    (seed) => localStorage.setItem("lineworks.enquete", JSON.stringify({ seed, level: "detective" })),
    SEED,
  );
  await app.close();
  await app.press("scenarios");
  await app.press("enquete");
  await app.page.waitForSelector("#enquete:not(.busy) .week", { timeout: 60000 });
  const press = (deed) => app.page.locator(`#enquete [data-enq="${deed}"]`).first().click();
  return { ...app, press, html: () => app.page.evaluate(() => document.querySelector("#enquete").outerHTML) };
}

test("a case is played to its end, and says nothing before", async (t) => {
  const { answer } = await makeCase(SEED, undefined, "detective");
  const app = await begin(t, 1440);
  const { page, press } = app;
  const before = await page.evaluate(() => localStorage.getItem("lineworks.5"));
  const spoilers = CAUSES.flatMap(({ truth, lesson, sap }) => [truth, lesson, sap]);
  for (const tab of [
    "plan",
    "week:3",
    "case",
    "check",
    "records",
    "record:log",
    "record:recipes",
    "record:orders",
    "tab:accuse",
  ]) {
    await press(tab.includes(":") ? tab : "tab:" + tab);
    const html = await app.html();
    assert.ok(!spoilers.some((text) => html.includes(text)), tab);
    assert.doesNotMatch(html, /undefined|NaN|\[object/, tab);
  }
  assert.match(await page.evaluate(() => document.querySelector(".enqtabs").innerText), /Plan\s+Case/);
  const max = await page.evaluate(() => Number(document.querySelector(".enqseek").max));
  assert.equal(
    Math.floor(max / 86400),
    Math.floor((await makeCase(SEED, undefined, "detective")).now / 86400),
    "no way into the future",
  );

  // The system's figures over the plant are all beliefs, until a check says more.
  const pins = (kind) => page.locator(`#enquete .boardchip.pin${kind}`).count();
  assert.equal(await pins(""), 0, "nothing marked before the player did anything");
  await press("pins");
  assert.equal(await pins(".ghost"), await pins(""));
  assert.ok((await pins("")) >= 14);

  await press("pins");
  // Walking along with somebody costs nothing, and the truck shows its paper.
  await press("tab:check");
  await press("follow:magda");
  await page.waitForSelector("#enquete .lifechip.person");
  await press("play");
  await press("tab:records");
  await press("record:gate");
  await press("delivery:0");
  assert.match(
    await page.evaluate(() => document.querySelector(".lifechip.gate").innerText),
    /Paper: .* kg\nScale: .* kg/,
  );
  assert.equal(await page.locator("#enquete .counter").count(), 4);
  await press("tab:check");
  assert.match(await page.evaluate(() => document.querySelector(".left").innerText), /^3 of 3/);
  await press("pins");

  // Three checks, then no more. The page can be closed in between.
  await press("tab:check");
  await press("pick:line:1");
  await press("do:time:1");
  await press("do:weigh:1");
  await press("pick:store:5");
  await press("do:count:5");
  await press("pick:store:4");
  assert.equal(await page.locator('[data-enq="do:count:4"]').isDisabled(), true);
  await page.waitForFunction(
    () => document.querySelectorAll("#enquete .boardchip.pin:not(.ghost)").length === 2,
  );
  const kept = await page.evaluate(() => localStorage.getItem("lineworks.enquete"));
  assert.deepEqual(Object.keys(JSON.parse(kept)), ["seed", "level", "checks", "seen", "guess", "done"]);
  assert.ok(!CAUSES.some(({ key }) => kept.includes(`"${key}"`)));

  await press("tab:accuse");
  assert.equal(await page.locator('[data-enq="accuse"]').isDisabled(), true);
  const wrong = answer.place === "store:9" ? "store:10" : "store:9";
  await page.selectOption("[data-guess=place]", wrong);
  await page.locator('input[name=how][value="late"]').check();
  await page.locator('input[name=dry][value="0"]').check();
  await page.locator("input[name=next]").first().check();
  await press("accuse");
  const text = await page.evaluate(() => document.querySelector(".truth").innerText);
  assert.match(text, /It was somewhere else/);
  assert.ok(text.includes(answer.cause.truth));
  assert.deepEqual(await cutOff(page, BOXES), []);

  // The next one, on another level.
  await press("another:apprentice");
  await page.waitForSelector("#enquete:not(.busy) .week", { timeout: 60000 });
  assert.match(await page.evaluate(() => document.querySelector(".enqnumber").textContent), /Apprentice$/);

  // The game below was not touched, and has its keys back.
  await press("leave");
  assert.equal(await page.evaluate(() => localStorage.getItem("lineworks.5")), before);
  assert.equal(await page.evaluate(() => document.querySelector("main").inert), false);
  assert.deepEqual(app.errors, []);
});

test("the case file fits a phone", async (t) => {
  const { page, press, errors } = await begin(t, 390);
  for (const deed of [
    "week:1",
    "tab:case",
    "tab:check",
    "pick:store:3",
    "tab:records",
    "record:log",
    "record:recipes",
    "record:orders",
    "record:gate",
    "tab:accuse",
  ]) {
    await press(deed);
    assert.deepEqual(await cutOff(page, BOXES), [], deed);
  }
  assert.deepEqual(errors, []);
});
