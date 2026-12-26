// "Who comes first" in a real browser: its second and third star ask for a margin, not for the budget.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const PAGE = new URL("../dist/Lineworks.html", import.meta.url).href;
const LOCAL = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium";
let browser;
before(async () => {
  const which = existsSync(LOCAL) ? { executablePath: LOCAL } : { channel: "chrome" };
  browser = await chromium.launch({ ...which, args: ["--disable-gpu", "--disable-3d-apis"] });
});
after(() => browser?.close());

test("Who comes first: two suppliers are on time, a leaner plan with early vials wins three stars", async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  t.after(() => page.close());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(PAGE);
  await page.waitForSelector("#seek");
  const press = async (action) =>
    assert.ok(
      await page.evaluate((name) => {
        const all = [...document.querySelectorAll("[data-action]")];
        const element = all.find(({ dataset }) => dataset.action === name);
        element?.click();
        return !!element;
      }, action),
      "no button " + action,
    );
  const fill = (key, value) =>
    page.evaluate(
      ([name, text]) => {
        const field = document.querySelector(`#fields [data-key="${name}"]`);
        field.value = text;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [key, String(value)],
    );
  const close = () => page.evaluate(() => document.querySelector("dialog[open]")?.close());
  const dialog = () => page.evaluate(() => document.querySelector("dialog[open]")?.innerText ?? "");
  const stars = () => page.locator(".starlist .won").count();
  const material = async (m) => {
    await press("materials");
    await press("choose:" + m);
  };

  await press("scenarios");
  await press("scene:9");
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("lineworks.5"));
    return saved?.pool[saved.game.opening].scene === 9;
  });
  await close();
  await press("goal");
  assert.match(await dialog(), /Margin of this plan\s+€22,478 of €30,000[\s\S]*A margin that pays/);
  assert.doesNotMatch(await dialog(), /Within the budget/);
  await close();

  await material(4);
  await fill("mats.4.allocation", "Split");
  await press("run");
  assert.match(await dialog(), /Goal reached/);
  assert.equal(await stars(), 1);
  await close();
  await fill("mats.4.quota", 40); // worth less: no window, but the message says what is missing
  await press("run");
  assert.match(await page.innerText("#toast"), /On time, but the margin is €1,726 short of €30,000/);

  await fill("mats.4.quota", 60);
  await fill("mats.4.early", 2);
  await press("tab:2");
  await press("line:2");
  await fill("plant.crew", 5);
  await press("run");
  assert.match(await dialog(), /more margin than your best plan here/);
  assert.equal(await stars(), 2);
  await press("sturdy");
  await page.waitForSelector("#sturdy .good", { timeout: 120000 });
  assert.match(await dialog(), /94\.5% on average[\s\S]*Margin €31,017 on average/);
  assert.equal(await stars(), 3);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await close();
  await press("scenarios");
  assert.match(await dialog(), /best margin €33,966/);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /undefined|NaN|\[object/);
  assert.deepEqual(errors, []);
});
