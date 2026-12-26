// The built page in a real browser: setting up the plant, SAP documents, master data and the stars.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DIALOG_BOXES, cutOff, open } from "./page.js";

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
