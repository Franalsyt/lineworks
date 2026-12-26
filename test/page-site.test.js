// The built page in a real browser: the dock, trucks, costs and exports.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DIALOG_BOXES, cutOff, open } from "./page.js";

const SITE_BOXES = "#site .scroll, #site .pickups, #site .places, #site section";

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
