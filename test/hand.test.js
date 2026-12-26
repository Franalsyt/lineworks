// Goods issue and confirmation by hand: nothing moves without its posting, and the books still agree.
import assert from "node:assert/strict";
import { test } from "node:test";
import { batchesAt } from "../src/engine/batches.js";
import { documents } from "../src/engine/documents.js";
import { postingsAt } from "../src/engine/postings.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { sum } from "../src/engine/util.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { stockByLocation } from "../src/ui/stock.js";

const DAY = 86400;
const HOUR = 3600;
const [PACK, VIAL, BULK] = [0, 1, 2];
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);

function config(k, manual = { issue: true, confirm: true }) {
  const own = prepareConfig(createScenario(k));
  Object.assign(own.manual, manual);
  return own;
}
/** Every number that a process order of this plant can get, replans included. */
const numbers = (own) =>
  own.mats.flatMap(({ source }, m) => {
    const code = ["FG100", "SF210", "SF220", null, null, null, "FG200", "SF310", "SF320"][m];
    return code && source !== "F"
      ? Array.from(
          { length: 224 },
          (_, i) => `${code}-D${String((i >> 3) + 1).padStart(2, "0")}-${(i % 8) + 1}`,
        )
      : [];
  });
/** A player who posts everything that waits, every `hours` hours. */
const diligent = (own, hours = 2, types = ["issue", "confirm"]) => {
  const orders = numbers(own);
  const decisions = [];
  for (let t = 6 * HOUR; t < 28 * DAY; t += hours * HOUR) {
    types.forEach((type) => decisions.push({ t, type, orders }));
  }
  return decisions;
};
const events = (run, why) => run.des.events.filter((event) => event.why === why);

test("without a posting nothing is made, and the released orders are listed with what they need", () => {
  const run = runFactory(config(0));
  assert.equal(run.kpi.packed, 0);
  assert.equal(events(run, "Component issue").length, 0);
  const { issues, confirms } = postingsAt(run, 3 * DAY);
  assert.ok(issues.length > 5);
  assert.deepEqual(confirms, []);
  for (const { order, items } of issues) {
    assert.ok(order.placed <= 3 * DAY && order.ops);
    for (const { m, q, stock } of items) {
      const each = order.bom.find((item) => item.m === m).q / order.q;
      assert.ok(q >= each * order.q - 1e-6 && stock >= 0, `${order.no} needs ${q}`);
    }
  }
});

test("a goods issue takes the parts from stock for one order, and the line starts", () => {
  const time = 7 * HOUR;
  const waiting = postingsAt(runFactory(config(6, { issue: true })), time).issues.find(
    ({ order, items }) => order.m === VIAL && items.every(({ q, stock }) => stock >= q),
  );
  const { order, items } = waiting;
  const decisions = [{ t: time, type: "issue", orders: [order.no] }];
  const run = runFactory(config(6, { issue: true }), { decisions });
  const issued = events(run, "Component issue").filter(({ lot, t }) => lot === order.id && t === time);
  for (const { m, q, stock } of items) {
    near(
      sum(issued, (event) => (event.m === m ? -event.q : 0)),
      Math.min(q, stock),
      "issued " + m,
    );
    near(run.des.stockAt(m, time), stock - Math.min(q, stock), "stock " + m);
  }
  assert.ok(run.orders[order.id - 1].startAt >= time, "the line starts only now");
});

test("what an order did not use of its goods issue goes back to stock", () => {
  // With component scrap an order gets more than good vials take.
  const own = config(6, { issue: true });
  const run = runFactory(own, { decisions: diligent(own, 2, ["issue"]) });
  const done = run.orders.filter(({ m, finish }) => m === VIAL && finish != null);
  assert.ok(done.length > 5);
  for (const order of done) {
    assert.ok(
      events(run, "Issues complete").some(({ lot }) => lot === order.id),
      order.no,
    );
    assert.equal(order.staged, undefined, order.no);
  }
  const back = events(run, "Returned from order");
  assert.ok(back.length && back.every(({ q, order }) => q > 0 && order));
});

test("output waits for its confirmation: it takes space, and is no stock before", () => {
  const own = config(0, { confirm: true });
  const all = runFactory(own);
  const [first] = events(all, "Output").filter(({ m }) => m === PACK);
  const time = first.t + 60;
  const stock = all.des.stockAt(PACK, time);
  const { confirms } = postingsAt(all, time);
  const waiting = confirms.find(({ order }) => order.m === PACK);
  assert.ok(waiting.q > 0);
  near(all.des.stockAt(PACK, 0), stock + 0, "nothing was received yet");
  const run = runFactory(own, { decisions: [{ t: time, type: "confirm", orders: [waiting.order.no] }] });
  near(run.des.stockAt(PACK, time), stock + waiting.q, "received at the confirmation");
  const received = (when) =>
    sum(documents(run, when), ({ type, movement, order, q }) =>
      type === "md" && movement === "101" && order === waiting.order.id ? q : 0,
    );
  assert.equal(received(time - 1), 0);
  near(received(time), waiting.q, "goods receipt");
  const [before, after] = [time - 1, time].map(
    (when) =>
      documents(run, when).find(({ type, order }) => type === "mo" && order === waiting.order.id).status,
  );
  assert.ok(!before.includes("CNF") && after.includes("PCNF"), `${before} then ${after}`);
  const hours = (when) =>
    documents(run, when).filter(({ type, order }) => type === "cf" && order === waiting.order.id);
  assert.deepEqual(hours(time - 1), [], "no confirmation before it is posted");
  assert.ok(hours(time).length === 1 && hours(time)[0].machine > 0);
});

test("managed bulk is tested only once it is confirmed", () => {
  const run = runFactory(config(6, { confirm: true }));
  assert.equal(run.batches.length, 0);
  const played = runFactory(config(6, { confirm: true }), {
    decisions: diligent(config(6), 6, ["confirm"]),
  });
  assert.ok(played.batches.some(({ m, log }) => m === BULK && log.some(({ state }) => state === "Released")));
});

test("a player who posts often gets what the automatic plant gets", () => {
  const auto = runFactory(prepareConfig(createScenario(0)));
  const own = config(0);
  const run = runFactory(own, { decisions: diligent(own) });
  assert.equal(run.kpi.packed, auto.kpi.packed);
  assert.ok(Math.abs(run.kpi.service - auto.kpi.service) < 2, `${run.kpi.service} and ${auto.kpi.service}`);
});

test("with both by hand, stock, batches, documents and accounts agree", () => {
  for (const k of [0, 7]) {
    const own = config(k);
    const run = runFactory(own, { decisions: diligent(own, 3) });
    // Only a plant with component scrap issues more than it uses.
    assert.equal(events(run, "Returned from order").length > 0, !!own.quality, "returns in scenario " + k);
    for (const time of [3.3 * DAY, 14.6 * DAY, 28 * DAY]) {
      const list = batchesAt(run, time);
      run.config.mats.forEach((_, m) => {
        const [store] = stockByLocation(run, m, time);
        const at = `scenario ${k}, material ${m}, day ${time / DAY}`;
        const mine = list.filter((batch) => batch.m === m);
        near(
          sum(mine, ({ free }) => free),
          store.unrestricted,
          at + ", free",
        );
        near(
          sum(mine, (batch) => batch.test),
          store.quality,
          at + ", in its test",
        );
      });
      const docs = documents(run, time);
      const moved = (movement, order, m) =>
        sum(docs, (doc) => (doc.movement === movement && doc.order === order && doc.m === m ? doc.q : 0));
      for (const needs of docs.filter(({ type, order }) => type === "rs" && order)) {
        for (const item of needs.items) {
          const net = moved("261", needs.order, item.m) - moved("262", needs.order, item.m);
          near(item.withdrawn, net, `reservation of order ${needs.order}`);
        }
      }
      for (const entry of docs.filter(({ type }) => type === "fi")) {
        near(
          sum(entry.lines, ({ amount }) => amount),
          0,
          "entry " + entry.no,
        );
      }
    }
  }
});

test("switching back to automatic confirms what was waiting", () => {
  const own = config(0, { confirm: true });
  const t = 2 * DAY + HOUR;
  const next = config(0, {});
  const run = runFactory(own, { decisions: [{ t, type: "replan", config: next }] });
  assert.ok(postingsAt(run, t - 60).confirms.length > 0);
  assert.deepEqual(postingsAt(run, t).confirms, []);
  assert.ok(run.kpi.packed > 1000);
});

test("when there is not enough for all, the order that is due first is served", () => {
  const time = 7 * HOUR;
  const run = runFactory(config(0));
  const open = postingsAt(run, time).issues;
  const orders = open.map(({ order }) => order.no).reverse();
  const posted = runFactory(config(0), { decisions: [{ t: time, type: "issue", orders }] });
  const served = events(posted, "Component issue")
    .filter(({ t }) => t === time)
    .map(({ lot }) => run.orders[lot - 1].d);
  assert.deepEqual(
    served,
    [...served].sort((a, b) => a - b),
  );
});

test("postings are saved with the game", () => {
  const opening = config(0);
  const decisions = [
    { t: 7 * HOUR, type: "issue", orders: ["SF210-D01-1"] },
    { t: 9 * HOUR, type: "confirm", orders: ["SF210-D01-1"] },
  ];
  const game = { opening, decisions };
  const saved = JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [] }));
  const back = unpackGames(JSON.parse(saved)).game;
  assert.deepEqual(back.decisions, decisions);
  assert.equal(back.opening.manual.issue, true);
});
