// Opens the built page in a real browser, for the tests in page-*.test.js. They are split over files,
// because node runs files side by side and GitHub deals them out over machines.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before } from "node:test";
import { chromium } from "playwright-core";
import { packGames } from "../src/ui/savefile.js";

const PAGE = new URL("../dist/Lineworks.html", import.meta.url).href;
const LOCAL = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium";
let browser;
before(async () => {
  const which = existsSync(LOCAL) ? { executablePath: LOCAL } : { channel: "chrome" };
  // Without 3D the plant shows its plain fallback; the screens are the same.
  browser = await chromium.launch({ ...which, args: ["--disable-gpu", "--disable-3d-apis"] });
});
after(() => browser?.close());

/** Opens the page, with a kept game if there is one. act("view:1") presses a button by its action, seen or not. */
export async function open(t, width = 1440, opening = null) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (opening) {
    const game = { opening, decisions: [] };
    const session = JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [] }));
    await page.goto(PAGE);
    await page.evaluate((text) => localStorage.setItem("lineworks.5", text), session);
  }
  await page.goto(PAGE);
  await page.waitForSelector("#seek");
  const act = (action) =>
    page.evaluate((name) => {
      const element = [...document.querySelectorAll("[data-action]")].find(
        ({ dataset }) => dataset.action === name,
      );
      element?.click();
      return !!element;
    }, action);
  const press = async (action) => assert.ok(await act(action), "no button " + action);
  const close = () => page.evaluate(() => document.querySelector("dialog[open]")?.close());
  const game = () => page.evaluate(() => JSON.parse(localStorage.getItem("lineworks.5"))?.game);
  return {
    page,
    errors,
    act,
    press,
    close,
    dialog: () => page.evaluate(() => document.querySelector("dialog[open]")?.innerText ?? ""),
    decisions: async () => (await game()).decisions.length,
    service: () => page.evaluate(() => document.body.innerText.match(/On-time delivery\s+([\d.]+%)/)?.[1]),
    async scene(number) {
      await press("scenarios");
      await press("scene:" + number);
      await page.waitForFunction((k) => {
        const saved = JSON.parse(localStorage.getItem("lineworks.5"));
        return saved?.pool[saved.game.opening].scene === k;
      }, number);
      await close();
    },
    async clock(day, seconds) {
      await press("day:" + day);
      await page.evaluate((value) => {
        const seek = document.querySelector("#seek");
        seek.value = value;
        seek.dispatchEvent(new Event("input", { bubbles: true }));
        seek.dispatchEvent(new Event("change", { bubbles: true }));
      }, seconds);
      await press("day:" + day); // the player moves the clock on the floor; the other views draw it on arrival
    },
    async healthy(where) {
      const text = await page.evaluate(() => document.body.innerText);
      const odd = text.match(/.{0,40}(undefined|NaN|\[object).{0,40}/);
      assert.equal(odd?.[0], undefined, where);
      assert.deepEqual(errors, [], where);
    },
  };
}

/** Parts of the page that are wider than the space they have. */
export const cutOff = (page, selector) =>
  page.evaluate(
    (parts) =>
      [document.documentElement, ...document.querySelectorAll(parts)]
        .filter((box) => box.scrollWidth > box.clientWidth + 1)
        .map((box) => box.className || box.tagName),
    selector,
  );

export const DIALOG_BOXES = "dialog[open], dialog[open] .scroll, dialog[open] .segments, dialog[open] td";

export const saved = (app) => app.page.evaluate(() => JSON.parse(localStorage.getItem("lineworks.5")));
export const studyText = (app) => app.page.evaluate(() => document.querySelector("#study")?.innerText);
