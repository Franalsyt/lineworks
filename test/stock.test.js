// Stock by storage location agrees with what the plant counted each evening.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCATIONS, locationOf } from "../src/engine/organisation.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { stockByLocation } from "../src/ui/stock.js";

const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);

test("every evening, each material's stock is the sum of its rows", () => {
  for (const scene of [0, 6, 8]) {
    const config = prepareConfig(createScenario(scene));
    const run = runFactory(config);
    for (let day = 0; day < 28; day += 3) {
      const snap = run.snap[day];
      config.mats.forEach((_, m) => {
        const [store, ...more] = stockByLocation(run, m, (day + 1) * 86400 - 1);
        const what = `scene ${scene}, D${day + 1}, material ${m}`;
        assert.equal(store.sloc, locationOf(m));
        assert.ok(
          more.every(({ sloc, unrestricted }) => sloc === "SH01" && unrestricted > 0),
          what,
        );
        near(store.unrestricted, snap.stock[m] + snap.held[m], what + " unrestricted");
        near(store.quality, snap.quality[m] + (snap.quarantine?.[m] ?? 0), what + " in quality");
        near(store.reserved, snap.held[m], what + " reserved");
      });
    }
  }
});

test("every storage location has a name", () => {
  for (let m = 0; m < 11; m++) {
    assert.ok(LOCATIONS[locationOf(m)], "material " + m);
  }
});
