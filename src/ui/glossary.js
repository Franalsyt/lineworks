// The words of SAP in plain words. tips.js underlines them wherever they stand and explains them on hover.
// The words inside an explanation are underlined too, so one box can be followed into the next.

/** Transaction codes: what you type in SAP to open that screen. */
const CODES = {
  C203: "Shows a master recipe: the operations and phases of a product.",
  COR2: "Changes a process order, for example to release it.",
  COR3: "Shows a process order, with its costs.",
  COR7: "Turns one planned order into a process order.",
  CORT: "Shows the confirmations of a process order.",
  CRC3: "Shows a resource: its hours and its capacity.",
  CK11N: "Creates a cost estimate for a material.",
  CK13N: "Shows the cost estimate of a material.",
  CO88: "Settles all production and process orders of a plant, at the end of a month.",
  FAGLB03: "Shows the balance of an account and leads to its entries.",
  FB03: "Shows a journal entry.",
  KKBC_ORD: "Compares what an order cost with what it was credited for.",
  KO88: "Settles one order.",
  KSB1: "Lists the costs booked to a cost center.",
  MB52: "Lists the stock of materials with its value.",
  MB25: "Lists reservations.",
  MB51: "Lists material documents: every goods movement.",
  MD13: "Shows a planned order.",
  MD63: "Shows the forecast, as planned independent requirements.",
  ME23N: "Shows a purchase order.",
  ME53N: "Shows a purchase requisition.",
  MIR4: "Shows a supplier invoice.",
  VA03: "Shows a sales order.",
  VF03: "Shows a billing document.",
  VL03N: "Shows an outbound delivery.",
  BP: "Maintains a business partner: a customer, a supplier or both.",
  CA03: "Shows a routing: the work steps of a product. For a master recipe it is C203.",
  C223: "Maintains production versions.",
  CM01: "Capacity evaluation: how full each resource is, per week or day.",
  CM21: "Capacity planning table: orders drawn as bars on the resources, which you can move.",
  CO03: "Shows a production order, with its costs. For a process order it is COR3.",
  CO09: "Availability overview: what is free to promise, day by day.",
  CO24: "Missing parts list: released orders that lack a component.",
  CR03: "Shows a work center: its hours and its capacity. For a resource it is CRC3.",
  CS03: "Shows a bill of material.",
  IP10: "Schedules a maintenance plan.",
  IW31: "Creates a maintenance order.",
  KE30: "Runs a profitability report: sales less costs.",
  MB21: "Creates a reservation.",
  MB56: "Batch where-used list: where the content of a batch went, and what it is made of.",
  MI01: "Creates a physical inventory document: which stock somebody has to count.",
  MI04: "Enters what was counted.",
  MI07: "Posts the difference between the count and the record.",
  MIGO: "Posts goods movements: receipts, issues and returns.",
  COR6N: "Confirms a phase of a process order: how much was made and how long it took.",
  MSC3N: "Shows a batch: its material, its dates and its status.",
  COEBR: "The batch record: all that was planned and done to make one batch.",
  MC81: "Sales and operations planning: creates a plan for the coming months.",
  MD01: "Runs MRP for a plant, the classic planning run.",
  MD01N: "MRP Live, the planning run of S/4HANA. Older systems run MRP with MD01.",
  MD04: "Stock/requirements list: for one material, every need and every supply by date. The planner's main screen.",
  MD05: "MRP list: the same rows as MD04, as they stood after the last planning run.",
  MD07: "Current overview of many materials, each with a traffic light. It leads to MD04.",
  MD12: "Changes a planned order, for example to firm it.",
  MD43: "Runs master production scheduling for one product.",
  KS03: "Shows a cost center.",
  MD61: "Enters the forecast, as planned independent requirements.",
  ME03: "Shows a source list.",
  ME13: "Shows a purchasing info record.",
  MM03: "Shows the material master, view by view.",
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
    "Client",
    "client",
    "The highest level of an SAP system: one group with all its companies. You log on to a client.",
  ],
  [
    "Controlling area",
    "controlling area",
    "The frame for internal costs. It holds the cost centers and orders of one or more companies.",
  ],
  [
    "Cost center",
    "cost center",
    "A place where costs arise, such as a line or the warehouse. A resource belongs to one.",
  ],
  [
    "Activity type",
    "activity type",
    "What a cost center provides, such as labor hours, with a price per hour. Orders are charged with it.",
  ],
  [
    "Journal entry",
    "journal entry|journal entries",
    "A posting in the books: debits and credits with the same total. SAP writes one for each goods movement that changes a value.",
  ],
  [
    "Debit and credit",
    "debit|credit",
    "The two sides of an account. A debit adds to what the company owns or spends, a credit to what it owes or earns.",
  ],
  [
    "GR/IR",
    "GR/IR",
    "Goods receipt / invoice receipt: the account that holds what has arrived until its invoice comes.",
  ],
  [
    "Price control",
    "price control",
    "Says how stock is valued: S at a fixed standard price, V at the moving average price.",
  ],
  [
    "Standard price",
    "standard price",
    "A fixed value for one unit of stock, taken from a cost estimate. What really cost more or less becomes a price difference.",
  ],
  [
    "Moving average price",
    "moving average price|moving average",
    "The value of the stock divided by its quantity. Each purchase at another price changes it.",
  ],
  [
    "Price difference",
    "price difference",
    "What an order or a purchase cost more or less than the standard price of what it brought into stock.",
  ],
  [
    "Valuation class",
    "valuation class|valuation classes",
    "Groups materials that share a stock account: raw materials, packaging, semifinished and finished products.",
  ],
  [
    "Order settlement",
    "order settlement|settlement rule",
    "Passes on what is left on an order. For a process order that is the difference between its costs and its output.",
  ],
  [
    "Work in process",
    "work in process",
    "What open orders have cost so far, less what they have already delivered.",
  ],
  [
    "Cost estimate",
    "cost estimate",
    "What a product should cost by its bill of material and master recipe, for one lot. Once released it is the standard price.",
  ],
  [
    "Purchasing organisation",
    "purchasing organisation",
    "The unit that agrees prices with suppliers and is responsible for the purchase orders.",
  ],
  ["Purchasing group", "purchasing group", "The buyer, or the team of buyers, for certain materials."],
  [
    "Sales area",
    "sales area",
    "Sales organisation, distribution channel and division together. Every sales order belongs to one.",
  ],
  ["Shipping point", "shipping point", "The place that sends deliveries out, such as a loading dock."],
  ["Business partner", "business partner", "The record of a customer or supplier in S/4HANA."],
  [
    "Material type",
    "material type",
    "The kind of a material: FERT is a finished product, HALB semifinished, ROH a raw material. It decides if it can be bought or made.",
  ],
  [
    "Component scrap",
    "component scrap",
    "Extra percent of a component that the plan orders, because some of it will be lost.",
  ],
  [
    "Wait time",
    "wait time|waiting time",
    "Time a product must rest after an operation. It passes at night and on days off too.",
  ],
  [
    "Pooled capacity",
    "pooled capacity",
    "A capacity that several resources share, such as the people of a shift.",
  ],
  ["Control key", "control key", "Says how an operation is treated: scheduled, costed, confirmed, printed."],
  ["Company code", "company code", "A legal company with its own accounts. It has one or more plants."],
  [
    "Storage location",
    "storage location",
    "A named store inside a plant, such as the raw material store. Stock is counted per location.",
  ],
  [
    "Plant code",
    "plant 1000",
    "A plant is a site that plans, makes and stores. SAP names it by a four-figure code.",
  ],
  [
    "Unrestricted",
    "unrestricted",
    "Stock released for use. What is reserved is still part of it until it is issued.",
  ],
  // The short names on the stock/requirements list.
  ["SafeSt", "SafeSt", "Safety stock. The plan keeps it back, so the list counts it as a need."],
  ["CusOrd", "CusOrd", "Customer order: what a sales order still has to get."],
  [
    "Deliv",
    "Deliv",
    "Delivery: packs that stand on the dock for a customer. They leave with the next truck.",
  ],
  [
    "IndReq",
    "IndReq",
    "Planned independent requirement: the part of the forecast that no sales order has used up.",
  ],
  ["DepReq", "DepReq", "Dependent requirement: what a planned order will need of this component."],
  ["OrdRes", "OrdRes", "Order reservation: what a released process order still takes of this component."],
  ["MtlRes", "MtlRes", "Material reservation: stock reserved by hand for a use outside production."],
  ["PldOrd", "PldOrd", "Planned order: a proposal from MRP to make a quantity."],
  ["PrcOrd", "PrcOrd", "Process order: what a released order still has to deliver."],
  ["PurRqs", "PurRqs", "Purchase requisition: a proposal from MRP to buy a quantity."],
  ["POitem", "POitem", "Item of a purchase order: what a supplier or another plant still has to deliver."],
  ["ShpgNt", "ShpgNt", "Shipping notice: goods a supplier has announced."],
  ["QM lot", "QM lot", "Inspection lot: stock in its quality test. It counts from the day the test is over."],
  [
    "Exception message",
    "exception message",
    "What MRP asks the planner to look at, each kind with a number: 10 is bring forward, 15 postpone, 20 cancel.",
  ],
  [
    "Replenishment lead time",
    "replenishment lead time",
    "How long it takes from an order until the goods can be used. A shortage within it can no longer be solved by a new order.",
  ],
  ["REL", "REL", "Released: the order may be worked on."],
  ["PCNF", "PCNF", "Partly confirmed: some of the quantity has been reported as made."],
  ["DLV", "DLV", "Delivered: the whole quantity is in stock."],
  ["GMPS", "GMPS", "Goods movement posted: the order has taken components or delivered a quantity."],
  ["MACM", "MACM", "Material committed: stock and open orders cover every component by the start day."],
  ["MSPT", "MSPT", "Material shortage: at least one component is not there by the start day."],
  ["CNF", "CNF", "Finally confirmed: the whole quantity has been reported as made."],
  ["PDLV", "PDLV", "Partly delivered: some of the quantity is in stock."],
  ["TECO", "TECO", "Technically completed: closed for work, here before the whole quantity was made."],
  [
    "Material document",
    "material document",
    "The record of one goods movement: the movement type, the material, the quantity and the order.",
  ],
  [
    "Movement type",
    "movement type",
    "A number for the kind of goods movement: 101 receipt, 201 issue to a cost center, 261 issue to an order, 601 issue for a delivery.",
  ],
  ["Confirmation", "confirmation", "What the shop floor reports: how many good pieces and how much scrap."],
  [
    "Component return",
    "goods return|return to stock",
    "Components that an order was given and did not use go back to stock. SAP reverses the issue with movement 262.",
  ],
  [
    "Outbound delivery",
    "outbound delivery",
    "The paper for one shipment to a customer. Posting its goods issue takes the stock out.",
  ],
  ["Billing document", "billing document", "The invoice to the customer."],
  [
    "Supplier invoice",
    "supplier invoice",
    "The supplier's bill. Here SAP writes it from the goods receipt: evaluated receipt settlement.",
  ],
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
    "A proposal from MRP to make or buy. Nothing happens until it becomes a process order or a purchase requisition.",
  ],
  ["Proposal", "proposal", "A supply that MRP suggests and that nobody has released or placed yet."],
  [
    "Production order",
    "production order",
    "The order to make a quantity by a date where parts are assembled. A plant that works by recipe has process orders instead.",
  ],
  [
    "Process order",
    "process order",
    "The order to make a quantity by a date. It copies the bill of material and the master recipe. Chemistry, food and medicine use it in place of a production order.",
  ],
  [
    "Purchase requisition",
    "purchase requisition",
    "An internal request to buy. A buyer turns it into a purchase order.",
  ],
  ["Purchase order", "purchase order", "The order sent to a supplier."],
  ["Sales order", "sales order", "What a customer ordered: which product, how many, and by when."],
  ["Reservation", "reservation", "Stock set aside for a use, for example the components of a process order."],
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
  [
    "Master recipe",
    "master recipe",
    "How a product is made in the process industry: operations with their phases, on which resource, how long to set up and to run.",
  ],
  [
    "Phase",
    "phase",
    "A step inside an operation of a master recipe. Times, materials and confirmations belong to it.",
  ],
  [
    "Resource",
    "resource",
    "A line, tank or team that does work and has a limited number of hours. Other industries call it a work center.",
  ],
  [
    "Routing",
    "routing",
    "The work steps of a product where parts are assembled: on which work center, how long to set up and to run.",
  ],
  [
    "Work center",
    "work center",
    "What a resource is called where parts are assembled: a line, machine or team.",
  ],
  [
    "Production version",
    "production version",
    "One bill of material paired with one master recipe, valid for some dates and quantities.",
  ],
  [
    "Capacity",
    "capacity",
    "The hours a resource has. MRP ignores it; scheduling has to fit the orders into it.",
  ],
  [
    "Material master",
    "material master",
    "The record of one material: its unit, stock rules and MRP settings.",
  ],
  [
    "Master data",
    "master data",
    "What stays for a long time: materials, bills of material, recipes, suppliers. Orders are built from it.",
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
  [
    "Missing part",
    "missing parts|missing part",
    "A component that a released order needs and that is neither in stock nor on order in time.",
  ],
  ["Backlog", "backlog", "Ordered packs that are due and not yet delivered."],
  [
    "Release",
    "released",
    "A released process order may be worked on; a placed purchase order is with the supplier.",
  ],
  ["Setup", "setup|changeover", "The time to prepare a line for another product."],
  ["Dispatching", "dispatching|sequencing", "Deciding which job a free line takes next."],
  ["Goods receipt", "goods receipt", "Booking goods into stock."],
  ["Goods issue", "goods issue", "Booking goods out of stock, to an order or to a customer."],
  [
    "Batch",
    "batches|batch",
    "A quantity made together, with its own number, so it can be tested and traced.",
  ],
  [
    "Batch where-used list",
    "batch where-used list|where-used list",
    "Follows a batch forward to all batches and customers it went to, and back to what it is made of.",
  ],
  [
    "Batch record",
    "batch record",
    "All data about the making of one batch. In a medicine plant a person checks and signs it before the batch may be sold.",
  ],
  ["Recall", "recall", "Calling goods back from customers because something in them may be wrong."],
  [
    "Make-to-order",
    "make-to-order|make to order|made to order",
    "Production starts with the customer order. What is made belongs to that order and ships to nobody else.",
  ],
  [
    "Make-to-stock",
    "make-to-stock|make to stock",
    "Production follows the forecast and fills a store, from which customer orders are served.",
  ],
  [
    "Planning segment",
    "planning segment",
    "A part of the plan kept apart. With strategy 50 it holds the forecast: it orders parts and is never made.",
  ],
  [
    "Assemble to order",
    "assemble to order|assemble-to-order|without final assembly",
    "Parts are made from the forecast and wait. The last step starts only with a customer order.",
  ],
  [
    "Sales order stock",
    "sales order stock",
    "Stock that belongs to one customer order. SAP marks it with the special stock indicator E.",
  ],
  // The process of this plant.
  [
    "Fermentation",
    "fermentation",
    "Microbes grow in a tank and make the medicine, as yeast makes the alcohol in beer.",
  ],
  [
    "Broth",
    "broth",
    "The liquid at the end of a fermentation: the medicine, the microbes and what is left of their food.",
  ],
  [
    "Purification",
    "purification",
    "Takes the medicine out of the broth. The liquid runs through columns whose filling holds one substance back and lets the others pass.",
  ],
  ["Bulk", "bulk", "The pure medicine before it is filled into vials. Here it is counted in grams."],
  [
    "Quarantine",
    "quarantine",
    "Stock is kept apart until its test is over. In SAP that is quality inspection stock.",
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
    "standard cost|above standard|below standard",
    "What an order should cost by its bill of material and recipe. The difference from the real cost is the variance.",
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
