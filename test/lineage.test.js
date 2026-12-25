// Where a number comes from: every figure reaches back to things the player sets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { NODES, figures, layout } from "../src/ui/lineage.js";

const plants = [0, 8, 9].map((scene) => {
  const config = prepareConfig(createScenario(scene));
  return { config, run: runFactory(config) };
});

test("money figures are only there with a dock or with customers", () => {
  assert.deepEqual(plants.map(figures), [
    ["service", "made", "spend"],
    ["service", "made", "spend", "cost"],
    ["service", "made", "spend", "cost", "margin"],
  ]);
});

test("unfolded, every figure starts at things you set, and no value is missing", () => {
  for (const plant of plants) {
    for (const figure of figures(plant)) {
      const { cards, pipes, total } = layout(plant, figure, 99);
      assert.equal(cards.length, total);
      for (const { id } of cards) {
        const fed = pipes.some(({ to }) => to === id);
        assert.equal(!fed, NODES[id].kind === "You set", figure + " " + id);
        assert.doesNotMatch(NODES[id].value(plant), /undefined|NaN/, id);
      }
    }
  }
});

test("cards never overlap, pipes run downwards, and a fold can be opened", () => {
  for (const plant of plants) {
    for (const figure of figures(plant)) {
      const graph = layout(plant, figure, 4);
      assert.equal(graph.cards.length, Math.min(4, graph.total));
      const folded = graph.cards.find(({ hidden }) => hidden);
      if (folded) {
        assert.ok(layout(plant, figure, 4, [folded.id]).cards.length > 4);
      }
      for (const { cards, pipes, width } of [graph, layout(plant, figure, 99)]) {
        for (const a of cards) {
          assert.ok(a.x >= 0 && a.x + 164 <= width, figure);
          assert.ok(!cards.some((b) => b !== a && b.y === a.y && Math.abs(a.x - b.x) < 164), figure);
        }
        const level = Object.fromEntries(cards.map((card) => [card.id, card.level]));
        assert.ok(
          pipes.every(({ from, to }) => level[from] < level[to]),
          figure,
        );
      }
    }
  }
});
