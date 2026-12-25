// The SAP documents of a run: they add up to what happened, and each follows from an earlier one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOC_TYPES, MOVEMENT_NAMES, documents } from "../src/engine/documents.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const END = 28 * 86400;
const plants = [0, 6, 8, 9].map((scene) => {
  const run = runFactory(prepareConfig(createScenario(scene)));
  const list = documents(run, END);
  return { scene, run, list, byNo: new Map(list.map((doc) => [doc.no, doc])) };
});
const total = (list) => list.reduce((sum, { q }) => sum + q, 0);
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);

test("numbers are unique, kinds are known, and links go both ways", () => {
  for (const { scene, list, byNo } of plants) {
    assert.equal(byNo.size, list.length, "scene " + scene);
    for (const doc of list) {
      assert.ok(DOC_TYPES[doc.type] && doc.status && doc.q >= 0, doc.no);
      assert.ok(!doc.movement || MOVEMENT_NAMES[doc.movement], doc.no);
      for (const no of doc.from) {
        assert.ok(byNo.get(no).to.includes(doc.no), doc.no);
      }
    }
  }
});

test("what was made, received, issued and delivered is what the documents say", () => {
  for (const { scene, run, list } of plants) {
    const of = (type, movement) => list.filter((doc) => doc.type === type && doc.movement === movement);
    const direct = run.orders.filter(({ kind }) => !["Quality release", "Stock transfer"].includes(kind));
    for (const order of direct.filter(({ posted, dropped }) => posted > 0 && dropped == null)) {
      const receipts = of("md", "101").filter(({ ref }) => ref === order.no);
      near(total(receipts), order.posted, `scene ${scene}, ${order.no} received`);
    }
    const issued = run.des.events.filter(({ why }) => why === "Component issue");
    near(total(of("md", "261")), -total(issued), "scene " + scene + " issued");
    near(total(of("md", "601")), total(list.filter(({ type }) => type === "dl")), "scene " + scene);
    const shipped = run.des.trucks.flatMap(({ kind, items }) => (kind === "Outbound" ? items : []));
    near(total(of("md", "601")), total(shipped), "scene " + scene + " delivered");
  }
});

test("every posting follows from a document that is not later", () => {
  const postings = ["mo", "po", "cf", "md", "dl", "iv", "bl", "il", "rs"];
  for (const { scene, list, byNo } of plants) {
    for (const doc of list.filter(({ type }) => postings.includes(type))) {
      const what = `scene ${scene}, ${DOC_TYPES[doc.type].name} ${doc.no}`;
      if (!["md", "po"].includes(doc.type)) {
        assert.ok(doc.from.length, what + " has nothing before it");
      }
      const before = doc.from.map((no) => byNo.get(no));
      const nextDay = (Math.floor(doc.t / 86400) + 1) * 86400; // one posting stands for the whole day
      assert.ok(
        before.every((other) => other.type === "pl" || other.t < nextDay),
        what,
      );
    }
  }
});

test("a delivery can be traced back to what was bought for it", () => {
  const { list, byNo } = plants[0];
  const behind = (doc, seen = new Set()) => {
    for (const no of doc.from) {
      if (!seen.has(no)) {
        seen.add(no);
        behind(byNo.get(no), seen);
      }
    }
    return seen;
  };
  const delivery = list.findLast(({ type }) => type === "dl");
  const kinds = new Set([...behind(delivery)].map((no) => byNo.get(no).type));
  for (const kind of ["so", "md", "cf", "mo", "pl", "rs", "po", "pr"]) {
    assert.ok(kinds.has(kind), kind);
  }
});

test("the documents of an earlier moment are those that existed then", () => {
  const { run } = plants[2];
  const then = 9 * 86400 + 36000;
  const early = documents(run, then);
  assert.ok(early.length > 100 && early.length < plants[2].list.length);
  assert.ok(early.every(({ t }) => t <= then));
  assert.ok(
    early.filter(({ type }) => type === "so").length <
      plants[2].list.filter(({ type }) => type === "so").length,
  );
});

test("invoices carry amounts, and billing exists only where customers have prices", () => {
  const amounts = ({ list }, type) => list.filter((doc) => doc.type === type).map(({ amount }) => amount);
  assert.ok(amounts(plants[0], "iv").every((amount) => amount >= 0));
  assert.equal(amounts(plants[0], "bl").length, 0);
  assert.ok(amounts(plants[3], "bl").length > 0);
});

test("every goods movement names its storage location, and packs pass the dock where there is one", () => {
  for (const { scene, run, list } of plants) {
    const moved = list.filter(({ type }) => type === "md");
    assert.ok(
      moved.every(({ plant, sloc }) => plant === "1000" && sloc),
      "scene " + scene,
    );
    const picked = moved.filter(({ movement }) => movement === "311");
    const out = moved.filter(({ movement }) => movement === "601");
    const events = run.des.events.filter(({ why }) => why === "To the dock");
    near(total(picked), -total(events), "scene " + scene + " to the dock");
    assert.ok(
      out.every(({ sloc }) => sloc === (run.config.site ? "SH01" : "FG01")),
      "scene " + scene,
    );
  }
});

test("a converted planned order is deleted, and its production order still names it", () => {
  for (const { scene, list, byNo } of plants) {
    const converted = list.filter(({ type, gone }) => type === "pl" && gone);
    assert.ok(converted.length > 10, "scene " + scene);
    for (const planned of converted) {
      assert.equal(planned.status, "Deleted at conversion");
      assert.ok(
        planned.to.some((no) => byNo.get(no).type === "mo"),
        planned.no,
      );
    }
    assert.ok(
      list.filter(({ type, gone }) => type === "pl" && !gone).every(({ status }) => status !== "Converted"),
    );
  }
});

test("the status of a production order builds up as in SAP", () => {
  const { run } = plants[0];
  const seen = new Set();
  for (const time of [86400, 9 * 86400 + 36000, END]) {
    for (const doc of documents(run, time).filter(({ type }) => type === "mo")) {
      assert.match(doc.status, /^REL( PCNF| CNF)?( PDLV| DLV)?( TECO)?$/, doc.no);
      seen.add(doc.status);
    }
  }
  assert.ok(seen.has("REL") && seen.has("REL PCNF PDLV") && seen.has("REL CNF DLV"), [...seen].join(", "));
});

test("a transfer from another plant is a stock transport order, received with 101 and not invoiced", () => {
  for (const { scene, list, byNo } of plants) {
    const orders = list.filter(({ type }) => type === "st");
    assert.equal(orders.length, 1, "scene " + scene);
    const next = orders[0].to.map((no) => byNo.get(no));
    assert.deepEqual(
      next.map(({ type, movement }) => [type, movement]),
      [["md", "101"]],
      "scene " + scene,
    );
  }
});

test("a batch that fails and is scrapped leaves quality stock with 553", () => {
  const config = prepareConfig(createScenario(6));
  config.quality.onFail = "Scrap";
  const list = documents(runFactory(config), END);
  assert.ok(list.some(({ movement }) => movement === "553"));
  assert.ok(list.every(({ movement }) => movement !== "551"));
});
