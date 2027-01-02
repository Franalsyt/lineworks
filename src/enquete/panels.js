// The case file as HTML. It gets only what the player may know; the answer is read after the accusation.
import { LINE_NAMES, MATERIALS, WEEKDAYS } from "../engine/catalog.js";
import { recipesOf } from "../engine/hidden.js";
import { dayCode, formatNumber } from "../engine/util.js";
import { ICONS } from "../ui/icons.js";
import { HOW, PEOPLE, whoOf } from "./causes.js";
import {
  DRY,
  LINES,
  STORES,
  amount,
  checksAt,
  finding,
  gapOf,
  placeName,
  storeName,
  story,
  verdict,
} from "./checks.js";
import { isOver } from "./adler.js";
import { LEVELS, checksLeft, eveningOf } from "./draw.js";
import { kilos } from "./life.js";
import { claimText, eveningText, letterPanel } from "./openings.js";
import { planPanel } from "./plan.js";
import { outcomePanel, reportPanel, sagaPanel } from "./saga.js";

export const press = (action, content, className = "", more = "") =>
  `<button type="button" data-enq="${action}" class="${className}" ${more}>${content}</button>`;
const hours = (value) => (value < 0.05 ? "" : (Math.round(value * 10) / 10).toFixed(1) + "\u00a0h");
const weekday = (d) => WEEKDAYS[d % 7];
const TABS = [
  ["plan", "Plan"],
  ["case", "Case"],
  ["check", "Check"],
  ["records", "Records"],
  ["accuse", "Accuse"],
];

/** A new case of each level. */
const levels = ({ level }, title) =>
  `<h3>${title}</h3><div class="levels">${Object.entries(LEVELS)
    .map(([key, { name, text }]) =>
      press("another:" + key, `<b>${name}</b><small>${text}</small>`, key === level ? "selected" : ""),
    )
    .join("")}</div>`;

const card = ({ title, text, odd }) =>
  `<div class="found ${odd ? "odd" : ""}"><b>${title}</b><p>${text}</p></div>`;

function notebook(theCase, { checks, seen }) {
  const looks = theCase.clues.filter(({ clue }) => seen.includes(clue));
  return (
    checks.map((id) => card(finding(theCase, id))).join("") +
    looks.map(({ look }) => card({ title: "Seen on the floor", text: look })).join("")
  );
}

function casePanel(theCase, file) {
  const notes = notebook(theCase, file);
  const { most } = eveningOf(theCase, file.mood);
  const desk = file.desk;
  return `${desk ? `<div class="place evening"><h3>On your desk</h3><p>${desk}</p></div>` : ""}${letterPanel(theCase, weekday(theCase.today))}${eveningText(theCase)}
<h3>Your job</h3><p>The plan was good, and the floor did something else. Find out where the gap begins, how it travels to the customer, and who is next.</p>
<ul class="rules"><li>The plan tells you what the system wanted. ${press("tab:plan", "Look at the plan", "link")}</li>
<li>Watch the plant. You can go back to D01, but not into the future.</li>
<li>Click what looks odd. Looking is free. Not everything that is odd does harm.</li>
<li>The records are free too. They say what people booked, not what is there. The button below the plant puts them on the plant: every figure is a belief, with a question mark, until you check it.</li>
<li>Look at the small things. Each line has a counter, there is a scale at the gate, and whoever books something by hand scans it. Not every box needs a scan: many hold nothing that was ever in stock.</li>
<li>The evening is long enough for ${most} checks: count, take the time, measure, or ask somebody. The records tell you where they are worth it.</li>${theCase.level === "apprentice" ? "<li>A way to begin: does a line, or a customer, wait for something that the books say is there?</li>" : ""}</ul>
<h3>Notebook</h3>${notes || "<p class='small'>Still empty. Begin where the hospital is, or begin with what looks odd.</p>"}${notes || file.done ? "" : levels(theCase, "Another level?")}`;
}

/** A place, or an odd thing on the floor, and what can be done there. */
function checkPanel(theCase, file) {
  const { picked, checks, done } = file;
  const evening = eveningOf(theCase, file.mood);
  const { most, isFree, silent } = evening;
  const left = checksLeft(evening, checks);
  const isMute = (id) => silent.includes(id.slice(4));
  let top = "<p>Click a line, a store or anything odd in the plant, or choose a place here.</p>";
  if (picked?.startsWith("clue:")) {
    const { look } = theCase.clues.find(({ clue }) => clue === picked.slice(5));
    top = `<div class="place"><h3>You look closer</h3><p>${look}</p><p class="small">Is it harmless? A look cannot tell. Counting, timing and measuring can.</p></div>`;
  } else if (picked) {
    top = `<div class="place"><h3>${placeName(picked)}</h3><div class="deeds">${checksAt(picked)
      .map(([id, text]) =>
        checks.includes(id)
          ? press("known:" + id, ICONS.Check + text, "secondary known", "disabled")
          : press(
              "do:" + id,
              isMute(id) ? text.replace("Ask ", "") + " says nothing" : text + (isFree(id) ? " (free)" : ""),
              "secondary",
              !done && !isMute(id) && (left > 0 || isFree(id)) ? "" : "disabled",
            ),
      )
      .join("")}</div>${checksAt(picked)
      .filter(([id]) => checks.includes(id))
      .map(([id]) => card(finding(theCase, id)))
      .join("")}</div>`;
  }
  const list = (places) =>
    `<div class="chips">${places.map((place) => press("pick:" + place, placeName(place), picked === place ? "selected" : "", `aria-pressed="${picked === place}"`)).join("")}</div>`;
  return `<p class="left"><b>${left}</b> of ${most} checks left</p>${top}<h3>Lines</h3>${list(LINES)}<h3>Stores</h3>${list(STORES)}
<h3>People</h3><p class="small">Walk along with somebody before the shift. It costs no check. Press again for the next time.</p><div class="chips">${Object.entries(
    PEOPLE,
  )
    .map(([who, { name }]) => press("follow:" + who, name.split(",")[0]))
    .join("")}</div>`;
}

function shiftLog({ run, today }, line) {
  const rows = run.snap.slice(0, today + 1).map(({ lines }, d) => {
    const { used, starved, blocked, idleCause, done, cap } = lines[line];
    if (!cap) {
      return "";
    }
    const causes = Object.entries(idleCause)
      .filter(([, time]) => time >= 0.05)
      .map(([m]) => MATERIALS[m].name.toLowerCase());
    return `<tr><td>${weekday(d)}\u00a0${dayCode(d)}</td><td>${formatNumber(Math.round(done))}</td><td>${hours(used)}</td><td>${hours(starved)}${causes.length ? `<small>${causes.join(", ")}</small>` : ""}</td><td>${hours(blocked)}</td></tr>`;
  });
  const [{ made }] = recipesOf(run.config, line);
  return `<table><thead><tr><th>Day</th><th>Made, ${MATERIALS[made].unit}</th><th>Busy</th><th>Waited for</th><th>No room</th></tr></thead><tbody>${rows.reverse().join("")}</tbody></table>`;
}

const RECORDS = [
  ["stock", "Stock"],
  ["log", "Shift log"],
  ["recipes", "Recipes"],
  ["orders", "Orders"],
  ["gate", "Gate"],
];
function recordsPanel(theCase, { record, line }) {
  const { run, now, today, choices } = theCase;
  const tabs = `<div class="segments">${RECORDS.map(([key, text]) => press("record:" + key, text, record === key ? "selected" : "", `aria-pressed="${record === key}"`)).join("")}</div>`;
  if (record === "log") {
    return `${tabs}<p class="small">What the crew wrote down. “Busy” is the time the line was switched on for a job, setup included.</p><div class="chips">${LINE_NAMES.map((name, k) => press("line:" + k, name, k === line ? "selected" : "", `aria-pressed="${k === line}"`)).join("")}</div>${shiftLog(theCase, line)}`;
  }
  if (record === "recipes") {
    return `${tabs}<p class="small">What the system believes about every line.</p><table><thead><tr><th>Line</th><th>An hour</th><th>Goes into one</th></tr></thead><tbody>${LINE_NAMES.flatMap(
      (name, k) =>
        recipesOf(run.config, k).map(
          ({ made, op, bom }) =>
            `<tr><td>${name}<small>${MATERIALS[made].name}</small></td><td>${amount(made, op.rate)}</td><td>${bom.map(({ m, q }) => `${amount(m, q)}<small>${MATERIALS[m].name}</small>`).join("")}</td></tr>`,
        ),
    ).join("")}</tbody></table>`;
  }
  if (record === "gate") {
    const past = theCase.deliveries.map((one, k) => [one, k]).filter(([{ t }]) => t <= now);
    return `${tabs}<p class="small">What came in, as the paper says it. The system books the paper. The scale stands at the gate, and nobody writes down what it shows.</p><table><thead><tr><th>Day</th><th>On the paper, and booked</th><th></th></tr></thead><tbody>${past
      .reverse()
      .map(
        ([{ t, items, kilos: weight }, k]) =>
          `<tr><td>${weekday(Math.floor(t / 86400))} ${dayCode(Math.floor(t / 86400))}</td><td>${items.map(({ m, q }) => `${amount(m, q)}<small>${MATERIALS[m].name}</small>`).join("")}<small>${kilos(weight)}</small></td><td>${press("delivery:" + k, "See the truck", "link")}</td></tr>`,
      )
      .join("")}</tbody></table>`;
  }
  if (record === "orders") {
    const past = run.sales.filter(({ d }) => d <= today).reverse();
    return `${tabs}<h3>Next</h3><table><tbody>${choices.map(({ id, m, d, q }) => `<tr><td>${id}</td><td>${weekday(d)} ${dayCode(d)}</td><td>${amount(m, q)}<small>${MATERIALS[m].medicine}</small></td></tr>`).join("")}</tbody></table>
<h3>Due until today</h3><table><thead><tr><th>Order</th><th>Due</th><th>Ordered</th><th>Late</th></tr></thead><tbody>${past.map(({ id, m, d, q, late = 0 }) => `<tr><td>${id}</td><td>${weekday(d)} ${dayCode(d)}</td><td>${amount(m, q)}<small>${MATERIALS[m].medicine}</small></td><td>${late ? formatNumber(Math.round(late)) : "–"}</td></tr>`).join("")}</tbody></table>`;
  }
  return `${tabs}<p class="small">Booked tonight, ready to use. Nobody has counted this month.</p><table><thead><tr><th>Store</th><th>In the books</th></tr></thead><tbody>${MATERIALS.map((_, m) => `<tr><td>${storeName(m)}</td><td>${amount(m, Math.round(run.des.bookedAt(m, now)))}</td></tr>`).join("")}</tbody></table>`;
}

const pick = (name, list, value) =>
  `<div class="pick">${list.map(([key, text]) => `<label class="${key === value ? "selected" : ""}"><input type="radio" name="${name}" value="${key}" ${key === value ? "checked" : ""}><span>${text}</span></label>`).join("")}</div>`;
export const QUESTIONS = ["place", "how", "dry", "next"];

function accusePanel(theCase, { guess, checks, mood }) {
  const { choices } = theCase;
  const placeList = (places) =>
    places
      .map(
        (place) =>
          `<option value="${place}" ${guess.place === place ? "selected" : ""}>${placeName(place)}</option>`,
      )
      .join("");
  const open = QUESTIONS.filter((key) => !guess[key]).length;
  return `<h3>1. Where does it begin?</h3><select data-guess="place" aria-label="Where does it begin?"><option value="">Choose a place</option><optgroup label="Lines">${placeList(LINES)}</optgroup><optgroup label="Stores">${placeList(STORES)}</optgroup></select>
<h3>2. What happens there?</h3>${pick("how", Object.entries(HOW), guess.how)}
<h3>3. Who had to wait first because of it?</h3>${pick("dry", DRY, guess.dry)}
<h3>4. Whose order is late next, if nobody acts?</h3>${pick(
    "next",
    choices.map(({ id, m, d, q }) => [
      id,
      `${id} · ${weekday(d)} ${dayCode(d)} · ${amount(m, q)} of ${MATERIALS[m].medicine.toLowerCase()}`,
    ]),
    guess.next,
  )}
<div class="final">${press("accuse", "This is what happened", "primary", open ? "disabled" : "")}<p class="small">${open ? `${open} of 4 still open.` : checksLeft(eveningOf(theCase, mood), checks) > 0 ? "You have checks left. After this there is no way back." : "After this there is no way back."}</p></div>`;
}

/** Whether this case still needs a report for the story: it was solved, and the story is not at its end. */
export const canReport = (theCase, { done, guess, report, saga }) =>
  done && !report && !!saga && !saga.end && !isOver(saga) && guess.place === theCase.answer.place;

/** Two lines over the days, with a word at the end of each. */
function chart({ title, plan, real, note }, marks) {
  const [wide, high, left, right, top, bottom] = [340, 150, 8, 92, 12, 22];
  const most = Math.max(1, ...plan[1], ...real[1]);
  const last = plan[1].length - 1;
  const x = (d) => left + ((wide - left - right) * d) / last;
  const y = (value) => high - bottom - ((high - top - bottom) * value) / most;
  const path = (values) =>
    values.map((value, d) => `${d ? "L" : "M"}${x(d).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  let [a, b] = [y(plan[1][last]), y(real[1][last])];
  if (Math.abs(a - b) < 13) {
    const middle = (a + b) / 2;
    [a, b] = a <= b ? [middle - 7, middle + 7] : [middle + 7, middle - 7];
  }
  return `<figure class="gap"><figcaption>${title}</figcaption><svg viewBox="0 0 ${wide} ${high}" role="img" aria-label="${title}: ${plan[0]} ${formatNumber(Math.round(plan[1][last]))}, ${real[0].toLowerCase()} ${formatNumber(Math.round(real[1][last]))} on ${dayCode(last)}">
<path class="base" d="M${left} ${high - bottom}H${wide - right}"/>${marks.map((d) => `<path class="mark" d="M${x(d)} ${top}V${high - bottom}"/><text x="${x(d)}" y="${high - 7}" text-anchor="${d < 2 ? "start" : "middle"}">${dayCode(d)}</text>`).join("")}
<path class="plan" d="${path(plan[1])}"/><path class="real" d="${path(real[1])}"/>
<text class="planned" x="${wide - right + 6}" y="${a + 4}">${plan[0]}</text><text class="realized" x="${wide - right + 6}" y="${b + 4}">${real[0]}</text></svg>${note ? `<small>${note}</small>` : ""}</figure>`;
}

function truthPanel(theCase, file) {
  const { guess, checks, report, draft, saga } = file;
  const { answer, choices, clues, today } = theCase;
  const { cause, side, later, laterFound, size, day } = answer;
  const right = verdict(theCase, guess, checks);
  const count = QUESTIONS.filter((key) => right[key]).length;
  const headline = !right.place
    ? "It was somewhere else"
    : !right.how
      ? "The right place, for the wrong reason"
      : count === 4
        ? "Case closed"
        : "You found where it begins";
  const nextText = (id) => choices.find((one) => one.id === id)?.id;
  const dryText = (key) => DRY.find(([one]) => one === String(key))?.[1];
  const dryTruth = answer.dry.lines.length ? answer.dry.lines.map(dryText).join(" and ") : dryText("none");
  const rows = [
    ["Where", right.place, placeName(guess.place), placeName(answer.place)],
    ["What", right.how, HOW[guess.how], HOW[answer.how]],
    ["Waited first", right.dry, dryText(guess.dry), dryTruth],
    ["Late next", right.next, nextText(guess.next), nextText(answer.next)],
  ];
  const proof =
    right.place && right.how
      ? right.proof.done
        ? `You have the proof: ${right.proof.text}.`
        : `You were right, but you could not have proved it. The proof was one check away: ${right.proof.text}.`
      : right.proof.done
        ? `You had the proof in your notebook: ${right.proof.text}. Read it once more.`
        : `The check that shows it: ${right.proof.text}.`;
  const steps = story(theCase);
  const claim = claimText(theCase, guess);
  // The report comes first. What to take home would tell which change is right.
  const asks = canReport(theCase, file);
  const others = clues.filter(({ clue }) => clue !== cause.clue && clue !== side?.cause.clue);
  return `<div class="truth"><h2>${headline}</h2><p>${count} of 4 right. ${proof}</p>
<table class="marks"><tbody>${rows.map(([name, ok, said, is]) => `<tr class="${ok ? "right" : "wrong"}"><td>${ok ? ICONS.Check : ICONS.X}</td><th>${name}</th><td>${ok ? is : `<s>${said}</s><b>${is}</b>`}</td></tr>`).join("")}</tbody></table>
<h3>What happened</h3><p>${cause.truth}</p>
<h3>How it travelled</h3><ol class="trail">${steps.map(({ day: d, title, text }) => `<li><small>${dayCode(d)}</small><b>${title}</b><span>${text}</span></li>`).join("")}</ol>
${chart(gapOf(theCase), [...new Set([day, today])])}
<h3>What it costs</h3><p>If nobody acts, ${formatNumber(Math.round(later))} packs are late in the rest of the month. If the records are put right tonight, it is ${formatNumber(Math.round(laterFound))}.</p>
${claim ? `<h3>What they told you</h3><p>${claim}</p>` : ""}
${
  asks
    ? reportPanel(draft, whoOf(cause), right.proof.done, press)
    : `${report ? outcomePanel(report, press) : ""}${saga && !saga.end && !report && !right.place ? "<h3>Your report</h3><p>It names the wrong place, so nobody finds old records there. J. Adler keeps the secret a little longer. The next case is another chance.</p>" : ""}
<h3>What to take home</h3><p>${cause.lesson}</p><p><b>In SAP:</b> ${cause.sap}</p>
<h3>And the odd things?</h3>${cause.clue ? "" : "<p>Nothing on the floor pointed to this one. Only the records and the checks did.</p>"}${side ? `<p>${clues.find(({ clue }) => clue === side.cause.clue).look} That one was a real gap too: ${HOW[side.cause.how].toLowerCase()}, at ${placeName(side.cause.place)}. It was so small that no customer felt it. A difference is not yet the reason.</p>` : ""}${others.map(({ look }) => `<p class="small">${look} It did no harm.</p>`).join("")}
<p class="small">A case is only drawn if customers feel it and if acting still helps. A real plant is not so polite.</p>
${saga && !saga.end && isOver(saga) ? `<div class="place"><p>That was the last posting. The file on J. Adler can be closed.</p>${press("tab:file", "Open the Adler file", "primary")}</div>` : ""}${levels(theCase, "Another case")}`
}
<div class="final">${press("leave", "Back to the plant", "secondary")}</div></div>`;
}

export const tabsOf = (done) =>
  done ? TABS.map(([key, text]) => (key === "accuse" ? [key, "The truth"] : [key, text])) : TABS;

export function panel(theCase, file) {
  const { tab, done } = file;
  return tab === "file"
    ? sagaPanel(file.saga, press)
    : tab === "plan"
      ? planPanel(theCase, file, press)
      : tab === "check"
        ? checkPanel(theCase, file)
        : tab === "records"
          ? recordsPanel(theCase, file)
          : tab === "accuse"
            ? done
              ? truthPanel(theCase, file)
              : accusePanel(theCase, file)
            : casePanel(theCase, file);
}
