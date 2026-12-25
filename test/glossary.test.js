// The words that get a tooltip, and what they say.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DOC_TYPES } from "../src/engine/documents.js";
import { TERMS, findTerms } from "../src/ui/glossary.js";

const names = (text) => findTerms(text).map(({ term }) => term);

test("every transaction code in the list of functions is explained", () => {
  const source = readFileSync(new URL("../src/ui/wiki.js", import.meta.url), "utf8");
  const listed = [...source.matchAll(/\bcode: "([^"]*)"/g)].map(([, code]) => code).join(" ");
  const codes = listed.match(/\b[A-Z]{2,5}\d[0-9A-Z]*\b|MMBE/g);
  assert.ok(codes.length > 30);
  assert.deepEqual(
    [...new Set(codes)].filter((code) => !TERMS.has(code)),
    [],
  );
});

test("the transaction of every kind of document is explained", () => {
  const unknown = Object.values(DOC_TYPES).filter(({ code }) => !TERMS.has(code));
  assert.deepEqual(unknown, []);
});

test("words are found whole, the longest first, with their plural", () => {
  assert.deepEqual(names("Planned orders and a purchase order"), ["Planned order", "Purchase order"]);
  assert.deepEqual(names("the transaction MD04"), ["Transaction", "MD04"]);
  assert.deepEqual(names("Forecast consumption uses the forecast"), ["Forecast consumption", "Forecast"]);
  assert.deepEqual(names("Batches, a batch and a re-release"), ["Batch", "Batch"]);
});

test("codes and names in capitals count only as written", () => {
  assert.deepEqual(names("vb, pd and sap are not terms"), []);
  assert.deepEqual(names("PD or VB in SAP"), ["PD", "VB", "SAP"]);
});

test("every explanation is there, and short enough to read at a glance", () => {
  for (const { title, text } of TERMS.values()) {
    assert.ok(title && text.length > 10 && text.length < 220, title);
  }
});
