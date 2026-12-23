import { ICONS } from "./icons.js";

export const query = (selector) => document.querySelector(selector);

export const byId = (id) => document.getElementById(id);

export const button = (action, content, className = "", title = "") =>
  `<button data-action="${action}" class="${className}" ${className.split(" ").includes("selected") ? 'aria-pressed="true" ' : ""}${title ? 'title="' + title + '" aria-label="' + title + '"' : ""}>${content}</button>`;

export const iconButton = (action, icon, title, className = "") =>
  button(action, ICONS[icon], "icon " + className, title);

export const chip = (text, tone = "") => `<span class="chip ${tone}">${text}</span>`;

export const options = (labels, selected) =>
  labels
    .map(
      (label, value) => `<option value="${value}" ${selected === value ? "selected" : ""}>${label}</option>`,
    )
    .join("");

export const fieldsEl = byId("fields");

export const dialogEl = byId("dialog");

export const reportEl = byId("report");

const FOCUSABLE = "button, input, select, textarea, summary";

/**
 * Redraws a part of the page and puts the keyboard focus back on the same control, or on the one now in its
 * place. After a mouse click there is nothing to keep, so that Space still plays.
 */
export function keepFocus(root, draw) {
  const held = document.activeElement;
  if (!root.contains(held) || !held.matches(":focus-visible")) {
    draw();
    return;
  }
  const { id } = held;
  const { key, action } = held.dataset;
  const place = [...root.querySelectorAll(FOCUSABLE)].indexOf(held);
  draw();
  if (held.isConnected) {
    return;
  }
  const all = [...root.querySelectorAll(FOCUSABLE)];
  const isSame = (element) =>
    element &&
    (id
      ? element.id === id
      : key
        ? element.dataset.key === key
        : !!action && element.dataset.action === action);
  const next = isSame(all[place]) ? all[place] : (all.find(isSame) ?? all[place]);
  next?.focus({ preventScroll: true, focusVisible: true });
}
