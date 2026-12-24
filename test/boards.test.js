import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { boardsAt, cardTone } from "../src/floor/boards.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const AUTOMATIC = { buy: false, make: false };
const BY_HAND = { buy: true, make: true };
const opening = (manual) => Object.assign(prepareConfig(createScenario()), { manual });

test("in automatic mode no card ever waits for the player", () => {
  const run = runFactory(opening(AUTOMATIC));
  for (let t = 0; t < 28 * DAY; t += 3 * HOUR) {
    assert.ok(run.orders.every((order) => cardTone(order, AUTOMATIC, t) !== "yours"));
  }
});

test("a released order turns from yellow to green at the moment of the decision, not before", () => {
  const start = opening(BY_HAND);
  const t = 10 * HOUR;
  const due = runFactory(start).orders.find((order) => order.ops && cardTone(order, BY_HAND, t) === "yours");
  const run = runFactory(start, { decisions: [{ t, type: "place", orders: [due.no] }] });
  const order = run.orders.find(({ no }) => no === due.no);
  assert.equal(cardTone(order, BY_HAND, t - 1), "yours");
  assert.ok(["set", "busy"].includes(cardTone(order, BY_HAND, t)));
});

test("a placed purchase is on the way until its truck has been", () => {
  const start = opening(BY_HAND);
  const buy = runFactory(start).orders.find((order) => !order.ops && cardTone(order, BY_HAND, 0) === "yours");
  const run = runFactory(start, { decisions: [{ t: 0, type: "place", orders: [buy.no] }] });
  const order = run.orders.find(({ no }) => no === buy.no);
  assert.ok(["set", "late"].includes(cardTone(order, BY_HAND, order.docked - 1)));
  assert.equal(cardTone(order, BY_HAND, order.finishAt), null);
});

test("the customer board shows exactly the packs that are late", () => {
  for (const manual of [AUTOMATIC, BY_HAND]) {
    const run = runFactory(opening(manual));
    for (let day = 0; day < 28; day++) {
      const text = boardsAt(run, manual, (day + 1) * DAY)[4].text;
      const { backlog } = run.snap[day];
      assert.equal(text.endsWith("late"), backlog > 0, `day ${day}: ${text}`);
      if (backlog > 0) {
        assert.equal(Number(text.replace(/\D/g, "")), backlog);
      }
    }
  }
});

test("boards count orders and never use the word of a running machine", () => {
  for (const scenario of [0, 4, 5, 6]) {
    const config = prepareConfig(createScenario(scenario));
    const run = runFactory(config);
    for (let t = 0; t < 28 * DAY; t += HOUR) {
      for (const { text } of boardsAt(run, config.manual ?? AUTOMATIC, t)) {
        assert.notEqual(text, "Running", `scenario ${scenario} at ${t}`);
      }
    }
  }
});

test("an order that is not past its day yet will be late, afterwards it is late", () => {
  const start = prepareConfig(createScenario());
  const run = runFactory(start);
  const purchases = (t) => boardsAt(run, start.manual ?? AUTOMATIC, t)[0];
  assert.equal(purchases(7.5 * HOUR).text, "2 will be late");
  const [first] = purchases(7.5 * HOUR).cards.filter((card) => card.tone === "late");
  assert.match(purchases((first.due + 1) * DAY + HOUR).text, /^\d+ late$/);
});
