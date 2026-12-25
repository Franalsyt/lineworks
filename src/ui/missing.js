// What the availability check of components says on the screens: the missing parts list, and one line per order.
import { MATERIAL_NAMES } from "../engine/catalog.js";
import { partsCheck, shortOf } from "../engine/partscheck.js";
import { dayCode } from "../engine/util.js";
import { button } from "./dom.js";
import { quantity } from "./format.js";
import { sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";

const amount = (m, q) => quantity(m, Math.round(q * 10) / 10);
const until = ({ day }) => (day == null ? ", not on order yet" : " until " + dayCode(day));

/** "69 L Antibiotic broth until D05", for each component that an order lacks; "" if nothing is missing. */
const missingText = (items) =>
  items
    .filter(shortOf)
    .map((item) => `${amount(item.m, shortOf(item))} ${MATERIAL_NAMES[item.m]}${until(item)}`)
    .join(" · ");

/** What each of these proposals would miss if it were released at the clock: order id → text. */
export function missingIfReleased(orders) {
  const made = orders.filter(({ ops, invalid }) => ops && !invalid);
  const checks = made.length ? partsCheck(state.run, state.time, made) : new Map();
  return new Map(made.map(({ id }) => [id, missingText(checks.get(id))]));
}

/** What a released order misses at the clock, null if it is finished or not released. */
export function missingNow(order) {
  const items = partsCheck(state.run, state.time).get(order.id);
  return items ? missingText(items) : null;
}

/** Every component that a released order lacks at the clock, as in transaction CO24. */
export function missingSheet() {
  const { run, time } = state;
  const rows = [...partsCheck(run, time)].flatMap(([id, items]) => {
    const { no, m, q, release } = run.orders[id - 1];
    return items
      .filter(shortOf)
      .map((item) =>
        tableRow(
          [
            button("order:" + no, no, "link"),
            amount(item.m, shortOf(item)) + " " + MATERIAL_NAMES[item.m],
            item.day == null ? "Not on order" : dayCode(item.day),
            dayCode(release),
            amount(item.m, item.q),
            quantity(m, q) + " " + MATERIAL_NAMES[m],
          ],
          "order:" + no,
        ),
      );
  });
  return sheet(
    "Missing parts",
    table(
      ["Order", "Missing", "All there", "Start", "Needs in all", "Makes"],
      rows,
      "Every released order has its components, in stock or on order for its start day.",
    ) +
      '<div class="helper">The availability check at the clock: stock and open orders, less what orders released before were promised.</div>',
  );
}
