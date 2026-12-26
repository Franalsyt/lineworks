// The plant with a dock in 3D: every move of the engine is one trip, trucks come and go, nothing jumps.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LINE_NAMES, MATERIALS } from "../src/engine/catalog.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory, simulate } from "../src/engine/simulate.js";
import { boardsAt } from "../src/floor/boards.js";
import { dockPlace, loadSize } from "../src/floor/dock.js";
import { RACK, RACK_Z, goodsSpot, mostLoads } from "../src/floor/places.js";
import { quietUntil } from "../src/ui/night.js";
import { drawStanding, dockTexts } from "../src/floor/dock-view.js";
import { loadSpot, motionAt } from "../src/floor/motion.js";
import { SITE_FIT } from "../src/floor/camera.js";
import { buildPlant } from "../src/floor/plant.js";
import { createRenderer } from "../src/floor/raster.js";
import { DOOR } from "../src/floor/yard.js";
import { DAY, HOUR } from "./checks.js";
import { siteOpening } from "./helpers.js";

const play = (change, decisions = []) => runFactory(siteOpening(change), { decisions });
const plain = play();
const busy = play(({ site }) => {
  Object.assign(site, { forklifts: 3, lanes: 12, minutes: 3 });
  Object.assign(site.pickup, { room: 12 });
});
const slow = play(
  ({ site }) => {
    Object.assign(site, { minutes: 14, lanes: 4 });
    site.returns.every = 5;
    site.repair.teams = 2;
    site.repair.after = [20, 15, 15, 10];
  },
  [
    { t: 3 * DAY + 9 * HOUR, type: "truck", d: 4 },
    { t: 4 * DAY + 9 * HOUR, type: "storage", m: 0, q: 160 },
  ],
);
const runs = Object.entries({ plain, busy, slow });
const at = ({ des, config }, t) => motionAt(des, t, config);
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (angle) => Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));

test("nothing at the dock jumps: forklifts, trucks and technicians move from second to second", () => {
  for (const [name, run] of runs) {
    // Two days of the first week, and those around the trucks that do not come.
    for (const [from, to] of [
      [2 * DAY + 5.5 * HOUR, 2 * DAY + 19 * HOUR],
      [9 * DAY + 5.5 * HOUR, 9 * DAY + 19 * HOUR],
      [11 * DAY + 5.5 * HOUR, 11 * DAY + 19 * HOUR],
    ]) {
      let last = at(run, from);
      for (let t = from + 1; t < to; t++) {
        const now = at(run, t);
        now.dock.lifts.forEach((lift, k) => {
          const before = last.dock.lifts[k];
          const where = `${name}, forklift ${k + 1} at ${t}`;
          assert.ok(far(lift, before) < 0.7, `${where} moves ${far(lift, before)}`);
          assert.ok(wrap(lift.turn - before.turn) < (name === "busy" ? 0.7 : 0.45), `${where} turns`);
          assert.ok(Math.abs(lift.h - before.h) < 0.3, `${where} lifts`);
        });
        for (const truck of now.dock.trucks) {
          const before = last.dock.trucks.find(({ no }) => no === truck.no);
          if (before) {
            assert.ok(far(truck, before) < 1, `${name}, ${truck.no} at ${t}`);
            assert.ok(wrap(truck.turn - before.turn) < 0.4, `${name}, ${truck.no} turns at ${t}`);
          } else {
            assert.ok(truck.x > 20, `${name}, ${truck.no} appears in sight at ${t}`);
          }
        }
        for (const { no, x } of last.dock.trucks) {
          assert.ok(x > 20 || now.dock.trucks.some((truck) => truck.no === no), `${name}, ${no} is gone`);
        }
        now.technicians.forEach((one, k) => {
          assert.ok(!one.here || far(one, last.technicians[k]) < 0.5, `${name}, technician at ${t}`);
        });
        last = now;
      }
    }
  }
});

test("rack, robot, its pallet and the forklift hold the stock, and what is sold but not fetched yet", () => {
  for (const [name, run] of runs) {
    const { des } = run;
    const waiting = new Map(); // per move out of the rack: when the forklift has the goods
    for (let t = 0; t < 28 * DAY; t += 61) {
      const { rack, robot, outfeed, dock } = at(run, t);
      for (const m of Object.keys(rack).map(Number)) {
        const leaving = des.moves.filter(
          (move) => move.from === "Store" && move.m === m && move.a <= t && t < move.b,
        );
        const onForks = dock.lifts.flatMap(({ load }) => (load?.kind === "goods" ? [load.move] : []));
        const unpicked = leaving.filter(({ no }) => !onForks.includes(no));
        unpicked.forEach(({ no }) => waiting.set(no, t));
        const carried = dock.lifts[0].load?.packs?.filter((other) => other === m).length ?? 0;
        const shown =
          rack[m] +
          outfeed.filter((pack) => pack.m === m).length +
          (robot.holding?.m === m ? 1 : 0) +
          carried;
        const booked = des.stockAt(m, t) + unpicked.reduce((sum, { q }) => sum + q, 0);
        assert.ok(
          outfeed.every(({ slot }) => slot < 16),
          `${name}: a pack without a place on the pallet at ${t}`,
        );
        assert.ok(shown >= booked - 1e-6, `${name}: ${shown} of ${booked} at ${t}`);
        assert.ok(rack[m] === 0 || Math.abs(shown - booked) < 1e-6, `${name}: ${shown}, ${booked} at ${t}`);
      }
    }
    assert.ok(waiting.size > 5, name);
  }
});

/** The first second of [a, b] in which the forklift has the goods of the move. */
function pickTime(run, { no, lift, a, b }) {
  const has = (t) => at(run, t).dock.lifts[lift].load?.move === no;
  let [low, high] = [a, b - 0.02];
  assert.ok(has(high) && !has(low), `move ${no} is carried at its end and not at its start`);
  while (high - low > 0.01) {
    const middle = (low + high) / 2;
    [low, high] = has(middle) ? [low, middle] : [middle, high];
  }
  return high;
}

test("each move is one trip, from where the goods stood to where they stand afterwards", () => {
  for (const [name, run] of runs) {
    const { des, config } = run;
    const places = new Map(); // per pallet
    for (const move of des.moves) {
      const { no, lift, a, b, m, from, to, pno } = move;
      const where = `${name}, move ${no} from ${from} to ${to}`;
      const taken = pickTime(run, move);
      assert.ok(taken < a + 0.85 * (b - a), `${where} is picked late`);
      const forks = loadSpot(at(run, taken).dock.lifts[lift]);
      const end = at(run, b - 0.02);
      const down = loadSpot(end.dock.lifts[lift]);
      const after = at(run, b).dock;
      assert.notEqual(after.lifts[lift].load?.move, no, `${where} is set down`);
      if (from === "Store") {
        assert.ok(
          Math.abs(forks.z - RACK_Z) < 0.1 && RACK.packs.some((x) => Math.abs(forks.x - x) < 0.1),
          `${where}: taken from the rack`,
        );
        const pallet = after.pallets.find((other) => other.no === pno);
        assert.ok(pallet && !end.dock.pallets.some((other) => other.no === pno), `${where} stands`);
        places.set(pno, pallet.place);
        assert.ok(far(down, pallet.place) < 0.1 && Math.abs(down.y - pallet.place.y) < 0.02, where);
      } else if (from === "Dock") {
        const place = places.get(pno);
        assert.ok(far(forks, place) < 0.1, `${where}: taken from its place`);
        assert.ok(
          at(run, taken - 0.05).dock.pallets.some((other) => other.no === pno),
          where,
        );
        assert.ok(!at(run, taken).dock.pallets.some((other) => other.no === pno), where);
        const truck = end.dock.trucks.find((other) => other.no === to);
        assert.ok(truck?.place === "door" && far(down, truck) < 2.4, `${where}: into the truck`);
      } else {
        const truck = at(run, taken).dock.trucks.find((other) => other.no === from);
        assert.ok(truck?.place === "door" && far(forks, truck) < 2.4, `${where}: out of the truck`);
        if (MATERIALS[m].level === 3) {
          const loads = Math.ceil(des.stockAt(m, b - 0.02) / loadSize(m, config) - 1e-8);
          const spot = goodsSpot(m, Math.min(mostLoads(m, true) - 1, loads));
          assert.ok(far(down, spot) < 0.1 && Math.abs(down.y - spot.y) < 0.02, `${where}: to its place`);
        }
      }
      assert.ok(at(run, (taken + b) / 2).dock.lifts.filter(({ load }) => load?.move === no).length === 1);
    }
  }
});

test("the dock shows the pallets of the engine, each in a place of its own", () => {
  for (const [name, run] of runs) {
    const { lanes } = run.config.site;
    for (let t = 0; t < 28 * DAY; t += 607) {
      const { dock, lifts } = run.des.siteAt(t);
      const shown = at(run, t).dock.pallets;
      const fetched = lifts.filter((move) => move?.from === "Dock").map(({ pno }) => pno);
      const known = new Set([...dock.map(({ no }) => no), ...fetched]);
      assert.ok(
        shown.every(({ no }) => known.has(no)) && dock.every(({ no }) => shown.some((p) => p.no === no)),
      );
      assert.equal(new Set(shown.map(({ index }) => index)).size, shown.length, `${name} at ${t}`);
      assert.ok(shown.every(({ index }) => index < lanes));
    }
  }
  const spots = Array.from({ length: 24 }, (_, k) => JSON.stringify(dockPlace(k)));
  assert.equal(new Set(spots).size, 24);
});

test("trucks stand where the engine says, and the door has only one", () => {
  for (const [name, run] of runs) {
    let [seen, waited] = [0, 0];
    for (let t = 0; t < 28 * DAY; t += 307) {
      const { door, yard } = run.des.siteAt(t);
      const { trucks } = at(run, t).dock;
      const standing = trucks.filter(({ place }) => place === "door");
      assert.ok(standing.length <= 1, `${name}: two trucks at the door at ${t}`);
      for (const { no, place } of trucks) {
        assert.ok(place !== "door" || no === door || (door && run.des.doors.some((stay) => stay.no === no)));
        assert.ok(place !== "yard" || no !== door || t < run.des.doors.find((s) => s.no === no).a + 600);
      }
      seen += standing[0]?.no === door && door ? 1 : 0;
      waited += trucks.filter(({ no, place }) => place === "yard" && yard.includes(no)).length;
    }
    assert.ok(seen > 100 && waited > 20, `${name}: ${seen} at the door, ${waited} in the yard`);
    for (const { no, state, come, leave } of run.des.pickups) {
      const inSight = (t) => at(run, t).dock.trucks.find((truck) => truck.no === no);
      if (state === "Missed") {
        assert.ok(![come - 60, come + 60, leave].some(inSight), `${no} did not come`);
      } else {
        assert.ok(far(inSight(leave - 1), DOOR) < 0.01, `${no} at the door`);
        assert.ok(!inSight(leave + 600), `${no} has left`);
      }
    }
  }
});

test("jumping in time shows the same as playing", () => {
  const times = [
    0,
    9 * DAY + 6.05 * HOUR,
    11 * DAY + 15.04 * HOUR,
    9 * DAY + 6.05 * HOUR,
    3 * DAY + 15.3 * HOUR,
  ];
  const first = times.map((t) => JSON.stringify(at(plain, t)));
  assert.equal(first[1], first[3]);
  const fresh = play();
  assert.deepEqual(
    times.toReversed().map((t) => JSON.stringify(at(fresh, t))),
    first.toReversed(),
  );
});

test("a decision changes nothing that was shown before it", () => {
  const t = 9 * DAY + 15.1 * HOUR;
  const second = play(undefined, [{ t, type: "truck", d: 10 }]);
  // How long a pallet will stand there is not drawn.
  const seen = (run, time) =>
    JSON.stringify(at(run, time), (key, value) => (["until", "freed"].includes(key) ? 0 : value));
  for (let time = 9 * DAY; time < t; time += 97) {
    assert.equal(seen(second, time), seen(plain, time), `at ${time}`);
  }
  assert.ok(at(second, 10 * DAY + 8.5 * HOUR).dock.trucks.some(({ no }) => no === "OUT-D11-2"));
});

test("a truck in the yard waits until there is a place for its goods", () => {
  // The filler makes room at 11:21. The player stops it two minutes before: the truck has not moved yet.
  const t = 16 * DAY + 11 * HOUR + 19 * 60 + 40;
  const stopped = play(undefined, [{ t, type: "service", line: 1 }]);
  const truck = (run, time) => at(run, time).dock.trucks.find(({ no }) => no === "IN-D17");
  assert.equal(truck(plain, t).place, "yard");
  for (let time = t - 600; time <= t; time += 20) {
    assert.deepEqual(truck(stopped, time), truck(plain, time), `at ${time}`);
  }
  assert.equal(truck(stopped, t + 180).place, "yard");
  assert.notEqual(truck(plain, t + 180).place, "yard");
});

test("trucks that come at once drive one behind the other", () => {
  // On D24 a delivery and returned packs come at 6:00.
  for (let t = 23 * DAY + 5.8 * HOUR; t < 23 * DAY + 6.1 * HOUR; t++) {
    const seen = at(plain, t).dock.trucks.filter(({ x }) => x < 22);
    if (seen.length > 1) {
      assert.ok(far(seen[0], seen[1]) > 2.4, `${far(seen[0], seen[1])} apart at ${t}`);
    }
  }
});

test("two forklifts are seen as two: they hardly ever drive through each other", () => {
  const two = play(({ site }) => (site.forklifts = 2));
  let [both, merged] = [0, 0];
  for (let t = 0; t < 28 * DAY; t += 7) {
    if (two.des.siteAt(t).lifts.every(Boolean)) {
      const [first, second] = at(two, t).dock.lifts;
      both += 1;
      merged += far(first, second) < 0.6 ? 1 : 0;
    }
  }
  assert.ok(both > 2000 && merged < 0.1 * both, `${merged} of ${both}`);
});

test("a technician is at a line while it is repaired, and its worker is not", () => {
  for (const [name, run] of runs) {
    let seen = 0;
    run.des.periods.forEach((periods, line) => {
      for (const { state, a, b } of periods) {
        if ((state === "Repair" || state === "Service") && b - a > 1200) {
          const { technicians, workers } = at(run, (a + b) / 2);
          const where = `${name}: ${state} of ${LINE_NAMES[line]} at ${a}`;
          assert.equal(technicians.filter(({ spot }) => spot === "line" + line).length, 1, where);
          assert.ok(!workers[line].here, where);
          seen += 1;
        }
      }
    });
    assert.ok(seen > 3 || name === "busy", `${name}: ${seen} repairs`);
  }
});

test("the labels of the dock say what goes on", () => {
  const texts = (t, run = plain) => dockTexts(run, t, at(run, t).dock);
  assert.deepEqual(texts(9 * DAY + 15.5 * HOUR).gate, {
    title: "No truck today",
    text: "OUT-D10 did not come",
    tone: "late",
  });
  assert.equal(texts(9 * DAY + 12 * HOUR).gate.text, "15:00", "nobody knows it before");
  assert.equal(texts(9 * DAY + 19 * HOUR).gate.title, "Next truck");
  // The second truck of the day came, so "No truck today" would be wrong.
  const booked = runFactory(siteOpening(), { decisions: [{ t: 9 * DAY + 54300, type: "truck", d: 10 }] });
  assert.equal(texts(10 * DAY + 15.5 * HOUR, booked).gate.title, "Regular truck missed");
  assert.equal(texts(11 * DAY + 10 * HOUR).dock.tone, "late");
  assert.equal(texts(11 * DAY + 15.5 * HOUR).gate.title, "Truck OUT-D12");
  // The last goods that fit are still on the forklift; for the rest there is no place.
  assert.equal(texts(10 * DAY + 6.52 * HOUR).gate.text, "Unloading");
  assert.equal(texts(10 * DAY + 8.25 * HOUR).gate.text, "No free place in the store");
  assert.equal(texts(16 * DAY + 10 * HOUR).yard.text, "No free place in the store");
  for (const [, run] of runs) {
    for (let t = 0; t < 28 * DAY; t += 1801) {
      Object.values(texts(t, run)).forEach((label) => assert.ok(!label || !/undefined|NaN/.test(label.text)));
    }
  }
});

test("the customer board counts packs when they arrive", () => {
  const manual = { buy: false, make: false };
  for (const [name, run] of runs) {
    for (let day = 0; day < 28; day++) {
      const { text } = boardsAt(run, manual, (day + 1) * DAY - 1)[4];
      const { backlog } = run.snap[day];
      assert.equal(text.endsWith("late"), backlog > 0, `${name}, D${day + 1}: ${text}, ${backlog}`);
      if (backlog > 0) {
        assert.equal(Number(text.replace(/\D/g, "")), backlog, `${name}, D${day + 1}`);
      }
    }
  }
  // The morning truck does not make the orders of that day late: the regular one is still to come.
  const second = play(undefined, [{ t: 9 * DAY + 15.1 * HOUR, type: "truck", d: 11 }]);
  const cards = boardsAt(second, manual, 11 * DAY + 10 * HOUR)[4].cards;
  assert.ok(cards.every(({ d, tone }) => d !== 11 || tone === "planned"));
});

test("nights are skipped, also with a truck at the door, but nothing that drives", () => {
  for (const [name, run] of runs) {
    for (let night = 1; night < 28; night++) {
      const from = night * DAY + HOUR;
      const end = quietUntil(run, run.des.at(from));
      assert.ok(end > from + 60, `${name}, night ${night}`);
      const still = (t) => JSON.stringify(at(run, t).dock);
      for (let t = from; t < end; t += 293) {
        assert.equal(still(t), still(from), `${name}, night ${night} at ${t}`);
      }
      assert.equal(still(end - 0.01), still(from));
    }
  }
});

test("a plant without a dock has nothing of all this", () => {
  const { des } = simulate(createScenario(4));
  assert.equal(motionAt(des, 3 * DAY).dock, undefined);
});

test("the picture without a graphics card shows the truck that is there after a jump in time", () => {
  const models = buildPlant();
  let picture;
  const context = {
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: ({ data }) => (picture = data.slice()),
  };
  const canvas = {
    clientWidth: 350,
    clientHeight: 200,
    parentElement: { querySelector: () => ({ firstElementChild: { style: {} } }) },
    getContext: () => context,
  };
  const draw = (...steps) => {
    const scenery = models.site.scenery();
    const renderer = createRenderer(canvas, scenery);
    renderer.setScenery(scenery, SITE_FIT);
    renderer.render();
    steps.forEach((items) => renderer.animate([], items));
    return picture;
  };
  const standing = (t) => {
    const motion = at(plain, t);
    const items = [];
    const numbers = [...motion.dock.pallets, ...motion.dock.trucks].map(({ no }, k) => [no, 100 + k]);
    drawStanding((...item) => items.push(item), models, {
      motion,
      config: plain.config,
      picks: new Map(numbers),
    });
    return items;
  };
  const [customer, delivery] = [standing(DAY + 15.17 * HOUR), standing(2 * DAY + 6.08 * HOUR)];
  assert.notDeepEqual(draw(customer), draw(delivery));
  assert.deepEqual(draw(customer, delivery), draw(delivery));
});
