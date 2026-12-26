import { SCENARIO_NAMES } from "../engine/catalog.js";
import { ICONS } from "./icons.js";
import { button, byId, dialogEl } from "./dom.js";
import { confirmDialog, dialogActions, openDialog, toast } from "./dialogs.js";
import { note } from "./parts.js";
import { state } from "./state.js";

/** The SAP courses on page 8 of the plan. */
const LEARNING = "https://learning.sap.com/courses/";
const COURSES = {
  processes: [
    "S42010 Production planning processes",
    "exploring-business-processes-in-sap-s-4hana-production-planning",
  ],
  discrete: [
    "S42020 Discrete shop floor control",
    "exploring-business-processes-in-sap-s4-hana-discrete-shopfloor-control",
  ],
  process: [
    "S42025 Process shop floor control",
    "exploring-business-processes-in-sap-s4-hana-process-shopfloor-control",
  ],
  data: [
    "S42100 Manufacturing master data",
    "exploring-basic-data-for-manufacturing-and-product-management-in-sap-s-4hana",
  ],
  planning: ["S42220 Production planning", "exploring-production-planning-in-sap-s-4hana"],
  ppds: [
    "S42240 Advanced planning with PP/DS",
    "exploring-advanced-production-planning-with-sap-s-4hana-pp-ds",
  ],
  capacity: ["S42300 Capacity planning", "exploring-the-capacity-planning-in-sap-s-4hana"],
};

const field = (path) => `[data-key="${path}"]`;
const pick = (path) => `[data-action^="pick:${path}:"]`;
const firstOrder = { click: '#proposals [data-action^="order:"]' };

/** What a function needs, and the first scenario that has it. */
const NEEDS = {
  cleaning: [5, ({ cleaning }) => cleaning],
  quality: [6, ({ quality }) => quality],
  site: [7, ({ site }) => site],
  world: [8, ({ world }) => world],
  customers: [9, ({ customers }) => customers],
};

/**
 * Every function: its name in the game and in SAP, the classic transaction, what it does here and what to try.
 * `go` are the presses that lead to it and `at` the places to light up, the first one that is there. A place is
 * a selector, or "=" and the beginning of a heading.
 */
export const AREAS = [
  [
    "Master data",
    [
      {
        id: "records",
        name: "All records of the plant",
        sap: "Material master, resource, info record, business partner",
        code: "MM03, CRC3, ME13, BP",
        text: "Every record divided into views as in SAP, with the table and field behind each value. A green value leads to its setting.",
        play: "Choose the material master of the antibiotic vial and select its lot size. Change it, then look at the record again.",
        course: "data",
        go: ["view:4"],
        at: ["#masterdata"],
      },
      {
        id: "process",
        name: "Process orders instead of production orders",
        sap: "Production planning for the process industry, PP-PI",
        code: "COR3, C203, CRC3 instead of CO03, CA03, CR03",
        text: "What is made in batches by a recipe has objects of its own in SAP: a process order, a master recipe with phases, and resources. A plant that assembles parts has a production order, a routing and work centers. MRP, bills of material, stock and costs are the same for both.",
        play: "Open a process order in the list and follow it back to its planned order and on to its confirmations.",
        course: "process",
        go: ["view:4", "docs:mo"],
        at: ["=SAP documents"],
      },
      {
        id: "org",
        name: "Company, plant and storage locations",
        sap: "Organisational structure and stock overview",
        code: "MMBE",
        text: "A client holds company codes, a company code has plants, a plant has storage locations. Buying and selling have units of their own.",
        play: "Open a material in the list and read where it lies and how much of it may be used.",
        course: "processes",
        go: ["view:4"],
        at: ["#organisation"],
      },
      {
        id: "bom",
        name: "Recipe and work steps",
        sap: "Bill of material and master recipe",
        code: "CS03, C203",
        text: "The bill of material says what goes into one vial or pack, the master recipe which line makes it and how fast.",
        play: "Halve the rate of the filler, plan production and see how many packs become late.",
        course: "data",
        go: ["recipe:1"],
        at: ["#recipe"],
      },
      {
        id: "version",
        name: "Production version",
        sap: "Production version",
        code: "C223",
        text: "One valid pair of recipe and work steps, with its dates and lot sizes.",
        play: "Let the version end on day 10. Orders after that date find no valid version.",
        course: "data",
        go: ["recipe:1"],
        at: [field("mats.1.version"), "#recipe"],
      },
      {
        id: "anyversion",
        name: "Version by date and lot size",
        sap: "Selection of the production version in MRP",
        code: "C223, MD13",
        text: "MRP takes the first version that allows the due day and the quantity of an order.",
        play: "Let version A of the antibiotic vial end at 300 and version B begin at 301, then switch this on: small lots use A, large ones B.",
        course: "data",
        go: ["recipe:1"],
        at: [field("mats.1.anyVersion"), "#recipe"],
      },
      {
        id: "wait",
        name: "Waiting time after a step",
        sap: "Wait time of a phase, lead-time scheduling",
        code: "C203, MM02, view MRP 2",
        text: "The product must rest before it may be used. Nights and weekends count. The line is free meanwhile.",
        play: "Let the antibiotic pack wait 48 hours after packing and plan production: 77% are on time. Then choose Recipe under Scheduling: 96%.",
        course: "data",
        go: ["recipe:0"],
        at: [field("mats.0.versions.0.ops.0.wait"), "#recipe"],
      },
      {
        id: "workcenter",
        name: "Line hours",
        sap: "Resource and available capacity",
        code: "CRC3",
        text: "The hours each line is open per day, weekend work and days out of service.",
        play: "Take one hour after another from the filler. Little happens at first, then most packs are late.",
        course: "capacity",
        go: ["tab:2", "line:1"],
        at: [field("shifts.1.hours")],
      },
      {
        id: "crew",
        name: "People shared by the lines",
        sap: "Pooled capacity",
        code: "CR03",
        text: "One crew works on all lines. A line without enough people waits for them.",
        play: "Add a sixth person and plan production: on-time delivery rises from 85% to 99%.",
        needs: "cleaning",
        course: "capacity",
        go: ["tab:2"],
        at: [field("plant.crew")],
      },
    ],
  ],
  [
    "Demand",
    [
      {
        id: "demand",
        name: "Customer orders, forecast and reservations",
        sap: "Sales orders, planned independent requirements, reservations",
        code: "VA01, MD61, MB21",
        text: "Everything the plant has to deliver or set aside, day by day.",
        play: "Add an order of 200 packs for tomorrow, then replan.",
        course: "planning",
        go: ["tab:1", "otype:0"],
        at: ['[data-action="new"]'],
      },
      {
        id: "turn",
        name: "Prices, late fees and who goes first",
        sap: "Condition records and delivery priority",
        code: "VK11, VD02, VL10",
        text: "Each customer has its own price and fees. When packs are short, the first in turn gets them.",
        play: "Put the hospital group first, press Replan, and see who pays for it under Who gets the packs.",
        needs: "customers",
        go: ["tab:2"],
        at: ["#customerFields"],
      },
      {
        id: "margin",
        name: "Margin per plan, sales per customer",
        sap: "Profitability analysis",
        code: "KE30",
        text: "What each customer paid and what late packs cost, and the margin after all costs.",
        play: "Raise the late fee of the clinics and plan production: does the best turn change?",
        needs: "customers",
        go: ["view:1"],
        at: ["#customers"],
      },
      {
        id: "docflow",
        name: "Documents and document flow",
        sap: "Order, delivery and material documents",
        code: "VA03, MB51",
        text: "Every step leaves a document with its own number. Each shows what led to it and what followed.",
        play: "Choose Outbound delivery, open one, and walk back to the purchase order.",
        course: "processes",
        go: ["view:4"],
        at: ["#documents"],
      },
      {
        id: "atp",
        name: "Availability check for a new order",
        sap: "Availability check, available-to-promise (ATP)",
        code: "VA01, CO09",
        text: "Says how many packs a new order can still get, and from which day all of them.",
        play: "Enter a sales order of 500 packs for tomorrow. Read the day it can be promised.",
        course: "processes",
        go: ["ledger:0", "log:5"],
        at: ["#report .sheet"],
      },
      {
        id: "consumption",
        name: "Orders use up the forecast",
        sap: "Forecast consumption, planning strategy 40",
        code: "MM02, view MRP 3",
        text: "A customer order takes the place of forecast near its date, so the same need is not planned twice.",
        play: "Set both to 3 days and plan production: the plan buys less, and as many packs are on time.",
        course: "planning",
        go: ["choose:0"],
        at: [field("mats.0.back"), pick("mats.0.mrp")],
      },
      {
        id: "toorder",
        name: "Make to order",
        sap: "Planning strategy 20, sales order stock",
        code: "MM02, view MRP 3",
        text: "MRP plans each customer order on its own, without forecast. What is made belongs to that order and ships to nobody else. Parts are still planned for stock.",
        play: "Set the Antibiotic pack to 20 and plan production: fewer packs are on time, because packing now starts from the orders.",
        course: "planning",
        go: ["choose:0"],
        at: ['[data-action="pick:mats.0.strategy:20"]', pick("mats.0.mrp")],
      },
      {
        id: "ahead",
        name: "Assemble to order",
        sap: "Planning strategy 50, planning without final assembly",
        code: "MM02, view MRP 3",
        text: "The forecast orders the parts, and the last step waits for the customer order. The forecast orders sit in a planning segment and can never be released.",
        play: "In Plan the month, set both packs to 20 and then to 50, running MRP each time: with 50 more packs are on time.",
        course: "planning",
        needs: "world",
        go: ["choose:0"],
        at: ['[data-action="pick:mats.0.strategy:50"]', pick("mats.0.mrp")],
      },
    ],
  ],
  [
    "Material planning",
    [
      {
        id: "mrp",
        name: "Run MRP",
        sap: "Material requirements planning",
        code: "MD01N",
        text: "Turns demand and stock into proposals: what to buy or make, how much and when.",
        play: "Change any input and press it. The whole plan and the 28 days are worked out again.",
        course: "processes",
        go: [],
        at: ["#run"],
      },
      {
        id: "type",
        name: "By demand or by reorder point",
        sap: "MRP types PD and VB",
        code: "MM02, view MRP 1",
        text: "PD plans for each need. VB orders when stock falls to a level you set.",
        play: "Switch Empty vial to VB and compare its stock.",
        course: "planning",
        go: ["choose:4"],
        at: [pick("mats.4.mrp")],
      },
      {
        id: "master",
        name: "Weekly master plan",
        sap: "Master production scheduling",
        code: "MD43",
        text: "You set how much is made each week. A week that has begun is frozen.",
        play: "Choose M0 · Master plan for the antibiotic pack, then Same every week.",
        course: "planning",
        go: ["choose:0"],
        at: [pick("mats.0.mrp")],
      },
      {
        id: "buffer",
        name: "Buffer with three zones",
        sap: "Demand-driven replenishment",
        code: "",
        text: "Orders whenever stock, plus what is on order, minus needs, falls into the yellow zone. The code DD is the game's own.",
        play: "Choose DD · Buffer for Empty vial and compare it over 10 futures.",
        needs: "world",
        go: ["choose:4"],
        at: [pick("mats.4.mrp")],
      },
      {
        id: "lot",
        name: "Lot size",
        sap: "Lot-sizing procedures EX, FX, WB and MB",
        code: "MM02, view MRP 1",
        text: "Make exactly what is needed, always the same quantity, or one lot per week or month.",
        play: "Fill vials in lots of 1,440 and watch the rack behind the filler.",
        course: "planning",
        go: ["choose:1"],
        at: [pick("mats.1.lot")],
      },
      {
        id: "limits",
        name: "Smallest, largest and rounded lots",
        sap: "Minimum lot size, maximum lot size, rounding value",
        code: "MM02, view MRP 1",
        text: "Rounds each order up to full pallets or boxes, and splits a need that is too large for one order.",
        play: "Give Antibiotic vial a rounding value of 240, one full pallet, and look at its orders in the stock ledger.",
        course: "planning",
        go: ["choose:1"],
        at: [field("mats.1.round")],
      },
      {
        id: "early",
        name: "Safety time",
        sap: "Safety time",
        code: "MM02, view MRP 2",
        text: "Plans supplies some workdays before they are needed.",
        play: "In Plan the month, set 2 days on Empty vial and play it over 10 futures. On-time delivery rises from about 86% to 92%.",
        course: "planning",
        go: ["choose:4"],
        at: [field("mats.4.early")],
      },
      {
        id: "fence",
        name: "Time fence",
        sap: "Planning time fence, firming type 1",
        code: "MM02, view MRP 1",
        text: "Keeps the plan of the next days as it is when you replan. New needs wait until after the fence.",
        play: "In Plan the month, set 5 days on both packs and all their parts. The plan changes less often, and fewer packs are on time.",
        course: "planning",
        go: ["choose:0"],
        at: [field("mats.0.fence")],
      },
      {
        id: "safety",
        name: "Safety stock",
        sap: "Safety stock",
        code: "MM02, view MRP 2",
        text: "Stock the plan keeps back for surprises.",
        play: "Set it to 2,000 in the Sandbox: the plan buys more, but no more packs are on time. Stock only pays if surprises come.",
        course: "planning",
        go: ["choose:1"],
        at: [field("mats.1.ss"), pick("mats.1.mrp")],
      },
      {
        id: "materials",
        name: "Which material needs a look",
        sap: "Current material overview",
        code: "MD07",
        text: "All materials with the first day on which each runs short, and a light: short, with exception messages, or fine.",
        play: "Choose day 4 in the Sandbox. Antibiotic broth is short in spite of the whole plan.",
        course: "processes",
        go: ["view:2"],
        at: ["#materials"],
      },
      {
        id: "ledger",
        name: "Every need and receipt of a material",
        sap: "Stock/requirements list",
        code: "MD04",
        text: "One row for each open need and receipt by date, with what is left after it. Exception messages say which order should come earlier, later or not at all.",
        play: "Choose day 4 and Antibiotic broth. The list asks you to bring two purchases forward.",
        course: "processes",
        go: ["ledger:3"],
        at: [".elements"],
      },
    ],
  ],
  [
    "Buying",
    [
      {
        id: "source",
        name: "Suppliers, prices and lead times",
        sap: "Source list and purchasing info record",
        code: "ME01, ME11",
        text: "Who may deliver, from when to when, at what price and how fast.",
        play: "Give supplier A a delay of 5 days that the plan does not know about.",
        course: "processes",
        go: ["choose:4"],
        at: ["#source"],
      },
      {
        id: "quota",
        name: "Split between suppliers",
        sap: "Quota arrangement",
        code: "MEQ1",
        text: "Shares every purchase between the suppliers.",
        play: "Choose Split and compare the purchase spend: supplier B is dearer.",
        course: "processes",
        go: ["choose:4"],
        at: [field("mats.4.allocation"), "#source"],
      },
      {
        id: "makebuy",
        name: "Make or buy",
        sap: "Procurement types E, F and X",
        code: "MM02, view MRP 2",
        text: "Make it yourself, buy it, or allow both.",
        play: "Set Antibiotic vial to X and prefer buying. Blocked time falls and the purchase spend nearly doubles.",
        course: "processes",
        go: ["choose:1"],
        at: [field("mats.1.source")],
      },
    ],
  ],
  [
    "Orders",
    [
      {
        id: "release",
        name: "Place and release by hand",
        sap: "Convert planned orders and release process orders",
        code: "COR7, COR2",
        text: "By hand, no purchase arrives and no job runs until you say so.",
        play: "Set process orders to By hand, plan production and release only what you want.",
        course: "process",
        go: ["tab:3"],
        at: ['[data-action^="manual:make"]'],
      },
      {
        id: "issue",
        name: "Post a goods issue",
        sap: "Goods issue to a process order, movement 261",
        code: "MIGO",
        text: "By hand, a line takes an order only when its components are posted to it. What is not used goes back with movement 262.",
        play: "Set goods issues to By hand, plan production, and post what waits. Post late, and the packs are late.",
        course: "process",
        go: ["tab:3"],
        at: ['[data-action^="manual:issue"]'],
      },
      {
        id: "confirm",
        name: "Confirm what was made",
        sap: "Confirmation of a process order, with goods receipt",
        code: "COR6N",
        text: "By hand, output takes its place in the store but is no stock until you confirm it. Then the goods receipt is booked, the hours are charged, and bulk starts its test.",
        play: "Set confirmations to By hand and plan production. Confirm nothing: the stores fill and the lines stop.",
        course: "process",
        go: ["tab:3"],
        at: ['[data-action^="manual:confirm"]'],
      },
      {
        id: "parts",
        name: "Are the components there?",
        sap: "Material availability check at release",
        code: "CO24, missing parts",
        text: "An order that is released is checked against stock and open orders. It gets the status MACM if all its components can be there by its start, else MSPT.",
        play: "Choose day 4 in the Sandbox. Two orders lack broth, because the supplier comes on D05.",
        course: "process",
        go: ["view:1"],
        at: ["=Missing parts"],
      },
      {
        id: "firm",
        name: "Fix an order",
        sap: "Firming",
        code: "MD12",
        text: "Fix receipt keeps the quantity and the date of an order when you plan again.",
        play: "Fix the order shown here, change demand and plan production. The order stays.",
        course: "planning",
        go: ["tab:3", { ...firstOrder, until: 'dialog [data-action^="firm:"]' }],
        at: ['dialog [data-action^="firm:"]', "dialog .heading"],
      },
      {
        id: "pegging",
        name: "Which demand an order is for",
        sap: "Pegging",
        code: "MD04, order report",
        text: "Follows each supply to the customer orders and forecasts it covers.",
        play: "Open an order and see which customer waits if it is late.",
        course: "ppds",
        go: ["tab:3", firstOrder],
        at: ["=For which demand", "dialog .pane"],
      },
      {
        id: "replan",
        name: "Replan during the run",
        sap: "MRP with firm orders and work in progress",
        code: "MD01N",
        text: "Plans again from the clock. What has happened stays as it was.",
        play: "Stop the clock on day 5 at 10:00, add an urgent order and replan.",
        course: "ppds",
        go: [],
        at: ["#replan"],
      },
    ],
  ],
  [
    "Scheduling",
    [
      {
        id: "board",
        name: "Schedule board",
        sap: "Planning board",
        code: "CM21",
        text: "What each line does, hour by hour. Move a job and see which customers gain or lose.",
        play: "Move the second job of the filler to the front.",
        course: "ppds",
        go: ["view:1"],
        at: ["=Schedule board"],
      },
      {
        id: "rule",
        name: "Which job goes first",
        sap: "Dispatching and sequencing rules",
        code: "CM21",
        text: "The rule that puts waiting jobs in order.",
        play: "Change the rule and read who gets their packs earlier.",
        course: "ppds",
        go: ["view:1"],
        at: ["select[data-rule]"],
      },
      {
        id: "optimize",
        name: "Compare plans",
        sap: "Scheduling heuristics, a small version",
        code: "",
        text: "Plays several rules and a short search, and lists the results.",
        play: "Press it. These are single runs, so a small lead can be luck.",
        course: "ppds",
        go: ["view:1"],
        at: ['[data-action="comparePlans"]'],
      },
      {
        id: "load",
        name: "Load against hours",
        sap: "Capacity evaluation",
        code: "CM01",
        text: "Hours planned against hours open, per line and day.",
        play: "Find the busiest line and its busiest day.",
        course: "capacity",
        go: ["view:1"],
        at: ["=Capacity"],
      },
      {
        id: "cleaning",
        name: "Cleaning between medicines",
        sap: "Sequence-dependent setup",
        code: "",
        text: "A line is cleaned before it changes to the other medicine. The way back can take longer, so the order of the jobs matters.",
        play: "Change the rule to Same medicine first: cleaning takes about a third of the time.",
        course: "ppds",
        needs: "cleaning",
        go: ["view:1"],
        at: ["select[data-rule]"],
      },
    ],
  ],
  [
    "Batches and quality",
    [
      {
        id: "batch",
        name: "Test, hold or release a batch",
        sap: "Inspection lot and usage decision",
        code: "QA32, QA11",
        text: "Each bulk batch waits for its test. A held batch is not used.",
        play: "Hold the next batch and watch the filler run dry.",
        course: "process",
        needs: "quality",
        go: ["view:1"],
        at: ["=Bulk batches"],
      },
      {
        id: "batches",
        name: "A number for every quantity",
        sap: "Batch master record",
        code: "MSC3N",
        text: "Opening stock, each process order and each purchase has its own batch. It says where its quantity is now: in stock, in its test, used, or at customers.",
        play: "Choose day 8 and look at Empty vial: the first batches are used up, and a newer one is in use.",
        course: "process",
        go: ["ledger:4", "log:4"],
        at: ["#batches"],
      },
      {
        id: "trace",
        name: "Recall a batch",
        sap: "Batch where-used list",
        code: "MB56",
        text: "From any batch to all batches, packs and customer orders it went into, and back to the supplier. SAP follows whole batches, so it calls back more packs than really hold the bad one.",
        play: "Choose day 8 and open the first batch of Antibiotic vial. The game says how many packs a recall takes, and how many hold a vial of it.",
        course: "process",
        go: ["ledger:1", "log:4", { click: '#batches [data-action^="lot:"]' }],
        at: ["#recall"],
      },
      {
        id: "record",
        name: "What was done for a batch",
        sap: "Batch record",
        code: "COEBR",
        text: "Everything about the making of one batch on one page: components with their batches, phases with planned and worked hours, stops, tests and receipts.",
        play: "Choose day 8 and open the record of the first batch of Antibiotic vial. Its stops show where the line had to wait.",
        course: "process",
        go: [
          "ledger:1",
          "log:4",
          { click: '#batches [data-action^="lot:"]', until: 'dialog [data-action^="history:"]' },
          { click: 'dialog [data-action^="history:"]' },
        ],
        at: ["=Operations and phases"],
      },
      {
        id: "scrap",
        name: "Component scrap",
        sap: "Component scrap in the bill of material",
        code: "CS03, MM02, view MRP 4",
        text: "One vial in forty is rejected and made again. The plan orders a little more of every component to cover that.",
        play: "Set it to 10% and plan production: more packs are on time, and the plant buys more vials than it needs.",
        course: "data",
        needs: "quality",
        go: ["tab:2", "line:1"],
        at: [field("quality.allowance")],
      },
      {
        id: "qstock",
        name: "Stock in quality",
        sap: "Quality inspection stock",
        code: "MMBE",
        text: "It is in the building, but production may not use it before its release.",
        play: "Move all empty vials to In quality and keep them on hold: the plan buys new ones.",
        course: "data",
        go: ["choose:4"],
        at: ["#stock"],
      },
    ],
  ],
  [
    "Costs",
    [
      {
        id: "costing",
        name: "Cost of an order",
        sap: "Order costing and variances",
        code: "COR3, cost analysis",
        text: "What each process order really cost against its standard.",
        play: "Open the order furthest above standard and find the reason.",
        course: "process",
        needs: "site",
        go: ["view:1"],
        at: ["#costs"],
      },
      {
        id: "books",
        name: "Accounts and journal entries",
        sap: "Financial accounting, universal journal",
        code: "FAGLB03, FB03",
        text: "Every goods movement that changes a value posts a journal entry: a receipt, an issue, a delivery, scrap. Invoices, bills and the costs of the day follow.",
        play: "Open the account GR/IR clearing. Each receipt is followed by its invoice, so it ends at zero.",
        go: ["view:4", "books:0"],
        at: ["#accounting"],
      },
      {
        id: "settle",
        name: "Settlement of an order",
        sap: "Order settlement, work in process",
        code: "KKBC_ORD, KO88, CO88",
        text: "An order is charged with its materials and hours, and credited at the standard price for what it delivers. Order settlement moves the rest to the price differences.",
        play: "Go to day 10 and open the order at the top. Its hours are over the estimate, because the line was cleaned after the other medicine.",
        course: "process",
        needs: "site",
        go: ["view:4", "books:2"],
        at: ["#accounting"],
      },
      {
        id: "estimate",
        name: "Standard price and cost estimate",
        sap: "Product costing, price control S and V",
        code: "CK11N, CK13N, MB52",
        text: "What is made here has a standard price from its bill of material and its recipe, fixed for the month. What is bought has a moving average price.",
        play: "Raise the price of the broth and look at the estimate of a pack beside its price in the books. A run from day 1 releases it.",
        course: "data",
        go: ["view:4", "record:estimate:0"],
        at: ["#masterdata"],
      },
    ],
  ],
  [
    "Logistics and maintenance",
    [
      {
        id: "dock",
        name: "Dock, trucks and rented storage",
        sap: "Shipping and warehouse basics",
        code: "VL10A",
        text: "Pallets need a place on the dock, a forklift and a truck before they leave.",
        play: "Go to day 10, when the truck stays away, and compare what would help.",
        needs: "site",
        go: ["view:1"],
        at: ["#site"],
      },
      {
        id: "service",
        name: "Planned service of a line",
        sap: "Preventive maintenance",
        code: "IP10, IW31",
        text: "A line stops for repair after a number of hours. A service in time starts the count again.",
        play: "Stop the clock in a quiet hour and press Service now. You see the effect before you apply it.",
        needs: "site",
        go: ["view:1"],
        at: ['#site [data-action^="service:"]', "=Repairs"],
      },
    ],
  ],
  [
    "Month planning",
    [
      {
        id: "months",
        name: "Six months ahead",
        sap: "Sales and operations planning, rough-cut capacity",
        code: "MC81, or SAP IBP",
        text: "Checks six months against lines, people and power, without a run.",
        play: "Raise month 3 until something becomes the limit.",
        course: "capacity",
        needs: "world",
        go: ["tab:1", "months"],
        at: ["dialog .scroll"],
      },
    ],
  ],
  [
    "Only in the game",
    [
      {
        id: "dataflow",
        name: "Data flow",
        text: "Follows the data from input to result, and one customer order through all its orders. It also lists which data a real SAP system holds and the game does not.",
        play: "Choose a customer order and move the clock day by day.",
        go: ["view:4"],
        at: ["=Follow one customer order"],
      },
      {
        id: "futures",
        name: "Which plan is better?",
        text: "Plays your plans in the same 10, 20 or 30 futures and says if the difference is clear.",
        play: "Keep a plan, change one rule, plan production and press Play.",
        needs: "world",
        go: ["view:3"],
        at: ["#study"],
      },
      {
        id: "checkpoint",
        name: "Checkpoints",
        text: "Saves the exact state of the plant, so you can try two decisions from the same moment.",
        play: "Save one, decide, look at the result, restore it and decide otherwise.",
        go: ["tab:3"],
        at: ["#points", '[data-action="savePoint"]'],
      },
    ],
  ],
];

/** Common production functions of SAP that the game does not have. */
const MISSING =
  "Not in the game: kanban, subcontracting, by-products, phantom assemblies, alternative components, and change numbers for bills of material.";

const all = () => AREAS.flatMap(([, list]) => list);
const lacks = ({ needs }) => (needs && !NEEDS[needs][1](state.config) ? NEEDS[needs][0] : null);

function entryHtml(entry) {
  const { id, name, sap, code, text, play, course } = entry;
  const scene = lacks(entry);
  const words = [name, sap, code, text].join(" ").toLowerCase();
  const [title, page] = COURSES[course] ?? [];
  return (
    `<details class="entry" data-words="${words}"><summary><span><b>${name}</b>${sap ? `<small>${sap}</small>` : ""}</span>${ICONS.ChevronDown}</summary>` +
    `<p>${text}</p><p><b>Try it:</b> ${play}</p>` +
    (code ? note("In SAP, transaction " + code) : "") +
    '<div class="row">' +
    button("wikiShow:" + id, scene ? "Show me in " + SCENARIO_NAMES[scene] : "Show me", "secondary") +
    (page ? `<a href="${LEARNING}${page}" target="_blank" rel="noopener">${title}</a>` : "") +
    "</div></details>"
  );
}

let last = null; // the function shown last, open again on the way back

export function wikiDialog() {
  openDialog(
    "SAP functions in Lineworks",
    `<p>${all().length} functions. Open one to read what it does, then let the game show you where it is.</p>` +
      '<div class="field"><input id="wikiFind" type="search" placeholder="Search, for example MD04 or safety stock" aria-label="Search the functions"></div>' +
      AREAS.map(
        ([title, list]) => `<section class="area"><h3>${title}</h3>${list.map(entryHtml).join("")}</section>`,
      ).join("") +
      '<p id="wikiNone" hidden>Nothing found.</p>' +
      note(MISSING) +
      note(
        "This is the logic of SAP in a small model, not its screens. The codes are the classic transactions; your system may use Fiori apps.",
      ) +
      dialogActions(""),
    "wide wiki",
  );
  byId("wikiFind").addEventListener("input", (event) => filter(event.target.value));
  const open = last && dialogEl.querySelector(`[data-action="wikiShow:${last}"]`)?.closest("details");
  if (open) {
    open.open = true;
    open.scrollIntoView({ block: "center" });
  }
}

function filter(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  let found = 0;
  for (const area of dialogEl.querySelectorAll(".area")) {
    const hits = [...area.querySelectorAll(".entry")].filter((entry) => {
      entry.hidden = !words.every((word) => entry.dataset.words.includes(word));
      return !entry.hidden;
    });
    area.hidden = !hits.length;
    found += hits.length;
  }
  byId("wikiNone").hidden = found > 0;
}

function placeOf(at) {
  for (const place of at) {
    const heading =
      place[0] === "=" &&
      [...document.querySelectorAll("h3")].find((h3) => h3.textContent.trim().startsWith(place.slice(1)));
    const element = place[0] === "=" ? heading?.closest(".sheet") || heading : document.querySelector(place);
    if (element) {
      return element.closest(".field, .switch") ?? element;
    }
  }
  return null;
}

/** Opens the first entry of a list, or the first whose dialog holds `until`. */
function openOne({ click, until }) {
  for (const { dataset } of [...document.querySelectorAll(click)].slice(0, 20)) {
    document.querySelector(`[data-action="${dataset.action}"]`)?.click();
    if (!until || document.querySelector(until)) {
      return;
    }
  }
}

/** The presses that lead to a setting on the desk. `path` is its place in the planning data. */
function wayTo(path) {
  const [root, key, index] = path.split(".");
  if (root === "mats") {
    return ["choose:" + key];
  }
  const line = { shifts: key, plant: index, quality: ["allowance", "rejectEvery"].includes(key) ? 1 : 0 }[
    root
  ];
  return ["tab:2", ...(line == null ? [] : ["line:" + line])];
}

/** Goes to the place of a function and lights it up for a moment. */
function show(entry, act) {
  last = entry.id;
  const isListed = dialogEl.open; // else a button of a sheet led here
  const from = state.view;
  dialogEl.close();
  for (const step of entry.go) {
    if (step.click) {
      openOne(step);
    } else {
      act(step);
    }
  }
  const place = placeOf(entry.at);
  if (place) {
    if (place.tagName === "DETAILS") {
      place.open = true;
    }
    const folded = place.parentElement.closest("details");
    if (folded) {
      folded.open = true;
    }
    place.scrollIntoView({ block: place.offsetHeight > innerHeight / 2 ? "start" : "center" });
    place.classList.add("spot");
    setTimeout(() => place.classList.remove("spot"), 4000);
  }
  if (isListed || from === 4) {
    toast(entry.name, from === 4 ? { "view:4": "Back to the data flow" } : { wiki: "Back to the functions" });
  }
}

/** True if the action belonged to the list of functions. act() presses a button by its action. */
export function wikiAction(action, id, act, hasChanges) {
  const entry = all().find((one) => one.id === id);
  if (action === "wiki") {
    wikiDialog();
  } else if (action === "setting") {
    // What is bought shows no recipe: then its procurement type is the way to it.
    const places = [field(id), pick(id), field(id.split(".").slice(0, 2).join(".") + ".source")];
    show({ id: last, name: "This is where it is set.", go: wayTo(id), at: places }, act);
  } else if (action === "wikiShow") {
    const scene = lacks(entry);
    if (scene == null) {
      show(entry, act);
    } else if (hasChanges()) {
      confirmDialog(
        "Leave " + SCENARIO_NAMES[state.scene] + "?",
        `This function is in ${SCENARIO_NAMES[scene]}. Your changes will be lost.`,
        "wikiGo:" + id,
        "Leave",
        button("backup", "Save first", "link"),
      );
    } else {
      wikiAction("wikiGo", id, act, hasChanges);
    }
  } else if (action === "wikiGo") {
    act("sceneNow:" + lacks(entry));
    show(entry, act);
  } else {
    return false;
  }
  return true;
}
