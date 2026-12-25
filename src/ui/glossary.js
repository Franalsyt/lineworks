// The words of SAP in plain words. tips.js underlines them wherever they stand and explains them on hover.
// The words inside an explanation are underlined too, so one box can be followed into the next.

/** Transaction codes: what you type in SAP to open that screen. */
const CODES = {
  CA03: "Shows a routing: the work steps of a product.",
  C223: "Maintains production versions.",
  CM01: "Capacity evaluation: how full each work center is, per week or day.",
  CM25: "Planning board: orders drawn as bars on the work centers, which you can move.",
  CO02: "Changes a production order, for example to release it.",
  CO03: "Shows a production order, with its costs.",
  CO09: "Availability overview: what is free to promise, day by day.",
  CO40: "Turns one planned order into a production order.",
  CR03: "Shows a work center: its hours and its capacity.",
  CS03: "Shows a bill of material.",
  IP10: "Schedules a maintenance plan.",
  IW31: "Creates a maintenance order.",
  KE30: "Runs a profitability report: sales less costs.",
  MB21: "Creates a reservation.",
  MB56: "Batch where-used list: where the content of a batch went.",
  MC81: "Sales and operations planning: creates a plan for the coming months.",
  MD01N: "Runs MRP, the planning run. SAP calls this version MRP Live.",
  MD04: "Stock/requirements list: for one material, every need and every supply by date. The planner's main screen.",
  MD12: "Changes a planned order, for example to firm it.",
  MD43: "Runs master production scheduling for one product.",
  MD61: "Enters the forecast, as planned independent requirements.",
  ME01: "Maintains the source list.",
  ME11: "Creates a purchasing info record.",
  MEQ1: "Maintains a quota arrangement.",
  MM02: "Changes the material master. Its MRP views hold the planning settings of a material.",
  MMBE: "Stock overview: how much there is, where, and in which status.",
  QA11: "Records the usage decision of an inspection lot.",
  QA32: "Lists inspection lots waiting for work.",
  VA01: "Creates a sales order.",
  VD02: "Changes the sales data of a customer.",
  VK11: "Creates condition records, such as prices.",
  VL10: "Lists what is due for delivery.",
  VL10A: "Lists the sales orders that are due for delivery.",
};

/** [name, how it may be written, what it means]. A plural "s" is added by itself. */
const WORDS = [
  [
    "Transaction",
    "transaction",
    "A screen of SAP that you open by typing its code, such as MD04. People say 'run MD04' or 'the transaction MD04'.",
  ],
  [
    "SAP",
    "SAP",
    "The business software most large industrial groups run. It keeps orders, stock and money in one database.",
  ],
  [
    "MRP",
    "MRP",
    "Material requirements planning: from what is needed, less what is there or coming, it proposes what to make or buy, how much and when.",
  ],
  [
    "Planned order",
    "planned order",
    "A proposal from MRP to make or buy. Nothing happens until it becomes a production order or a purchase requisition.",
  ],
  ["Proposal", "proposal", "A supply that MRP suggests and that nobody has released or placed yet."],
  [
    "Production order",
    "production order",
    "The order to the shop floor to make a quantity by a date. It copies the bill of material and the routing.",
  ],
  [
    "Purchase requisition",
    "purchase requisition",
    "An internal request to buy. A buyer turns it into a purchase order.",
  ],
  ["Purchase order", "purchase order", "The order sent to a supplier."],
  ["Sales order", "sales order", "What a customer ordered: which product, how many, and by when."],
  [
    "Reservation",
    "reservation",
    "Stock set aside for a use, for example the components of a production order.",
  ],
  [
    "Forecast",
    "forecast",
    "What you expect to sell. MRP plans against it until real sales orders use it up.",
  ],
  [
    "Forecast consumption",
    "forecast consumption",
    "A sales order takes the place of the forecast near its date, so the same demand is not planned twice.",
  ],
  [
    "Bill of material",
    "bill of material",
    "The list of parts and quantities needed to make a product. BOM for short.",
  ],
  ["BOM", "BOM", "Bill of material: the parts and quantities needed to make a product."],
  ["Routing", "routing", "The work steps of a product: on which work center, how long to set up and to run."],
  ["Work center", "work center", "A line, machine or team that does work and has a limited number of hours."],
  [
    "Production version",
    "production version",
    "One bill of material paired with one routing, valid for some dates and quantities.",
  ],
  [
    "Capacity",
    "capacity",
    "The hours a work center has. MRP ignores it; scheduling has to fit the orders into it.",
  ],
  [
    "Material master",
    "material master",
    "The record of one material: its unit, stock rules and MRP settings.",
  ],
  [
    "Master data",
    "master data",
    "What stays for a long time: materials, bills of material, routings, suppliers. Orders are built from it.",
  ],
  ["MRP type", "MRP type", "How a material is planned: PD by demand, VB by reorder point."],
  ["PD", "PD", "MRP type: plan for every need that is known or forecast."],
  ["VB", "VB", "MRP type: order when stock and open orders fall below the reorder point."],
  ["Reorder point", "reorder point", "The stock level at which you order again."],
  ["Safety stock", "safety stock", "Stock kept back for surprises: late supplies or larger demand."],
  ["Safety time", "safety time", "Supplies are planned some workdays earlier than needed."],
  ["Time fence", "time fence", "The next days in which a replan does not change the plan."],
  ["Lot size", "lot size", "How needs are cut into order quantities."],
  ["Lot-for-lot", "lot-for-lot", "Lot size EX: order exactly what is short."],
  ["Rounding value", "rounding value", "Orders are rounded up to a multiple of it, such as a full pallet."],
  ["Procurement type", "procurement type", "Whether a material is made here (E), bought (F) or both (X)."],
  ["Firming", "firming|firmed", "Protecting an order so that MRP no longer changes it."],
  ["Pegging", "pegging", "Tracing which demand a supply is for, level by level up to the customer."],
  [
    "ATP",
    "ATP|available-to-promise|availability check",
    "Available-to-promise: what a new sales order can still get from stock and planned supply without taking from earlier orders.",
  ],
  ["Backlog", "backlog", "Ordered packs that are due and not yet delivered."],
  [
    "Release",
    "released",
    "A released production order may be worked on; a placed purchase order is with the supplier.",
  ],
  ["Setup", "setup|changeover", "The time to prepare a work center for another product."],
  ["Dispatching", "dispatching|sequencing", "Deciding which job a free work center takes next."],
  ["Goods receipt", "goods receipt", "Booking goods into stock."],
  ["Goods issue", "goods issue", "Booking goods out of stock, to an order or to a customer."],
  [
    "Batch",
    "batches|batch",
    "A quantity made together, with its own number, so it can be tested and traced.",
  ],
  ["Inspection lot", "inspection lot", "The record of a quality test. The batch waits until it is decided."],
  ["Usage decision", "usage decision", "The result of a quality test: release, rework or scrap."],
  [
    "Quality inspection stock",
    "quality inspection stock|stock in quality",
    "Stock that is here but may not be used until tested.",
  ],
  ["Source list", "source list", "Which suppliers may deliver a material, and when."],
  [
    "Info record",
    "purchasing info record|info record",
    "Price and delivery time of one material from one supplier.",
  ],
  ["Quota arrangement", "quota arrangement", "Shares purchases between suppliers by percentage."],
  [
    "Master production scheduling",
    "master production scheduling|master plan",
    "Planning the finished products first, often per week, and freezing the near weeks.",
  ],
  [
    "S&OP",
    "sales and operations planning|S&OP",
    "The monthly agreement between sales and the plant on how much to sell and make.",
  ],
  [
    "Rough-cut capacity",
    "rough-cut capacity",
    "A quick check of months ahead: do the planned volumes fit the hours of the main lines?",
  ],
  [
    "Standard cost",
    "standard cost|standard",
    "What an order should cost by its bill of material and routing. The difference from the real cost is the variance.",
  ],
];

const esc = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** name → { title, text } */
export const TERMS = new Map([
  ...WORDS.map(([name, , text]) => [name, { title: name, text }]),
  ...Object.entries(CODES).map(([code, text]) => [code, { title: code + " · SAP transaction", text }]),
]);

/** Each way of writing, with its term. Short codes and names in capitals count only as written. */
const FORMS = [
  ...WORDS.flatMap(([name, forms]) => forms.split("|").map((form) => [form, name])),
  ...Object.keys(CODES).map((code) => [code, code]),
].sort((a, b) => b[0].length - a[0].length);

const isExact = (form) => form === form.toUpperCase();

/** The terms in a text: [{ at, length, term }], in order, never overlapping. */
export function findTerms(text) {
  const found = [];
  const pattern = new RegExp(`(?<![\\w-])(${FORMS.map(([form]) => esc(form)).join("|")})s?(?![\\w-])`, "gi");
  for (const match of text.matchAll(pattern)) {
    const [whole, form] = match;
    const hit = FORMS.find(([written]) =>
      isExact(written) ? written === form : written.toLowerCase() === form.toLowerCase(),
    );
    if (hit) {
      found.push({ at: match.index, length: whole.length, term: hit[1] });
    }
  }
  return found;
}
