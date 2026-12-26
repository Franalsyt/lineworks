// Rules of the plant view that need no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalm, mostIn } from "../src/floor/calm.js";
import { START, frameOf, zoomed } from "../src/floor/camera.js";
import { placeChips, placeLabels, stemOf } from "../src/floor/labels.js";
import { nameOf } from "../src/floor/names.js";
import { createScenario } from "../src/engine/scenarios.js";
import { simulate } from "../src/engine/simulate.js";
import { deliveriesOf, lotLadder, rackLevels, trayLayers } from "../src/floor/setup.js";
import { viewMatrix } from "../src/floor/raster.js";

test("everything that can be clicked on the floor has a name", () => {
  const stock = [120, 675, 640, 1200, 2000, 900, 12, 34, 160, 300, 400];
  assert.equal(nameOf(4, stock), "Hand packing");
  assert.equal(nameOf(11, stock), "Vial buffer · 675 vials");
  assert.equal(nameOf(13, stock), "Antibiotic broth · 1,200 L");
  assert.equal(nameOf(38, stock), "Vitamin tank · 160 g");
  assert.equal(nameOf(20, stock), "Trucks and deliveries");
  assert.equal(nameOf({ order: "RM310-D03-1" }, stock), "Order RM310-D03-1");
  assert.equal(nameOf({ board: 4, card: "due3" }, stock), "Customers");
  assert.equal(nameOf({ j: { m: 1, no: "SF210-D03-1" }, index: 41 }, stock), "Order SF210-D03-1 · vial 42");
  assert.equal(
    nameOf({ j: { m: 0, no: "FG100-D03-1" }, index: 1199 }, stock),
    "Order FG100-D03-1 · pack 1,200",
  );
  for (const hit of [1, 2, 3, 4, 10, 11, 12, 13, 14, 15, 20, 36, 37, 38, 39, 40]) {
    assert.ok(nameOf(hit, stock), `pick ${hit}`);
  }
});

test("a zoom keeps the point under the pointer where it is, and back again", () => {
  const [width, height, x, y] = [1067, 606, 780, 540];
  for (const start of [START, { yaw: 2.1, pitch: 1.1, zoomLevel: 1.82, panX: -240, panY: 95 }]) {
    const view = viewMatrix(start.yaw, start.pitch);
    const under = (camera) => {
      const { scale, centreX, centreY } = frameOf(camera, view, width, height);
      return [(x - centreX) / scale, (y - centreY) / scale];
    };
    let camera = start;
    for (const step of [1.1, 1.1, 1.05, 1.2, 1 / 1.2, 1 / 1.05, 1 / 1.1, 1 / 1.1]) {
      camera = zoomed(camera, step, view, width, height, x, y);
      under(camera).forEach((at, k) => assert.ok(Math.abs(at - under(start)[k]) < 1e-9));
    }
    for (const key of Object.keys(start)) {
      assert.ok(Math.abs(camera[key] - start[key]) < 1e-6, key);
    }
    assert.equal(zoomed(start, 100, view, width, height, x, y).zoomLevel, 3.8);
    const step = Math.exp(0.18); // of the wheel; focus on a machine zooms to 1.82
    assert.ok(1.82 * step ** 4 < 3.8, "four steps in and back give the same view");
    const plain = zoomed(start, 1.1, view, width, height);
    assert.deepEqual([plain.panX, plain.panY], [start.panX, start.panY]); // focus depends on this
  }
});

test("at high speed a shown state stays half a second; after a pause or a jump it is exact", () => {
  const { des } = simulate(createScenario());
  const calm = createCalm();
  const start = 7 * 86400 + 10 * 3600;
  let [clock, changes, exact] = [0, 0, 0];
  let last = calm(des, des.at(start), clock).states[1];
  let lastExact = last;
  for (; clock < 5000; clock += 16) {
    const state = des.at(start + (900 * clock) / 1000);
    const { states } = calm(des, state, clock);
    changes += states[1] === last ? 0 : 1;
    exact += state.stations[1].state === lastExact ? 0 : 1;
    [last, lastExact] = [states[1], state.stations[1].state];
  }
  assert.ok(exact > 11 && changes <= 11, `${exact} real changes, ${changes} shown`);
  const same = (t, at) => {
    const state = des.at(t);
    const { playing, states } = calm(des, state, at);
    assert.ok(!playing);
    assert.deepEqual(
      states,
      state.stations.map((station) => station.state),
    );
  };
  const end = start + 4500;
  calm(des, des.at(end), clock);
  same(end, clock + 16); // paused
  same(end - 500, clock + 32); // back
  same(end + 90000, clock + 48); // a jump
  same(end + 90100, clock + 4000); // on after a rest
  assert.equal(mostIn(des, 0, 0, 3600), "Off shift");
});

test("labels never cover each other while there is room, and stay on the stage", () => {
  for (const [width, height, w, h] of [
    [1067, 606, 180, 63],
    [390, 500, 112, 50],
  ]) {
    for (let turn = 0; turn < 6.3; turn += 0.05) {
      const points = [-5, -1, 3, 4].map((far, line) => ({
        x: width / 2 + (width / 16) * far * Math.cos(turn),
        y: height / 2 + (height / 24) * far * Math.sin(turn),
        width: w,
        height: h,
        beside: line === 3 ? [width * 0.85, height * 0.8] : undefined,
      }));
      const spots = placeLabels(points, { width, height });
      spots.forEach((a, k) => {
        assert.ok(a.left >= w / 2 && a.left <= width - w / 2 && a.top >= h / 2 && a.top <= height - h / 2);
        for (const b of spots.slice(k + 1)) {
          assert.ok(Math.abs(a.left - b.left) >= w || Math.abs(a.top - b.top) >= h, `turned ${turn}`);
        }
        // The stem ends exactly at the machine.
        const { x, y, length, turn: angle } = stemOf(a, points[k].x, points[k].y);
        if (length) {
          assert.ok(Math.abs(a.left + x - length * Math.sin(angle) - points[k].x) < 1e-6);
          assert.ok(Math.abs(a.top + y + length * Math.cos(angle) - points[k].y) < 1e-6);
        }
      });
    }
  }
});

test("the labels under the order boards make room for each other and for the rest", () => {
  const size = { width: 50, height: 28 };
  const row = [0, 1, 2, 3].map((k) => ({ x: 100 + 33 * k, y: 240 + 15 * k, ...size }));
  const bar = { left: 180, right: 380, top: 330, bottom: 370 };
  for (const [chips, taken] of [
    [row, []],
    [row, [bar]],
    [row.toReversed(), [bar]],
  ]) {
    const spots = placeChips(chips, taken, 400).map((top, k) => {
      const { x, width, height } = chips[k];
      return { left: x - width / 2, right: x + width / 2, top, bottom: top + height };
    });
    const all = [...taken, ...spots];
    all.forEach((a, k) => {
      assert.ok(a.top >= 0 && a.bottom <= 400);
      for (const b of all.slice(k + 1)) {
        assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      }
    });
  }
  // As on a wide screen, where they just touch.
  const apart = row.map((chip, k) => ({ ...chip, x: 80 * k, width: 82 }));
  assert.deepEqual(
    placeChips(apart, [], 400),
    apart.map(({ y }) => y),
  );
});

test("no label goes under the camera buttons", () => {
  const point = { x: 330, y: 340, width: 120, height: 50, beside: [330, 440] };
  const [{ top }] = placeLabels([point], { width: 390, height: 460, bar: 370 });
  assert.ok(top + 25 < 370);
});

test("stores grow with the room they are given, and no two products share a level of the rack", () => {
  const one = createScenario(0);
  assert.deepEqual([...rackLevels(one)], [[0, [0, 1]]]);
  assert.equal(trayLayers(one, 1), 2);
  one.limits = [640, 1440, 640];
  assert.deepEqual([...rackLevels(one)], [[0, [0, 1, 2, 3]]]);
  assert.equal(trayLayers(one, 1), 4);
  const two = createScenario(5);
  assert.deepEqual([...rackLevels(two)], [[0, [0]], [6, [1]]]);
  two.limits[0] *= 2;
  two.limits[6] *= 9;
  const levels = [...rackLevels(two).values()].flat();
  assert.equal(new Set(levels).size, levels.length);
  assert.ok(Math.max(...levels) <= 3);
  const lots = lotLadder(one, 1);
  assert.equal(lots[0], 0);
  assert.ok(lots.every((q, k) => !k || q > lots[k - 1]));
});

test("a van stands where its supplier's days end", () => {
  const mat = createScenario(0).mats[4];
  assert.deepEqual(deliveriesOf(mat), [{ vendor: 0, days: 3 }]);
  mat.allocation = "Split";
  mat.usePIR = true;
  assert.deepEqual(deliveriesOf(mat), [
    { vendor: 0, days: 3 },
    { vendor: 1, days: 2 },
  ]);
});
