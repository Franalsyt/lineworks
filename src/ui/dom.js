import { ICONS } from "./icons.js";

export const query = (selector) => document.querySelector(selector);

export const byId = (id) => document.getElementById(id);

export const button = (action, content, className = "", title = "") =>
  `<button data-action="${action}" class="${className}" ${title ? 'title="' + title + '" aria-label="' + title + '"' : ""}>${content}</button>`;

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
