// Draws cases beside the page, several attempts at once. It finds the same case as makeCase, which tries one after the
// other: the first attempt that is good counts, and not the first one that is ready.
import { byId } from "../ui/dom.js";
import { ATTEMPTS, honestRun, makeCase, unpackCase } from "./draw.js";
import { monthOf } from "./months.js";

const MOST = 3; // workers
let workers = null; // null before the first draw, empty if there can be none
let job = null; // { key, seed, level, next, missed, good, promise, resolve, reject }

const keyOf = (seed, level) => level + seed;

function start() {
  workers = [];
  try {
    const url = URL.createObjectURL(new Blob([byId("engine").textContent], { type: "text/javascript" }));
    const count = Math.max(1, Math.min(MOST, (navigator.hardwareConcurrency || 2) - 1));
    for (let k = 0; k < count; k++) {
      const worker = new Worker(url);
      worker.onmessage = ({ data }) => {
        worker.isBusy = false;
        take(data);
        feed();
      };
      worker.onerror = (event) => {
        event.preventDefault();
        giveUp();
      };
      workers.push(worker);
    }
  } catch {
    giveUp();
  }
}

/** Without workers the page draws the case itself, in small pauses. */
function giveUp() {
  workers?.forEach((worker) => worker.terminate());
  workers = [];
  if (job && !job.isDone) {
    drawHere(job);
  }
}
function drawHere(mine) {
  mine.isHere = true;
  makeCase(
    mine.seed,
    () => new Promise((go) => setTimeout(go, 20)),
    mine.level,
    () => mine !== job,
  ).then((found) => end(mine, () => found), mine.reject);
}

function end(mine, open) {
  mine.isDone = true;
  mine.resolve(open);
}

function take({ id, attempt, found }) {
  if (id !== job?.key || job.isDone || job.isHere) {
    return; // it belongs to a case nobody waits for any more
  }
  if (found) {
    if (!job.good || attempt < job.good.attempt) {
      job.good = { attempt, found };
    }
  } else {
    job.missed.add(attempt);
  }
  const { good, missed } = job;
  if (good && Array.from({ length: good.attempt }, (_, k) => k).every((k) => missed.has(k))) {
    end(job, () => unpackCase(good.found));
  } else if (missed.size === ATTEMPTS) {
    job.isDone = true;
    job.reject(Error("No case found."));
  }
}

function feed() {
  for (const worker of workers) {
    const last = job?.good?.attempt ?? ATTEMPTS;
    if (!job || job.isDone || job.isHere || worker.isBusy || job.next >= last) {
      continue;
    }
    worker.isBusy = true;
    worker.postMessage({ id: job.key, draw: { seed: job.seed, level: job.level, attempt: job.next++ } });
  }
}

/** Begins to draw a case, if it is not being drawn already. Only the last one that was asked for is finished. */
export function prepare(seed, level) {
  const key = keyOf(seed, level);
  if (job?.key === key) {
    return;
  }
  job = { key, seed, level, next: 0, missed: new Set(), good: null };
  job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
  job.promise.catch(() => {}); // whoever waits for it hears of it
  if (!workers) {
    start();
  }
  if (workers.length) {
    feed();
  } else if (!job.isHere) {
    drawHere(job);
  }
}

/** The case of a number. It never comes if another one is asked for before it is ready. */
export async function drawCase(seed, level) {
  prepare(seed, level);
  const mine = job.promise;
  if (workers.length) {
    honestRun(monthOf(seed)); // the page needs this month in any case, and the workers are busy anyway
  }
  const open = await mine;
  return open();
}

/** Nobody plays any more. */
export function rest() {
  workers?.forEach((worker) => worker.terminate());
  workers = null;
  job = null;
}
