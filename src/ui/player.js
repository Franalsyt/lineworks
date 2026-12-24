// Plays many runs one by one. A worker keeps the page free; without one the page does it in between.
import { scorecard } from "../engine/review.js";
import { playCard } from "../engine/study.js";
import { byId } from "./dom.js";

/**
 * next() gives { key, config, decisions } or null at the end, take(key, answer) gets { card } or { error },
 * and done() is called after the last one. Returns a function that stops it.
 */
export function playAll({ next, take, done }) {
  let isOver = false;
  let worker = null;
  const stop = () => {
    isOver = true;
    worker?.terminate();
  };
  const answered = (key, answer) => {
    if (!isOver) {
      take(key, answer);
      go();
    }
  };
  const go = () => {
    const run = isOver ? null : next();
    if (isOver) {
      return;
    }
    if (!run) {
      stop();
      done();
    } else if (worker) {
      worker.postMessage({ id: run.key, config: run.config, decisions: run.decisions });
    } else {
      setTimeout(() => !isOver && answered(run.key, playCard(run.config, scorecard, run.decisions)), 15);
    }
  };
  try {
    const url = URL.createObjectURL(new Blob([byId("engine").textContent], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = ({ data: { id, ...answer } }) => answered(id, answer);
    worker.onerror = (event) => {
      event.preventDefault();
      worker?.terminate();
      worker = null;
      go();
    };
  } catch {
    worker = null;
  }
  // Not at once: the caller first gets the function that stops it.
  setTimeout(go, 0);
  return stop;
}
