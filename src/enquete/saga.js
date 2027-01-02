// The Adler file and the report as HTML. What the pages mean stands in adler.js (SPOILERS).
import {
  CASES,
  ENDINGS,
  LAST,
  MEASURES,
  PAGES,
  ROSTER,
  WAYS,
  WRITERS,
  isOver,
  isTorn,
  nameOf,
  outcome,
  tally,
} from "./adler.js";

const radios = (name, list, value) =>
  `<div class="pick">${list
    .map(
      ([key, text, small, isOff]) =>
        `<label class="${key === value ? "selected" : ""} ${isOff ? "off" : ""}"><input type="radio" name="${name}" value="${key}" ${key === value ? "checked" : ""} ${isOff ? "disabled" : ""}><span>${text}${small ? `<small>${small}</small>` : ""}</span></label>`,
    )
    .join("")}</div>`;
const options = (list, value) =>
  list
    .map(([key, text]) => `<option value="${key}" ${key === value ? "selected" : ""}>${text}</option>`)
    .join("");

/** After the truth: what goes into the report. `who` did it, and `hasProof` says whether the check is in the notebook. */
export function reportPanel({ way, measure }, who, hasProof, press) {
  const list = Object.entries(WAYS).map(([key, [title, text]]) => [
    key,
    key === "name" ? `Name ${nameOf(who)}` : title,
    key === "system" && !hasProof ? "Without a proof in your notebook nobody signs a change." : text,
    key === "system" && !hasProof,
  ]);
  const isReady = way === "system" ? measure && hasProof : way;
  return `<h3>What do you write in the report?</h3><p class="small">People will read it, and they will remember it.</p>${radios("way", list, way)}
${
  way === "system" && hasProof
    ? `<select data-measure aria-label="Which change?"><option value="">Which change would have shown it?</option>${options(
        Object.entries(MEASURES).map(([key, [text]]) => [key, text]),
        measure,
      )}</select>`
    : ""
}
<div class="final">${press("report", "Hand in the report", "primary", isReady ? "" : "disabled")}</div>`;
}

export const outcomePanel = (report, press) =>
  `<h3>Your report</h3><div class="place outcome"><p>${outcome(report)}</p></div><p>With the old records you find something else: a posting by J. Adler. ${press("tab:file", "Open the Adler file", "link")}</p>`;

function page(saga, k) {
  const { who, when, at, move, what, text, scrap } = PAGES[k];
  const [isSure, torn] = [saga.sure.includes(k), isTorn(saga, k)];
  return `<div class="posting ${isSure ? "sure" : ""} ${torn ? "torn" : ""}"><dl><dt>User</dt><dd>JADLER</dd><dt>Posted</dt><dd>${when}</dd><dt>At</dt><dd>${at}</dd><dt>Movement</dt><dd>${move}</dd><dt>What</dt><dd>${what}</dd><dt>Comment</dt><dd>${torn ? "<i>torn off, not long ago</i>" : `“${text}”`}</dd></dl>
${
  isSure
    ? `<p class="writer">Typed by <b>${nameOf(who)}</b></p>`
    : saga.end
      ? ""
      : `<select data-said="${k}" aria-label="Who typed posting ${k + 1}?"><option value="">Who typed this?</option>${options(WRITERS, saga.said[k])}</select>`
}
<p class="small"><b>${scrap[0]}.</b> ${scrap[1]}</p></div>`;
}

const mine = ({ place, who }, k) =>
  `<div class="posting mine"><dl><dt>User</dt><dd>JADLER</dd><dt>Posted</dt><dd>${["Monday, 23:12", "Thursday, 23:40", "Tuesday, 23:58", "Wednesday, 00:21", "Friday, 01:07", "Sunday, 02:30"][k]}</dd><dt>At</dt><dd>Your desk</dd><dt>What</dt><dd>${place}, corrected</dd><dt>Comment</dt><dd>None</dd></dl><p class="writer">Typed by <b>you</b>. ${nameOf(who)} said thank you, and then nothing more.</p></div>`;

const roster = `<h3>The roster on the wall, last year</h3><table><tbody>${ROSTER.map(([who, days, hours]) => `<tr><td>${who}</td><td>${days}</td><td>${hours}</td></tr>`).join("")}</tbody></table><p class="small">Outside these hours the plant is locked for the crew. Two people are often in at the same time, so the hour is only half of it. Listen to how they talk.</p>`;

function lastQuestions(saga, press) {
  if (!isOver(saga)) {
    return "";
  }
  return `<h3>Who was J. Adler?</h3>${radios("saga-who", LAST.who, saga.who)}<h3>And why were the figures put right in secret?</h3>${radios("saga-why", LAST.why, saga.why)}
<div class="final">${press("close-file", "Close the file", "primary", saga.who && saga.why ? "" : "disabled")}<p class="small">${saga.sure.length < CASES ? "Some postings have no certain name yet. " : ""}After this there is no way back.</p></div>`;
}

function endingPanel(saga, press) {
  const { title, text, choices, lesson } = ENDINGS[saga.end];
  const { name, quiet, fit } = tally(saga);
  const chosen = choices?.[saga.last];
  const isOpen = choices && !chosen;
  const seen = saga.ends.length;
  return `<div class="letter ending"><h2>${title}</h2>${text.map((one) => `<p>${one}</p>`).join("")}${chosen ? `<p>${chosen[1]}</p>` : ""}</div>
${
  isOpen
    ? `<div class="final">${Object.entries(choices)
        .map(([key, [label]]) => press("login:" + key, label, "primary"))
        .join("")}</div>`
    : `<h3>What decided it</h3><p>${CASES} reports: ${name} with a name, ${quiet} corrected quietly, ${fit} with a change that fits. ${saga.sure.length} of ${CASES} postings have a certain name.</p>
<h3>What to take home</h3><p>${lesson}</p>
<p class="small">You have seen ${seen} of ${Object.keys(ENDINGS).length} endings.${saga.ends.includes("table") ? "" : " There is something about J. Adler that nobody has told you yet."}</p>
<div class="final">${press("file-again", "Begin the story again", "primary")}${press("tab:accuse", "Back to the case", "secondary")}</div>`
}`;
}

export function sagaPanel(saga, press) {
  const { reports, sure, end } = saga;
  const quiet = reports.filter(({ way }) => way === "quiet");
  const found = Math.min(reports.length, CASES);
  const head = end
    ? endingPanel(saga, press)
    : `<h3>The file on J. Adler</h3><p>${
        found
          ? `The planner before you left ${found === 1 ? "a posting" : "postings"} in the system. Each case you solve brings one more to light, ${CASES} in all. Work out who typed each of them. Three right names at once are confirmed, never fewer.`
          : "The computer on your desk greets you as J. Adler, the planner before you. Solve a case and hand in the report, and old postings under that name come to light."
      }</p>${sure.length >= 3 ? `<div class="place"><p>${sure.length === CASES ? "Every posting has a name now, and none of them is Adler." : "Three names are certain. It is one login, and it is not one person."}</p></div>` : ""}${isOver(saga) ? "<p>All postings are here. The last two questions stand at the end of the file, below them.</p>" : ""}`;
  return `${head}${
    found
      ? `<h3>${found} of ${CASES} postings</h3>${PAGES.slice(0, found)
          .map((_, k) => page(saga, k))
          .join("")}${roster}`
      : ""
  }${quiet.length ? `<h3>And below them</h3>${quiet.map(mine).join("")}` : ""}${end ? "" : lastQuestions(saga, press)}`;
}
