// The story over several cases, and how a case begins. SPOILERS.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CASES,
  ENDINGS,
  LAST,
  MEASURES,
  PAGES,
  ROSTER,
  WRITERS,
  compare,
  deskText,
  endingOf,
  freshSaga,
  isTorn,
  moodOf,
  nameOf,
  outcome,
} from "../src/enquete/adler.js";
import { CAUSES, whoOf } from "../src/enquete/causes.js";
import { claimText, eveningText, letterPanel, openingFor } from "../src/enquete/openings.js";
import { checksLeft, eveningOf } from "../src/enquete/draw.js";
import { MONTHS, monthOf } from "../src/enquete/months.js";
import { press } from "../src/enquete/panels.js";
import { sagaPanel } from "../src/enquete/saga.js";

const report = (way, who = "bruno", isFit = way === "system") => ({
  way,
  who,
  how: "slow",
  isFit,
  place: "Filling",
});
const six = (...ways) => Array.from({ length: CASES }, (_, k) => report(ways[k % ways.length]));
const truth = Object.fromEntries(PAGES.map(({ who }, k) => [k, who]));
const odd = /undefined|NaN|\[object/;

test("three right names are confirmed at once, and never fewer", () => {
  let saga = { ...freshSaga(), reports: six("system").slice(0, 3), said: { 0: truth[0], 1: truth[1] } };
  assert.deepEqual(compare(saga).sure, []);
  assert.deepEqual(
    compare({ ...saga, said: { ...saga.said, 2: "adler" } }).sure,
    [],
    "and nothing is hinted",
  );
  assert.deepEqual(compare({ ...saga, said: truth }).sure, [0, 1, 2], "postings not yet found do not count");
  saga = compare({ ...saga, said: truth });
  saga = { ...saga, reports: six("system").slice(0, 5) };
  assert.deepEqual(compare(saga).sure, [0, 1, 2]);
  assert.equal(compare({ ...saga, reports: six("system") }).sure.length, CASES);
  // Four right at once leave two, and those count together at the end.
  const four = compare({
    ...freshSaga(),
    reports: six("system"),
    said: { ...truth, 4: "adler", 5: "adler" },
  });
  assert.equal(four.sure.length, 4);
  assert.equal(compare({ ...four, said: { ...truth, 5: "adler" } }).sure.length, 4);
  assert.equal(compare({ ...four, said: truth }).sure.length, CASES);
});

test("whoever typed a posting was in the plant at that hour, and was not alone or not the only one to think of", () => {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const isIn = (who, when) => {
    const [day, hour] = [when.slice(0, 3), when.match(/\d\d:\d\d/)[0]];
    return ROSTER.some(([name, span, hours]) => {
      const ends = span.match(/Mon|Tue|Wed|Thu|Fri/g).map((one) => days.indexOf(one));
      const [from, to] = hours.split(" to ");
      const d = days.indexOf(day);
      return name === who && d >= ends[0] && d <= ends.at(-1) && hour >= from && hour <= to;
    });
  };
  const crew = WRITERS.map(([who]) => who).filter((who) => !["voss", "adler"].includes(who));
  for (const { who, when } of PAGES) {
    const there = crew.filter((one) => isIn(nameOf(one), when));
    assert.ok(who === "voss" ? !there.length : there.includes(who), when);
    assert.ok(there.length < 4, "the hour rules somebody out");
  }
  assert.equal(new Set(PAGES.map(({ who }) => who)).size, CASES);
});

test("reports change the next evening, and somebody who was named keeps quiet for good", () => {
  const saga = (...reports) => ({ ...freshSaga(), reports });
  assert.deepEqual(moodOf(saga()), { more: 0, silent: [], open: [] });
  assert.deepEqual(moodOf(saga(report("name"))), { more: 1, silent: ["bruno"], open: [] });
  assert.deepEqual(moodOf(saga(report("system"))), { more: -1, silent: [], open: ["bruno"] });
  assert.deepEqual(moodOf(saga(report("system", "ilse", false))).open, [], "a change that does not fit");
  const mixed = saga(report("name"), report("system"), report("quiet", "magda"));
  assert.deepEqual(moodOf(mixed), { more: 0, silent: ["bruno"], open: [] });
  const k = PAGES.findIndex(({ who }) => who === "bruno");
  assert.equal(isTorn(mixed, k), true);
  assert.equal(isTorn({ ...mixed, sure: [k] }, k), false, "what is worked out stays");
  assert.match(deskText(mixed), /Bruno will not talk/);
  // Two checks at least, and what is free does not count.
  const evening = eveningOf({ level: "planner", opening: { kind: "short" } }, moodOf(saga(report("system"))));
  assert.equal(evening.most, 2);
  assert.equal(checksLeft(evening, ["ask:magda", "count:1"]), 1);
  const mute = eveningOf({ level: "planner", opening: { kind: "short" } }, moodOf(mixed));
  assert.equal(mute.isFree("ask:bruno"), false);
});

test("every change fits one kind of gap, and every kind that happens has one", () => {
  const caught = Object.values(MEASURES).map(([, how]) => how);
  assert.deepEqual([...new Set(CAUSES.map(({ how }) => how))].sort(), [...caught].sort());
  for (const cause of CAUSES) {
    for (const way of ["name", "quiet", "system"]) {
      for (const isFit of [true, false]) {
        const text = outcome({ way, who: whoOf(cause), how: cause.how, isFit, place: "Filling" });
        assert.ok(text.length > 60 && !odd.test(text));
      }
    }
  }
});

test("all endings can be reached, and the last one only by those who earned it", () => {
  const known = { who: "many", why: "fear", said: truth };
  const all = { ...known, sure: [0, 1, 2, 3, 4, 5] };
  const end = (reports, more = {}) =>
    endingOf({ ...freshSaga(), reports, who: "left", why: "bonus", ...more });
  assert.equal(end(six("system"), all), "table");
  assert.equal(end([...six("system").slice(1), report("quiet")], all), "table");
  assert.equal(end([...six("system").slice(1), report("name")], all), "silence", "one name is enough");
  assert.equal(end(six("system"), known), "silence");
  assert.equal(end(six("system", "quiet"), all), "desk");
  assert.equal(end(six("name")), "clean");
  assert.equal(end(six("system")), "books");
  assert.equal(end(six("system", "name", "quiet")), "ordinary");
  assert.equal(Object.keys(ENDINGS).length, 6);
});

test("the file shows no answer before it is found", () => {
  const secrets = Object.values(ENDINGS).flatMap(({ title, text, lesson }) => [title, ...text, lesson]);
  for (let n = 0; n <= CASES; n++) {
    const html = sagaPanel({ ...freshSaga(), reports: six("system", "name", "quiet").slice(0, n) }, press);
    assert.ok(!secrets.some((text) => html.includes(text)) && !odd.test(html));
    assert.doesNotMatch(html.replaceAll("Typed by <b>you</b>", ""), /Typed by/);
    PAGES.slice(n).forEach(({ what, text }) => assert.ok(!html.includes(what) && !html.includes(text)));
    assert.equal(html.includes('data-enq="close-file"'), n === CASES);
  }
  for (const end of Object.keys(ENDINGS)) {
    const saga = { ...freshSaga([end]), reports: six("system"), end, last: end === "table" ? "keep" : null };
    assert.doesNotMatch(sagaPanel(saga, press), odd);
  }
  assert.ok(LAST.who.length > 3 && LAST.why.length > 3);
});

test("the claims of an evening are right as often as they say", () => {
  const counts = {};
  const [cause] = CAUSES;
  const facts = {
    today: 9,
    first: [
      { id: "SO-5", m: 0, d: 9, q: 255, late: 40 },
      { id: "SO-25", m: 6, d: 9, q: 90, late: 20 },
    ],
  };
  const months = new Set();
  for (let seed = 1; seed <= 3000; seed++) {
    const answer = { place: cause.place, how: cause.how };
    const opening = openingFor({ seed, answer });
    const one = (counts[opening.kind] ??= { all: 0, right: 0 });
    one.all++;
    one.right += opening.isRight ? 1 : 0;
    assert.equal(!!opening.isRight, "isRight" in opening && opening.place === answer.place);
    if (seed < 200) {
      const theCase = { ...facts, opening, answer };
      const html = [
        letterPanel(theCase, "Wed"),
        eveningText(theCase),
        claimText(theCase, { place: "store:9", how: "late" }),
        claimText(theCase, { place: opening.place, how: opening.how }),
      ].join("");
      assert.doesNotMatch(html, odd);
      assert.match(html, /Order SO-5: 40 of 255 .* And order SO-25/);
    }
    months.add(monthOf(seed));
  }
  assert.equal(months.size, Object.keys(MONTHS).length);
  const share = ({ all, right }) => right / all;
  assert.ok(Math.abs(share(counts.suspect) - 1 / 3) < 0.07, "the board: " + share(counts.suspect));
  assert.ok(Math.abs(share(counts.tip) - 1 / 2) < 0.07, "the note: " + share(counts.tip));
});
