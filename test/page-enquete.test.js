// The investigation in a browser: a whole case, and nothing that gives it away before the end.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES } from "../src/enquete/causes.js";
import { makeCase } from "../src/enquete/draw.js";
import { MEASURES, PAGES, freshSaga } from "../src/enquete/adler.js";
import { proofOf } from "../src/enquete/checks.js";
import { cutOff, open } from "./page.js";

const SEED = 7;
const BOXES = "#enquete .enqbody, #enquete .enqbar, #enquete table";

async function begin(t, width, { seed = SEED, level = "detective", saga = null } = {}) {
  const app = await open(t, width);
  await app.page.evaluate(
    ([seed, level, saga]) => {
      localStorage.setItem("lineworks.enquete", JSON.stringify({ v: 2, seed, level }));
      if (saga) {
        localStorage.setItem("lineworks.enquete.file", JSON.stringify(saga));
      }
    },
    [seed, level, saga],
  );
  await app.page.reload(); // the page chooses its first case soon after it opens
  await app.page.waitForSelector("#seek");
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
  const { opening } = await makeCase(SEED, undefined, "detective");
  // Nothing is marked before the player did anything, but for what the board has filled in.
  assert.equal(await pins(""), opening.kind === "suspect" ? 1 : 0);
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
  assert.deepEqual(Object.keys(JSON.parse(kept)), [
    "v",
    "seed",
    "level",
    "checks",
    "seen",
    "guess",
    "done",
    "report",
    "mood",
  ]);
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

test("a solved case goes into the report, and the story goes on to its end", async (t) => {
  const [seed, level] = [11, "planner"];
  const theCase = await makeCase(seed, undefined, level);
  const { answer } = theCase;
  const fit = Object.keys(MEASURES).find((key) => MEASURES[key][1] === answer.how);
  const reports = Array.from({ length: 5 }, () => ({
    way: "system",
    who: "ilse",
    how: "slow",
    isFit: true,
    place: "Filling",
  }));
  const saga = { ...freshSaga(), reports, said: Object.fromEntries(PAGES.map(({ who }, k) => [k, who])) };
  const app = await begin(t, 390, { seed, level, saga });
  const { page, press } = app;
  const body = () => page.evaluate(() => document.querySelector(".enqbody").innerText);
  assert.match(await page.evaluate(() => document.querySelector(".enqsaga").textContent), /5\/6/);
  await press("tab:case");
  assert.match(await body(), /On your desk/);

  // The last change took an evening, and whoever was not named talks.
  await press("tab:check");
  await press("pick:" + answer.place);
  await press("do:" + proofOf(answer));
  await press("pick:line:0");
  assert.match(await body(), /Ask Ilse \(free\)/);
  await press("tab:accuse");
  await page.selectOption("[data-guess=place]", answer.place);
  await page.locator(`input[name=how][value="${answer.how}"]`).check();
  await page.locator(`input[name=dry][value="${answer.dry.lines[0] ?? "none"}"]`).check();
  await page.locator(`input[name=next][value="${answer.next}"]`).check();
  await press("accuse");
  assert.match(await body(), /4 of 4 right/);
  assert.ok(!(await body()).includes(answer.cause.lesson), "the lesson would say which change is right");
  await page.locator('input[name=way][value="system"]').check();
  assert.equal(await page.locator('[data-enq="report"]').isDisabled(), true);
  await page.selectOption("[data-measure]", fit);
  assert.deepEqual(await cutOff(page, BOXES), []);
  await press("report");
  assert.match(await body(), /The change fits/);
  assert.ok((await body()).includes(answer.cause.lesson));

  // All six names were right, so all are certain. Two questions, and then the end.
  await press("tab:file");
  assert.equal(await page.locator(".posting.sure").count(), 6);
  assert.deepEqual(await cutOff(page, BOXES), []);
  await page.locator('input[name=saga-who][value="many"]').check();
  await page.locator('input[name=saga-why][value="fear"]').check();
  await press("close-file");
  const top = await page.evaluate(() => document.querySelector(".ending").getBoundingClientRect().top);
  assert.ok(top > 0 && top < 450, "the button stood far below, and the ending opens in view: " + top);
  await press("login:close");
  assert.match(await body(), /1 of 6 endings/);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("lineworks.enquete.file")));
  assert.deepEqual([kept.end, kept.last, kept.reports.length], ["table", "close", 6]);

  // It is still there after a reload.
  await app.page.reload();
  await page.waitForSelector("#seek");
  await app.close();
  await app.act("scenarios");
  await app.act("enquete");
  await page.waitForSelector("#enquete:not(.busy) .truth", { timeout: 60000 });
  assert.match(await body(), /The change fits/);
  await press("tab:file");
  assert.match(await body(), /1 of 6 endings/);
  assert.deepEqual(await cutOff(page, BOXES), []);
  assert.deepEqual(app.errors, []);
});
