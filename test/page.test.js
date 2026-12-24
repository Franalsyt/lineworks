// The built page in a real browser: every screen, a few complete stories and a random clicker.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { dice } from "./checks.js";

const PAGE = new URL("../dist/Lineworks.html", import.meta.url).href;
const LOCAL = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium";
let browser;
before(async () => {
  const which = existsSync(LOCAL) ? { executablePath: LOCAL } : { channel: "chrome" };
  // Without 3D the plant shows its plain fallback; the screens are the same.
  browser = await chromium.launch({ ...which, args: ["--disable-gpu", "--disable-3d-apis"] });
});
after(() => browser?.close());

/** Opens the page. act("view:1") presses a button by its action, seen or not. */
async function open(t, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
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
    },
    async healthy(where) {
      const text = await page.evaluate(() => document.body.innerText);
      const odd = text.match(/.{0,40}(undefined|NaN|\[object).{0,40}/);
      assert.equal(odd?.[0], undefined, where);
      assert.deepEqual(errors, [], where);
    },
  };
}

for (const width of [1440, 390]) {
  test(`every scenario, view and tab works at ${width} pixels wide`, async (t) => {
    const app = await open(t, width);
    for (let scene = 0; scene < 8; scene++) {
      await app.scene(scene);
      await app.clock(2, 36000);
      for (let view = 0; view < 4; view++) {
        await app.press("view:" + view);
        await app.healthy(`scenario ${scene}, view ${view}`);
        const wide = await app.page.evaluate(() => document.documentElement.scrollWidth);
        assert.ok(wide <= width, `scenario ${scene}, view ${view} is ${wide} wide`);
      }
      for (let tab = 0; tab < 4; tab++) {
        await app.press("tab:" + tab);
        await app.healthy(`scenario ${scene}, tab ${tab}`);
      }
      await app.press("tab:2");
      for (let line = 0; await app.act("line:" + line); line++) {
        await app.healthy(`scenario ${scene}, line ${line}`);
      }
      if (scene) {
        await app.press("goal");
        assert.match(await app.dialog(), /Service goal/);
        await app.healthy(`scenario ${scene}, its goal`);
        await app.close();
      }
    }
  });
}

test("jobs offered in the queue can be moved", async (t) => {
  const app = await open(t);
  await app.scene(5);
  for (const [day, seconds] of [
    [2, 36000],
    [12, 30000], // hand packing is closed with a job still on it
  ]) {
    await app.clock(day, seconds);
    await app.press("view:1");
    const moves = await app.page.evaluate(() =>
      [...document.querySelectorAll('[data-action^="shift:"]')].map(({ dataset }) => dataset.action),
    );
    assert.ok(moves.length > 10);
    for (const move of moves.filter((_, k) => k % 4 === 0)) {
      await app.press(move);
      assert.doesNotMatch(await app.dialog(), /Not possible/, move);
      await app.close();
    }
  }
});

test("every line can be chosen in Compare and on the floor", async (t) => {
  const app = await open(t);
  for (const [scene, lines] of [
    [0, 3],
    [5, 4],
  ]) {
    await app.scene(scene);
    await app.press("view:3");
    const count = () =>
      app.page.evaluate(() => document.querySelectorAll('[data-action^="traceLine"]').length);
    assert.equal(await count(), lines);
    for (let line = 0; line < lines; line++) {
      await app.press("traceLine:" + line);
      await app.press("tab:2");
      await app.healthy(`scenario ${scene}, line ${line} in Compare`);
    }
    await app.press("view:0");
  }
  await app.press("tab:0");
  await app.page.waitForSelector(".tag strong", { state: "attached" });
  await app.page.evaluate(() => document.querySelectorAll(".tag")[3].click());
  const chosen = await app.page.evaluate(
    () => document.querySelector('#fields [data-action="line:3"]')?.className,
  );
  assert.equal(chosen, "selected");
  await app.healthy("the label of hand packing");
  const outlined = () =>
    app.page.evaluate(() =>
      [...document.querySelectorAll(".tag")].flatMap(({ style }, line) =>
        style.outlineColor && style.outlineColor !== "transparent" ? [line] : [],
      ),
    );
  assert.deepEqual(await outlined(), [3]);
  await app.press("line:1");
  assert.deepEqual(await outlined(), [1], "the floor follows the desk");
  await app.press("tab:0");
  assert.deepEqual(await outlined(), []);
});

test("a sequence can be made and cleared, once", async (t) => {
  const app = await open(t);
  await app.scene(5);
  await app.clock(3, 27000);
  await app.press("view:1");
  assert.ok(!(await app.act("clearSequence")));
  const move = await app.page.evaluate(
    () => document.querySelector('[data-queue="0"] li:nth-child(2) [data-action^="shift:"]').dataset.action,
  );
  await app.press(move);
  await app.press("applyPlan");
  await app.press("clearSequence");
  await app.press("applyPlan");
  assert.equal(await app.decisions(), 2);
  assert.ok(!(await app.act("clearSequence")), "nothing is left to clear");
});

test("a batch on hold, a reload and an undo", async (t) => {
  const app = await open(t);
  await app.scene(6);
  const start = await app.service();
  await app.clock(2, 36000);
  await app.press("view:1");
  const hold = await app.page.evaluate(
    () => document.querySelector('[data-action^="batch:hold:"]').dataset.action,
  );
  await app.press(hold);
  await app.page.waitForFunction(
    (action) => document.querySelector(`[data-action="${action}"]`),
    hold.replace("hold", "release"),
  );
  assert.equal(await app.decisions(), 1);
  await app.press("view:0");
  const held = await app.service();
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  assert.equal(await app.decisions(), 1);
  assert.equal(await app.service(), held);
  await app.press("tab:3");
  await app.healthy("the decision log");
  await app.press("undo");
  await app.page.waitForFunction(
    () => !JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length,
  );
  assert.equal(await app.service(), start);
});

test("a table with HTML in it is shown as text, and a session that cannot be read is kept aside", async (t) => {
  const app = await open(t);
  await app.press("tab:1");
  await app.press("importData");
  await app.page.evaluate(() => {
    document.querySelector("#importText").value =
      "Material;Date;Quantity\n<img src=x onerror=window.bad=1>;D05;10\nFG-100;D05;10";
  });
  await app.press("importCheck");
  assert.match(await app.dialog(), /Unknown material/);
  assert.equal(await app.page.evaluate(() => window.bad), undefined);
  await app.close();
  await app.page.evaluate(() => localStorage.setItem("lineworks.5", '{"v":5}'));
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  assert.equal(await app.page.evaluate(() => localStorage.getItem("lineworks.unread")), '{"v":5}');
  await app.healthy("after a damaged session");
});

test("a new player gets one card, and the keyboard keeps its place", async (t) => {
  const app = await open(t);
  const { keyboard } = app.page;
  const focused = () => app.page.evaluate(() => document.activeElement.dataset.action);
  assert.match(await app.dialog(), /Welcome to Lineworks/);
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  assert.equal(await app.dialog(), "");

  await app.page.focus('[data-action="step:limits.1:60"]');
  await keyboard.press("Enter");
  await keyboard.press("Enter");
  assert.equal(await app.page.inputValue('[data-key="limits.1"]'), "840");
  assert.equal(await focused(), "step:limits.1:60");
  await app.press("discard");
  await app.press("bringBack");
  assert.equal(await app.page.inputValue('[data-key="limits.1"]'), "840");

  await app.press("scenarios");
  await app.press("scene:4");
  assert.match(await app.dialog(), /Leave Sandbox\?/);
  await keyboard.press("Enter"); // Cancel has the focus
  assert.equal(await app.page.inputValue('[data-key="limits.1"]'), "840");
  await app.press("discard");

  await app.press("view:1");
  await app.page.focus('[data-action^="shift:"]');
  await keyboard.press("Enter");
  assert.equal(await focused(), "applyPlan");
  await keyboard.press("Enter");
  assert.equal(await app.decisions(), 1);
  await keyboard.press("Control+z");
  assert.equal(await app.decisions(), 0);
  await app.healthy("after the keyboard");
});

test("a message about one game goes with it", async (t) => {
  const app = await open(t);
  await app.close();
  const offers = () =>
    app.page.evaluate(() =>
      [...document.querySelectorAll("#toast.show button")].map(({ dataset }) => dataset.action),
    );
  const move = async () => {
    await app.press("view:1");
    await app.press(
      await app.page.evaluate(() => document.querySelector('[data-action^="shift:"]').dataset.action),
    );
    await app.press("applyPlan");
  };
  const change = (key, value) =>
    app.page.evaluate(
      ([name, number]) => {
        const field = document.querySelector(`[data-key="${name}"]`);
        field.value = number;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [key, value],
    );
  await app.clock(3, 36000);
  await move();
  assert.ok((await offers()).includes("undo"));
  await app.press("view:3");
  await app.press("pin");
  await move();
  assert.equal(await app.decisions(), 2);
  await app.press("view:3");
  await app.press("restore");
  await app.press("restored");
  assert.equal(await app.decisions(), 1);
  assert.deepEqual(await offers(), [], "Undo would take a decision of the baseline");

  await change("limits.1", 900);
  await app.press("discard");
  assert.deepEqual(await offers(), ["bringBack"]);
  await change("limits.1", 660);
  assert.deepEqual(await offers(), [], "the new edit stays");
  assert.equal(await app.page.inputValue('[data-key="limits.1"]'), "660");

  await app.press("discard");
  await app.press("scenarios");
  await app.press("scene:1");
  await app.press("sceneNow:1");
  assert.deepEqual(await offers(), []);
  await app.healthy("after another scenario");
});

test("a reached goal fits on a phone, and its plan is not lost without a question", async (t) => {
  const app = await open(t, 390);
  await app.scene(3);
  await app.press("tab:2");
  for (const line of [0, 1, 2]) {
    await app.press("line:" + line);
    await app.page.evaluate((k) => {
      const field = document.querySelector(`[data-key="shifts.${k}.hours"]`);
      field.value = 10;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }, line);
  }
  await app.press("run");
  assert.match(await app.dialog(), /Goal reached/);
  const hidden = await app.page.evaluate(() => {
    const table = document.querySelector("dialog .scroll");
    return table.scrollWidth - table.clientWidth;
  });
  assert.equal(hidden, 0);
  await app.page.keyboard.press("Enter");
  assert.match(await app.dialog(), /Leave Short shifts\?/);
  await app.press("sceneNow:4");
  assert.match(await app.dialog(), /Service goal/);
});

test("the reason of a late order can be read without scrolling sideways", async (t) => {
  const app = await open(t);
  for (const scene of [1, 5, 6]) {
    await app.scene(scene);
    await app.press("view:1");
    for (const width of [1440, 1280, 1024, 801, 390, 360]) {
      await app.page.setViewportSize({ width, height: 900 });
      const cut = await app.page.evaluate(() => {
        const sheet = document.querySelector("#lateOrders .scroll");
        const cells = [...sheet.querySelectorAll("td, th")];
        return [sheet, ...cells].filter((box) => box.scrollWidth > box.clientWidth + 1).length;
      });
      assert.equal(cut, 0, `scenario ${scene}, ${width} pixels`);
    }
    await app.page.setViewportSize({ width: 1440, height: 900 });
  }
});

/** Presses random buttons and changes random fields. Nothing may break, and a reload keeps the game. */
test("random clicks never break the page", async (t) => {
  // Numbers from 100 on play the scenario with the dock.
  const seeds = (process.env.CLICKERS ?? "11,12,13,101").split(",").map(Number);
  for (const seed of seeds) {
    const { whole, pick } = dice(seed);
    const app = await open(t, pick(1440, 390));
    await app.scene(seed >= 100 ? 7 : pick(4, 5, 6));
    const done = [];
    for (let k = 0; k < 70; k++) {
      if (k % 10 === 0) {
        await app.clock(whole(0, 27), whole(0, 86399));
      }
      const [chosen, value] = [whole(0, 1e6), whole(0, 40)];
      const did = await app.page.evaluate(
        ([number, amount]) => {
          const root = document.querySelector("dialog[open]") ?? document.body;
          // Not these: they open a file window, or start a long search.
          const skip = /^(save|load|import|comparePlans|fullscreen|play)/i;
          const all = [...root.querySelectorAll("[data-action], input[type=number], select")].filter(
            (element) => !skip.test(element.dataset.action ?? "") && !element.disabled,
          );
          const element = all[number % all.length];
          if (!element) {
            return "nothing";
          }
          if (element.dataset.action) {
            element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
            return element.dataset.action;
          }
          element.value =
            element.tagName === "SELECT" ? element.options[amount % element.options.length].value : amount;
          element.dispatchEvent(new Event("input", { bubbles: true }));
          element.dispatchEvent(new Event("change", { bubbles: true }));
          return "changed " + (element.getAttribute("aria-label") ?? element.id);
        },
        [chosen, value],
      );
      done.push(did);
      await app.page.waitForTimeout(15);
      await app.healthy(`clicker ${seed}: ` + done.slice(-6).join(" > "));
      if (k % 7 === 6) {
        await app.close();
      }
    }
    await app.page.waitForTimeout(300);
    const kept = await app.page.evaluate(() => localStorage.getItem("lineworks.5"));
    await app.page.reload();
    await app.page.waitForSelector("#seek");
    assert.equal(await app.page.evaluate(() => localStorage.getItem("lineworks.unread")), null);
    assert.equal(await app.page.evaluate(() => localStorage.getItem("lineworks.5")), kept);
    await app.healthy(`clicker ${seed} after a reload`);
  }
});
