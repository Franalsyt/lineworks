// The built page in a real browser: what has not happened yet stays hidden, and a random clicker.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawWorld } from "../src/engine/world.js";
import { dice } from "./checks.js";
import { worldOpening } from "./helpers.js";
import { open } from "./page.js";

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
