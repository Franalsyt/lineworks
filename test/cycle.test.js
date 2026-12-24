// The pass condition of Stage 6: two plans, 20 futures, the same disruptions, and a reason for each difference.
import assert from "node:assert/strict";
import { test } from "node:test";
import { averageUse } from "../src/engine/planning.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { scorecard } from "../src/engine/review.js";
import { createScenario } from "../src/engine/scenarios.js";
import { createStudy, futures, playCard } from "../src/engine/study.js";
import { clone, sum } from "../src/engine/util.js";

const BOTTLE = 4;

test("a buffer on bottles against nothing done, in 20 futures", () => {
  const base = prepareConfig(createScenario(8));
  const buffer = clone(base);
  Object.assign(buffer.mats[BOTTLE], {
    mrp: "DD",
    buffer: { use: averageUse(base, BOTTLE), factor: 0.5, spread: 0.5, cycle: 2 },
  });
  const plans = [
    { name: "Baseline", config: base },
    { name: "Buffer", config: buffer },
  ];
  const study = createStudy({ plans, seeds: futures(20) });
  for (let next = study.next(); next; next = study.next()) {
    assert.equal(study.result(), null, "nothing is said before the end");
    study.take(next.key, playCard(next.config, scorecard));
  }
  assert.equal(study.error, null);
  const { seeds, left, plans: told } = study.result();
  assert.equal(seeds.length, 20);
  assert.deepEqual(left, []);

  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.001, `${what}: ${a} and ${b}`);
  const adds = (card) => {
    near(
      sum(card.causes, (q) => q),
      card.late,
      "causes",
    );
    near(
      sum(Object.values(card.lines), (q) => q),
      card.cost,
      "cost",
    );
    near(card.bought + card.process + card.packs, card.value, "stock");
  };
  told.forEach(({ cards, mean }) => [...cards, mean].forEach(adds));
  seeds.forEach((_, k) => assert.equal(told[0].cards[k].world, told[1].cards[k].world));
  assert.equal(new Set(told[0].cards.map(({ world }) => world)).size, 20, "twenty different futures");

  // Directions only: the percentages belong to the scenario, not to the rules.
  const { service, value, cost } = told[1].against;
  assert.ok(service.low > 0, "more on time");
  assert.ok(value.low > 0, "with more stock");
  assert.ok(cost.high < 0, "for less money");
  for (const key of ["service", "why", "value", "cost"]) {
    assert.match(told[1].sentences[key], /\d.*\.$/);
  }
});
