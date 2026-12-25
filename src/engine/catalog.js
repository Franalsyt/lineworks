export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Everything the engine needs to know about a material besides its planning data. Rules live
 * here, never in a comparison with a position, so another product is only another row.
 * whole: counted in pieces · finished: sold to customers · cycle: quantity per machine cycle
 * belt: conveyor from the machine to the store, with seconds per pitch. Rows with the same belt
 *   number share one physical conveyor.
 * level: 0 finished, 1 vial, 2 bulk, 3 bought. A recipe only uses materials of a higher level.
 * medicine: the one a material belongs to; none when both use it.
 *
 * Microbes make both medicines elsewhere. Their broth holds about 4 g per litre. Purification turns it into
 * bulk, which is counted in grams of the medicine, and a vial gets half a gram.
 *
 * A scenario uses the first rows, as many as it has planning data for: six for the antibiotic alone.
 */
export const MATERIALS = [
  {
    code: "FG-100",
    name: "Antibiotic pack",
    unit: "packs",
    whole: true,
    finished: true,
    cycle: 1,
    belt: { id: 0, slots: 4, pitch: 18 },
    level: 0,
    medicine: "Antibiotic",
    store: "Pack warehouse",
  },
  {
    code: "SF-210",
    name: "Antibiotic vial",
    unit: "vials",
    whole: true,
    cycle: 1,
    belt: { id: 1, slots: 12, pitch: 7 },
    level: 1,
    medicine: "Antibiotic",
    store: "Vial buffer",
  },
  {
    code: "SF-220",
    name: "Antibiotic bulk",
    unit: "g",
    whole: false,
    cycle: 10,
    level: 2,
    medicine: "Antibiotic",
    store: "Bulk tanks",
  },
  { code: "RM-310", name: "Antibiotic broth", unit: "L", whole: false, level: 3, medicine: "Antibiotic" },
  { code: "PK-410", name: "Empty vial", unit: "vials", whole: true, level: 3 },
  { code: "PK-420", name: "Six-vial carton", unit: "pcs", whole: true, level: 3, medicine: "Antibiotic" },
  {
    code: "FG-110",
    name: "Vitamin pack",
    unit: "packs",
    whole: true,
    finished: true,
    cycle: 1,
    belt: { id: 0, slots: 4, pitch: 18 },
    level: 0,
    medicine: "Vitamin",
    store: "Vitamin packs",
  },
  {
    code: "SF-215",
    name: "Vitamin vial",
    unit: "vials",
    whole: true,
    cycle: 1,
    belt: { id: 1, slots: 12, pitch: 7 },
    level: 1,
    medicine: "Vitamin",
    store: "Vitamin vials",
  },
  {
    code: "SF-225",
    name: "Vitamin bulk",
    unit: "g",
    whole: false,
    cycle: 10,
    level: 2,
    medicine: "Vitamin",
    store: "Vitamin tank",
  },
  { code: "RM-315", name: "Vitamin broth", unit: "L", whole: false, level: 3, medicine: "Vitamin" },
  { code: "PK-425", name: "Four-vial carton", unit: "pcs", whole: true, level: 3, medicine: "Vitamin" },
];

/** The materials a line makes, one per medicine: level 2 on purification, 1 on filling, 0 on packing. */
export const madeOn = (line, count) =>
  MATERIALS.flatMap((material, m) => (m < count && material.level === Math.max(0, 2 - line) ? [m] : []));

/** Materials of a scenario in planning order: whatever uses a material comes before it. */
export const planningOrder = (count) =>
  MATERIALS.slice(0, count)
    .map((_, material) => material)
    .sort((a, b) => MATERIALS[a].level - MATERIALS[b].level || a - b);

export const MATERIAL_NAMES = MATERIALS.map((material) => material.name);

export const UNITS = MATERIALS.map((material) => material.unit);

/** One of a unit, for texts such as "€3.08 / pack". */
export const ONE = { packs: "pack", vials: "vial", g: "gram", L: "litre", pcs: "piece" };

export const MATERIAL_CODES = MATERIALS.map((material) => material.code);

/** The material type of SAP: finished (FERT), semifinished (HALB), raw material (ROH) or packaging (VERP). */
export const materialType = (m) => {
  const { level, whole } = MATERIALS[m];
  return ["FERT", "HALB", "HALB"][level] ?? (whole ? "VERP" : "ROH");
};

/** A scenario uses the first ones, as many as it has shifts for. The fourth packs by hand. */
export const LINE_NAMES = ["Purification", "Filling", "Packing", "Hand packing"];

/** The production versions of a material. The screens call them A and B, SAP 0001 and 0002. */
export const VERSION_NAMES = ["Standard", "High speed"];
export const versionText = (index = 0) => "AB"[index] + " · " + VERSION_NAMES[index];
export const versionCode = (index) => "000" + (index + 1);

/** The medicines that share a line, in the order of the cleaning table. */
export const MEDICINES = ["Antibiotic", "Vitamin"];

/** How a free line chooses its next job. A sequence set by the player comes first. */
export const DISPATCH_RULES = {
  due: "Earliest due date",
  campaign: "Same medicine first",
  antibiotic: "Antibiotic first",
  vitamin: "Vitamin first",
  short: "Shortest job first",
};

export const ELEMENT_NAMES = [
  "Sales order",
  "Forecast",
  "Reservation",
  "Purchase order",
  "Purchase req.",
  "Stock transfer",
  "Shipping notice",
  "Planned order",
  "Production order",
  "Process order",
];

/** Who buys, by their place in config.customers. An order without a customer belongs to the first. */
export const CUSTOMER_NAMES = ["Hospital group", "Clinics", "Wholesaler"];

export const SCENARIO_NAMES = [
  "Sandbox",
  "Rush order",
  "Late supplier",
  "Short shifts",
  "Two medicines",
  "Scarce lines",
  "Batch and quality",
  "Missed pickup",
  "Plan the month",
  "Who comes first",
];
