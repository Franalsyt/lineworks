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
      assert.ok(DOC_TYPES[doc.type] && doc.status, doc.no);
      assert.ok(doc.q >= 0 || doc.type === "fi", doc.no); // the costs of a day have no quantity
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
    const follows = ({ type, center }) => postings.includes(type) && !(type === "rs" && center); // or by hand
    for (const doc of list.filter(follows)) {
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

test("stock reserved by hand is issued to a cost center on its day, and only then", () => {
  for (const { scene, run, list, byNo } of plants) {
    const reserved = list.filter(({ type, center }) => type === "rs" && center);
    assert.deepEqual(
      reserved.map(({ m, q, d, status }) => ({ m, q, d, status })),
      [{ m: 4, q: 180, d: 4, status: "Withdrawn" }],
      "scene " + scene,
    );
    const [doc] = reserved;
    const issues = doc.to.map((no) => byNo.get(no));
    assert.ok(issues.every((one) => one.movement === "201" && one.center === doc.center));
    near(total(issues), 180, "scene " + scene + " issued");
    assert.equal(list.filter(({ movement }) => movement === "201").length, issues.length);
    const before = documents(run, 3 * 86400).find(({ no }) => no === doc.no);
    assert.equal(before.status, "Open");
    assert.equal(before.to.length, 0);
  }
});

test("a replan that adds a forecast and a reservation enters them at its own time", () => {
  const opening = prepareConfig(createScenario(0));
  const config = structuredClone(opening);
  config.orders.push(
    { id: "RS-900", type: 2, m: 5, d: 9, q: 12.5, locked: true },
    { id: "FC-901", type: 1, m: 0, d: 20, q: 30, locked: true },
  );
  config.lastLine = 901;
  const t = 5 * 86400 + 30000;
  const run = runFactory(opening, { decisions: [{ t, type: "replan", config }] });
  const list = documents(run, END);
  const find = (type, id) => list.find((doc) => doc.type === type && doc.ref === id);
  assert.equal(find("rs", "RS-900").t, t);
  assert.equal(find("fc", "FC-901").t, t);
  assert.equal(documents(run, t - 1).filter(({ ref }) => ["RS-900", "FC-901"].includes(ref)).length, 0);
  const issued = list.filter(({ movement, m }) => movement === "201" && m === 5);
  near(total(issued), 12.5, "the exact quantity, not the rounded one of the text");
});

test("a batch taken back after its release is received once and blocked again", () => {
  const { run, list } = plants[1];
  const used = run.des.events.find((event) => event.inputs?.some((input) => input.m === 2 && input.lot));
  const { lot } = used.inputs.find((input) => input.m === 2);
  const { no } = run.batches.find((batch) => batch.id === lot);
  const t = used.t + 1800;
  const recall = [{ t, type: "batch", order: no, action: "hold" }];
  const after = documents(runFactory(run.config, { decisions: recall }), END);
  const of = (docs, movement) => docs.filter((doc) => doc.ref === no && doc.movement === movement);
  const made = run.orders[lot - 1].posted;
  near(total(of(list, "101")), made, "received without the recall");
  near(total(of(after, "101")), made, "received with the recall");
  const back = of(after, "322");
  assert.equal(back.length, 1);
  assert.ok(back[0].t === t && back[0].q > 0 && back[0].q < made);
  const confirmed = after.filter(({ type, ref }) => type === "cf" && ref === no);
  near(total(confirmed), made, "confirmed once");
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

test("a converted planned order is deleted, and its process order still names it", () => {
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

test("the status of a process order builds up as in SAP", () => {
  const { run } = plants[0];
  const seen = new Set();
  for (const time of [86400, 9 * 86400 + 36000, END]) {
    for (const doc of documents(run, time).filter(({ type }) => type === "mo")) {
      assert.match(doc.status, /^(REL|TECO)( PCNF| CNF)?( GMPS)?( MACM| MSPT)?( PDLV| DLV)?$/, doc.no);
      seen.add(doc.status);
    }
  }
  const all = ["REL MACM", "REL PCNF GMPS MACM PDLV", "REL CNF GMPS MACM DLV"];
  assert.ok(
    all.every((status) => seen.has(status)),
    [...seen].join(", "),
  );
});

test("an order that is closed early shows its planned quantity until then, and TECO from then on", () => {
  const config = prepareConfig(createScenario(0));
  const t = 9 * 86400 + 36000;
  const isRunning = ({ ops, startAt, finishAt }) => ops && startAt < t - 3600 && finishAt > t + 3600;
  const work = runFactory(config).orders.find(isRunning);
  const run = runFactory(config, { decisions: [{ t, type: "close", order: work.no }] });
  const at = (time, type) => documents(run, time).find((doc) => doc.type === type && doc.ref === work.no);
  const [before, after] = [at(t - 60, "mo"), at(t + 3600, "mo")];
  assert.equal(before.q, work.q);
  assert.match(before.status, /^REL PCNF GMPS MACM PDLV$/);
  assert.ok(after.q < work.q && after.q > 0);
  assert.match(after.status, /^TECO PCNF GMPS PDLV$/);
  const [item, less] = [at(t - 60, "rs").items[0], at(t + 3600, "rs").items[0]];
  assert.ok(Math.abs(item.q / before.q - less.q / after.q) < 1e-6 && item.q > less.q);
  assert.equal(at(t + 3600, "rs").status, "Deleted at TECO");
  assert.deepEqual(
    [before, after, at(t + 86400, "mo")].map(({ isDone }) => isDone),
    [false, false, true],
  );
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

test("a document keeps its number while the clock goes on", () => {
  for (const { run, scene } of plants) {
    const last = new Map(documents(run, END).map((doc) => [doc.no, doc]));
    for (const day of [1.3, 4.5, 11.6, 20.4]) {
      for (const { no, type, m, order, ref } of documents(run, day * 86400)) {
        const isDeleted = run.orders[order - 1]?.dropped <= END; // leaves a gap, as in SAP
        if (type !== "fi" && (last.has(no) || !isDeleted)) {
          const now = last.get(no);
          assert.deepEqual([now?.type, now?.m, now?.order, now?.ref], [type, m, order, ref], `scene ${scene}, day ${day}, ${no}`);
        }
      }
    }
  }
});
