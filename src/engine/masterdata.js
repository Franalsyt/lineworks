// The planning data filed as SAP files it: records with their views and fields. Read-only. `at` is the setting
// of the game that a value comes from, `field` the table and field of SAP (own knowledge, not from a book).
import { costComponents, costEstimate, priceControl, valuationClass } from "./accounting.js";
import {
  CUSTOMER_NAMES,
  LINE_NAMES,
  MATERIALS,
  ONE,
  VERSION_NAMES,
  materialType,
  versionCode,
} from "./catalog.js";
import { activityPrices } from "./costs.js";
import {
  BUYER,
  COMPANY,
  COST_CENTERS,
  PLANT,
  PURCHASING,
  SALES,
  SALES_AREA,
  centerText,
  lineCenter,
  locationOf,
  locationText,
  unitText,
} from "./organisation.js";
import {
  byLevel,
  dayCode,
  euros,
  formatNumber,
  isBought,
  isPlannedAhead,
  isToOrder,
  sum,
  unitPrice,
} from "./util.js";

/**
 * The kinds of record: name, the tables that hold it, and the transactions that show it. A plant that makes
 * medicine has master recipes and resources, in the tables where other plants have routings and work centers.
 */
export const RECORDS = {
  material: { name: "Material master", table: "MARA, MARC, MARD", code: "MM03" },
  bom: { name: "Bill of material", table: "MAST, STKO, STPO", code: "CS03" },
  recipe: { name: "Master recipe", table: "PLKO, PLPO", code: "C203" },
  version: { name: "Production version", table: "MKAL", code: "C223" },
  resource: { name: "Resource", table: "CRHD, KAKO", code: "CRC3" },
  center: { name: "Cost center", table: "CSKS, CSLA", code: "KS03" },
  info: { name: "Purchasing info record", table: "EINA, EINE", code: "ME13" },
  source: { name: "Source list and quota", table: "EORD, EQUP", code: "ME03" },
  estimate: { name: "Cost estimate", table: "KEKO, CKIS, KEPH", code: "CK13N" },
  partner: { name: "Business partner", table: "BUT000", code: "BP" },
};

export const RESOURCES = ["PURIF01", "FILL01", "PACK01", "HAND01"];
const TYPES = {
  FERT: "Finished product",
  HALB: "Semifinished product",
  ROH: "Raw material",
  VERP: "Packaging",
};
const MRP_TYPES = {
  PD: "PD · By demand",
  P1: "P1 · By demand, with a time fence",
  VB: "VB · By reorder point",
  M0: "M0 · Master production scheduling",
  DD: "DD · Buffer, a code of the game",
};
const LOTS = { EX: "Lot-for-lot", FX: "Fixed", WB: "Weekly", MB: "Monthly" };
const VALUATION = {
  3000: "Raw materials",
  3050: "Packaging",
  7900: "Semifinished products",
  7920: "Finished products",
};
const SOURCES = { E: "In-house production", F: "External procurement", X: "Both" };

/** The only procurement type SAP allows for the type of a material: packs are made, raw materials bought. */
export const onlySource = (m) => ({ FERT: "E", ROH: "F" })[materialType(m)];

/** One line of a view. Views leave out what the settings do not use. */
const line = (label, value, field = "", at = "") => ({ label, value: String(value), field, at });
const some = (qty, text, none) => (qty ? text : none);
const cell = (value, at = "") => ({ value: String(value), at });
const fourDigits = (index) => String(10 * (index + 1)).padStart(4, "0"); // 0010, 0020
/** An operation and its phase: 0010 / 0011. The phase carries the times, so it is what gets confirmed. */
export const operation = (index) => fourDigits(index) + " / " + fourDigits(index).slice(0, 3) + "1";
const alternative = (v) => "0" + (v + 1);
/** The group a recipe is filed under: one per material, one recipe per version. */
export const recipeGroup = (m) => String(50000001 + m);
const supplier = (v) => (v ? "2000002 · Supplier B" : "2000001 · Supplier A");

function materialViews(config, m, inForce) {
  const mat = config.mats[m];
  const { code, name, unit, level, finished } = MATERIALS[m];
  const at = (key) => `mats.${m}.${key}`;
  const qty = (value) => formatNumber(value) + " " + unit;
  const days = (value) => formatNumber(value) + (value === 1 ? " workday" : " workdays");
  const bought = isBought(mat);
  const byBatch = !!config.quality && level === 2 && !bought; // its tank and its batches set the lot
  const isDemand = mat.mrp === "PD";
  const limited = mat.lot !== "FX" && mat.mrp !== "M0";
  const mrp = isDemand && mat.fence ? "P1" : mat.mrp;
  // A forecast to use up: not for make-to-order, which has none.
  const consumed = finished && !byLevel(mat) && (!isToOrder(mat) || isPlannedAhead(mat));
  const isStandard = priceControl(m) === "S";
  const price = unitPrice(costEstimate(inForce, m).price) + " / " + ONE[unit];
  const views = [
    [
      "Basic data",
      line("Material", code, "MARA-MATNR"),
      line("Description", name, "MAKT-MAKTX"),
      line("Material type", materialType(m) + " · " + TYPES[materialType(m)], "MARA-MTART"),
      line("Base unit", unit, "MARA-MEINS"),
      line("Division", SALES.division, "MARA-SPART"),
    ],
    [
      "Sales",
      finished && line("Sales organisation", SALES.organisation, "MVKE-VKORG"),
      finished && line("Distribution channel", SALES.channel, "MVKE-VTWEG"),
      finished && line("Delivering plant", PLANT.code, "MVKE-DWERK"),
    ],
    [
      "MRP 1",
      line("MRP type", MRP_TYPES[mrp], "MARC-DISMM", at("mrp")),
      mat.mrp === "VB" && line("Reorder point", qty(mat.rop), "MARC-MINBE", at("rop")),
      isDemand && line("Planning time fence", days(mat.fence ?? 0), "MARC-FXHOR", at("fence")),
      line("Lot size", mat.lot + " · " + LOTS[mat.lot], "MARC-DISLS", at("lot")),
      mat.lot === "FX" && line("Fixed lot size", qty(mat.size), "MARC-BSTFE", at("size")),
      limited &&
        !byBatch &&
        line("Minimum lot size", some(mat.least, qty(mat.least), "None"), "MARC-BSTMI", at("least")),
      limited &&
        !byBatch &&
        line("Maximum lot size", some(mat.most, qty(mat.most), "None"), "MARC-BSTMA", at("most")),
      limited &&
        !byBatch &&
        line("Rounding value", some(mat.round, qty(mat.round), "None"), "MARC-BSTRF", at("round")),
      limited &&
        byBatch &&
        line("Minimum lot size", qty(config.quality.least), "MARC-BSTMI", "quality.least"),
      limited && byBatch && line("Maximum lot size", qty(config.quality.most), "MARC-BSTMA", "quality.most"),
    ],
    [
      "MRP 2",
      line(
        "Procurement type",
        mat.source + " · " + SOURCES[mat.source],
        "MARC-BESKZ",
        mat.source === onlySource(m) ? "" : at("source"),
      ),
      bought
        ? line("Planned delivery time", formatNumber(mat.lead) + " days", "MARC-PLIFZ", at("lead"))
        : line("In-house production time", days(mat.make), "MARC-DZEIT", at("make")),
      bought
        ? line("Storage location, purchasing", locationOf(m), "MARC-LGFSB")
        : line("Storage location, production", locationOf(m), "MARC-LGPRO"),
      !byLevel(mat) && !isToOrder(mat) && line("Safety stock", qty(mat.ss), "MARC-EISBE", at("ss")),
      isDemand && line("Safety time", days(mat.early ?? 0), "MARC-SHZET", at("early")),
    ],
    [
      "MRP 3",
      finished &&
        !byLevel(mat) &&
        line(
          "Strategy group",
          isPlannedAhead(mat)
            ? "50 · Without final assembly"
            : isToOrder(mat)
              ? "20 · Make-to-order"
              : "40 · Final assembly",
          "MARC-STRGR",
          at(mat.strategy ? "strategy" : "mrp"), // the two settings stand together on the desk
        ),
      consumed && line("Consumption mode", "2 · Backward, forward", "MARC-VRMOD"),
      consumed &&
        line("Backward consumption", formatNumber(mat.back ?? 0) + " days", "MARC-VINT1", at("back")),
      consumed &&
        line("Forward consumption", formatNumber(mat.ahead ?? 0) + " days", "MARC-VINT2", at("ahead")),
      line("Availability check", "02 · Individual requirements", "MARC-MTVFP"),
    ],
    [
      "MRP 4",
      !bought &&
        line(
          "Production version",
          mat.anyVersion ? "By date and lot size" : versionCode(mat.version),
          "MKAL-VERID",
          at(mat.anyVersion ? "anyVersion" : "version"),
        ),
    ],
    [
      "Purchasing",
      bought && line("Purchasing group", unitText(BUYER), "MARC-EKGRP"),
      bought && line("Source list", "Required", "MARC-KORDB"),
      bought && line("Batch management", "Yes", "MARC-XCHPF"),
    ],
    ["Work scheduling", !bought && line("Batch management", "Yes", "MARC-XCHPF")],
    [
      "Quality",
      byBatch && line("Inspection type", "04 · Receipt from production", "QMAT-ART"),
      byBatch && line("Test takes", formatNumber(config.quality.hours) + " h", "", "quality.hours"),
    ],
    [
      "Accounting",
      line("Valuation class", valuationClass(m) + " · " + VALUATION[valuationClass(m)], "MBEW-BKLAS"),
      line("Price control", isStandard ? "S · Standard price" : "V · Moving average price", "MBEW-VPRSV"),
      isStandard
        ? line("Standard price", price, "MBEW-STPRS")
        : line("Moving average price, day 1", price, "MBEW-VERPR", at("vendors.0.price")),
    ],
    [
      "Costing",
      !bought && line("Costing lot size", qty(mat.size), "MARC-LOSGR", mat.lot === "FX" ? at("size") : ""),
    ],
    [
      "Stock on day 1",
      line("Storage location", locationText(locationOf(m)), "MARD-LGORT"),
      line("Unrestricted", qty(mat.stock), "MARD-LABST", at("stock")),
      line("In quality", qty(mat.quality), "MARD-INSME", at("quality")),
    ],
  ];
  return views
    .map(([title, ...fields]) => ({ name: title, fields: fields.filter(Boolean) }))
    .filter(({ fields }) => fields.length);
}

/** The desk shows one version at a time: a value of the other one is reached by choosing that version. */
const inVersion = (config, m, v, path) =>
  config.mats[m].version === v ? `mats.${m}.versions.${v}.${path}` : `mats.${m}.version`;

function bomViews(config, [m, v]) {
  const { bom } = config.mats[m].versions[v];
  const isVial = !!config.quality && MATERIALS[m].level === 1; // some will be rejected and made again
  return [
    {
      name: "Header",
      fields: [
        line("Material", MATERIALS[m].code, "MAST-MATNR"),
        line("Plant", PLANT.code, "MAST-WERKS"),
        line("Usage", "1 · Production", "MAST-STLAN"),
        line("Alternative", alternative(v), "MAST-STLAL"),
        line("Base quantity", "1 " + ONE[MATERIALS[m].unit], "STKO-BMENG"),
      ],
    },
    {
      name: "Items",
      heads: ["Item", "Category", "Component", "Quantity", ...(isVial ? ["Component scrap"] : [])],
      rows: bom.map((item, k) => [
        cell(fourDigits(k)),
        cell("L · Stock item"),
        cell(MATERIALS[item.m].name),
        cell(formatNumber(item.q) + " " + MATERIALS[item.m].unit, inVersion(config, m, v, `bom.${k}.q`)),
        ...(isVial ? [cell(formatNumber(config.quality.allowance) + "%", "quality.allowance")] : []),
      ]),
      empty: "No components: the inputs of this step are not tracked.",
    },
  ];
}

function recipeViews(config, [m, v]) {
  const at = (path) => inVersion(config, m, v, path);
  const row = (no, op, path, wait) => [
    cell(no),
    cell(RESOURCES[op.line], path.includes("alt") ? "" : at(path + ".line")),
    cell("PI01"),
    cell(formatNumber(op.setup) + " h", at(path + ".setup")),
    cell(formatNumber(op.rate) + " " + MATERIALS[m].unit, at(path + ".rate")),
    wait,
  ];
  return [
    {
      name: "Header",
      fields: [
        line("Recipe group", recipeGroup(m), "PLKO-PLNNR"),
        line("Recipe", v + 1, "PLKO-PLNAL"),
        line("Task list type", "2 · Master recipe", "PLKO-PLNTY"),
        line("Usage", "1 · Production", "PLKO-VERWE"),
        line("Status", "4 · Released", "PLKO-STATU"),
      ],
    },
    {
      name: "Operations and phases",
      heads: ["Operation / phase", "Resource", "Control key", "Setup", "Per machine hour", "Wait"],
      rows: config.mats[m].versions[v].ops.flatMap((op, k) => [
        row(operation(k), op, `ops.${k}`, cell(formatNumber(op.wait) + " h", at(`ops.${k}.wait`))),
        ...(op.alt ? [row(operation(k) + ", alternative", op.alt, `ops.${k}.alt`, cell("—"))] : []),
      ]),
    },
  ];
}

function versionViews(config, [m, v]) {
  const { version, anyVersion, versions } = config.mats[m];
  const { from, to, min, max } = versions[v];
  const at = (path) => inVersion(config, m, v, path);
  const use = anyVersion ? "MRP may choose it" : version === v ? "Chosen" : "Not in use";
  return [
    {
      name: "Production version",
      fields: [
        line("Version", versionCode(v), "MKAL-VERID"),
        line("Text", VERSION_NAMES[v], "MKAL-TEXT1"),
        line("Valid from", dayCode(from), "MKAL-ADATU", at("from")),
        line("Valid to", dayCode(to), "MKAL-BDATU", at("to")),
        line("Lot size from", formatNumber(min), "MKAL-BSTMI", at("min")),
        line("Lot size to", formatNumber(max), "MKAL-BSTMA", at("max")),
        line("Use in planning", use, "", `mats.${m}.${anyVersion ? "anyVersion" : "version"}`),
      ],
    },
    {
      name: "What it links",
      fields: [
        line("Alternative BOM", alternative(v), "MKAL-STLAL"),
        line("Recipe group", recipeGroup(m), "MKAL-PLNNR"),
        line("Recipe", v + 1, "MKAL-ALNAL"),
      ],
    },
  ];
}

function resourceViews({ shifts, plant, site }, index) {
  const { hours, weekend, out, span } = shifts[index];
  const at = (key) => `shifts.${index}.${key}`;
  const start = Math.min(6, 24 - hours);
  const clock = (hour) => String(Math.floor(hour)).padStart(2, "0") + ":" + (hour % 1 ? "30" : "00");
  return [
    {
      name: "Basic data",
      fields: [
        line("Resource", RESOURCES[index], "CRHD-ARBPL"),
        line("Plant", PLANT.code, "CRHD-WERKS"),
        line("Standard values", "SAP1 · Setup, machine, labor", "CRHD-VGWTS"),
      ],
    },
    {
      name: "Capacity",
      fields: [
        line("Opens", clock(start), "KAKO-BEGZT"),
        line("Closes", clock(start + hours), "KAKO-ENDZT", at("hours")),
        line("Weekends", weekend ? "Open" : "Closed", "", at("weekend")),
        out >= 0 && line("Out of service", `${dayCode(out)}, ${formatNumber(span)} days`, "", at("out")),
        plant && line("People it needs", formatNumber(plant.needs[index]), "", `plant.needs.${index}`),
        plant &&
          line("Pooled capacity", formatNumber(plant.crew) + " people for all lines", "", "plant.crew"),
      ].filter(Boolean),
    },
    {
      name: "Costing",
      fields: [
        line("Cost center", centerText(lineCenter(index)), "CRCO-KOSTL"),
        site ? line("Activity types", "Labor, energy", "CRCO-LSTAR") : line("Activity types", "None here"),
      ],
    },
  ];
}

function costCenterViews(config, center) {
  const index = LINE_NAMES.findIndex((_, k) => lineCenter(k) === center);
  const prices = config.site && index >= 0 ? activityPrices(config, index) : null;
  const euro = (value) => "€" + formatNumber(value) + " / h";
  return [
    {
      name: "Basic data",
      fields: [
        line("Cost center", center, "CSKS-KOSTL"),
        line("Name", COST_CENTERS[center], "CSKT-KTEXT"),
        line("Controlling area", COMPANY.code, "CSKS-KOKRS"),
        line("Company code", COMPANY.code, "CSKS-BUKRS"),
      ],
    },
    ...(prices
      ? [
          {
            name: "Activity types",
            heads: ["Activity type", "Price"],
            rows: [
              [cell("Labor, all people of the line"), cell(euro(prices.labor), "site.rates.wage")],
              [cell("Energy of the line"), cell(euro(prices.energy), "site.rates.kwh")],
            ],
          },
        ]
      : []),
  ];
}

function infoViews(config, [m, v]) {
  const { vendors, usePIR } = config.mats[m];
  const at = (key) => `mats.${m}.vendors.${v}.${key}`;
  return [
    {
      name: "General data",
      fields: [
        line("Supplier", supplier(v), "EINA-LIFNR"),
        line("Material", MATERIALS[m].code, "EINA-MATNR"),
      ],
    },
    {
      name: "Purchasing organisation data",
      fields: [
        line("Purchasing organisation", unitText(PURCHASING), "EINE-EKORG"),
        line(
          "Net price",
          unitPrice(vendors[v].price) + " / " + ONE[MATERIALS[m].unit],
          "EINE-NETPR",
          at("price"),
        ),
        line("Planned delivery time", formatNumber(vendors[v].lead) + " days", "EINE-APLFZ", at("lead")),
        line("Used by MRP", usePIR ? "Yes" : "No, MRP 2 counts", "", `mats.${m}.usePIR`),
      ],
    },
  ];
}

function sourceViews(config, m) {
  const { vendors, allocation, quota } = config.mats[m];
  const at = (v, key) => `mats.${m}.vendors.${v}.${key}`;
  const fixed = allocation === "Split" ? null : Number(allocation === "B");
  return [
    {
      name: "Source list",
      heads: ["Supplier", "Valid from", "Valid to", "Fixed", "Approved"],
      rows: vendors.map(({ from, to, allowed }, v) => [
        cell(supplier(v)),
        cell(dayCode(from), at(v, "from")),
        cell(dayCode(to), at(v, "to")),
        cell(fixed === v ? "Yes" : "No", `mats.${m}.allocation`),
        cell(allowed ? "Yes" : "Blocked", at(v, "allowed")),
      ]),
    },
    ...(allocation === "Split"
      ? [
          {
            name: "Quota arrangement",
            heads: ["Supplier", "Quota"],
            rows: [quota, 100 - quota].map((share, v) => [
              cell(supplier(v)),
              cell(formatNumber(share) + "%", `mats.${m}.quota`),
            ]),
          },
        ]
      : []),
  ];
}

function partnerViews({ customers, site }, id) {
  const index = Number(id.slice(1)) - 1;
  const isSupplier = id[0] === "2";
  const name = partnerName({ customers }, id);
  const views = [
    {
      name: "General data",
      fields: [
        line("Business partner", id, "BUT000-PARTNER"),
        line("Name", name, "BUT000-NAME_ORG1"),
        line("Role", isSupplier ? "FLVN01 · Supplier" : "FLCU01 · Customer", "BUT100-RLTYP"),
        line("Role in accounting", isSupplier ? "FLVN00" : "FLCU00", "BUT100-RLTYP"),
        isSupplier
          ? line("Purchasing organisation", unitText(PURCHASING), "LFM1-EKORG")
          : line("Sales area", unitText(SALES_AREA), "KNVV"),
      ],
    },
  ];
  if (!isSupplier && customers) {
    const { price, late, missing } = customers[index];
    const at = (key) => `customers.${index}.${key}`;
    views.push({
      name: "Agreements",
      fields: [
        line("Delivery priority", site.rank?.[index] ?? 1, "KNVV-LPRIO", `site.rank.${index}`),
        ...Object.keys(price).map((m) =>
          line("Price, " + MATERIALS[m].name, "€" + formatNumber(price[m]), "", at("price." + m)),
        ),
        line("Fee for a late pack", "€" + formatNumber(late) + " a day", "", at("late")),
        line("Fee for a missing pack", "€" + formatNumber(missing), "", at("missing")),
      ],
    });
  }
  return views;
}

/** What a product costs by the data on the desk, beside the price its stock has in the books. */
function estimateViews(config, m, inForce) {
  const { price, lot, version, items } = costEstimate(config, m);
  const { code, unit } = MATERIALS[m];
  const { materials, labor, energy } = costComponents(config, m);
  const released = costEstimate(inForce, m).price;
  const rates = { labor: "site.rates.wage", energy: "site.rates.kwh" };
  const row = (item, k) => {
    const isPart = item.m != null;
    const of = isPart ? MATERIALS[item.m] : null;
    const at = !isPart ? rates[item.activity] : of.level > 2 ? `mats.${item.m}.vendors.0.price` : "";
    return [
      cell(fourDigits(k)),
      cell(isPart ? "M · Material" : "E · Activity"),
      cell(isPart ? of.name : `${item.activity === "labor" ? "Labor" : "Energy"}, ${LINE_NAMES[item.line]}`),
      cell(formatNumber(item.q) + (isPart ? " " + of.unit : " h")),
      cell(unitPrice(item.price), at),
      cell(euros(item.amount)),
    ];
  };
  return [
    {
      name: "Header",
      fields: [
        line("Material", code, "KEKO-MATNR"),
        line("Costing variant", "PPC1 · Standard cost estimate", "KEKO-KLVAR"),
        line("Costing lot size", formatNumber(lot) + " " + unit, "KEKO-LOSGR"),
        line("Production version", versionCode(version), "KEKO-VERID"),
      ],
    },
    {
      name: "Cost components of one " + ONE[unit] + ", all levels",
      fields: [
        line("Materials bought", unitPrice(materials)),
        ...(config.site ? [line("Labor", unitPrice(labor)), line("Energy", unitPrice(energy))] : []),
        line("Total", unitPrice(price)),
      ],
    },
    {
      name: "Price update",
      fields: [
        line("This estimate", unitPrice(price)),
        line("Standard price in the books", unitPrice(released), "MBEW-STPRS"),
        line("Released", "With a run from day 1"),
      ],
    },
    {
      name: `Items for ${formatNumber(lot)} ${unit}: ${euros(sum(items, ({ amount }) => amount))}`,
      heads: ["Item", "Category", "Resource", "Quantity", "Price", "Amount"],
      rows: items.map(row),
      empty: "Nothing here has a price.",
    },
  ];
}

const partnerName = ({ customers }, id) =>
  id[0] === "2"
    ? "Supplier " + "AB"[Number(id.slice(1)) - 1]
    : customers
      ? CUSTOMER_NAMES[id.slice(1) - 1]
      : "Customer";

/** The records of a kind: [[id, name], ...]. */
export function recordsOf(config, kind) {
  const { mats, shifts, site, customers } = config;
  const all = mats.map((_, m) => m);
  const name = (m) => MATERIALS[m].code + " · " + MATERIALS[m].name;
  const made = all.filter((m) => MATERIALS[m].level < 3);
  const versions = made.flatMap((m) =>
    mats[m].versions.map((_, v) => [m + "-" + v, `${name(m)} · ${versionCode(v)} ${VERSION_NAMES[v]}`]),
  );
  // Vials and packs that may be bought have suppliers too.
  const bought = all.filter((m) => mats[m].source !== "E");
  const partners = ["2000001", "2000002", ...(customers ?? [0]).map((_, c) => String(1000001 + c))];
  const centers = Object.keys(COST_CENTERS).filter((center, k) => (k < LINE_NAMES.length ? shifts[k] : site));
  return {
    material: all.map((m) => [String(m), name(m)]),
    bom: versions,
    recipe: versions,
    version: versions,
    resource: shifts.map((_, k) => [String(k), RESOURCES[k] + " · " + LINE_NAMES[k]]),
    center: centers.map((center) => [center, centerText(center)]),
    info: bought.flatMap((m) => [0, 1].map((v) => [m + "-" + v, name(m) + " · Supplier " + "AB"[v]])),
    source: bought.map((m) => [String(m), name(m)]),
    estimate: made.filter((m) => !isBought(mats[m])).map((m) => [String(m), name(m)]),
    partner: partners.map((id) => [id, id + " · " + partnerName(config, id)]),
  }[kind];
}

/**
 * The views of one record, as SAP divides it: [{ name, fields }] with fields { label, value, field, at }, or
 * for lists { name, heads, rows } with cells { value, at }. inForce is the data the month began with: the books
 * keep its prices until a month begins again.
 */
export function recordViews(config, kind, id, inForce = config) {
  const pair = id.split("-").map(Number);
  return {
    material: () => materialViews(config, pair[0], inForce),
    bom: () => bomViews(config, pair),
    recipe: () => recipeViews(config, pair),
    version: () => versionViews(config, pair),
    resource: () => resourceViews(config, pair[0]),
    center: () => costCenterViews(config, id),
    info: () => infoViews(config, pair),
    source: () => sourceViews(config, pair[0]),
    estimate: () => estimateViews(config, pair[0], inForce),
    partner: () => partnerViews(config, id),
  }[kind]();
}
