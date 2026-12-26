// Goods issue and confirmation by hand: what waits for the player at the clock, and posting it.
import { MATERIAL_NAMES } from "../engine/catalog.js";
import { postingsAt } from "../engine/postings.js";
import { button } from "./dom.js";
import { quantity } from "./format.js";
import { ICONS } from "./icons.js";
import { note, pane, statRow } from "./parts.js";
import { decide } from "./run.js";
import { manualNow, state } from "./state.js";

const SHOWN = 30;

const now = () => postingsAt(state.run, state.time);
/** Goods issues with something in stock to give. */
const canPost = (issues) => issues.filter(({ items }) => items.some(({ stock }) => stock > 0));

/** " · 650 vials in stock" if there is less than what is wanted, else "". */
const short = ({ m, q, stock }) =>
  stock < q ? ` <b class="bad">· ${stock ? quantity(m, stock) + " in stock" : "none in stock"}</b>` : "";

const wanted = (item) => quantity(item.m, item.q) + " " + MATERIAL_NAMES[item.m] + short(item);

const row = (order, detail, side, post) =>
  '<div class="incident">' +
  button(
    "order:" + order.no,
    `<div>${order.no}<small>${detail}</small></div>${side ? `<div class="right">${side}</div>` : ""}`,
    "listitem",
  ) +
  post +
  "</div>";

const rows = (list, draw) =>
  list.slice(0, SHOWN).map(draw).join("") +
  (list.length > SHOWN ? note(`Showing the first ${SHOWN} of ${list.length}.`) : "");

/** The worklist of the Release tab, "" if nothing is posted by hand. */
export function postingList() {
  const { issue, confirm } = manualNow();
  if (!issue && !confirm) {
    return "";
  }
  const { issues, confirms } = now();
  let html = "";
  if (issue) {
    const ready = canPost(issues);
    html +=
      `<h3>Waiting for goods issue · ${issues.length}</h3>` +
      (ready.length ? button("post:issue:all", "Post all · " + ready.length, "secondary wide") : "") +
      (rows(issues, ({ order, items }) =>
        row(
          order,
          [MATERIAL_NAMES[order.m] + " takes", ...items.map(wanted)].join("<br>"),
          "",
          items.some(({ stock }) => stock > 0)
            ? button("post:issue:" + order.no, ICONS.Check, "icon ok", "Post the goods issue to " + order.no)
            : "",
        ),
      ) || pane("No released order waits for components."));
  }
  if (confirm) {
    html +=
      `<h3>Waiting for confirmation · ${confirms.length}</h3>` +
      (confirms.length
        ? button("post:confirm:all", "Confirm all · " + confirms.length, "secondary wide")
        : "") +
      (rows(confirms, ({ order, q }) =>
        row(
          order,
          MATERIAL_NAMES[order.m] + " made, not booked yet",
          quantity(order.m, q),
          button("post:confirm:" + order.no, ICONS.Check, "icon ok", "Confirm " + order.no),
        ),
      ) || pane("Nothing is made and unconfirmed."));
  }
  return html;
}

/** For the window of one order: what waits for it, with a button for each posting. */
export function postingPane(order) {
  const { issues, confirms } = now();
  const issue = issues.find((one) => one.order.id === order.id);
  const confirm = confirms.find((one) => one.order.id === order.id);
  if (!issue && !confirm) {
    return "";
  }
  const post = (kind, label) => button(`post:${kind}:${order.no}`, label, "secondary wide");
  return (
    (issue
      ? pane(
          "<h3>Waiting for goods issue</h3>" +
            issue.items
              .map((item) => statRow(MATERIAL_NAMES[item.m], quantity(item.m, item.q) + short(item)))
              .join(""),
        ) + (issue.items.some(({ stock }) => stock > 0) ? post("issue", "Post goods issue") : "")
      : "") +
    (confirm
      ? pane(
          "<h3>Waiting for confirmation</h3>" + statRow("Made, not booked yet", quantity(order.m, confirm.q)),
        ) + post("confirm", "Confirm")
      : "")
  );
}

/** Posts the goods issue or the confirmation of one order, or of all that can be posted. */
export function postingAction(kind, no) {
  const { issues, confirms } = now();
  const list = kind === "issue" ? canPost(issues) : confirms;
  const orders = no === "all" ? list.map(({ order }) => order.no) : [no];
  if (!orders.length) {
    return;
  }
  const what = orders.length === 1 ? orders[0] : orders.length + " orders";
  decide({ type: kind, orders }, kind === "issue" ? "Goods issue posted to " + what : what + " confirmed");
}
