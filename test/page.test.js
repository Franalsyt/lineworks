// The built page in a real browser: every screen, a few complete stories and a random clicker.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { drawWorld } from "../src/engine/world.js";
import { packGames } from "../src/ui/savefile.js";
import { dice } from "./checks.js";
import { worldOpening } from "./helpers.js";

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
async function open(t, width = 1440, opening = null) {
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

for (const width of [1440, 390]) {
  test(`every scenario, view and tab works at ${width} pixels wide`, async (t) => {
    const app = await open(t, width);
    await app.press("scenarios");
    await app.healthy("the list of scenarios");
    await app.close();
    for (let scene = 0; scene < 10; scene++) {
      await app.scene(scene);
      await app.clock(2, 36000);
      for (let view = 0; view < 5; view++) {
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

/** Records which animations start, by what they are played on. */
const watchMotion = (page) =>
  page.evaluate(() => {
    window.played = [];
    const { animate } = Element.prototype;
    Element.prototype.animate = function (...args) {
      window.played.push(this.className || this.tagName);
      return animate.apply(this, args);
    };
  });

const setBuffer = (page, vials) =>
  page.evaluate((value) => {
    const field = document.querySelector('[aria-label="Vial buffer capacity"]');
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }, vials);

test("a new result rolls in, lights up its figure and moves the plant", async (t) => {
  const app = await open(t);
  await app.close();
  await watchMotion(app.page);
  await setBuffer(app.page, 2000);
  assert.ok(await app.page.evaluate(() => document.querySelector("#run").classList.contains("ready")));
  await app.press("run");
  const seen = await app.page.evaluate(() => ({
    played: window.played,
    lit: [...document.querySelectorAll(".metric.better b")].map(({ innerText }) => innerText),
  }));
  assert.ok(seen.played.includes("digit"));
  assert.ok(seen.played.includes("CANVAS"));
  assert.deepEqual(seen.lit, ["96.4"]); // the true figure from the first moment
  await app.healthy("after the run");
});

test("with reduced motion nothing moves and the result is the same", async (t) => {
  const app = await open(t);
  await app.page.emulateMedia({ reducedMotion: "reduce" });
  await app.close();
  await watchMotion(app.page);
  await setBuffer(app.page, 2000);
  await app.press("run");
  await app.press("tab:1");
  await app.page.waitForTimeout(200);
  assert.deepEqual(await app.page.evaluate(() => window.played), []);
  assert.match(await app.page.evaluate(() => document.querySelector("#metrics").innerText), /96\.4/);
});

test("the choice of sound and the goals reached are kept", async (t) => {
  const app = await open(t);
  await app.press("sound");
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
  await app.page.waitForFunction(() => !document.querySelector(".party")); // it clears itself away
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  assert.equal(await app.page.getAttribute("#sound", "title"), "Turn sound on");
  await app.press("scenarios");
  assert.match(await app.dialog(), /1 of 9\s+goals reached/);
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

/** Parts of the page that are wider than the space they have. */
const cutOff = (page, selector) =>
  page.evaluate(
    (parts) =>
      [document.documentElement, ...document.querySelectorAll(parts)]
        .filter((box) => box.scrollWidth > box.clientWidth + 1)
        .map((box) => box.className || box.tagName),
    selector,
  );

const SITE_BOXES = "#site .scroll, #site .pickups, #site .places, #site section";
const DIALOG_BOXES = "dialog[open], dialog[open] .scroll, dialog[open] .segments, dialog[open] td";

for (const width of [1440, 390]) {
  test(`a truck, places and a service are seen first, then applied, at ${width} pixels`, async (t) => {
    const app = await open(t, width);
    const applied = async (count) => {
      await app.press("applyPlan");
      await app.page.waitForFunction(
        (n) => JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length === n,
        count,
      );
      await app.healthy(count + " decisions");
    };
    const sheet = () => app.page.evaluate(() => document.querySelector("#site").innerText);
    await app.scene(7);
    await app.clock(9, 54300); // five minutes after the first truck that does not come
    await app.press("view:1");
    assert.match(await sheet(), /The truck of D10 did not come\. The next truck comes at D12/);
    assert.match(
      await sheet(),
      /2,263\s+not taken from the rack yet\s+130\s+on the dock\s+0\s+on the road\s+1,194/,
    );

    await app.press("bookTruck:10");
    const seen = await app.dialog();
    assert.match(
      seen,
      /With this truck: \d+ of 21 orders on time instead of \d+, total cost €64,732 instead of €68,882/,
    );
    assert.equal(await app.decisions(), 0, "nothing happens before Apply");
    assert.deepEqual(await cutOff(app.page, DIALOG_BOXES), []);
    await applied(1);
    await app.page.waitForSelector("dialog.goal[open]"); // this truck alone reaches the goal
    await app.close();
    assert.equal(await app.act("bookTruck:10"), false, "it is booked already");
    assert.equal(await app.page.locator("#site .pickups .visit.extra").count(), 1);

    await app.page.fill("#rent0", "160");
    await app.page.press("#rent0", "Enter");
    assert.match(await app.dialog(), /160 rented places for antibiotic packs/);
    await applied(2);
    assert.equal(await app.page.inputValue("#rent0"), "160");
    await app.press("rent:0");
    assert.equal(await app.dialog(), "", "the same number is no decision");
    await app.page.fill("#rent0", "500");
    await app.press("rent:0");
    assert.match(await app.dialog(), /Not possible/);
    await app.close();

    await app.clock(9, 68400); // in the evening: the technician comes in the morning
    await app.press("service:2");
    assert.match(await app.dialog(), /With this service: /);
    await applied(3);
    assert.equal(await app.act("service:2"), false, "it is planned already");
    assert.match(await sheet(), /Packing\s+[\d.]+ of 40\s+Service planned/);
    for (const [day, seconds] of [
      [9, 54300],
      [11, 56400], // a truck is being loaded
      [16, 25000], // a delivery finds no room
    ]) {
      await app.clock(day, seconds);
      assert.deepEqual(await cutOff(app.page, SITE_BOXES), [], "D" + (day + 1));
    }
  });

  test(`a stop leads to its cause and to what the missed trucks changed, at ${width} pixels`, async (t) => {
    const app = await open(t, width);
    await app.scene(7);
    await app.clock(11, 36000);
    await app.press("view:1");
    await app.press("queue");
    const text = await app.dialog();
    assert.match(text, /Why did it stop\?/);
    assert.match(text, /acking at D12/, "the end of the queue comes first");
    assert.match(text, /the trucks of D11 and D10 did not come/);
    assert.match(text, /The dock has been full since D11 09:20/);
    await app.page.waitForFunction(() => {
      const list = [...document.querySelectorAll('dialog[open] [id^="miss"]')];
      return list.length === 3 && list.every((box) => /packs more late/.test(box.innerText));
    });
    assert.match(
      await app.dialog(),
      /Trucks of D10 and D11 together\s+Late packs with all of them: 296 instead of 915/,
    );
    assert.match(await app.dialog(), /one truck alone do not add up/);
    assert.deepEqual(await cutOff(app.page, DIALOG_BOXES), []);
    await app.press("why:2:" + (11 * 86400 + 36000));
    assert.match(await app.dialog(), /Packing at D12/);
    await app.close();
    const bars = await app.page.evaluate(() =>
      [...document.querySelectorAll('.gantt [data-action^="why:"]')].map(({ dataset }) => dataset.action),
    );
    assert.ok(bars.length > 5);
    for (const bar of bars.filter((_, k) => k % 5 === 0)) {
      await app.press(bar);
      assert.match(await app.dialog(), /Why did it stop\?/);
      assert.ok((await app.page.locator("dialog[open] .chain li").count()) > 0, bar);
      await app.healthy(bar);
      await app.close();
    }
    // At night nothing stands still: the next stop is offered instead.
    await app.clock(1, 3600);
    await app.press("queue");
    assert.match(await app.dialog(), /No line stands still at D02 · 01:00/);
  });

  test(`four games are compared, and one is applied, at ${width} pixels`, async (t) => {
    const app = await open(t, width);
    await app.scene(7);
    await app.clock(9, 54300);
    await app.press("view:1");
    await app.press("ways");
    await app.page.waitForFunction(() =>
      /^Most on time/.test(document.querySelector("#wayNote").textContent),
    );
    const rows = await app.page.evaluate(() =>
      [...document.querySelectorAll("#wayTable tbody tr")].map((row) =>
        [...row.cells].map((cell) => cell.innerText.replace(/\s+/g, " ").trim()),
      ),
    );
    assert.deepEqual(
      rows.map(([name, service, , , cost]) => [name, service, cost.split(" ")[0]]),
      [
        ["As now", "74.5%", "€68,882"],
        ["Second truck on D11", "91.7%", "€64,732"],
        ["+160 antibiotic, +80 vitamin places", "95.4%", "€64,269"],
        ["Both", "100%", "€64,035"],
      ],
    );
    assert.deepEqual(await cutOff(app.page, DIALOG_BOXES), []);
    await app.press("useWay:3");
    await app.page.waitForFunction(
      () => JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length === 3,
    );
    await app.press("view:0");
    assert.equal(await app.service(), "100%");
    await app.press("view:3"); // every change agrees with the two figures beside it
    const compared = await app.page.evaluate(() =>
      [...document.querySelectorAll(".compared tbody tr")].map((row) =>
        [...row.cells].map((cell) => cell.innerText.trim()),
      ),
    );
    const number = (text) => Number(text.replace(/[^\d.-]/g, ""));
    assert.ok(compared.length > 15);
    for (const [name, before, now, change] of compared) {
      const gap = number(now) - number(before);
      assert.ok(Math.abs(gap - number(change)) < 0.01, `${name}: ${before}, ${now}, ${change}`);
    }
    await app.press("view:0");
    await app.press("tab:3");
    await app.press("undo");
    await app.page.waitForFunction(
      () => !JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length,
    );
    assert.equal(await app.service(), "74.5%");
  });
}

test("the four games leave out what was decided after the clock position", async (t) => {
  const app = await open(t);
  await app.scene(7);
  await app.clock(9, 54300);
  await app.press("view:1");
  await app.press("bookTruck:10");
  await app.press("applyPlan");
  await app.page.waitForSelector("dialog.goal[open]");
  await app.close();
  await app.clock(9, 47000);
  await app.press("ways");
  await app.page.waitForFunction(() => /^Most on time/.test(document.querySelector("#wayNote").textContent));
  const text = await app.dialog();
  assert.match(text, /Decisions you made after this moment are left out/);
  assert.match(text, /As now\s+74\.5%/);
  assert.match(text, /Second truck on D11/, "the day is free again");
  assert.match(text, /A second truck costs €260\. 240 more places cost €28\.80 a day/);
  assert.match(text, /Compare from D10 · 15:05/);
  // Too late: no choice reaches the goal, and the dialog leads back to the moment at which one does.
  await app.close();
  await app.press("view:0");
  await app.press("tab:3");
  await app.press("undo");
  await app.page.waitForFunction(
    () => !JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length,
  );
  await app.clock(11, 36000);
  await app.press("ways");
  await app.page.waitForFunction(() => /./.test(document.querySelector("#wayBack").textContent));
  assert.match(await app.dialog(), /No choice reaches 90% from here/);
  await app.press("waysMiss");
  await app.page.waitForFunction(() => /^Most on time/.test(document.querySelector("#wayNote").textContent));
  assert.match(await app.dialog(), /Both\s+100%/);
  assert.equal(await app.page.evaluate(() => document.querySelector("#wayBack").textContent), "");
  await app.close();
  // The brief and the late orders lead there too.
  await app.press("view:1");
  await app.press("misses");
  await app.page.waitForFunction(() =>
    /296 instead of 915/.test(document.querySelector("dialog[open]").innerText),
  );
  await app.close();
  await app.press("goal");
  await app.press("watchMiss");
  await app.page.waitForFunction(() =>
    /D10/.test(document.querySelector("dialog[open]") ? "" : document.body.innerText),
  );
});

test("the corner of the plant names the cause, and the desk leads to it", async (t) => {
  const app = await open(t);
  await app.scene(7);
  const alert = () => app.page.evaluate(() => document.querySelector("#stateText").textContent);
  for (const [day, seconds, text] of [
    [9, 54300, "The truck of D10 did not come"],
    [10, 29000, "Filling under repair until D11 · 10:06"], // purification is blocked behind it
    [11, 36000, "Antibiotic rack full · 4 lines blocked"],
    [14, 46000, "Delivery IN-D15 at the door"],
  ]) {
    await app.clock(day, seconds);
    assert.equal(await alert(), text);
  }
  await app.clock(10, 29000);
  await app.press("tab:2");
  await app.press("line:1");
  await app.press("why:1");
  assert.match(await app.dialog(), /Filling at D11 · 08:03: [^]*repair/);
});

for (const width of [1440, 390]) {
  test(`costs, customer orders, moves and waits can be read at ${width} pixels`, async (t) => {
    const app = await open(t, width);
    const text = (selector, how = "innerText") =>
      app.page.evaluate(([name, key]) => document.querySelector(name)[key], [selector, how]);
    /** A dialog as the player sees it: complete, healthy and inside the window. */
    const seen = async (action, ...patterns) => {
      if (action) {
        await app.press(action);
      }
      const words = await app.dialog();
      patterns.forEach((pattern) => assert.match(words, pattern));
      assert.deepEqual(await cutOff(app.page, DIALOG_BOXES), [], action);
      await app.healthy(action);
    };
    await app.scene(7);
    await app.clock(11, 36000);
    await app.press("view:1");

    const costs = await text("#costs");
    assert.match(costs, /The 28 days cost €68,882\. €8,287 of it is for packs that came late/);
    assert.match(costs, /People\s+€33,600\s+48\.8%/);
    assert.match(costs, /SF210-D12-1\s+€981\s+€835\s+\+€146/);
    assert.deepEqual(await cutOff(app.page, "#costs, #costs section, #costs .scroll, #costs td"), []);

    // What an order costs against its standard, then the customer order it is for.
    await seen(
      "order:SF210-D12-1",
      /Expected cost · €146 above standard/,
      /Standard for 1,590 vials\s+€835/,
      /1\.5 h of cleaning, 30 min more setup and 41 vials made again/,
    );
    await seen("sale:SO-7", /SO-7 · Customer order/);
    await app.close();
    await seen("order:FG100-D19-1", /Only 239 packs of 288 packs are made by the end of D28/);
    assert.doesNotMatch(await app.dialog(), /above standard|below standard/);
    await app.close();
    await seen(
      "sale:SO-6",
      /Packs at D12 · 10:00\s+Not taken from the rack yet\s+65\s+On the dock\s+200\s+On the road\s+0\s+Arrived\s+0/,
      /Truck of D12 was full/,
    );
    await app.close();
    await app.clock(11, 17.5 * 3600); // the truck left at 16:30 and arrives at 19:30
    await seen(
      "sale:SO-6",
      /On the road\s+(?!0\s)\d+\s+Arrived\s+0/,
      /OUT-D12\s+Left D12 · 16:30, on the road/,
    );
    await app.close();
    await app.clock(11, 20 * 3600);
    await seen("sale:SO-6", /On the road\s+0\s+Arrived\s+(?!0\s)\d+/, /OUT-D12\s+Left D12 · 16:30, arrived/);
    await app.close();

    await app.press("view:0");
    await app.press("flow");
    await seen("flow:2", /OUT-D10 · D10 · 15:00\s+Did not come/, /OUT-D11 · D11 · 15:00\s+Did not come/);
    await seen("flow:4", /Moves · 240\s+Waits · 18/, /for SO-\d+/, /D1\d\s+\d\d:\d\d to \d\d:\d\d/);
    await seen("flow:5", /Truck OUT-D10 did not come\s+D10 · 15:00/, /Truck OUT-D12 was full/);
    await app.close();

    await app.press("view:3");
    const outcomes = await text(".compared");
    for (const row of [/Total cost\s+€68,882\s+€68,882/, /Waiting for power/, /Repair and service/]) {
      assert.match(outcomes, row);
    }
    assert.deepEqual(await cutOff(app.page, ".compared .scroll, .compared td"), []);
    await seen("metric:3", /Total cost of the run\s+€68,882/);
    await app.press("costs");
    assert.equal(await app.dialog(), "");
    assert.equal(await app.page.locator("#costs").count(), 1, "leads to the bill");

    await app.press("help");
    assert.match(await app.dialog(), /Run the dock/);
    assert.match(await app.dialog(), /on time when it arrives, not when it leaves/);
    assert.doesNotMatch(await text("#rules", "textContent"), /ship oldest first at 17:00/);
  });

  test(`the dock can be changed on the Lines tab at ${width} pixels`, async (t) => {
    const app = await open(t, width);
    const change = (key, value) =>
      app.page.evaluate(
        ([name, next]) => {
          const box = document.querySelector(`[data-key="site.${name}"]`);
          box.value = next;
          box.dispatchEvent(new Event("change", { bubbles: true }));
        },
        [key, value],
      );
    const opening = () =>
      app.page.evaluate(() => {
        const { game, pool } = JSON.parse(localStorage.getItem("lineworks.5"));
        return pool[game.opening];
      });
    await app.scene(7);
    await app.press("tab:2");
    await app.page.evaluate(() => (document.querySelector("#siteFields").open = true));
    await app.page.evaluate(() => (document.querySelector("#rates").open = true));
    assert.deepEqual(await cutOff(app.page, "#fields, #siteFields, #rates, #fields .field"), []);
    const before = (await opening()).site;

    await change("pickup.come", 16);
    await change("pickup.room", 10);
    await app.press("missed:10"); // the truck of D11 comes after all
    await app.press("line:2");
    await change("repair.after.2", 60);
    await change("rates.late", 2);
    await app.press("run");
    await app.page.waitForFunction(() => {
      const { game, pool } = JSON.parse(localStorage.getItem("lineworks.5"));
      return pool[game.opening].site.pickup.come === 16;
    });
    const { site } = await opening();
    assert.deepEqual(
      [site.pickup.room, site.pickup.missed, site.repair.after, site.rates.late],
      [10, [9], before.repair.after.with(2, 60), 2],
    );
    await app.healthy("after a run with another dock");

    await change("pickup.come", 17); // the dock closes at 18:00
    await app.press("run");
    await app.page.waitForFunction(() =>
      /leave before the dock closes at 18:00/.test(document.body.innerText),
    );
    assert.equal((await opening()).site.pickup.come, 16, "the run before stays");
    await app.close();
    await app.press("replan"); // this tells it too, and does not fail in silence
    assert.match(await app.dialog(), /Check the plan[^]*leave before the dock closes at 18:00/);
    await app.close();
    await change("pickup.come", 16);
    await change("forklifts", 2);
    await app.press("replan");
    await app.page.waitForFunction(
      () => JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length === 1,
    );
    await app.healthy("a second forklift by a replan");
  });
}

test("costs, orders, moves and the stock can be exported, and a saved game comes back", async (t) => {
  const app = await open(t);
  const load = async (action) => {
    const [file] = await Promise.all([app.page.waitForEvent("download"), app.press(action)]);
    return readFileSync(await file.path(), "utf8");
  };
  const rows = (csv) => csv.trim().split(/\r?\n/);
  await app.scene(7);
  await app.clock(9, 54300);
  await app.press("view:1");
  await app.page.fill("#rent0", "160");
  await app.press("rent:0");
  await app.press("applyPlan");
  await app.page.waitForFunction(
    () => JSON.parse(localStorage.getItem("lineworks.5")).game.decisions.length === 1,
  );
  await app.close();
  const costs = rows(await load("costcsv"));
  assert.match(costs.at(-1), /^"?Total"?,"?\d{5}\.\d\d"?,"?68882\.\d\d"?$/);
  assert.match(rows(await load("ordercsv")).at(-1), /Total/);
  await app.press("view:0");
  await app.press("flow");
  await app.press("flow:4");
  await app.press("flow:5");
  const moves = await load("movecsv");
  assert.match(moves, /The truck did not come/);
  assert.ok(rows(moves).length > 200);
  await app.close();

  await app.press("view:2");
  await app.page.selectOption("select[data-mat]", "0");
  assert.match(
    await app.page.evaluate(() => document.querySelector("#report").innerText),
    /Capacity on D10 320, of these rented 160/,
  );
  assert.match(rows(await load("csv"))[0], /Capacity.*On the dock/);

  // Another game in between, then the saved one again.
  await app.press("scenarios");
  const kept = await load("backup");
  await app.close();
  await app.press("view:0"); // the numbers of the run stand there
  const [service, saved] = [await app.service(), await app.page.evaluate(() => localStorage["lineworks.5"])];
  await app.press("scenarios");
  await app.press("scene:0");
  await app.press("sceneNow:0"); // yes, leave it
  await app.page.waitForFunction(() => !JSON.parse(localStorage["lineworks.5"]).game.decisions.length);
  await app.press("scenarios");
  await app.page.setInputFiles("#loadfile", {
    name: "Lineworks.json",
    mimeType: "application/json",
    buffer: Buffer.from(kept),
  });
  await app.page.waitForFunction(() => JSON.parse(localStorage["lineworks.5"]).game.decisions.length === 1);
  assert.equal(await app.service(), service);
  const game = (text) => JSON.parse(text).game.decisions;
  assert.deepEqual(game(await app.page.evaluate(() => localStorage["lineworks.5"])), game(saved));
  await app.press("view:1");
  assert.equal(await app.page.inputValue("#rent0"), "0", "a loaded game stands on D01");
  await app.clock(9, 54300);
  assert.equal(await app.page.inputValue("#rent0"), "160");
  await app.healthy("a loaded game with a dock");
});

test("the dock is shown only where there is one", async (t) => {
  const app = await open(t);
  for (const scene of [0, 6]) {
    await app.scene(scene);
    await app.press("view:1");
    const count = (selector) => app.page.locator(selector).count();
    const theirs = '#site, #costs, [data-action="queue"], [data-action^="why:"], [data-action^="sale:"]';
    assert.equal(await count(theirs), 0);
    await app.press("tab:2");
    assert.equal(await count("#siteFields, #rates"), 0);
    await app.press("view:3");
    assert.doesNotMatch(
      await app.page.evaluate(() => document.body.innerText),
      /Total cost|Waiting for power/,
    );
    await app.press("view:0");
    await app.press("flow");
    assert.equal(await count('[data-action="flow:4"]'), 0);
    await app.close();
    await app.press("help");
    assert.match(
      await app.page.evaluate(() => document.querySelector("#rules").textContent),
      /ship oldest first at 17:00/,
    );
    assert.doesNotMatch(await app.dialog(), /Run the dock/);
    await app.close();
  }
});

// ---- A world: what has not happened yet stays hidden ----
const DAY = 86400;
/** Future 1: SO-W9 comes in on D07 at 08:00, the truck of D03 and the vials from D08 to D12 do not come. */
const world = worldOpening({
  change: (config) =>
    Object.assign(config.mats[4], { mrp: "DD", buffer: { use: 691, factor: 0.5, spread: 0.5, cycle: 2 } }),
});
const EARLY = [6, 7 * 3600];
const AFTER = [6, 8 * 3600 + 60];

/** All that is on the screen, with what the results say from the end of D28 taken out. */
const shown = (app) =>
  app.page.evaluate(() => {
    const copy = document.body.cloneNode(true);
    copy.querySelectorAll("#lateOrders, script, style").forEach((element) => element.remove());
    return copy.innerHTML;
  });

test("a customer order is on no screen before it comes in", async (t) => {
  const app = await open(t, 1440, world);
  const { t: known } = world.world.sales.find(({ id }) => id === "SO-W9");
  assert.equal(known, 6 * DAY + 8 * 3600);
  const look = async (where, wanted) => {
    const seen = /SO-W(9|1\d|20)\b/.exec(await shown(app))?.[0];
    assert.equal(seen, wanted, where);
    await app.healthy(where);
  };
  for (const view of [0, 1, 2, 4]) {
    for (const tab of [0, 1, 2, 3]) {
      await app.press("view:" + view);
      await app.press("tab:" + tab);
      await app.clock(...EARLY);
      await look(`view ${view}, tab ${tab}`, undefined);
    }
  }
  await app.press("view:2");
  for (const m of [0, 4]) {
    await app.press("ledger:" + m).catch(() => {});
    for (const log of [0, 1, 2, 3]) {
      await app.press("log:" + log);
      await look(`ledger, list ${log}`, undefined);
    }
  }
  // Every order that can be opened from the schedule and the release tab.
  await app.press("view:1");
  await app.press("tab:3");
  const orders = await app.page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll('[data-action^="order:"]')]
        .filter((element) => !element.closest("#lateOrders"))
        .map(({ dataset }) => dataset.action),
    ),
  ]);
  assert.ok(orders.length > 20);
  for (const order of orders) {
    await app.press(order);
    await look(order, undefined);
    await app.close();
  }
  await app.press("tab:1");
  const list = () => app.page.evaluate(() => document.querySelector("#customerOrders").innerText);
  assert.match(await list(), /SO-W8/);
  await app.clock(...AFTER);
  assert.match(await list(), /SO-W9\s+Antibiotic\s+D07 · 08:00\s+D12\s+293/);
  assert.doesNotMatch(await list(), /SO-W10/);
});

test("the list of orders grows while the clock runs", async (t) => {
  const app = await open(t, 1440, world);
  await app.press("tab:1");
  await app.clock(6, 8 * 3600 - 60);
  const list = () => app.page.evaluate(() => document.querySelector("#customerOrders").innerText);
  assert.doesNotMatch(await list(), /SO-W9/);
  await app.press("play");
  await app.page.waitForFunction(() => /SO-W9/.test(document.querySelector("#customerOrders").innerText));
  await app.healthy("while the clock runs");
});

test("gaps, breakdowns and missed trucks are shown from the moment they happen", async (t) => {
  const app = await open(t, 1440, world);
  await app.press("view:1");
  const missed = () => app.page.locator("#site .pickups .visit.missed").count();
  const site = () => app.page.evaluate(() => document.querySelector("#site").innerText);
  const repairs = () => app.page.locator(".gantt .repair, .gantt .noteam").count();
  await app.clock(2, 15 * 3600 - 60);
  assert.equal(await missed(), 0);
  assert.match(await site(), /The next truck is due at D03\s·\s15:00/);
  await app.clock(2, 15 * 3600);
  assert.equal(await missed(), 1);
  assert.match(await site(), /The truck of D03 did not come/);

  const [{ t: stop }] = world.world.stops;
  const day = Math.floor(stop / DAY);
  await app.clock(day, (stop % DAY) - 60);
  assert.equal(await repairs(), 0);
  await app.press("queue");
  assert.doesNotMatch(await app.dialog(), /Next stop/);
  await app.close();
  await app.clock(day, (stop % DAY) + 5400);
  assert.ok((await repairs()) > 0);
  assert.match(await site(), /Packing\s+—\s+Repair until/);

  // A purchase that is due in the gap: nobody knows of it on D07.
  const purchase = await app.page.evaluate(() => {
    const seen = [...document.querySelectorAll('[data-action^="order:PK410-"]')];
    return seen.length;
  });
  assert.equal(purchase, 0, "purchases are in the ledger");
  await app.press("view:2");
  await app.press("tab:0");
  await app.page.selectOption("[data-mat]", "4");
  await app.press("log:2");
  await app.clock(6, 20 * 3600);
  const due = await app.page.evaluate(() =>
    [...document.querySelectorAll('tr[data-action^="order:PK410-"]')].map(({ dataset }) => dataset.action),
  );
  for (const order of due) {
    await app.press(order);
    assert.doesNotMatch(await app.dialog(), /delivers nothing/, order);
    await app.close();
  }
  // Due on D10, in the gap; those due earlier came in time and wait in the yard.
  await app.clock(10, 10 * 3600);
  const inGap = await app.page.evaluate(
    () => document.querySelector('tr[data-action^="order:PK410-D10-"]').dataset.action,
  );
  await app.press(inGap);
  assert.match(await app.dialog(), /Supplier A delivers nothing since D08\./);
});

test("the buffer and the future are set on the desk", async (t) => {
  const app = await open(t, 1440, worldOpening());
  await app.press("choose:4").catch(async () => {
    await app.press("materials");
    await app.press("choose:4");
  });
  await app.press("pick:mats.4.mrp:DD");
  const value = (path) => app.page.inputValue(`[data-key="${path}"]`);
  const suggested = await value("mats.4.buffer.use");
  assert.ok(Math.abs(suggested - 691) < 5, suggested);
  await app.page.fill('[data-key="mats.4.buffer.use"]', "300");
  await app.page.press('[data-key="mats.4.buffer.use"]', "Tab");
  assert.match(await app.page.innerText("#bufferBar"), /Red · reserve\s+675/);
  await app.press("suggestUse");
  assert.equal(await value("mats.4.buffer.use"), suggested);
  assert.equal(await app.page.locator("#bufferBar u").count(), 0, "no flow before the run");

  await app.press("tab:2");
  await app.press("nextFuture");
  assert.equal(await value("world.seed"), "2");
  await app.page.evaluate(() => {
    const field = document.querySelector('[data-key="world.dial.notice.0"]');
    field.value = 9;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  assert.equal(await value("world.dial.notice.1"), "9", "from is never after to");
  await app.press("gapOf:5");
  await app.press("replan");
  assert.match(await app.dialog(), /Customers, suppliers and breakdowns are fixed/);
  await app.close();
  await app.press("run");
  await app.page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("lineworks.5"));
    return saved.pool[saved.game.opening].world.seed === 2;
  });
  const kept = await app.page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("lineworks.5"));
    return saved.pool[saved.game.opening];
  });
  const { dial, seed, ...drawn } = kept.world;
  assert.deepEqual(
    [dial.notice, dial.gapOf],
    [
      [9, 9],
      [4, 5],
    ],
  );
  const again = drawWorld(dial, seed);
  assert.deepEqual({ dial, seed, ...drawn }, again.world, "drawn from what the fields say");
  assert.deepEqual(kept.site.pickup.missed, again.missed);
  await app.close();
  await app.press("tab:0");
  assert.equal(await app.page.locator("#bufferBar u").count(), 1);
  assert.match(await app.page.innerText("#bufferBar"), /Flow on the morning of D01/);
  await app.press("view:2");
  assert.ok((await app.page.locator(".chart .zone").count()) > 50);
  await app.healthy("the ledger with a buffer");
});

for (const width of [1440, 390]) {
  test(`every view and tab works in a world at ${width} pixels wide`, async (t) => {
    const app = await open(t, width, world);
    for (const time of [
      [0, 27000],
      [8, 36000],
      [17, 57600],
      [27, 80000],
    ]) {
      await app.clock(...time);
      for (let view = 0; view < 5; view++) {
        await app.press("view:" + view);
        await app.healthy(`D${time[0] + 1}, view ${view}`);
        const wide = await app.page.evaluate(() => document.documentElement.scrollWidth);
        assert.ok(wide <= width, `view ${view} is ${wide} wide`);
      }
      for (let tab = 0; tab < 4; tab++) {
        await app.press("tab:" + tab);
        await app.healthy(`D${time[0] + 1}, tab ${tab}`);
      }
      for (let kind = 0; kind < 4; kind++) {
        await app.press("flow");
        await app.press("flow:" + kind);
        await app.healthy(`D${time[0] + 1}, events ${kind}`);
        await app.close();
      }
    }
  });
}

/** Presses random buttons and changes random fields. Nothing may break, and a reload keeps the game. */
test("random clicks never break the page", async (t) => {
  // Numbers from 100 on play the scenario with the dock.
  const seeds = (process.env.CLICKERS ?? "11,12,13,101").split(",").map(Number);
  for (const seed of seeds) {
    const { whole, pick } = dice(seed);
    const app = await open(t, pick(1440, 390));
    await app.scene(seed >= 100 ? 7 + (seed % 2) : pick(4, 5, 6));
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
const saved = (app) => app.page.evaluate(() => JSON.parse(localStorage.getItem("lineworks.5")));
const studyText = (app) => app.page.evaluate(() => document.querySelector("#study")?.innerText);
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

test("every function in the list leads to its place, from the scenario it needs", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.press("wiki");
    const ids = await app.page.evaluate(() =>
      [...document.querySelectorAll('[data-action^="wikiShow:"]')].map(({ dataset }) => dataset.action),
    );
    assert.ok(ids.length >= 30);
    for (const id of ids) {
      await app.page.evaluate(() =>
        document.querySelectorAll(".spot").forEach((e) => e.classList.remove("spot")),
      );
      await app.press("wiki");
      await app.press(id);
      const spot = await app.page.evaluate(() => {
        const element = document.querySelector(".spot");
        const box = element?.getBoundingClientRect();
        const dialog = document.querySelector("dialog[open]");
        const seen = box && box.width > 0 && box.bottom > 0 && box.top < innerHeight;
        return { seen, covered: !!dialog && !dialog.contains(element) };
      });
      assert.deepEqual(spot, { seen: true, covered: false }, `${id} at ${width}`);
      await app.close();
    }
    await app.healthy("all functions at " + width);
  }
});

test("the list of functions can be searched, and asks before a changed game is left", async (t) => {
  const app = await open(t);
  await app.close();
  await app.press("wiki");
  await app.page.fill("#wikiFind", "md04");
  const names = await app.page.locator(".entry:visible summary b").allInnerTexts();
  assert.deepEqual(names, ["Every need and receipt of a material", "Which demand an order is for"]);
  await app.page.fill("#wikiFind", "zzz");
  assert.ok(await app.page.locator("#wikiNone").isVisible());
  await app.close();
  await app.press("materials");
  await app.press("choose:1");
  await app.press("pick:mats.1.lot:FX");
  await app.press("wiki");
  await app.press("wikiShow:dock");
  assert.match(await app.dialog(), /Leave Sandbox\?[^]*in Missed pickup/);
  await app.press("wikiGo:dock");
  assert.equal(await app.page.locator("#site.spot").count(), 1);
  await app.scene(8);
  await app.press("wiki");
  await app.press("wikiShow:firm"); // also where the plan drops the order on a later day
  assert.equal(await app.page.locator('dialog [data-action^="firm:"].spot').count(), 1);
  await app.healthy("a function in another scenario");
});

test("the data flow follows the clock and one customer order, and leads to each place", async (t) => {
  for (const [width, scene] of [
    [1440, 0],
    [390, 8],
  ]) {
    const app = await open(t, width);
    await app.close();
    if (scene) {
      await app.scene(scene);
    }
    await app.press("view:4");
    await app.page.evaluate(() => (document.querySelector("#stages").open = true));
    const text = () => app.page.evaluate(() => document.querySelector("#report").innerText);
    const before = await text();
    assert.match(before, /Follow one customer order[^]*5 · Result[^]*Which data is there/);
    for (let k = 0; k < 9; k++) {
      await app.press("next");
    }
    assert.notEqual(await text(), before);
    const ids = await app.page
      .locator("select[data-flow] option")
      .evaluateAll((all) => all.map((o) => o.value));
    assert.ok(ids.length > 2);
    await app.page.selectOption("select[data-flow]", ids.at(-1));
    assert.ok((await app.page.locator(".chain section").first().innerText()).includes(ids.at(-1)));
    await app.press("next");
    assert.equal(await app.page.inputValue("select[data-flow]"), ids.at(-1), "it stays chosen");
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, "nothing sticks out at " + width);
    await app.press("wikiShow:board");
    await app.press("view:4");
    await app.healthy("data flow at " + width);
  }
});

test("in Who comes first a new turn changes who is late, and an order has a customer", async (t) => {
  const app = await open(t);
  await app.scene(9);
  await app.press("view:1");
  const sheet = () => app.page.evaluate(() => document.querySelector("#customers").innerText);
  assert.match(await sheet(), /All customers have the same turn/);
  await app.press("wikiShow:turn");
  await app.page.selectOption('[data-key="site.rank.1"]', "3");
  await app.page.selectOption('[data-key="site.rank.2"]', "2");
  await app.press("run");
  await app.close();
  assert.match(await sheet(), /Packs go to Hospital group, then Wholesaler, then Clinics/);
  assert.match(await sheet(), /against the baseline/);
  await app.press("view:3");
  assert.match(await studyText(app), /Clinics: turn 3 instead of 1/);
  await app.press("tab:1");
  await app.press("new");
  await app.page.selectOption('[data-key="edit.c"]', "1");
  await app.press("applyOrder");
  assert.ok(
    await app.page.evaluate(() =>
      /Antibiotic pack · Clinics/.test(document.querySelector("#desk, aside")?.innerText ?? ""),
    ),
  );
  await app.healthy("with an order of the clinics");
});

test("lot rules, safety time and time fence can be set and lead to a run", async (t) => {
  const app = await open(t);
  await app.press("tab:0");
  await app.press("materials");
  await app.press("choose:1");
  await app.press("pick:mats.1.lot:WB");
  for (const [key, value] of [
    ["round", "240"],
    ["early", "1"],
    ["fence", "3"],
  ]) {
    await app.page.fill(`[data-key="mats.1.${key}"]`, value);
    await app.page.press(`[data-key="mats.1.${key}"]`, "Tab");
  }
  await app.press("run");
  await app.close();
  const config = (await saved(app)).pool?.find((entry) => entry?.mats?.[1]?.lot === "WB");
  const { round, early, fence } = config.mats[1];
  assert.deepEqual([round, early, fence], [240, 1, 3]);
  await app.press("pick:mats.1.mrp:VB");
  assert.equal(await app.page.locator('[data-action="pick:mats.1.lot:WB"]').count(), 0);
  assert.equal(await app.page.locator('[data-key="mats.1.fence"]').count(), 0);
  await app.healthy("with the lot rules");
});

test("a new customer order is checked for availability, and the ledger shows what can be promised", async (t) => {
  const app = await open(t);
  await app.press("tab:1");
  await app.press("new");
  const box = () => app.page.innerText("#atp");
  assert.match(await box(), /Availability check/);
  const elements = await app.page.locator('[data-key="edit.type"] option').allInnerTexts();
  assert.ok(elements.includes("Process order") && !elements.includes("Production order"), elements.join());
  await app.page.selectOption('[data-key="edit.type"]', { label: "Process order" });
  assert.match(await app.dialog(), /This order will consume materials and line time/);
  await app.page.selectOption('[data-key="edit.type"]', { label: "Sales order" });
  await app.page.fill('[data-key="edit.q"]', "99999");
  await app.page.press('[data-key="edit.q"]', "Tab");
  assert.match(await box(), /not all by D28/);
  await app.page.fill('[data-key="edit.q"]', "10");
  await app.page.press('[data-key="edit.q"]', "Tab");
  assert.match(await box(), /All 10 by D01/);
  await app.press("step:edit.q:10");
  assert.match(await box(), /All 20 by D01/, "the buttons refresh it too");
  await app.close();
  await app.press("view:2");
  await app.page.selectOption("[data-mat]", "0");
  await app.press("log:5");
  assert.match(await app.page.innerText("#report"), /Free to promise/);
  await app.healthy("the promise table");
});

test("words of SAP are underlined, their box locks and opens the next one", async (t) => {
  const app = await open(t);
  await app.press("wiki");
  const word = app.page.locator("dialog[open] p .term", { hasText: "transactions" }).first();
  await word.hover();
  const boxes = app.page.locator(".tip");
  await boxes.first().waitFor();
  assert.match(await boxes.first().innerText(), /A screen of SAP/);
  await app.page.waitForSelector(".tip.locked");
  await boxes.first().locator(".term", { hasText: "MD04" }).first().hover();
  await boxes.nth(1).waitFor();
  assert.match(await boxes.nth(1).innerText(), /MD04 · SAP transaction/);
  await app.page.keyboard.press("Escape");
  assert.equal(await boxes.count(), 0);
  assert.ok(await app.page.locator("dialog[open]").count(), "the list stays open");
  await word.click();
  assert.equal(await app.page.locator(".tip.locked").count(), 1, "a tap locks at once");
  await app.close();
  await app.page.waitForFunction(() => !document.querySelector(".tip")); // closing is told a moment later
  await app.healthy("after the boxes");
});

test("a number can be traced back, unfolded and replayed", async (t) => {
  const app = await open(t);
  await app.close(); // the welcome
  await app.press("view:4");
  const cards = () => app.page.locator("#trace .gnode").count();
  const some = await cards();
  await app.press("traceAll");
  assert.ok((await cards()) > some);
  await app.page.locator('[data-action="traceNode:mrp"]').click();
  assert.match(await app.page.innerText("#tracedNode"), /bill of material/);
  assert.ok(await app.page.locator("#tracedNode .term").count(), "its words are explained");
  assert.ok(await app.page.locator("#trace .gnode.off").count(), "what has nothing to do with it fades");
  await app.page.locator('#tracedNode [data-action="traceGo:demand"]').click();
  assert.match(await app.page.innerText("#tracedNode"), /Demand to cover/);
  await app.press("traceFigure:spend");
  assert.match(await app.page.innerText("#tracedNode"), /Purchase spend/);
  await app.press("traceReplay");
  assert.equal(await app.page.locator(".graph.replay").count(), 1);
  await app.healthy("the traced number");
});

test("the books lead from an account to an entry and its document, and can be exported", async (t) => {
  for (const [width, scene] of [
    [1440, 9],
    [390, 0],
  ]) {
    const app = await open(t, width);
    await app.scene(scene);
    await app.clock(11, 50000);
    await app.press("view:4");
    const sheet = () => app.page.innerText("#accounting");
    const [, debit, credit] = (await sheet()).match(/Total\s+(€[\d,.]+)\s+(€[\d,.]+)/);
    assert.equal(debit, credit);
    await app.press("account:211000");
    assert.match(await app.dialog(), /GR\/IR clearing[^]*Balance\s+€0\.00\s/);
    await app.page.locator('dialog [data-action^="doc:"]').first().click();
    assert.match(await app.dialog(), /Journal entry \d+[^]*Supplier invoice[^]*210000 Payables to suppliers/);
    await app.page.locator("dialog .jumps button", { hasText: "Supplier invoice" }).click();
    assert.match(await app.dialog(), /Supplier invoice \d+[^]*Led to\s+Journal entry/);
    await app.close();

    await app.press("books:1");
    assert.match(await sheet(), /Antibiotic pack\s+S · €[\d.]+[^]*Antibiotic broth\s+V · €[\d.]+/);
    await app.press("books:2");
    await app.page.locator('#accounting [data-action^="doc:"]').first().click();
    const costs = /Process order \d+[^]*Charged\s+Credited\s+Difference\s+Materials[^]*The order is settled/;
    assert.match(await app.dialog(), costs);
    assert.equal(/Hours of the line/.test(await app.dialog()), scene === 9);
    await app.close();
    await app.press("books:3");
    assert.match(await sheet(), /4900 · Plant overhead/);

    const [file] = await Promise.all([app.page.waitForEvent("download"), app.press("journalcsv")]);
    const [head, ...lines] = readFileSync(await file.path(), "utf8")
      .trim()
      .split("\n");
    assert.match(head, /^"Entry","Line","Day"/);
    const column = (k) => lines.reduce((total, line) => total + Number(line.slice(1, -1).split('","')[k]), 0);
    assert.ok(lines.length > 200 && Math.abs(column(8) - column(9)) < 1, "debits are credits");
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, "nothing sticks out at " + width);
    await app.healthy("the books at " + width);
  }
});

test("the missing parts list and the order say what a released order lacks, and until when", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.clock(3, 27000);
    await app.press("view:1");
    const list = () => app.page.locator(".sheet", { hasText: /^\s*Missing parts/ }).innerText();
    assert.match(await list(), /SF220-D04-1\s+69 L Antibiotic broth\s+D05\s+D03/);
    assert.match(
      await list(),
      /SF220-D05-1\s+120 L Antibiotic broth\s+D05\s+D04\s+120 L\s+480 g Antibiotic bulk/,
    );
    await app.press("order:SF220-D05-1");
    assert.match(await app.dialog(), /Missing: 120 L Antibiotic broth until D05\./);
    await app.close();
    await app.press("order:SF210-D05-1");
    assert.match(await app.dialog(), /All components are confirmed/);
    await app.close();
    await app.press("view:4");
    await app.page.selectOption("select[data-doctype]", "mo");
    assert.match(await app.page.innerText("#documents"), /60000011[^\n]*REL MSPT/);
    await app.healthy("an order without its broth at " + width);
    await app.clock(4, 27000);
    await app.press("view:1");
    assert.match(await list(), /Every released order has its components/);

    // By hand: a pack order needs vials that nobody has ordered yet. Once they are, nothing is missing.
    await app.press("tab:3");
    await app.press("manual:make:1");
    await app.press("run");
    await app.close();
    const lacks = app.page.locator("#proposals .lacks");
    assert.match((await lacks.allInnerTexts()).join(), /Missing 178 vials Antibiotic vial, not on order yet/);
    await app.press("order:FG100-D02-1");
    assert.match(
      await app.dialog(),
      /If you release it now, this is missing: 178 vials Antibiotic vial, not on/,
    );
    await app.close();
    await app.press("place:SF210-D01-1");
    await app.press("order:FG100-D02-1");
    assert.match(await app.dialog(), /If you release it now, all components are confirmed/);
    await app.healthy("released by hand at " + width);
  }
});

test("the stock/requirements list leads from all materials to one, and from a row to its order", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.clock(3, 27000);
    await app.press("view:2");
    const all = await app.page.innerText("#materials");
    assert.match(all, /Antibiotic broth\s+D04\s+D04\s+D04\s+Short/);
    assert.match(all, /Antibiotic vial\s+D04\s+D08\s+—\s+Fine/);
    await app.press("ledger:3");
    const list = () => app.page.innerText(".elements");
    assert.match(await list(), /D04\s+SafeSt\s+96 Stock is below the safety stock\s+-20\s+-17\.7/);
    assert.match(await list(), /POitem 4500000003\s+RM310-D03-1\s+10 Bring forward to D04\s+\+200\s+-9/);
    assert.match(await list(), /D08\s+End of the replenishment lead time/);
    assert.ok((await app.page.locator(".elements td .term").count()) > 20, "short names are explained");
    await app.healthy("the list at " + width);
    await app.press("doc:4500000003");
    assert.match(await app.dialog(), /Purchase order 4500000003/);
    await app.close();
    await app.press("order:RM310-D03-1");
    assert.match(await app.dialog(), /RM310-D03-1/);
    await app.close();
    // The list is as of the clock: once the purchase has come, it is stock.
    await app.clock(4, 40000);
    assert.doesNotMatch(await list(), /RM310-D03-1/);
  }
});

test("a batch leads to the customers, back to the supplier and to its record", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.clock(7, 45000);
    await app.press("ledger:1");
    await app.press("log:4");
    const list = await app.page.innerText("#batches");
    assert.match(list, /0000000023\s+SF210-D08-1\s+960 vials\s+564 vials\s+Unrestricted/);
    assert.match(list, /0000000014\s+SF210-D04-1\s+924 vials\s+—\s+Used up/);
    await app.press("lot:0000000014");
    const batch = await app.dialog();
    assert.match(batch, /Used in production\s+924 vials/);
    assert.match(batch, /calls back 2 batches of packs, 289 packs in all/);
    assert.match(batch, /only 154 of these packs hold something of it/);
    assert.match(batch, /It went into[\s\S]+0000000018\s+FG100-D05-1\s+804 vials\s+154 packs/);
    assert.match(batch, /It left for[\s\S]+SO-3\s+due D05\s+99\s+D05 · 17:00/);
    assert.match(batch, /It is made of[\s\S]+Empty vial[\s\S]+0000000016\s+PO-19\s+522 vials/);
    await app.healthy("a batch at " + width);
    await app.press("history:0000000014");
    const record = await app.dialog();
    assert.match(record, /Batch record 0000000014[\s\S]+Complete/);
    assert.match(record, /Recipe group, recipe\s+50000002 · 1/);
    assert.match(record, /Empty vial\s+924 vials\s+924 vials\s+0000000005\s+Opening stock\s+402 vials/);
    assert.match(record, /0010 \/ 0011 · FILL01[\s\S]+5\.6 h\s+5\.6 h/);
    assert.match(record, /No room for Antibiotic vial\s+4 h/);
    await app.healthy("a batch record at " + width);
    // From the supplier's batch, its document and its order lead back to it.
    await app.press("lot:0000000014");
    await app.press("lot:0000000016");
    assert.match(await app.dialog(), /Purchase order\s+45\d+[\s\S]+Antibiotic vial[\s\S]+Antibiotic pack/);
    await app.press("order:PO-19");
    assert.match(await app.dialog(), /Batch\s+0000000016/);
    await app.close();
  }
});

test("a bulk batch in its test leads to where it went, and its record waits for the test", async (t) => {
  const app = await open(t, 1440);
  await app.scene(6);
  await app.clock(6, 45000);
  await app.press("view:1");
  await app.page
    .locator("#report .sheet", { hasText: "Bulk batches at" })
    .getByText("Where it went")
    .first()
    .click();
  assert.match(await app.dialog(), /^Batch 00000000\d\d[\s\S]+Antibiotic bulk/);
  await app.close();
  await app.press("view:2");
  await app.press("ledger:2");
  await app.press("log:4");
  const row = app.page.locator("#batches tr", { hasText: "Quality inspection" }).first();
  await row.locator("button").first().click();
  assert.match(
    await app.dialog(),
    /In quality inspection\s+\d+ g[\s\S]+No finished pack holds anything of it yet/,
  );
  await app.page.locator('dialog [data-action^="history:"]').click();
  assert.match(await app.dialog(), /Open[\s\S]*Its test is not decided[\s\S]+Test\s+Filling\s+D03/);
  await app.healthy("a record in its test");
});

test("a product made to order plans each customer order and keeps its stock apart", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.press("view:2");
    await app.press("ledger:0");
    await app.press("view:0");
    await app.press("tab:0");
    await app.press("pick:mats.0.strategy:20");
    assert.match(await app.page.innerText("body"), /Each customer order is planned on its own, lot for lot/);
    await app.press("run");
    await app.close();
    await app.clock(10, 45000);
    await app.press("view:2");
    await app.press("ledger:0");
    const list = await app.page.innerText(".elements");
    assert.match(list, /Stock of no customer order\s+D11\s+Stock\s+\+72/);
    assert.match(list, /Customer order SO-7: its own stock\s+D15\s+PldOrd/);
    await app.press("order:FG100-D15-1");
    assert.match(await app.dialog(), /Made to order for\s+SO-7/);
    await app.close();
    await app.press("log:5");
    assert.match(await app.page.innerText("#report"), /Made to order: nothing is promised from stock/);
    await app.press("log:4");
    const batches = await app.page.innerText("#batches");
    assert.match(batches, /FG100-D\d\d-1 · for SO-\d+/);
    await app.healthy("made to order at " + width);
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= width);
  }
});

test("a plant assembled to order keeps the forecast in a planning segment that cannot be released", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.press("view:2");
    await app.press("ledger:0");
    await app.press("view:0");
    await app.press("tab:0");
    await app.press("pick:mats.0.strategy:50");
    assert.match(await app.page.innerText("body"), /The forecast orders the parts only: it is never packed/);
    await app.press("run");
    await app.close();
    await app.press("view:2");
    await app.press("ledger:0");
    assert.match(
      await app.page.innerText(".elements"),
      /Planning segment: the forecast that orders the parts[\s\S]+IndReq[\s\S]+PldOrd \d+\s+FG100-D09-1/,
    );
    await app.press("order:FG100-D09-1");
    const dialog = await app.dialog();
    assert.match(dialog, /Status\s+Planning segment/);
    assert.match(dialog, /Never: it only plans parts[\s\S]+It can never become a process order/);
    assert.doesNotMatch(dialog, /Fix receipt|Release now/);
    await app.close();
    await app.healthy("assembled to order at " + width);
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= width);
  }
});

test("a plant with posting by hand lists what waits, and posting it lets the lines work", async (t) => {
  for (const width of [1440, 390]) {
    const app = await open(t, width);
    await app.close();
    await app.press("tab:3");
    await app.press("manual:issue:1");
    await app.press("manual:confirm:1");
    await app.press("run");
    await app.close();
    const list = () => app.page.innerText("#postings");
    assert.match(
      await list(),
      /Waiting for goods issue · 3[\s\S]+FG100-D02-1[\s\S]+828 vials Antibiotic vial · 650 vials in stock/,
    );
    assert.match(await list(), /Waiting for confirmation · 0/);
    await app.press("post:issue:all");
    assert.match(await list(), /Waiting for goods issue · 1[\s\S]+178 vials Antibiotic vial · none in stock/);
    await app.clock(0, 50000);
    assert.match(await list(), /Waiting for confirmation · 3[\s\S]+FG100-D02-1[\s\S]+108 packs/);
    await app.press("order:FG100-D02-1");
    const dialog = await app.dialog();
    assert.match(dialog, /Waiting for goods issue\s+Antibiotic vial\s+178 vials · none in stock/);
    assert.match(dialog, /Made, not booked yet\s+108 packs/);
    assert.match(dialog, /Confirmed so far\s+0 of 138 packs/);
    await app.press("post:confirm:FG100-D02-1");
    assert.match(await list(), /Waiting for confirmation · 2/);
    await app.press("post:confirm:all");
    assert.match(await list(), /Nothing is made and unconfirmed/);
    await app.healthy("posting by hand at " + width);
    assert.equal(await app.decisions(), 3);
    const wide = await app.page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= width);
    // Back to automatic: the switch leaves no trace in the planning data.
    await app.press("manual:issue:0");
    await app.press("manual:confirm:0");
    await app.press("run");
    assert.match(await app.dialog(), /Remove \d decisions\?/);
    await app.press("pendingNow");
    await app.close();
    assert.equal(await list(), "");
  }
});

test("a new purchase price changes the cost estimate, not the price in the books", async (t) => {
  const app = await open(t);
  await app.close();
  await app.press("view:4");
  await app.page.selectOption('select[data-master="kind"]', "estimate");
  const show = (id) => app.page.selectOption('select[data-master="id"]', id);
  await show("0");
  const record = () => app.page.innerText("#masterdata");
  assert.match(await record(), /This estimate\s+€3\.08\s[^]*in the books\s+MBEW-STPRS\s+€3\.08\s/);
  await show("2");
  await app.press("setting:mats.3.vendors.0.price"); // the green value in the estimate of the bulk
  await app.page.fill('[data-key="mats.3.vendors.0.price"]', "4.8");
  await app.page.press('[data-key="mats.3.vendors.0.price"]', "Tab");
  await show("0");
  assert.match(await record(), /This estimate\s+€4\.88\s[^]*in the books\s+MBEW-STPRS\s+€3\.08\s/);
  await app.press("run"); // from day 1: the month begins with this data
  await app.close();
  await app.press("view:4");
  assert.match(await record(), /This estimate\s+€4\.88\s[^]*in the books\s+MBEW-STPRS\s+€4\.88\s/);
  await app.healthy("after the price update");
});

test("the plant can be set up by its things: cards, drags and the desk agree", async (t) => {
  const app = await open(t);
  await app.close(); // the welcome
  await app.press("setup");
  const find = `[...document.querySelectorAll(".setting:not([hidden])")]`;
  const valueOf = (name) => app.page.evaluate(`${find}.find(({ title }) => title === "${name}")?.innerText`);
  const openIn = ({ page }, name) =>
    page.evaluate(`${find}.find(({ title }) => title === "${name}").click()`);
  const drag = async (name, dy) => {
    const [x, y] = await app.page.evaluate(
      `(({ x, y, width, height }) => [x + width / 2, y + height / 2])(${find}.find(({ title }) => title === "${name}").getBoundingClientRect())`,
    );
    await app.page.mouse.move(x, y);
    await app.page.mouse.down();
    await app.page.mouse.move(x, y + dy, { steps: 5 });
    await app.page.mouse.up();
  };
  await app.page.waitForFunction(`${find}.length === 18`);
  await app.page.waitForTimeout(1000); // the camera arrives
  assert.equal(await valueOf("Filling shifts"), "8 h");
  await openIn(app, "Filling shifts");
  await app.press("set:shifts.1.hours:16");
  assert.equal(await valueOf("Filling shifts"), "16 h");
  assert.equal(await app.page.inputValue('#fields [data-key="shifts.1.hours"]'), "16"); // the desk follows
  await app.press("setupClose");
  await drag("Pack warehouse", -30);
  assert.equal(await valueOf("Pack warehouse"), "400 packs");
  await drag("Empty vial supplier", 55); // away from the plant: a longer road
  assert.equal(await valueOf("Empty vial supplier"), "A · 5 days");
  await drag("Antibiotic vial lot", -30);
  assert.equal(await valueOf("Antibiotic vial lot"), "360 vials");
  await drag("Antibiotic vial lot", 30);
  assert.equal(await valueOf("Antibiotic vial lot"), "As needed");
  await app.page.click("#run");
  await app.page.waitForFunction(() => !/Edits pending/.test(document.body.innerText));
  await app.page.waitForSelector("#ripple .next"); // the dominoes have fallen, on the floor too
  assert.ok((await app.page.locator(".pin").count()) >= 3);
  assert.ok(await app.page.locator(".pin").first().isVisible());
  assert.equal(await app.page.locator("#ripple .cause").count(), 3);
  await app.page.waitForFunction(() => !document.querySelector("#ripple").innerText.includes("…")); // one run per edit
  await app.healthy("the domino effect");
  await app.press("rippleNext");
  assert.ok(await app.page.isHidden("#ripple"));
  assert.equal(await app.page.locator(".pin").count(), 0);
  assert.equal(await valueOf("Pack warehouse"), "400 packs");
  await app.healthy("after a run");
  // Every card in the plants with one and with two medicines, and a plant with fewer lines after one with more.
  const fresh = await open(t);
  await fresh.close();
  await fresh.press("setup");
  for (const scene of [9, 5, 0]) {
    await fresh.scene(scene);
    const names = await fresh.page.evaluate(`${find}.map(({ title }) => title)`);
    assert.equal(names.length, scene ? 22 : 18);
    for (const name of names) {
      await openIn(fresh, name);
      assert.ok(await fresh.page.isVisible("#setting"), name);
      const choices = await fresh.page.evaluate(() =>
        [...document.querySelectorAll('#setting [data-action^="set:"]')].map(({ dataset }) => dataset.action),
      );
      for (const choice of choices) {
        const isChosen = await fresh.page.evaluate((action) => {
          const find = () =>
            [...document.querySelectorAll("#setting [data-action]")].find((b) => b.dataset.action === action);
          find().click();
          return find()?.classList.contains("selected");
        }, choice);
        assert.ok(isChosen, `${name}: ${choice}`);
      }
      await fresh.healthy(`scenario ${scene}, ${name}`);
    }
    await openIn(fresh, scene ? "Hand packing shifts" : "Filling shifts");
    await fresh.press("discard");
  }
  await fresh.press("setup");
  assert.equal(await fresh.page.evaluate(`${find}.length`), 0);
  assert.ok(await fresh.page.isHidden("#setting"));
  await fresh.healthy("back to the running plant");
});

test("the hidden mode comes and goes with its word, and speaks with the numbers of the plan", async (t) => {
  const app = await open(t);
  await app.close();
  const { keyboard } = app.page;
  await app.page.focus("#fields input");
  await keyboard.type("chaos");
  assert.equal(await app.page.evaluate(() => document.getElementById("jury")), null); // not from a field
  await app.page.evaluate(() => document.activeElement.blur());
  await keyboard.type("chaos");
  await app.page.waitForSelector(".verdict");
  await keyboard.press("Escape");
  assert.equal(await app.page.locator(".verdict").count(), 0);
  assert.equal(await app.page.locator(".juror").count(), 3);
  await app.page.click('#fields [data-action="mats.1.lot:MB"], #fields [data-key="mats.1.lot"][data-value="MB"], #fields button:has-text("MB")');
  assert.match(await app.page.innerText(".rant"), /^Magda, warehouse\s+A whole month/);
  await app.page.click("#run");
  await app.press("bet:magda");
  await app.page.waitForSelector("#ripple .pays");
  await app.page.evaluate(() => document.querySelector(".verdict")?.click());
  assert.match(await app.page.innerText("#ripple .call"), /[01] of 1 bets right/);
  const blocked = (await app.page.innerText("#metrics")).match(/Blocked time\s+([\d.]+)/)[1];
  assert.match(await app.page.innerText("#ripple"), new RegExp(`→ ${Math.round(blocked)} h`)); // Magda's own figure
  assert.equal(await app.page.locator(".bet").count(), 0);
  await app.healthy("with the three of them");
  await app.page.reload();
  await app.page.waitForSelector("#jury"); // they came back
  await app.close();
  await app.page.evaluate(() => document.activeElement?.blur());
  await keyboard.type("chaos");
  assert.equal(await app.page.locator("#jury").count(), 0);
  assert.equal(await app.page.evaluate(() => document.body.classList.contains("chaos")), false);
  await app.healthy("without them");
});

test("the SAP process can be stepped, played and followed for one order", async (t) => {
  const app = await open(t);
  await app.close(); // the welcome
  await app.press("view:4");
  const count = (id) =>
    app.page.evaluate(
      (name) => Number(document.querySelector(`[data-action="processAt:${name}"] b`).innerText.replace(",", "")),
      id,
    );
  const clock = () => app.page.innerText(".process-clock");
  await app.press("processStart");
  assert.equal(await clock(), "D01 · 00:00");
  assert.equal(await count("gi"), 0);
  await app.press("processStep");
  assert.notEqual(await clock(), "D01 · 00:00");
  assert.match(await app.page.innerText(".process-told"), /\d{7,}/);
  // Playing goes on by itself, and a press stops it.
  await app.press("processPlay");
  await app.page.waitForFunction(() => /D02/.test(document.querySelector(".process-clock").innerText));
  await app.press("processPlay");
  const stopped = await clock();
  await app.page.waitForTimeout(1000);
  assert.equal(await clock(), stopped);
  assert.ok((await count("gi")) > 0);
  await app.healthy("after playing");
  // Leaving the view stops it too.
  await app.press("processPlay");
  await app.press("view:1");
  await app.page.waitForTimeout(900);
  await app.press("view:4");
  assert.match(await app.page.innerText('[data-action="processPlay"]'), /Play/);
  // One order: only its own documents, and in the end it is delivered.
  await app.page.selectOption("select[data-process]", "SO-1");
  assert.equal(await count("so"), 1);
  for (let k = 0; k < 40 && !(await count("pgi")); k++) {
    await app.press("processStep");
  }
  assert.equal(await count("pgi"), 1);
  await app.press("processAt:mo");
  assert.match(await app.page.innerText(".process-detail"), /AUFK-AUFNR|No document yet/);
  await app.healthy("one order followed");
});

test("SAP documents are listed by kind, and each leads to the one before", async (t) => {
  const app = await open(t);
  await app.close(); // the welcome
  await app.press("view:4");
  for (let k = 0; k < 12; k++) {
    await app.press("next");
  }
  await app.page.selectOption("select[data-doctype]", "dl");
  await app.page.locator('#documents [data-action^="doc:"]').first().click();
  assert.match(await app.dialog(), /Outbound delivery 80000/);
  const step = app.page.locator("dialog[open] .jumps button", { hasText: "Material document" }).first();
  await step.click();
  assert.match(await app.dialog(), /Material document 49000[^]*101 · Goods receipt/);
  await app.healthy("a document");
  await app.close();
  for (const type of ["so", "pl", "mo", "po", "rs", "cf", "md", "iv"]) {
    await app.page.selectOption("select[data-doctype]", type);
    await app.page.locator('#documents [data-action^="doc:"]').first().click();
    await app.healthy("document of kind " + type);
    await app.close();
  }
});

test("every value of the master data that can be changed leads to its setting", async (t) => {
  for (const [width, scene] of [
    [1440, 9],
    [390, 0],
  ]) {
    const app = await open(t, width);
    await app.close();
    if (scene) {
      await app.scene(scene);
    }
    const kinds = await app.page.evaluate(() => {
      const view = [...document.querySelectorAll("[data-action]")].find((e) => e.dataset.action === "view:4");
      view.click();
      return [...document.querySelector('select[data-master="kind"]').options].map(({ value }) => value);
    });
    assert.equal(kinds.length, 10);
    const seen = new Set();
    for (const kind of kinds) {
      await app.press("view:4");
      await app.page.selectOption('select[data-master="kind"]', kind);
      const ids = await app.page.evaluate(() =>
        [...document.querySelector('select[data-master="id"]').options].map(({ value }) => value),
      );
      for (const id of ids) {
        await app.press("view:4");
        await app.page.selectOption('select[data-master="id"]', id);
        const actions = await app.page.evaluate(() =>
          [...document.querySelectorAll('#masterdata [data-action^="setting:"]')].map(
            (e) => e.dataset.action,
          ),
        );
        for (const action of actions) {
          const like = kind + action.replace(/\d+/g, "#"); // one of each kind is enough
          if (seen.has(like)) {
            continue;
          }
          seen.add(like);
          await app.press("view:4");
          const spot = await app.page.evaluate((name) => {
            document.querySelectorAll(".spot").forEach((e) => e.classList.remove("spot"));
            [...document.querySelectorAll("#masterdata [data-action]")]
              .find((e) => e.dataset.action === name)
              .click();
            const element = document.querySelector(".spot");
            const box = element?.getBoundingClientRect();
            return !!box && box.width > 0 && box.bottom > 0 && box.top < innerHeight;
          }, action);
          assert.ok(spot, `${kind} ${id}: ${action} at ${width}`);
        }
      }
    }
    assert.ok(seen.size > (scene ? 50 : 35), "only " + seen.size);
    await app.healthy("master data at " + width);
  }
});

test("a record shows an edit at once, and the version MRP chose is on the order", async (t) => {
  const app = await open(t);
  await app.close();
  await app.press("view:4");
  await app.page.selectOption('select[data-master="kind"]', "material");
  await app.page.selectOption('select[data-master="id"]', "1");
  await app.press("materials");
  await app.press("choose:1");
  await app.press("pick:mats.1.lot:FX");
  assert.match(
    await app.page.innerText("#masterdata"),
    /Fixed lot size[^]*FX · Fixed|FX · Fixed[^]*Fixed lot size/,
  );
  await app.press("pick:mats.1.lot:EX");
  await app.page.evaluate(() => (document.querySelector("#recipe").open = true));
  const set = (key, value) =>
    app.page.evaluate(
      ([name, next]) => {
        const field = document.querySelector(`[data-key="${name}"]`);
        if (field.type === "checkbox") {
          field.checked = next;
        } else {
          field.value = next;
        }
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
      },
      [key, value],
    );
  await set("mats.1.versions.0.max", "300");
  await set("mats.1.anyVersion", true);
  await app.page.selectOption('select[data-master="kind"]', "version");
  await app.page.selectOption('select[data-master="id"]', "1-0");
  assert.match(await app.page.innerText("#masterdata"), /Lot size to[^]*300[^]*MRP may choose it/);
  await app.press("run");
  await app.close();
  await app.clock(9, 9 * 86400);
  await app.press("view:4");
  await app.page.selectOption("select[data-doctype]", "mo");
  const versions = new Set();
  for (const button of await app.page.locator('#documents [data-action^="doc:"]').all()) {
    await button.click();
    const text = await app.dialog();
    if (/Antibiotic vial/.test(text)) {
      versions.add(text.match(/Production version\s+(\d{4} · [A-Za-z ]+)/)[1].trim());
    }
    await app.close();
  }
  assert.deepEqual([...versions].sort(), ["0001 · Standard", "0002 · High speed"]);
  await app.healthy("versions chosen by MRP");
});

test("plant and storage locations show where each material lies", async (t) => {
  const app = await open(t);
  await app.close(); // the welcome
  await app.scene(8);
  await app.press("view:4");
  const text = await app.page.innerText("#organisation");
  assert.match(text, /Client[^]*100[^]*Company code[^]*1000[^]*Sales area[^]*RM01[^]*Unrestricted/i);
  await app.press("ledger:1");
  await app.press("log:4");
  assert.match(await app.page.innerText("#report"), /BB01 · Vial buffer/);
  await app.healthy("the storage locations");
});

/** Types a value into a field of the desk. */
const fill = (app, key, value) =>
  app.page.evaluate(
    ([name, text]) => {
      const field = document.querySelector(`#fields [data-key="${name}"]`);
      field.value = text;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [key, String(value)],
  );

test("a new player saves a plant, and wins three stars for it", async (t) => {
  const app = await open(t);
  await app.press("scene:2");
  assert.match(await app.dialog(), /Late supplier[\s\S]*Within the budget/);
  await app.close();
  await app.press("materials");
  await app.press("choose:4");
  await fill(app, "mats.4.allocation", "B");
  await app.press("run");
  assert.match(await app.dialog(), /Goal reached/);
  assert.equal(await app.page.locator(".starlist .won").count(), 2);
  await app.press("sturdy");
  await app.page.waitForSelector("#sturdy .good", { timeout: 60000 });
  assert.equal(await app.page.locator(".starlist .won").count(), 3);
  await app.close();
  await app.page.reload();
  await app.page.waitForSelector("#seek");
  await app.press("scenarios");
  assert.match(await app.dialog(), /3 of 27 stars/);
  assert.match(await app.dialog(), /best €31,171/);
  await app.healthy("after three stars");
});

test("a result says what is missing, and the bet is open to everybody", async (t) => {
  const app = await open(t);
  await app.scene(1);
  await app.press("tab:2");
  await app.press("line:2");
  await fill(app, "shifts.2.hours", 10);
  await app.press("run");
  const toast = await app.page.innerText("#toast");
  assert.match(toast, /92\.5% on time, up 8\.7 points\. 1\.5 points to go\. Largest delay: 127 packs due D10\./);
  assert.match(toast, /See late orders\s+Domino effect/);
  await app.page.waitForFunction(() => {
    const box = (find) => document.querySelector(find).getBoundingClientRect();
    return box("#toast.show").bottom <= box('#notice [data-action="goal"]').top; // the target stays in sight
  });
  await app.press("ripple");
  await app.page.waitForSelector('#ripple [data-action="bets"]', { timeout: 20000 });
  await app.press("bets");
  await fill(app, "shifts.2.hours", 9);
  await app.press("run");
  await app.press("bet:magda");
  await app.page.waitForSelector("#ripple .call", { timeout: 20000 });
  assert.equal(await app.page.locator("#jury").count(), 0);
  assert.match(await app.page.innerText("#ripple"), /You called it\. 1 of 1 bets right/);
  await app.healthy("after a bet");
});

for (const width of [1440, 390]) {
  test(`goods from nothing win no star, but a crooked tycoon gets away with some at ${width}`, async (t) => {
    const app = await open(t, width);
    await app.scene(3);
    await app.press("materials");
    await app.press("choose:0");
    await fill(app, "mats.0.stock", 9999);
    await app.press("run");
    assert.equal(await app.dialog(), "");
    assert.match(await app.page.innerText("#toast"), /It does not count/);
    await app.press("goal");
    assert.match(await app.dialog(), /opening stock, 9,927 packs more/);
    await app.close();
    await app.page.evaluate(() => document.activeElement?.blur());
    await app.page.keyboard.type("tycoon");
    assert.match(await app.dialog(), /You know the right people/);
    await app.close();
    await app.press("goal");
    assert.match(await app.dialog(), /Raided/);
    await app.close();
    await fill(app, "mats.0.stock", 600);
    await app.press("tab:2");
    await app.press("line:2");
    await fill(app, "shifts.2.hours", 9);
    await app.press("run");
    assert.match(await app.dialog(), /The deal is done[\s\S]*Your best deal here/);
    assert.deepEqual(await cutOff(app.page, DIALOG_BOXES), []);
    await app.press("fairPlay");
    assert.match(await app.page.innerText("#notice"), width > 800 ? /Nothing bent yet/ : /./);
    await app.close();
    await app.press("tab:0");
    assert.equal(await app.page.inputValue('#fields [data-key="mats.0.stock"]'), "72");
    await app.page.evaluate(() => document.activeElement?.blur());
    await app.page.keyboard.type("verreux");
    assert.match(await app.dialog(), /Honest again/);
    await app.healthy("honest again");
  });
}
