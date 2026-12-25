// Stage 6: comparing plans over many futures. Most tests use made-up cards; the last ones play real games.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  COUNTS,
  VERDICTS,
  createStudy,
  describePlan,
  explain,
  futures,
  paired,
  playCard,
  refusePlans,
  sameStart,
  verdict,
} from "../src/engine/study.js";
import { worldOpening } from "./helpers.js";

const VIALS = 4;
const REVIEW = new URL("../src/engine/review.js", import.meta.url);
const skip = !existsSync(REVIEW) && "src/engine/review.js is not there yet";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} instead of ${b}`);

const buffer = ({ mats }) =>
  Object.assign(mats[VIALS], { mrp: "DD", buffer: { use: 691, factor: 0.5, spread: 0.5, cycle: 2 } });
const opening = worldOpening();
const edited = (change, from = opening) => {
  const copy = structuredClone(from);
  change(copy);
  return copy;
};

/** A card in which every part adds up. `made` and the rest only matter for the sentences. */
const card = ({ service = 90, bought = 1000, late = 100, materials = 5000, waiting = 50, ...rest } = {}) => ({
  service,
  late,
  causes: [0, 0, late, 0],
  value: bought + 500 + 200,
  bought,
  process: 500,
  packs: 200,
  cost: materials + 2 * late,
  lines: { materials, late: 2 * late, used: 0 },
  hours: { waiting, repair: 4, people: 0, blocked: 20 },
  world: "w",
  made: 3000,
  ...rest,
});

/** Plays a study with made-up cards. `answer(seed, plan)` is what one run gives; returns what was played. */
function playAll(study, answer, most = Infinity) {
  const played = [];
  for (let job; played.length < most && (job = study.next()); ) {
    played.push([job.seed, job.plan]);
    study.take(job.key, answer(job.seed, job.plan));
  }
  return played;
}
const plans = [
  { name: "Baseline", config: opening },
  { name: "Current plan", config: edited(buffer) },
];
const planC = { name: "Plan C", config: edited(({ mats }) => (mats[VIALS].ss = 1500)) };

// ---- Which plans can be compared ----
test("two plans must start from the same plant, and the refusal names what differs", () => {
  const cases = {
    "the opening stock of Six-vial carton differs": ({ mats }) => mats[5].stock++,
    "the opening stock of Antibiotic bulk differs": ({ mats }) => (mats[2].quality = 5),
    "the opening stock of Empty vial differs": ({ mats }) => mats[4].release++,
    "the delivery time of Six-vial carton differs": ({ mats }) => mats[5].lead++,
    "the recipe or routing of Antibiotic vial differs": ({ mats }) => (mats[1].versions[1].ops[0].rate += 5),
    "supplier A of Empty vial differs": ({ mats }) => (mats[4].vendors[0].price = 1),
    "supplier B of Empty vial differs": ({ mats }) => mats[4].vendors[1].delay++,
    "the store for Empty vial differs": ({ limits }) => limits[4]++,
    "the lines of type Sales order for Antibiotic pack differ": ({ orders }) =>
      orders.push({ id: "SO-900", type: 0, m: 0, d: 3, q: 5, locked: true }),
    "the lines of type Purchase order for Empty vial differ": ({ orders }) =>
      orders.find(({ type }) => type === 3).d++,
    "the planned stop of Filling differs": ({ shifts }) => (shifts[1].out = 5),
    "cleaning or the people per line differ": ({ plant }) => plant.cleaners++,
    "the rules for quality differ": ({ quality }) => quality.failEvery++,
    "the dock, the trucks or the prices differ": ({ site }) => site.rates.late++,
    "the customers and suppliers they are drawn from differ": ({ world }) => world.dial.swing++,
  };
  for (const [what, change] of Object.entries(cases)) {
    const text = `These are not two plans for the same plant: ${what}.`;
    assert.equal(sameStart(opening, edited(change)), text);
    assert.throws(() => createStudy({ plans: [plans[0], { config: edited(change) }], seeds: [1] }), {
      message: text,
    });
  }
  assert.equal(sameStart(opening, worldOpening({ seed: 9 })), null, "another future is the same plant");
  const forecast = edited(({ orders }) => orders.pop());
  assert.equal(sameStart(opening, forecast), null);
  assert.equal(refusePlans([opening, forecast]), null);
  assert.match(refusePlans([opening, opening, edited(({ manual }) => (manual.buy = true))]), /are the same/);
  assert.match(
    refusePlans([opening, planC.config, edited(cases[Object.keys(cases)[0]])]),
    /of Six-vial carton/,
  );
  assert.match(refusePlans([edited((c) => delete c.world), edited((c) => delete c.world)]), /one future/);
});

test("a plan is described by what differs from the baseline", () => {
  assert.deepEqual(describePlan(opening, plans[1].config), ["Empty vial: Buffer instead of Demand"]);
  const many = edited(({ mats, shifts, plant, orders, site }) => {
    mats[VIALS].ss = 1500;
    mats[VIALS].rop = 77; // not in use
    shifts[2].hours = 11;
    plant.crew = 7;
    site.repair.teams = 2;
    orders.filter(({ type, m }) => type === 1 && m === 6).forEach((line) => (line.d += 1));
  });
  assert.deepEqual(describePlan(opening, many), [
    "Empty vial: safety stock 1,500 instead of 180",
    "Vitamin pack: the same forecast in total, on other days",
    "Packing: 11 h a day instead of 10 h a day",
    "Crew: 7 instead of 6",
    "Technicians: 2 instead of 1",
  ]);
  const wider = edited(({ mats }) => (mats[VIALS].buffer.use = 800), plans[1].config);
  assert.deepEqual(describePlan(plans[1].config, wider), [
    "Empty vial: buffer, average use 800 instead of 691",
  ]);
});

test("no change of a plan goes unseen: it is refused or described", () => {
  // Every value is in use here, so that each of them counts.
  const all = edited(({ mats }) => {
    buffer({ mats });
    Object.assign(mats[VIALS], { allocation: "Split", lot: "FX" });
    Object.assign(mats[0], { mrp: "M0", weeks: [700, 700, 700, 700], source: "X" });
    mats[6].mrp = "VB";
  });
  const inUse = {
    rop: (m) => m === 6,
    size: (m) => all.mats[m].lot === "FX",
    buy: (m) => m === 0,
    quota: (m) => m === VIALS,
  };
  // The world is drawn again for each future, and in a study nothing is done by hand.
  const ignored = (path) =>
    /^(scene|lastLine|manual|world\.(seed|sales|gaps|stops)|site\.pickup\.missed)\b/.test(path) ||
    /^orders\.\d+\.id$/.test(path) ||
    (/^mats\.\d+\.\w+$/.test(path) && inUse[path.split(".")[2]]?.(+path.split(".")[1]) === false);
  let seen = 0;
  const visit = (value, path) => {
    if (value && typeof value === "object") {
      return Object.entries(value).forEach(([key, entry]) => visit(entry, [...path, key]));
    }
    if (ignored(path.join("."))) {
      return;
    }
    const other = edited((copy) => {
      const key = path.at(-1);
      const place = path.slice(0, -1).reduce((at, name) => at[name], copy);
      const words = { mrp: "VB", lot: value === "EX" ? "FX" : "EX", source: "F", schedule: "Routing" };
      place[key] =
        typeof value === "number"
          ? value === 1 && key === "version"
            ? 0
            : value + 1
          : typeof value === "boolean"
            ? !value
            : key === "mrp" && value === "VB"
              ? "PD"
              : key === "source" && value === "F"
                ? "E"
                : key === "allocation"
                  ? "B"
                  : (words[key] ?? "other");
    }, all);
    assert.ok(sameStart(all, other) || describePlan(all, other).length, path.join(".") + " goes unseen");
    seen++;
  };
  visit(all, []);
  assert.ok(seen > 500, String(seen));
});

// ---- Statistics ----
test("the range of paired differences, worked out by hand", () => {
  // 1 2 3: mean 2, s 1, 4.303 / sqrt(3) = 2.4843
  const three = paired([1, 2, 3]);
  near(three.s, 1);
  near(three.low, -0.4843);
  near(three.high, 4.4843);
  // 0 0 0 0 5 5: mean 5/3, s = sqrt((4 * 25/9 + 2 * 100/9) / 5) = 2.58199, 2.571 * s / sqrt(6) = 2.71005
  const six = paired([0, 0, 0, 0, 5, 5]);
  near(six.mean, 1.66667);
  near(six.low, -1.04339);
  near(six.high, 4.37672);
  assert.deepEqual([six.better, six.equal, six.worse], [2, 4, 0]);
  // 20 values, -1 and -3 in turn: mean -2, s = sqrt(20 / 19) = 1.02598, 2.093 * s / sqrt(20) = 0.48016
  const twenty = paired(
    Array.from({ length: 20 }, (_, k) => (k % 2 ? -3 : -1)),
    -1,
  );
  near(twenty.low, -2.48016);
  near(twenty.high, -1.51984);
  assert.deepEqual([twenty.n, twenty.better, twenty.equal, twenty.worse], [20, 20, 0, 0]);
  near(paired([4, 6]).high, 5 + 12.706); // t of one degree of freedom, s / sqrt(2) = 1
  assert.ok(
    paired(
      Array(30)
        .fill(0)
        .map((_, k) => k),
    ).high > 14.5,
  ); // the last entry of the table
  assert.deepEqual([paired([5]).low, paired([]).mean], [null, null]);
});

test("every row of the table of verdicts, in its order", () => {
  const say = (measure, mean, half, before, n = 20) =>
    verdict(measure, { n, mean, low: mean - half, high: mean + half }, before);
  assert.equal(say("service", 30, 1, 60, 5), VERDICTS.few);
  assert.equal(say("service", 30, 1, 60, 6), VERDICTS.better);
  assert.equal(say("service", 5, 5, 90), VERDICTS.open); // 0 itself is in the range
  assert.equal(say("service", 0.9, 0.5, 90), VERDICTS.small);
  assert.equal(say("service", 1, 0.5, 90), VERDICTS.better);
  assert.equal(say("service", -3, 1, 90), VERDICTS.worse);
  assert.equal(say("value", 39, 5, 2000), VERDICTS.small); // 2% is 40
  assert.equal(say("value", 40, 5, 2000), VERDICTS.worse);
  assert.equal(say("value", -200, 5, 2000), VERDICTS.better);
  assert.equal(say("cost", -599, 100, 60000), VERDICTS.small); // 1% is 600
  assert.equal(say("cost", -600, 100, 60000), VERDICTS.better);
  assert.equal(say("cost", 900, 100, 60000), VERDICTS.worse);
});

// ---- Playing ----
test("the futures of a study, and new ones to check it", () => {
  assert.deepEqual(COUNTS, [10, 20, 30]);
  assert.deepEqual(futures(3), [1, 2, 3]);
  assert.deepEqual(futures(20, true).slice(0, 2), [101, 102]);
  assert.equal(futures(20, true).at(-1), 120);
});

test("future 1 for all plans, then future 2, each plan in the same world and without decisions", () => {
  const manual = edited((config) => (config.manual = { buy: true, make: true }), plans[1].config);
  const study = createStudy({ plans: [plans[0], { name: "B", config: manual }], seeds: futures(3) });
  const jobs = [];
  for (let job; (job = study.next()); ) {
    assert.deepEqual(study.progress(), { run: jobs.length + 1, total: 6 });
    assert.equal(study.next().key, job.key, "a run without an answer is asked for again");
    jobs.push(job);
    study.take(job.key, { card: card() });
  }
  assert.deepEqual(jobs.map(({ seed, plan }) => [seed, plan]), [[1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1]]); // prettier-ignore
  for (const { config, seed, plan } of jobs) {
    const same = worldOpening({ seed });
    assert.deepEqual([config.world, config.site.pickup.missed], [same.world, same.site.pickup.missed]);
    assert.deepEqual(config.manual, { buy: false, make: false });
    assert.equal(config.mats[VIALS].mrp, ["PD", "DD"][plan]);
  }
});

test("nothing is said after a stop, and to continue plays only the rest", () => {
  const study = createStudy({ plans, seeds: futures(10) });
  const answer = (seed, plan) => ({ card: card({ service: 80 + seed + 5 * plan }) });
  const first = playAll(study, answer, 19);
  assert.equal(study.result(), null, "19 of 20 runs already gave a result");
  assert.deepEqual(study.progress(), { run: 20, total: 20 });
  assert.deepEqual(playAll(study, answer), [[10, 1]]);
  assert.equal(first.length, 19);
  const { plans: told, seeds } = study.result();
  assert.equal(seeds.length, 10);
  near(told[1].against.service.mean, 5);
  assert.equal(told[1].against.service.verdict, VERDICTS.better);
  assert.equal(told[1].worst, 0);
});

test("a plan that cannot run drops that future for all plans", () => {
  const study = createStudy({ plans: [...plans, planC], seeds: futures(10) });
  const played = playAll(study, (seed, plan) =>
    seed === 9 && plan === 1 ? { error: "This run is too long." } : { card: card({ service: 80 + plan }) },
  );
  assert.equal(played.length, 29, "the third plan was still played in future 9");
  const { seeds, left, plans: told } = study.result();
  assert.deepEqual(seeds, [1, 2, 3, 4, 5, 6, 7, 8, 10]);
  assert.deepEqual(left, ["Future 9 left out: This run is too long."]);
  assert.ok(told.every(({ cards }) => cards.length === 9));
  assert.equal(told[2].against.service.n, 9);
});

test("a study in which no future can be played says so without a number", () => {
  const study = createStudy({ plans, seeds: futures(10) });
  playAll(study, () => ({ error: "No." }));
  const [, told] = study.result().plans;
  assert.equal(told.against.cost.verdict, VERDICTS.few);
  assert.equal(told.mean, null);
  assert.doesNotMatch(JSON.stringify(told.sentences), /NaN|undefined|null|Infinity/);
});

test("runs are kept: a new plan plays alone, and new futures play for all", () => {
  const cache = new Map();
  const answer = (seed, plan) => ({ card: card({ service: 80 + plan }) });
  playAll(createStudy({ plans, seeds: futures(10), cache }), answer);
  const more = createStudy({ plans: [...plans, planC], seeds: futures(10), cache });
  assert.deepEqual(more.progress(), { run: 1, total: 10 });
  assert.equal(more.result(), null);
  assert.deepEqual(playAll(more, answer), futures(10).map((seed) => [seed, 2])); // prettier-ignore
  assert.ok(createStudy({ plans, seeds: futures(10), cache }).result(), "all of it is known");
  assert.equal(playAll(createStudy({ plans, seeds: futures(20), cache }), answer).length, 20);
  assert.equal(createStudy({ plans, seeds: futures(10, true), cache }).progress().total, 20);
});

test("two plans that did not get the same world are not compared", () => {
  const study = createStudy({ plans, seeds: futures(10) });
  playAll(study, (seed, plan) => ({ card: card({ world: seed === 4 && plan ? "other" : "w" + seed }) }));
  assert.match(study.error, /same future 4/);
  assert.deepEqual([study.next(), study.result()], [null, null]);
});

test("a run that fails gives its reason, not a card", () => {
  const broken = edited((config) => delete config.shifts);
  assert.equal(typeof playCard(broken, () => assert.fail("it ran")).error, "string");
  assert.deepEqual(playCard(opening, () => { throw Error("No card."); }), { error: "No card." }); // prettier-ignore
});

// ---- Sentences ----
const cardsOf = (list) => ({ name: "Current plan", cards: list });
test("the sentences say how much, how sure and why", () => {
  const seeds = futures(20);
  const base = cardsOf(seeds.map((seed) => card({ service: 80 + (seed % 5), late: 200, waiting: 90 })));
  const plan = cardsOf(
    seeds.map((seed) =>
      card({
        service: 88 + (seed % 5) + (seed % 2),
        late: 120 - (seed % 3),
        bought: 1300,
        materials: 5060,
        made: 3090,
        waiting: 60,
      }),
    ),
  );
  assert.deepEqual(explain(base, plan), {
    service:
      "Current plan delivers 8.5 points more on time: 90.5% instead of 82.0%. The true difference is probably " +
      "between 8.3 and 8.7. Better in 20, equal in 0, worse in 0 of 20 futures. Worst future: 88% instead of 80%.",
    why: "Mainly 81 fewer packs were planned but not made in time. Lines waited 60 h for components instead of 90 h.",
    value:
      "The average stock is worth €300 more: €2,000 instead of €1,700. The true difference is probably between €300 " +
      "and €300. The largest change: €300 more in bought materials.",
    cost:
      "The total cost is €102 lower: €5,298 instead of €5,400. The true difference is probably between €101 and €103. " +
      "Late packs cost €162 less. Materials cost €60 more, because more packs were made.",
  });
  const back = explain(plan, base);
  assert.match(back.service, /delivers 8\.5 points less on time: .* between 8\.3 and 8\.7\. Better in 0/);
  assert.match(back.why, /^Mainly 81 more packs/);
  // Fewer materials for more packs: then the packs are not the reason.
  const cheaper = plan.cards.map((one) => ({ ...one, made: 2900 }));
  assert.doesNotMatch(explain(base, cardsOf(cheaper)).cost, /because/);
});

test("a difference that can go either way is told as one", () => {
  const seeds = futures(20);
  const base = cardsOf(seeds.map(() => card()));
  const plan = cardsOf(seeds.map((seed) => card({ service: 90 + (seed % 2 ? 4 : -3) })));
  assert.match(
    explain(base, plan).service,
    /^The difference could go either way: between -1\.2 and \+2\.2 points\./,
  );
  assert.equal(explain(base, base).service, "There was no difference in any of the 20 futures.");
  assert.match(explain(cardsOf(base.cards.slice(5, 10)), cardsOf(plan.cards.slice(5, 10))).cost, /^Too few/);
});

// ---- Real games ----
const load = () => import(REVIEW).then(({ scorecard }) => scorecard);
const total = (values) => Object.values(values).reduce((sum, value) => sum + value, 0);

test("a plan against itself: no difference at all", { skip }, async () => {
  const scorecard = await load();
  const twin = { name: "Current plan", config: structuredClone(opening) };
  const study = createStudy({ plans: [plans[0], twin], seeds: futures(6) });
  assert.equal(playAll(study, () => ({ card: card() })).length, 6, "equal plans share their runs");
  // Once more without the cache between them.
  const both = [1, 2].map(() => futures(2).map((seed) => playCard(worldOpening({ seed }), scorecard).card));
  assert.deepEqual(both[0], both[1]);
  const { against } = study.result().plans[1];
  for (const pair of Object.values(against)) {
    assert.deepEqual([pair.mean, pair.low, pair.high, pair.equal], [0, 0, 0, 6]);
    assert.equal(pair.verdict, VERDICTS.open);
  }
});

test("a buffer on vials against nothing done, in 20 futures", { skip }, async () => {
  const scorecard = await load();
  const study = createStudy({ plans, seeds: futures(20) });
  for (let job; (job = study.next()); ) {
    study.take(job.key, playCard(job.config, scorecard));
  }
  assert.equal(study.error, null);
  const { left, plans: told } = study.result();
  assert.deepEqual(left, []);
  told[0].cards.forEach((one, k) => assert.equal(one.world, told[1].cards[k].world));
  const { service, value, cost } = told[1].against;
  assert.ok(service.low > 0, "service " + service.low);
  assert.ok(value.low > 0, "stock " + value.low);
  assert.ok(cost.high < 0, "cost " + cost.high);
  for (const mean of told.map((plan) => plan.mean)) {
    near(total(mean.causes), mean.late);
    near(total(mean.lines), mean.cost);
    near(mean.bought + mean.process + mean.packs, mean.value);
  }
  const { sentences } = told[1];
  assert.ok(
    [sentences.service, sentences.why, sentences.value, sentences.cost].every((text) => text.length > 20),
  );
  assert.doesNotMatch(Object.values(sentences).join(" "), /NaN|undefined|null/);
});

// The page as in the built game: the engine as text, a worker from it, and the same runs without a worker.
const PAGE_CODE = `
import { scorecard } from "./src/engine/review.js";
import { createStudy, playCard } from "./src/engine/study.js";
window.play = (options, noWorker) => new Promise((done, fail) => {
  if (noWorker === "throws") window.Worker = class { constructor() { throw Error("no workers"); } };
  const study = createStudy(options);
  let [worker, ticks, id, answers] = [null, 0, 0, 0];
  const clock = setInterval(() => ticks++, 10);
  const finish = (how) => {
    clearInterval(clock);
    worker?.terminate();
    done({ how, ticks, result: study.result(), error: study.error });
  };
  const onPage = () => {
    const job = study.next();
    if (!job) return finish("page");
    study.take(job.key, playCard(job.config, scorecard));
    setTimeout(onPage, 15);
  };
  try {
    const text = noWorker === "breaks" ? "throw Error('broken')" : document.querySelector("#engine").textContent;
    worker = new Worker(URL.createObjectURL(new Blob([text], { type: "text/javascript" })));
  } catch {
    return onPage();
  }
  let job;
  const send = () => {
    job = study.next();
    if (!job) return finish("worker");
    worker.postMessage({ id: ++id, config: job.config });
  };
  worker.onmessage = ({ data }) => {
    answers++;
    if (data.id !== id) return fail(Error("an answer to another question"));
    study.take(job.key, data);
    send();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    if (answers) return fail(Error(event.message));
    worker.terminate();
    worker = null;
    onPage();
  };
  send();
});`;

test(
  "the engine in a worker of a file page gives the same cards, and the page can do without",
  { skip },
  async (t) => {
    const { build } = await import("esbuild");
    const { chromium } = await import("playwright-core");
    const root = fileURLToPath(new URL("..", import.meta.url));
    const settings = {
      absWorkingDir: root,
      bundle: true,
      minify: true,
      format: "iife",
      target: "es2022",
      write: false,
    };
    const script = async (from) => (await build({ ...settings, ...from })).outputFiles[0].text;
    const engine = await script({ entryPoints: ["src/engine/worker.js"] });
    const page = await script({ stdin: { contents: PAGE_CODE, resolveDir: root } });
    // The same place in the page as in the game.
    const html = (await readFile(new URL("../src/index.html", import.meta.url), "utf8"))
      .replace("/* build:engine */", () => engine.replaceAll("</script", "<\\/script"))
      .replace("/* build:script */", () => page);
    const folder = await mkdtemp(join(tmpdir(), "study-"));
    t.after(() => rm(folder, { recursive: true }));
    await writeFile(join(folder, "page.html"), html);

    const local = process.env.CHROMIUM ?? "/opt/pw-browsers/chromium";
    const browser = await chromium.launch(
      existsSync(local) ? { executablePath: local } : { channel: "chrome" },
    );
    t.after(() => browser.close());
    const options = { plans, seeds: futures(2) };
    const play = async (noWorker) => {
      const tab = await browser.newPage();
      await tab.goto(pathToFileURL(join(folder, "page.html")).href);
      return tab.evaluate(([given, how]) => window.play(given, how), [options, noWorker]);
    };
    const scorecard = await load();
    const study = createStudy(options);
    for (let job; (job = study.next()); ) {
      study.take(job.key, playCard(job.config, scorecard));
    }
    const here = JSON.parse(JSON.stringify(study.result()));

    const worker = await play();
    assert.deepEqual([worker.how, worker.error], ["worker", null]);
    assert.deepEqual(worker.result, here);
    assert.ok(worker.ticks > 20, "the page stood still: " + worker.ticks);
    for (const how of ["throws", "breaks"]) {
      const alone = await play(how);
      assert.deepEqual([alone.how, alone.error], ["page", null], how);
      assert.deepEqual(alone.result, here, how);
    }
  },
);
