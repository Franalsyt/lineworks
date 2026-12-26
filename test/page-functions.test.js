// The built page in a real browser: the list of functions, orders, batches, stock and the books.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { open, saved, studyText } from "./page.js";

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
