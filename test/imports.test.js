// Data imports: every row is accepted, skipped or rejected, with its rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IMPORT_KINDS,
  applyRows,
  checkRows,
  guessMapping,
  readDay,
  readNumber,
  readTable,
} from "../src/engine/imports.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";

const RULES = { start: "2026-03-02", count: 6, lines: 3 };
const load = (kind, text, rules = {}) => {
  const table = readTable(text);
  return checkRows(kind, table, guessMapping(kind, table.headings), { ...RULES, ...rules });
};

test("numbers and dates of both conventions", () => {
  assert.equal(readNumber("1,200.5"), 1200.5);
  assert.equal(readNumber("1.200,5", true), 1200.5);
  assert.equal(readNumber("1.200", true), 1200);
  assert.equal(readNumber("1.200"), 1.2);
  assert.equal(readNumber("1,200"), 1200);
  assert.equal(readNumber("0,5", true), 0.5);
  assert.ok(Number.isNaN(readNumber("12a")) && Number.isNaN(readNumber("")));
  assert.equal(readDay("D05", RULES.start), 4);
  assert.equal(readDay("2026-03-06", RULES.start), 4);
  assert.equal(readDay("06.03.2026", RULES.start), 4);
  assert.throws(() => readDay("31.02.2026", RULES.start), /does not exist/);
  assert.throws(() => readDay("2026-04-20", RULES.start), /Outside/);
});

test("the examples load without a rejected row and run", () => {
  for (const kind of Object.keys(IMPORT_KINDS)) {
    const { rows } = load(kind, IMPORT_KINDS[kind].example);
    assert.ok(
      rows.every((entry) => !entry.error),
      kind + JSON.stringify(rows),
    );
    const config = createScenario(0);
    applyRows(kind, config, rows);
    assert.ok(runFactory(prepareConfig(config)).kpi.packed > 0);
  }
});

test("a notice and a receipt are parts of their order, not more supply", () => {
  const { rows } = load("receipts", IMPORT_KINDS.receipts.example);
  // 1,200 ordered, 200 received, 600 announced: 400 still without a notice.
  assert.deepEqual(
    rows.map((entry) => entry.value?.q),
    [400, 600, 200],
  );
  const only = load("receipts", "Document,Material,Date,Qty,Received\nA,PK-410,D04,100,60");
  assert.equal(only.rows[0].value.q, 40);
});

test("each faulty row is rejected with its rule; the good ones stay", () => {
  const { rows } = load(
    "demand",
    [
      "Document,Material,Date,Quantity,Unit",
      "1,FG-100,D03,120,packs",
      "1,FG-100,D03,120,packs",
      "1,FG-100,D04,120,packs",
      "2,XX-1,D03,120,",
      "3,FG-100,D40,120,",
      "4,FG-100,D03,1.5,",
      "5,FG-100,D03,5,L",
      "6,PK-410,D03,5,",
      "7,FG-100,,5,",
      '8,"FG-100",D06,"1,000",dozen',
    ].join("\n"),
  );
  assert.deepEqual(
    rows.map((entry) =>
      entry.value ? entry.value.q : entry.skipped ? "skipped" : entry.error.split(" ")[0],
    ),
    [120, "skipped", "Differs", "Unknown", "Outside", "Antibiotic", "Unit", "Sales", "Due", 12000],
  );
  assert.equal(rows.at(-1).row, 11);
  assert.match(
    load("demand", "Material,Date,Qty\nFG-100,D3,5", { fixedSales: true }).rows[0].error,
    /own sales/,
  );
});

test("replacing demand leaves receipts alone, and each line knows its row", () => {
  const config = prepareConfig(createScenario(0));
  const receipts = config.orders.filter((line) => line.type >= 3);
  const { rows } = load("demand", IMPORT_KINDS.demand.example);
  const origin = applyRows("demand", config, rows, { replace: true });
  assert.deepEqual(
    config.orders.filter((line) => line.type >= 3),
    receipts,
  );
  assert.equal(config.orders.filter((line) => line.type < 3).length, 3);
  for (const [row, id] of origin) {
    assert.equal(
      config.orders.find((line) => line.id === id).q,
      rows.find((entry) => entry.row === row).value.q,
    );
  }
});

test("the source is saved with the game, and a damaged one is refused", () => {
  const game = { opening: prepareConfig(createScenario(0)), decisions: [] };
  const entry = {
    kind: "stock",
    name: "a.csv",
    start: "2026-03-02",
    at: "2026-03-02T10:00:00.000Z",
    text: "Material,Qty\nPK-410,<b>5</b>",
    mapping: { material: 0 },
    steps: [],
    lines: [],
    rows: 0,
    rejected: 1,
  };
  const pack = (change = {}) =>
    JSON.parse(
      JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [{ ...entry, ...change }] })),
    );
  assert.deepEqual(unpackGames(pack()).imports, [entry]);
  for (const change of [
    { kind: "constructor" },
    { text: 5 },
    { rows: "<b>" },
    { at: "<b>" },
    { mapping: null },
  ]) {
    assert.throws(() => unpackGames(pack(change)));
  }
});

// ---- Found by trying to break it ----
test("a notice without its order, odd words and small decimals are never misread", () => {
  const check = (kind, text) => {
    const table = readTable(text);
    return checkRows(kind, table, guessMapping(kind, table.headings), {
      start: "2026-03-02",
      count: 6,
      lines: 3,
    });
  };
  const two = check(
    "receipts",
    "Document,Type,Material,Date,Quantity\nA,Purchase order,PK-410,D04,1000\nB,Shipping notice,PK-410,D04,600",
  );
  assert.match(two.rows[1].error, /which purchase order/);
  for (const text of ["RM-310,20000,hl", "RM-310,10,constructor"]) {
    assert.ok(check("stock", "Material,Qty,Unit\n" + text).rows[0].error, text);
  }
  assert.ok(check("demand", "Type;Material;Date;Qty\nconstructor;FG-100;D05;10").rows[0].error);
  assert.equal(readNumber("0,320"), 0.32);
  assert.equal(readNumber("0.320", true), 0.32);
  assert.equal(readNumber("1,200"), 1200);
});

test("the most specific heading wins", () => {
  assert.equal(guessMapping("demand", ["Document", "Date", "Due date", "Material", "Quantity"]).date, 2);
  assert.equal(guessMapping("stock", ["Material", "Stock", "Unrestricted", "In quality"]).quantity, 2);
});

test("a second notice without its order is refused too, in any row order", () => {
  const config = prepareConfig(createScenario(0));
  config.orders.push({ type: 3, m: 3, d: 4, q: 600, locked: true });
  for (const rows of [
    ["PK-420,D05,100", "RM-310,D05,600"],
    ["RM-310,D05,600", "PK-420,D05,100"],
  ]) {
    const table = readTable(
      "Type,Material,Date,Quantity\n" + rows.map((row) => "Shipping notice," + row).join("\n"),
    );
    const rules = { start: "2026-03-02", count: 6, lines: 3 };
    const result = checkRows("receipts", table, guessMapping("receipts", table.headings), rules);
    assert.throws(
      () => applyRows("receipts", structuredClone(config), result.rows),
      /names no purchase order/,
    );
  }
});
