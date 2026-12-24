import { scorecard } from "./review.js";
import { playCard } from "./study.js";

// Runs in the browser beside the page, so that a study does not freeze it. build.mjs makes a bundle of
// its own from this file.
onmessage = ({ data }) => postMessage({ id: data.id, ...playCard(data.config, scorecard, data.decisions) });
