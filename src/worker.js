import { scorecard } from "./engine/review.js";
import { playCard } from "./engine/study.js";
import { packCase, tryCase } from "./enquete/draw.js";

// Runs in the browser beside the page, so that neither a study nor the draw of a case freezes it. build.mjs makes a
// bundle of its own from this file.
onmessage = ({ data: { id, draw, config, decisions } }) => {
  if (draw) {
    const found = tryCase(draw.seed, draw.attempt, null, draw.level);
    postMessage({ id, attempt: draw.attempt, found: found && packCase(found) });
  } else {
    postMessage({ id, ...playCard(config, scorecard, decisions) });
  }
};
