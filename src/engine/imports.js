import { ELEMENT_NAMES, LINE_NAMES, MATERIALS } from "./catalog.js";
import { dayCode, formatNumber, round6 } from "./util.js";

/**
 * Reads pasted tables and CSV files. Nothing is changed silently: every row is accepted,
 * skipped or rejected with the rule that decided, and every corrected value is listed.
 */
export const IMPORT_KINDS = {
  demand: {
    name: "Demand",
    fields: ["document", "type", "material", "date", "quantity", "unit"],
    needs: ["material", "date", "quantity"],
    example:
      "Document;Type;Material;Date;Quantity;Unit\nS-1001;Sales order;FG-100;D03;120;packs\nS-1002;Sales order;FG-100;D05;1.200;packs\nF-1;Forecast;Antibiotic pack;12;80;packs",
  },
  receipts: {
    name: "Open orders",
    fields: ["document", "type", "material", "date", "quantity", "unit", "received", "reference"],
    needs: ["material", "date", "quantity"],
    example:
      "Document,Type,Material,Date,Quantity,Unit,Received,Reference\n4500017,Purchase order,PK-410,D04,1200,vials,200,\n1800044,Shipping notice,PK-410,D04,600,vials,,4500017\n4500018,Purchase order,RM-310,D06,2,hl,,",
  },
  stock: {
    name: "Opening stock",
    fields: ["material", "quantity", "quality", "unit"],
    needs: ["material", "quantity"],
    example: "Material,Free stock,In quality,Unit\nPK-410,2500,300,vials\nRM-310,2.4,,hl",
  },
  calendar: {
    name: "Line calendar",
    fields: ["line", "hours", "weekend", "shutdown", "days"],
    needs: ["line", "hours"],
    example: "Line,Hours per day,Weekend,Shutdown from,Days\nPacking,10,no,,\nFilling,8,no,D09,2",
  },
  materials: {
    name: "Planning data",
    fields: ["material", "safety", "lot", "size", "lead", "price"],
    needs: ["material"],
    example:
      "Material,Safety stock,Lot size,Fixed lot,Lead time,Price\nPK-420,60,FX,300,2,0.30\nFG-100,40,EX,,,",
  },
};

export const FIELD_NAMES = {
  document: "Document number",
  type: "Type",
  material: "Material",
  date: "Due date",
  quantity: "Quantity",
  unit: "Unit",
  received: "Already received",
  reference: "Refers to document",
  quality: "In quality",
  line: "Line",
  hours: "Hours per day",
  weekend: "Weekend work",
  shutdown: "Shutdown from",
  days: "Shutdown days",
  safety: "Safety stock",
  lot: "Lot sizing (EX/FX)",
  size: "Fixed lot size",
  lead: "Lead time (days)",
  price: "Price per unit",
};

const HEADINGS = {
  document: ["document", "doc", "order", "ordernumber", "orderno", "number", "po", "so", "id"],
  type: ["type", "element", "ordertype", "documenttype"],
  // The most specific name comes first: a table can hold an order date and a due date.
  material: ["material", "materialcode", "product", "sku", "item", "article", "code"],
  date: ["duedate", "due", "deliverydate", "requireddate", "date", "day"],
  quantity: ["freestock", "unrestricted", "quantity", "qty", "amount", "ordered", "stock"],
  unit: ["unit", "uom", "unitofmeasure"],
  received: ["received", "alreadyreceived", "goodsreceipt", "delivered"],
  reference: ["reference", "ref", "refersto", "purchaseorder"],
  quality: ["quality", "inquality", "inspection", "qualitystock"],
  line: ["line", "workcenter", "machine", "resource"],
  hours: ["hours", "hoursperday", "capacity", "shifthours"],
  weekend: ["weekend", "weekends", "weekendwork"],
  shutdown: ["shutdown", "shutdownfrom", "maintenance", "closedfrom"],
  days: ["days", "shutdowndays", "duration"],
  safety: ["safety", "safetystock"],
  lot: ["lot", "lotsize", "lotsizing"],
  size: ["size", "fixedlot", "fixedlotsize"],
  lead: ["lead", "leadtime", "deliverytime"],
  price: ["price", "unitprice"],
};
const plain = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Splits a table into cells. The separator is the one the first line uses most. */
export function readTable(text) {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = clean.split("\n").find((line) => line.trim()) ?? "";
  const separator = ["\t", ";", ","].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let began = 1;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) {
      rows.push({ row: began, cells: row });
    }
    row = [];
    cell = "";
  };
  for (let k = 0; k < clean.length; k++) {
    const char = clean[k];
    if (quoted) {
      if (char === '"' && clean[k + 1] === '"') {
        cell += '"';
        k++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      line += char === "\n";
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (char === separator) {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      endRow();
      line++;
      began = line;
    } else {
      cell += char;
    }
  }
  if (quoted) {
    throw Error("A quoted text that starts in row " + began + " never ends.");
  }
  endRow();
  if (rows.length < 2) {
    throw Error("The table needs a heading row and at least one row below it.");
  }
  const [{ cells: headings }, ...body] = rows;
  return { separator, headings, rows: body };
}

/** The likely column of each field, or -1. */
export function guessMapping(kind, headings) {
  const names = headings.map(plain);
  const used = new Set();
  return Object.fromEntries(
    IMPORT_KINDS[kind].fields.map((field) => {
      const column =
        HEADINGS[field]
          .map((heading) => names.findIndex((name, k) => !used.has(k) && name === heading))
          .find((k) => k >= 0) ?? -1;
      used.add(column);
      return [field, column];
    }),
  );
}

const reject = (message) => {
  throw Error(message);
};

/** Semicolon files come from spreadsheets that write 1.200,5; others write 1,200.5. */
export function readNumber(text, european = false) {
  const value = text.replace(/[\s\u00a0'’]/g, "");
  let normal;
  if (/^[+-]?\d+$/.test(value)) {
    normal = value;
  } else if (
    /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(value) &&
    !(european && value.split(",").length === 2)
  ) {
    normal = value.replaceAll(",", "");
  } else if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(value) && (european || /,|\..*\./.test(value))) {
    normal = value.replaceAll(".", "").replace(",", ".");
  } else if (/^[+-]?\d*[.,]\d+$/.test(value)) {
    normal = value.replace(",", ".");
  }
  return normal === undefined ? NaN : Number(normal);
}

const DAY_MS = 86400000;
/** The entry of a table, never something every object has, such as "constructor". */
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

/** Day of the plan, 0 to 27. Accepts D05, 5, 2026-03-02 and day-first 02.03.2026 or 2/3/2026. */
export function readDay(text, start) {
  const short = text.match(/^(?:d|day)?\s*(\d{1,2})$/i);
  let day;
  if (short) {
    day = Number(short[1]) - 1;
  } else {
    const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
    const local = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    const [year, month, date] = (
      iso ? iso.slice(1) : local ? local.slice(1).reverse() : reject("Date not understood: " + text)
    ).map(Number);
    const time = Date.UTC(year, month - 1, date);
    if (new Date(time).getUTCMonth() !== month - 1) {
      reject("This date does not exist: " + text);
    }
    day = Math.round((time - Date.parse(start + "T00:00:00Z")) / DAY_MS);
  }
  if (!(day >= 0 && day < 28)) {
    reject("Outside the 28 days of the plan: " + text);
  }
  return day;
}

const VOLUMES = { l: 1, liter: 1, liters: 1, litre: 1, litres: 1, ml: 0.001, cl: 0.01, hl: 100, m3: 1000 };
const WEIGHTS = { g: 1, gram: 1, grams: 1, mg: 0.001, kg: 1000 };
const PIECES = {
  pcs: 1,
  pc: 1,
  piece: 1,
  pieces: 1,
  ea: 1,
  vial: 1,
  vials: 1,
  pack: 1,
  packs: 1,
  dozen: 12,
  dz: 12,
};
const TYPES = {
  demand: { so: 0, sales: 0, sale: 0, fc: 1, rs: 2 },
  receipts: {
    po: 3,
    pr: 4,
    purchaserequisition: 4,
    st: 5,
    transfer: 5,
    sn: 6,
    notice: 6,
    pl: 7,
    mo: 8,
    pc: 9,
  },
};
ELEMENT_NAMES.forEach((name, type) => (TYPES[type < 3 ? "demand" : "receipts"][plain(name)] = type));

/**
 * Checks every row. `start` is the date of day 1; `count` the number of materials in the scenario;
 * `lines` the number of lines. fixedSales: the scenario keeps its own sales orders.
 * Returns { rows: [{ row, cells, value | error | skipped, changes }], steps: [[rule, count]] }.
 */
export function checkRows(kind, table, mapping, { start, count, lines, fixedSales = false }) {
  const { fields, needs } = IMPORT_KINDS[kind];
  const missing = needs.filter((field) => !(mapping[field] >= 0));
  if (missing.length) {
    throw Error("Choose a column for: " + missing.map((field) => FIELD_NAMES[field]).join(", ") + ".");
  }
  const european = table.separator === ";";
  const steps = new Map();
  const seen = new Map();
  const readRow = ({ row, cells }) => {
    const changes = [];
    const text = Object.fromEntries(fields.map((field) => [field, cells[mapping[field]] ?? ""]));
    const change = (field, to, rule) => {
      if (String(to) !== text[field]) {
        changes.push({ field, from: text[field], to: String(to), rule });
      }
    };
    const number = (field, { min = 0, max = 999999, whole = false } = {}) => {
      const value = readNumber(text[field], european);
      const name = FIELD_NAMES[field];
      if (!Number.isFinite(value)) {
        reject(name + " is not a number: " + (text[field] || "empty"));
      }
      if (value < min || value > max) {
        reject(`${name} must be from ${formatNumber(min)} to ${formatNumber(max)}: ${text[field]}`);
      }
      if (whole && !Number.isInteger(value)) {
        reject(name + " must be a whole number: " + text[field]);
      }
      change(field, value, "Number format");
      return value;
    };
    const value = {};
    try {
      for (const field of needs) {
        if (!text[field]) {
          reject(FIELD_NAMES[field] + " is empty");
        }
      }
      if (fields.includes("material")) {
        const key = plain(text.material);
        value.m = MATERIALS.findIndex(
          ({ code, name }, m) => m < count && (plain(code) === key || plain(name) === key),
        );
        if (value.m < 0) {
          reject("Unknown material in this scenario: " + text.material);
        }
        change("material", MATERIALS[value.m].code, "Material code");
      }
      const measured = (field, { min = 0 } = {}) => {
        const { whole, name, unit: base } = MATERIALS[value.m];
        const read = number(field, { min });
        const unit = plain(text.unit ?? "");
        const factor = unit ? own(whole ? PIECES : base === "g" ? WEIGHTS : VOLUMES, unit) : 1;
        if (!factor) {
          reject(`Unit ${text.unit} does not fit ${name}`);
        }
        const qty = round6(read * factor);
        if (whole && !Number.isInteger(qty)) {
          reject(name + " is counted in whole pieces: " + text[field]);
        }
        if (qty > 999999) {
          reject(formatNumber(qty) + " is too much. The limit is 999,999");
        }
        if (factor !== 1) {
          changes.push({ field, from: text[field] + " " + text.unit, to: String(qty), rule: "Unit" });
        }
        return qty;
      };
      if (kind === "demand" || kind === "receipts") {
        const known = own(TYPES[kind], plain(text.type));
        if (text.type && known === undefined) {
          reject("Unknown type: " + text.type);
        }
        value.type = known ?? (kind === "demand" ? 0 : 3);
        change("type", ELEMENT_NAMES[value.type], text.type ? "Type name" : "Type left empty");
        if (value.type < 2 && !MATERIALS[value.m].finished) {
          reject(ELEMENT_NAMES[value.type] + " needs a finished product");
        }
        if (value.type === 0 && fixedSales) {
          reject("This scenario keeps its own sales orders. Use Sandbox to load sales");
        }
        if (value.type >= 7 && MATERIALS[value.m].level === 3) {
          reject(MATERIALS[value.m].name + " is bought, not made");
        }
        value.d = readDay(text.date, start);
        change("date", dayCode(value.d), "Date");
        value.q = measured("quantity", { min: 0.000001 });
        if (text.received) {
          const received = measured("received");
          if (received > value.q) {
            reject("More received than ordered");
          }
          value.q = round6(value.q - received);
          if (received) {
            changes.push({
              field: "quantity",
              from: String(round6(value.q + received)),
              to: String(value.q),
              rule: "Already received",
            });
          }
        }
      }
      if (kind === "stock") {
        value.stock = measured("quantity");
        if (mapping.quality >= 0) {
          value.quality = text.quality ? measured("quality") : 0;
        }
      }
      if (kind === "calendar") {
        value.line = LINE_NAMES.findIndex((name, k) => k < lines && plain(name) === plain(text.line));
        if (value.line < 0) {
          reject("Unknown line: " + text.line);
        }
        change("line", LINE_NAMES[value.line], "Line name");
        value.hours = number("hours", { min: 1, max: 24 });
        if (text.weekend) {
          const answer = plain(text.weekend);
          value.weekend = ["yes", "y", "true", "1", "x"].includes(answer);
          if (!value.weekend && !["no", "n", "false", "0"].includes(answer)) {
            reject("Weekend work must be yes or no: " + text.weekend);
          }
        }
        if (text.shutdown) {
          value.out = readDay(text.shutdown, start);
          value.span = text.days ? number("days", { min: 1, max: 28, whole: true }) : 1;
        }
      }
      if (kind === "materials") {
        const bought = MATERIALS[value.m].level === 3;
        if (text.safety) {
          value.ss = number("safety", { max: 99999, whole: MATERIALS[value.m].whole });
        }
        if (text.lot) {
          value.lot = text.lot.toUpperCase();
          if (!["EX", "FX", "WB", "MB"].includes(value.lot)) {
            reject("Lot sizing must be EX, FX, WB or MB: " + text.lot);
          }
        }
        if (text.size) {
          value.size = number("size", { min: 1, max: 99999, whole: true });
        }
        if (text.lead) {
          value.lead = number("lead", { max: 60, whole: true });
        }
        if (text.price) {
          if (!bought) {
            reject("Only bought materials have a price");
          }
          value.price = number("price", { max: 9999 });
        }
      }
      // The same thing twice counts once; two different versions of it are an error.
      const key =
        kind === "stock" || kind === "materials"
          ? "m" + value.m
          : kind === "calendar"
            ? "l" + value.line
            : text.document && value.type + "|" + text.document + "|" + value.m;
      const content = JSON.stringify(value);
      if (key) {
        const before = seen.get(key);
        if (before) {
          if (before.content !== content) {
            reject("Differs from row " + before.row + ", which has the same key");
          }
          return { row, cells, changes: [], skipped: "Same as row " + before.row };
        }
        seen.set(key, { row, content });
      }
      if (value.q === 0) {
        return { row, cells, changes, skipped: "Nothing left to receive" };
      }
      return { row, cells, changes, value, document: text.document, reference: text.reference };
    } catch (error) {
      return { row, cells, changes: [], error: error.message };
    }
  };
  const rows = table.rows.map(readRow);
  // A shipping notice announces part of its purchase order. It is not a second receipt.
  for (const notice of rows.filter((entry) => entry.value?.type === 6 && entry.reference)) {
    const order = rows.find(
      (entry) =>
        entry.document === notice.reference && entry.value?.type === 3 && entry.value.m === notice.value.m,
    );
    if (!order) {
      const error = "Refers to a purchase order that is not in this table: " + notice.reference;
      Object.assign(notice, { value: undefined, changes: [], error });
      continue;
    }
    if (notice.value.q > order.value.q + 1e-6) {
      Object.assign(notice, { value: undefined, changes: [], error: "Announces more than is still open" });
      continue;
    }
    const left = round6(order.value.q - notice.value.q);
    order.changes.push({
      field: "quantity",
      from: String(order.value.q),
      to: String(left),
      rule: "Announced in " + notice.document,
    });
    order.value.q = left;
    if (!left) {
      Object.assign(order, { value: undefined, skipped: "Fully announced by shipping notices" });
    }
  }
  for (const notice of rows.filter((entry) => entry.value?.type === 6 && !entry.reference)) {
    if (rows.some(({ value }) => value?.type === 3 && value.m === notice.value.m)) {
      const error = "Say in Reference which purchase order this notice belongs to";
      Object.assign(notice, { value: undefined, changes: [], error });
    }
  }
  const step = (rule) => steps.set(rule, (steps.get(rule) ?? 0) + 1);
  for (const entry of rows) {
    entry.changes.forEach(({ rule }) =>
      step(rule.startsWith("Announced") ? "Notice matched to order" : rule),
    );
    if (entry.skipped) {
      step("Row counted once or closed");
    }
    if (entry.error) {
      step("Row rejected");
    }
  }
  return { rows, steps: [...steps] };
}

/**
 * Puts the accepted rows into planning data. replace: the new lines take the place of the old
 * ones of the same types. Returns [row, line id] for every order line, so each can be traced.
 */
export function applyRows(kind, config, rows, { replace = false, keepSales = false } = {}) {
  const accepted = rows.filter((entry) => entry.value);
  const isOrdered = ({ m }) => config.orders.some((line) => line.type === 3 && line.m === m);
  const loose = accepted.find(({ value, reference }) => value.type === 6 && !reference && isOrdered(value));
  if (loose && !replace) {
    const order = `The shipping notice in row ${loose.row} names no purchase order`;
    throw Error(order + ", and one for this material is open already. Replace the old lines instead.");
  }
  const origin = [];
  if (kind === "demand" || kind === "receipts") {
    const demand = kind === "demand";
    if (replace) {
      config.orders = config.orders.filter(({ type }) => type < 3 !== demand || (type === 0 && keepSales));
    }
    if (config.orders.length + accepted.length > 300) {
      throw Error("A scenario holds 300 demand lines and receipts at most.");
    }
    const PREFIXES = ["SO", "FC", "RS", "PO", "PR", "ST", "SN", "PL", "MO", "PC"];
    for (const { row, value } of accepted) {
      config.lastLine = (config.lastLine ?? 0) + 1;
      const id = PREFIXES[value.type] + "-" + config.lastLine;
      config.orders.push({ type: value.type, m: value.m, d: value.d, q: value.q, locked: true, id });
      origin.push([row, id]);
    }
  }
  for (const { value } of accepted) {
    const mat = config.mats[value.m];
    if (kind === "stock") {
      const { m, ...stock } = value;
      Object.assign(mat, stock); // without a column for it, stock in quality stays
    }
    if (kind === "calendar") {
      const { line, ...shift } = value;
      Object.assign(config.shifts[line], shift);
    }
    if (kind === "materials") {
      const { m, price, ...rest } = value;
      Object.assign(mat, rest);
      if (price !== undefined) {
        const ratio = mat.vendors[0].price ? mat.vendors[1].price / mat.vendors[0].price : 1;
        mat.vendors[0].price = price;
        mat.vendors[1].price = round6(price * ratio);
      }
    }
  }
  return origin;
}
