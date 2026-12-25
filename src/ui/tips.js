// Tooltips as in Crusader Kings: rest on an underlined word and its box locks, then the words in it open
// further boxes. A middle click or the L key locks at once; Escape closes all. A tap opens a locked box.
import { TERMS, findTerms } from "./glossary.js";

const OPEN = 140; // ms of rest before a box opens
const LOCK = 900; // ms until it locks
const PROSE = "p, li, th, h3, h4, .note, .helper, .lead, .pane, .node, .tip, .elements td";
const SKIP =
  "button, a, select, option, input, textarea, summary, label, svg, script, style, .term, [data-action]";

/** Underlines the known words under `root`. */
function mark(root) {
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    const home = node.nodeType === 3 && node.parentElement;
    if (home && home.closest(PROSE) && !home.closest(SKIP)) {
      texts.push(node);
    }
  }
  for (const node of texts) {
    const own = node.parentElement.closest(".tip")?.dataset.term; // a box does not explain itself again
    let rest = node;
    let done = 0;
    for (const { at, length, term } of findTerms(node.data)) {
      if (term === own) {
        continue;
      }
      const word = rest.splitText(at - done);
      rest = word.splitText(length);
      done = at + length;
      const span = document.createElement("span");
      span.className = "term";
      span.tabIndex = 0;
      span.dataset.term = term;
      word.replaceWith(span);
      span.append(word);
    }
  }
}

const boxes = []; // the open boxes, outermost first: { word, box, locked, out, since }
let pending = 0;
let last = null; // the last pointer event
let before = null; // where the pointer was before it

function closeFrom(level) {
  while (boxes.length > level) {
    boxes.pop().box.remove();
  }
}

function lock(entry) {
  entry.locked = true;
  entry.box.classList.add("locked");
}

/** Below the word, or above it where there is no room. */
function place(box, word) {
  const at = word.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = box;
  const x = Math.max(8, Math.min(at.left, innerWidth - width - 8));
  const y = at.bottom + 6 + height > innerHeight - 8 ? Math.max(8, at.top - height - 6) : at.bottom + 6;
  box.style.left = x + "px";
  box.style.top = y + "px";
}

function open(word, level) {
  closeFrom(level);
  const term = TERMS.get(word.dataset.term);
  const box = document.createElement("div");
  box.className = "tip";
  box.popover = "manual"; // above an open dialog, and not cut off by it
  box.dataset.term = word.dataset.term;
  box.setAttribute("role", "tooltip");
  box.innerHTML = `<span class="ring" aria-hidden="true"></span><h4></h4><p></p>`;
  box.querySelector("h4").textContent = term.title;
  box.querySelector("p").textContent = term.text;
  // Inside an open dialog only what belongs to it can be pointed at.
  (word.closest("dialog[open]") ?? document.body).append(box);
  box.showPopover();
  mark(box.querySelector("p"));
  place(box, word);
  const entry = { word, box, locked: false, out: 0, since: performance.now() };
  boxes.push(entry);
  const fill = () => {
    if (boxes.includes(entry) && !entry.locked) {
      const part = Math.min(1, (performance.now() - entry.since) / LOCK);
      box.style.setProperty("--p", part * 100 + "%");
      if (part >= 1) {
        lock(entry);
      } else {
        requestAnimationFrame(fill);
      }
    }
  };
  requestAnimationFrame(fill);
  return entry;
}

const levelOf = (word) => {
  const box = word.closest(".tip");
  return box ? boxes.findIndex((entry) => entry.box === box) + 1 : 0;
};

/** True while the pointer moves toward the box. */
function isComing(box, event) {
  if (!before) {
    return false;
  }
  const at = box.getBoundingClientRect();
  const [dx, dy] = [event.clientX - before[0], event.clientY - before[1]];
  return (
    dx * ((at.left + at.right) / 2 - event.clientX) + dy * ((at.top + at.bottom) / 2 - event.clientY) > 0
  );
}

/** Closes what the pointer has left: a locked box waits a little longer, and so does one it moves to. */
function judge(event) {
  const now = performance.now();
  let keep = -1;
  boxes.forEach((entry, level) => {
    if (entry.box.contains(event.target) || entry.word.contains(event.target)) {
      keep = level;
      entry.out = 0;
      return;
    }
    entry.out ||= now;
    const grace = entry.locked ? 700 : isComing(entry.box, event) ? 800 : 180;
    if (now - entry.out < grace) {
      keep = Math.max(keep, level);
    }
  });
  closeFrom(keep + 1);
}

function onMove(event) {
  if (event.pointerType === "touch") {
    return;
  }
  last = event;
  if (boxes.length) {
    judge(event);
  }
  before = [event.clientX, event.clientY];
  const word = event.target.closest?.(".term");
  clearTimeout(pending);
  if (word && !boxes.some((entry) => entry.word === word)) {
    pending = setTimeout(() => word.isConnected && open(word, levelOf(word)), OPEN);
  }
}

function onKey(event) {
  if (event.key === "Escape" && boxes.length) {
    event.preventDefault(); // not the dialog below
    closeFrom(0);
  } else if ((event.key === "l" || event.key === "L") && boxes.length) {
    lock(boxes.at(-1));
  } else if (event.key === "Enter" && event.target.classList?.contains("term")) {
    lock(open(event.target, levelOf(event.target)));
  }
}

/** Underlines the words on the page, now and whenever the screen is drawn again. */
export function initTips() {
  mark(document.body);
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (target.isConnected && !target.closest?.(".term, .tip")) {
        mark(target);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("pointermove", onMove, { passive: true });
  setInterval(() => last && boxes.length && judge(last), 120);
  document.addEventListener("keydown", onKey);
  document.addEventListener("click", (event) => {
    const word = event.target.closest(".term");
    if (word) {
      lock(open(word, levelOf(word))); // a tap, or a click to keep it
    } else if (!event.target.closest(".tip")) {
      closeFrom(0);
    }
  });
  document.addEventListener("auxclick", (event) => {
    if (event.button === 1 && boxes.length) {
      event.preventDefault();
      lock(boxes.at(-1));
    }
  });
  document.addEventListener("close", () => closeFrom(0), true);
}
