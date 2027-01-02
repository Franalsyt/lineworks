// What the system wanted on the first morning, for a player who has to know what normal looks like before looking
// for what is not. All of it is read from the month in which nothing is hidden. The opening plan is made before
// anything can happen, so it depends on the month alone and cannot point at a cause.
import { MATERIALS, WEEKDAYS } from "../engine/catalog.js";
import { dayCode, formatNumber, sum } from "../engine/util.js";
import { amount, storeName } from "./checks.js";
import { MONTHS } from "./months.js";

const EXAMPLE = "SO-5"; // in every month an order whose steps each have an order of their own in the plan
const name = (m) => MATERIALS[m].name.toLowerCase();
const dayName = (d) => `${WEEKDAYS[d % 7]}\u00a0${dayCode(d)}`;
const linesOf = (honest) => honest.versions[0].lines;
const isMade = ({ m }) => MATERIALS[m].level < 3;

/** The example in the plant, from the broth to the customer: [{ place, text, tone }]. */
export function planPins(honest) {
  const { sale, steps } = backwards(honest);
  const [packs, vials, bulk] = steps;
  const [broth] = honest.config.mats[bulk.m].versions[0].bom;
  const text = (verb, { m, q, d }) => `${verb} ${amount(m, q)} by ${dayCode(d)}`;
  return [
    { place: { store: broth.m }, text: `1 · ${amount(broth.m, Math.round(broth.q * bulk.q))} of broth` },
    { place: { line: 0 }, text: "2 · " + text("Purify", bulk) },
    { place: { line: 1 }, text: "3 · " + text("Fill", vials) },
    { place: { line: 2 }, text: "4 · " + text("Pack", packs) },
    { place: { customer: true }, text: `5 · ${sale.id} leaves on ${dayCode(sale.d)}` },
  ].map((one) => ({ ...one, tone: "" }));
}

/** What the plan wants of a material on a day. */
export const wanted = (honest, m, d) =>
  sum(
    linesOf(honest).filter((line) => line.m === m && line.d === d),
    ({ q }) => q,
  );

/** One customer order, worked backwards as MRP does it: [{ d, m, q }] for the packs, the vials and the bulk. */
export function backwards(honest, id = EXAMPLE) {
  const sale = honest.sales.find((one) => one.id === id);
  const steps = [{ d: sale.d, m: sale.m, q: wanted(honest, sale.m, sale.d) }];
  for (const level of [1, 2]) {
    const { d: before } = steps.at(-1);
    const m = MATERIALS.findIndex(
      (one) => one.level === level && one.medicine === MATERIALS[sale.m].medicine,
    );
    const d = Math.max(
      ...linesOf(honest).flatMap((line) => (line.m === m && line.d < before ? [line.d] : [])),
    );
    steps.push({ d, m, q: wanted(honest, m, d) });
  }
  return { sale, steps };
}

function example(honest) {
  const { sale, steps } = backwards(honest);
  const [packs, vials, bulk] = steps;
  const bomOf = ({ m, q }) =>
    honest.config.mats[m].versions[0].bom.map((one) => ({ m: one.m, q: Math.round(one.q * q) }));
  const from = (step) =>
    bomOf(step)
      .map(
        ({ m, q }) =>
          `${formatNumber(q)}${MATERIALS[m].unit === "vials" || MATERIALS[m].unit === "pcs" ? "" : "\u00a0" + MATERIALS[m].unit} ${name(m)}${MATERIALS[m].whole ? "s" : ""}`,
      )
      .join(" and ");
  const [broth] = bomOf(bulk);
  const lot = honest.config.mats[broth.m];
  const rows = [
    [dayCode(sale.d), "The customer", `${sale.id} asks for ${amount(sale.m, sale.q)}.`],
    [dayCode(packs.d), "Packing", `${amount(packs.m, packs.q)}. That takes ${from(packs)}.`],
    [dayCode(vials.d), "Filling", `${amount(vials.m, vials.q)}. That takes ${from(vials)}.`],
    [
      dayCode(bulk.d),
      "Purification",
      `${amount(bulk.m, bulk.q)}, a little more, because some vials always fail the test. That takes ${from(bulk)}.`,
    ],
    [
      "",
      "The supplier",
      `Broth comes in lots of ${amount(broth.m, lot.size)}, ordered ${lot.vendors[0].lead} days ahead.`,
    ],
  ];
  return `<ol class="trail">${rows.map(([when, title, text]) => `<li><small>${when}</small><b>${title}</b><span>${text}</span></li>`).join("")}</ol>`;
}

function weekTable(honest, week) {
  const cell = (values) => {
    const [antibiotic, vitamin] = values.map(Math.round);
    return `<td>${antibiotic ? formatNumber(antibiotic) : vitamin ? "" : "–"}${vitamin ? `<small>vitamin ${formatNumber(vitamin)}</small>` : ""}</td>`;
  };
  const due = (m, d) =>
    sum(
      honest.sales.filter((sale) => sale.m === m && sale.d === d),
      ({ q }) => q,
    );
  const days = Array.from({ length: 7 }, (_, k) => week * 7 + k).filter(
    (d) => d % 7 < 5 || honest.sales.some((sale) => sale.d === d),
  );
  const rows = days.map(
    (d) =>
      `<tr><td>${dayName(d)}</td>${[
        [2, 8],
        [1, 7],
        [0, 6],
      ]
        .map((pair) => cell(pair.map((m) => wanted(honest, m, d))))
        .join("")}${cell([0, 6].map((m) => due(m, d)))}</tr>`,
  );
  return `<table class="week"><thead><tr><th>Ready by</th><th>Purify, g</th><th>Fill, vials</th><th>Pack, packs</th><th>Promised</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function arrivals(honest, week) {
  const days = Map.groupBy(
    linesOf(honest).filter((line) => !isMade(line) && Math.floor(line.d / 7) === week),
    ({ d }) => d,
  );
  const rows = [...days]
    .sort(([a], [b]) => a - b)
    .map(([d, lines]) => {
      const each = Map.groupBy(lines, ({ m }) => m);
      const text = [...each].map(
        ([m, all]) =>
          `${amount(
            m,
            sum(all, ({ q }) => q),
          )}<small>${MATERIALS[m].name}${all.some(({ kind }) => kind === "Quality release") ? ", from the laboratory" : ""}</small>`,
      );
      return `<tr><td>${dayName(d)}</td><td>${text.join("")}</td></tr>`;
    });
  return `<table><thead><tr><th>Day</th><th>Comes in</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** `press` makes a button, see panels.js. */
export function planPanel({ honest, month }, { week, done }, press) {
  const { kpi, config, sales } = honest;
  const late = sales.filter((sale) => sale.late > 0);
  const weeks = [0, 1, 2, 3].map((k) =>
    press("week:" + k, "Week " + (k + 1), k === week ? "selected" : "", `aria-pressed="${k === week}"`),
  );
  return `<h3>What the system wanted</h3><p>This is the plan of the first morning, ${dayName(0)}. It was made from the records, the recipes and the customer orders, before anything could go wrong. There is no clue in it. It tells you what normal should look like this time.</p>
<div class="place"><b>${MONTHS[month].name}</b><p>${MONTHS[month].text}</p></div>
<h3>The promise</h3><p>${sales.length} customer orders, ${formatNumber(kpi.total)} packs in 28 days. If the floor does what the records say, ${formatNumber(kpi.ontime)} of them are on time.${late.length ? ` Only ${late.map((sale) => `${sale.id} on ${dayCode(sale.d)} is ${amount(sale.m, Math.round(sale.late))} short`).join(" and ")}.` : ""}</p>
<h3>How the system thinks</h3><p>It starts at the customer and goes back, step by step. This is MRP. One order as an example, and the same order in the plant:</p>${example(honest)}
<p class="small">Hand packing helps out when Packing has too much to do.</p>
${done ? "" : `<div class="final">${press("tab:case", "Now read the letter", "primary")}</div>`}
<h3>Day by day</h3><div class="segments">${weeks.join("")}</div>${weekTable(honest, week)}
<p class="small">The large number is the antibiotic. The system writes down when something is needed. It does not ask if the line has the time. So the lines run behind this list even in a good month, and the stock makes up for it.</p>
${arrivals(honest, week)}
<h3>What it began with</h3><p class="small">The safety stock is what the plan tries never to touch.</p><table><thead><tr><th>Store</th><th>On ${dayCode(0)}</th><th>Safety stock</th></tr></thead><tbody>${config.mats.map(({ stock, ss }, m) => `<tr><td>${storeName(m)}</td><td>${amount(m, stock)}</td><td>${amount(m, ss)}</td></tr>`).join("")}</tbody></table>`;
}
