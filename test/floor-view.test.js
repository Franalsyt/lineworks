// Rules of the plant view that need no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { START, frameOf, zoomed } from "../src/floor/camera.js";
import { nameOf } from "../src/floor/names.js";
import { viewMatrix } from "../src/floor/raster.js";

test("everything that can be clicked on the floor has a name", () => {
  const stock = [120, 675, 640, 1200, 2000, 900, 12, 34, 160, 300, 400];
  assert.equal(nameOf(4, stock), "Hand packing");
  assert.equal(nameOf(11, stock), "Bottle buffer · 675 bottles");
  assert.equal(nameOf(13, stock), "Concentrate · 1,200 L");
  assert.equal(nameOf(38, stock), "Lemon tank · 160 L");
  assert.equal(nameOf(20, stock), "Trucks and deliveries");
  assert.equal(nameOf({ order: "RM310-D03-1" }, stock), "Order RM310-D03-1");
  assert.equal(nameOf({ board: 4, card: "due3" }, stock), "Customers");
  assert.equal(nameOf({ j: { m: 1, no: "SF210-D03-1" }, index: 41 }, stock), "Order SF210-D03-1 · bottle 42");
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
    assert.equal(zoomed(start, 100, view, width, height, x, y).zoomLevel, 3.2);
    const plain = zoomed(start, 1.1, view, width, height);
    assert.deepEqual([plain.panX, plain.panY], [start.panX, start.panY]); // focus depends on this
  }
});
