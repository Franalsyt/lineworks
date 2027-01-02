# Lineworks

A medicine plant you plan with MRP (material requirements planning), then watch run in 3D, second by second, over 28 days. It takes an antibiotic and a vitamin out of fermentation broth, fills them into vials and packs them for hospitals.

![The factory floor with the planning desk](docs/screenshot.jpg)

## Try it

Download [`dist/Lineworks.html`](dist/Lineworks.html) and open it in a browser. It is one file and works offline.

## Change it

Needs Node 20 or later.

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

The tests also play random games (`test/random-*.test.js`) and use the built page in a real browser (`test/page-*.test.js`, after `npm run build`; it needs Chrome). On GitHub the files are dealt out over three machines, so keep each file short: one file never runs on two of them. A failing random game names its number: `GAME=1024 node --test test/random-1.test.js` plays it again, and `GAMES=100` plays more of them. Games from number 5000 on have the dock and its trucks: `GAME=5007 node --test test/random-4.test.js`. Games from number 7000 on also have late customer orders, suppliers that stop, breakdowns and buffers: `GAME=7003 node --test test/random-6.test.js`.

`npm run build` writes `dist/Lineworks.html`. Commit it together with your source change.

## What is where

| Path | Content |
| --- | --- |
| `src/engine/simulate.js` | Start here. The factory, second by second, and the two ways in: `simulate` (automatic, as the original) and `runFactory` (with the player's decisions) |
| `src/engine/site.js` | The site around the lines: the dock, customer trucks, deliveries in the yard, the door, forklift moves and why something waits. Repairs and power are in `simulate.js` |
| `src/engine/world.js` | What happens outside the plan in one game: late customer orders, suppliers that stop, breakdowns and trucks that stay away. Drawn from a number before the run; the only place with chance |
| `src/engine/hidden.js` | What the floor does and no record shows: losses, doses and speeds, and what they did to the customers |
| `src/enquete/` | The investigation: its cases (`causes.js` and `adler.js`, **spoilers**), the draw, the checks and its own screen |
| `src/engine/review.js` | What became of a plan: opening plan against good packs, one cause for every late pack, and the short record of a run |
| `src/engine/goals.js`, `src/ui/stars.js` | The goal of a scenario: what a planner may decide and what is given, the budget, the 20 other months, and the three stars kept in this browser |
| `src/ui/tycoon.js` | The crooked tycoon, a hidden mode in which what is given can be changed for a bribe |
| `src/engine/study.js` | Compares plans over many futures: which plans may be compared, the ranges, the verdicts and the sentences |
| `src/engine/chain.js` | All orders that work for one customer order, by step of the recipe |
| `src/engine/nearby.js` | Plays the choices of "Second truck or more storage" from 20 almost equal starts, because one run can name the wrong one |
| `src/engine/months.js` | The month plan: six months checked against lines, people and power without a run |
| `src/worker.js` | The engine beside the page, so that a study or the draw of an investigation does not freeze it. The build bundles it a second time |
| `src/engine/planning.js` | MRP, order numbers, placing and releasing, replanning |
| `src/engine/master.js` | The master schedule: weekly proposals and the check against line hours |
| `src/engine/imports.js` | Reads and checks imported tables |
| `src/engine/optimize.js` | Compares dispatching rules and searches for a better job sequence |
| `src/engine/promises.js` | Finds the customer orders a decision moved, and why |
| `src/engine/costs.js` | What a run with a dock costs, per kind, day and process order. Counted afterwards |
| `src/engine/queue.js` | Why a line stands still, step by step to the dock and its trucks, and the same game with missed trucks coming |
| `src/engine/trace.js` | Follows a batch piece by piece to vials, packs and customer orders |
| `src/engine/batches.js`, `src/ui/batchrecord.js` | A batch for every quantity (MSC3N), its where-used list (MB56) and the batch record of a process order |
| `src/engine/links.js` | Which demand each order is for |
| `src/engine/reservations.js` | Stock set aside by hand, and its issue |
| `src/engine/postings.js`, `src/ui/postings.js` | Goods issue and confirmation by hand: what waits, and posting it |
| `src/engine/forecast.js` | What customer orders have left of the forecast |
| `src/engine/stocklist.js`, `src/ui/stocklist.js` | The stock/requirements list of a material (MD04) with its exception messages, and the overview of all materials (MD07) |
| `src/engine/partscheck.js`, `src/ui/missing.js` | The availability check of components for released orders, and the missing parts list |
| `src/engine/catalog.js` | The materials and their rules. A scenario uses the first rows: six for the antibiotic alone, eleven with the vitamin |
| `src/floor/` | The 3D plant. It only draws what the engine reports. `boards.js` decides which order cards stand on the boards and their colour. `motion.js` turns engine events into the movements of the robot, the forklift and the workers. `places.js` says where everything stands, `scenery.js` draws the building, and colours mean the same as in the stock of SAP: yellow is in quality inspection, green may be used, red is rejected. It uses WebGPU, else WebGL (`gpu.js`), else the processor (`raster.js`). Open the page with `#fps` to see which one runs and how fast. |
| `src/ui/` | Planning desk, timeline, reports, dialogs. Shared values live in `state.js`. |
| `src/ui/feel.js` | How the page answers a hand: presses, rolling figures, sounds, the plant's answer to a result, and the goals reached in this browser. It only decorates; "reduced motion" switches the movement off |
| `src/ui/dock.js` | What a run says about the dock at a moment: packs and trucks, places, moves, waits, stops. Only reads |
| `src/ui/bill.js`, `src/ui/tables.js` | The costs in words, and the tables for the CSV files. Only read |
| `src/ui/site.js`, `src/ui/costs.js`, `src/ui/sale.js` | The screens for them: "Dock and trucks", "What the 28 days cost", and a customer order |
| `src/ui/customers.js` | "Who gets the packs": what each customer pays, got and is owed in fees |
| `src/ui/glossary.js`, `src/ui/tips.js` | The words of SAP in plain words, and the tooltips that explain them, one inside the other |
| `src/ui/lineage.js` | "Where a number comes from": what each figure is calculated from, and the layout of that graph |
| `src/engine/organisation.js`, `src/ui/organisation.js`, `src/ui/stock.js` | Client, company code, plant and the other units, cost centers, storage locations, and the stock in each at the clock |
| `src/engine/masterdata.js`, `src/ui/master.js` | "Master data": every record in the views of SAP, with table and field, and a way to the setting behind each value |
| `src/engine/documents.js`, `src/ui/docs.js` | The run as SAP documents: orders, movements, deliveries, invoices, each with what led to it |
| `src/engine/accounting.js`, `src/ui/accounting.js` | "Accounting": the journal entries behind those documents, accounts, stock value, order settlement, cost centers and cost estimates |
| `src/ui/process.js` | "The SAP process, live" at the top of Data flow: the documents of a run as a map from sales order to journal entry, played hour by hour or for one customer order |
| `src/engine/ripple.js` | The domino effect: what a plan changed against the baseline, in the order in which it began, and a plan with one edit taken back |
| `src/ui/ripple.js` | Plays that effect as a list and at its places in the plant |
| `src/floor/setup.js` | "Set up the plant": which thing on the floor stands for which setting, and where |
| `src/ui/setup.js` | The cards and drags of those things; they write into the draft like the planning desk |
| `src/ui/dataflow.js` | "Data flow": from input to result at the clock, one customer order followed, and which data is not there |
| `src/ui/wiki.js` | "SAP functions": what each function does, its SAP name, and a button that goes to its place in the game |
| `src/ui/policies.js`, `src/ui/review.js`, `src/ui/months.js` | "Which plan is better?", "Plan against result" with "Why were packs late?", and "Month plan" |
| `test/` | Worked example, stock rules, comparison with the original, the Stage 1 rules (`release.test.js`, `release-edge.test.js`) and save files. `test/reference/` holds results of the built-in scenarios that must not change |
| `reference/Lineworks-original.html` | The original app, kept unchanged. It bottles citrus drinks |
| `docs/SAP-CHECK.md` | 100 points on how SAP does it, checked against a textbook on SAP ERP and a course on S/4HANA: what matches, what differs, what is missing |
| `docs/Lineworks-Factory-Plan.pdf` | The six-stage plan this follows, written for the citrus plant. All six stages are built |

## Where the source comes from

The original readable source was lost; only the minified app remained. The code in `src/` was recovered from it: the logic is the original, the names and file layout are new. `test/parity.test.js` checks that both engines give the same results. Set `PARITY_RUNS=300` for a longer check.

## How a run works

A run is its opening data plus a list of timed decisions: place, move, reject or replan. The engine replays them, and a decision acts after everything else that happens at its time. So a replan at 10:00 cannot change what happened before 10:00. A checkpoint is the list so far, with a fingerprint of the factory state to prove that restoring gives back the same state.

Order numbers read `PK420-D09-1`: material, due day, rank on that day. They do not depend on other orders. A proposal that moves to another day gets a new number; an order that is placed, released or fixed keeps its own.

With a dock there are three more decisions: book a second truck for a day, rent places in a store, and plan a service of a line. The number of forklifts and technicians changes with a replan. Everything else about the dock, the power and the prices is set on the Lines tab and needs a run from day 1.

## Goals and stars

Each scenario after the Sandbox has three stars: the target for packs on time, the same within a budget, and the target on average in 20 other months. These are other futures where the scenario has them, and elsewhere months in which every customer order is up to 20% smaller or larger. Stars can come from different plans. The list of scenarios shows the cheapest plan that was on time. "Who comes first" asks for a margin of €30,000 instead of the budget, and for the same margin on average in the 20 other futures; its list entry shows the best margin.

A star is for a plan. Rules, lots, sources, versions, hours and people are free. Sales, opening stock, recipes, suppliers' terms and the trouble of the scenario are given: change them and the run works as before, but it does not count until they are put back, which one button does. In the scenarios without a dock the cost is purchases plus €28 for each paid hour of a person, what larger stores cost and €100 for each lot started at high speed; with a dock it is the whole bill. Enlarging a store there costs €1,000, and €10 per pack, €1.50 per vial or €3 per gram of bulk; a smaller store gives nothing back.

There are two hidden modes. Type `chaos` outside a field and three people judge your plan. Type `tycoon` (or `verreux`) and what is given can be changed for a bribe: each favour adds suspicion, at 100 the inspector comes, and what is left of the budget is yours. Neither changes the run. The bet on who pays for a plan is also open to everybody, below the domino effect.

## Investigation

Choose a scenario > Investigation. A hospital writes that packs are missing, and the records say that all is well. One thing on the floor is not as the system believes. Look at the plant, read the records, use your three checks, then say where it begins, what happens there, which line had to wait first and which customer order is late next. Only then the game shows the truth and the way it took.

Every case has a number and is drawn from it: the cause, its size, its first day, and three odd things that do no harm. The month is played with and without the cause, and a case is only kept if a customer feels it, if it can be followed from line to line, and if putting the records right still helps. So the cases are kinder than real life. If you want to play, do not open `src/enquete/causes.js` or `src/enquete/adler.js`.

Cases differ in more than their cause. Each is played in one of five months with other customer orders, so what is normal has to be read from the plan again. Somebody else may complain, and some evenings are special: a culprit is named already, a note names a place, a store was counted, or there is less time. What somebody claims is drawn apart from the cause, and the text says how often such a claim is right.

A story runs through six solved cases. After each one the player writes the report: name the person, change how the work is done, or correct the figure and say nothing. The change must fit what happened and needs a proof. The report decides how many checks the next evening has and who still talks, and it brings an old posting of the planner before you to light. Who typed it can be worked out. There are six endings, and one of them is well hidden.

## Status

The plant bottled citrus drinks at first and makes medicine now. Only names, units and pictures changed: codes, quantities, times and prices are the same, and so is every result. Broth holds 4 g of medicine per litre, a vial gets half a gram.

Stage 1 of the plan, "Plan and release", is built. Stage 2, "Plan the mix", is built too: forecast consumption windows, the second medicine, the master schedule and data imports. The scenario "Two medicines" adds a vitamin in packs of four that shares the empty vials, the lines and the belts with the antibiotic in packs of six. With the MRP type "M0 · Weekly", a finished product follows the quantities you set per week instead of its sales, and a table checks them against demand and line hours. "Import a table" in the Orders tab reads pasted tables or CSV files for demand, open orders, opening stock, line calendars and planning data. It shows every corrected value and rejects faulty rows with the reason. Recipes and suppliers cannot be imported. Stage 3, "Schedule scarce lines", is built. The scenario "Scarce lines" adds cleaning between medicines with one cleaning unit, a crew of five that the lines share, and a fourth line that packs by hand. The Schedule view has a board with every line and the cleaning unit. Move a job, or change the rule by which free lines choose, and you see which customer orders get better or worse, and why, before you apply it. "Compare plans" plays every rule and a short search through the simulator; its result is a good plan, not a proven best one. Stage 4, "Run batch and quality", is built. In the scenario "Batch and quality", bulk is made in batches of limited size that stay in quarantine until their test is over; one batch in five fails and is reworked, scrapped or left to you. One vial in forty is rejected and made again. You can hold, release, recall or scrap a batch, close a running job early, and follow a batch through its vials and packs to the customer orders. Every quantity has a batch: opening stock, each process order and each purchase. A batch shows where it is, what it is made of and what it went into, and how many packs a recall would take. A finished product can be made to order (strategy 20): each customer order gets its own planned orders and its own stock, the forecast does not count, and the parts are still planned for stock. With strategy 50, planning without final assembly, the forecast that no customer order has used up also orders the parts: its planned orders stay in a planning segment and are never released. Because such a forecast day asks for nothing once it has passed, MRP then plans again the next morning. Stage 5, "Operate the site", is built. The scenario "Missed pickup" adds a dock with eight places, customer trucks at fixed hours, a forklift that moves one pallet at a time, repairs after a number of running hours, a limit on power, and a bill for all of it. The regular truck stays away on two days: the dock fills, then the pack rack, then the lines stop. A customer order is on time when it arrives, not when it leaves. Schedule shows where the packs are (in the rack, on the dock, on the road, arrived), why a line stands still, and what each missed truck changed, measured by playing the 28 days again with that truck. "Second truck or more storage" plays the 28 days as they are, with a second truck, with rented places and with both. Stage 6, "Run a planning cycle", is built. In the scenario "Plan the month" customers order two to seven days ahead, the vial supplier misses days without a word, a line breaks down and a truck stays away. All of it is drawn from the number of the future, before the run, and it is the same for every plan. The plant and the lists show only what is known at the clock. Bought materials can be planned with a buffer (MRP type "DD"). "Which plan is better?" in Compare plays up to four plans in the same 10, 20 or 30 futures and gives the difference, its range and a verdict for service, stock and cost, and why. "Plan against result" splits a shortfall into what replanning removed and what production missed. "Month plan" on the Orders tab checks six months. The plan ends here. "Master data" in Data flow shows every record of the plant in the views of SAP: material, bill of material, master recipe, production version, resource, cost center, info record, source list and business partner. MRP can choose the production version by date and lot size. Stock lies in the storage locations of one plant, shown in Data flow and, per material, in the stock ledger under "Locations". Every step of a run is also shown as an SAP document with its number, table and movement type, under "SAP documents" in Data flow. The same documents are posted in the books: "Accounting" in Data flow shows the accounts, the value of the stock, what each process order was charged and credited, and the cost centers, and "Master data" has the cost estimate behind each standard price. "Data flow" traces a headline number back to the settings you control, card by card. Words of SAP are underlined everywhere: rest on one and its box locks, then the words inside it open further boxes. A sales order gets an availability check (ATP): how many packs can be promised for its day, and from which day all of them; the stock ledger shows the same day by day under "Promise". More lot-size rules (weekly, monthly, smallest, largest, rounding), a safety time and a planning time fence came later, on the Material tab. The scenario "Who comes first" goes on from it: the same month with three customers, each with its own price and fees for late packs. You choose who gets packs first, also during a run; "Who gets the packs" in Schedule and "Which plan is better?" show late packs, sales, fees and the margin.

Known limits:

- All scenario data is made up. Recipes and suppliers cannot be imported.
- "Search" in Compare plans finds good plans, not the best one, and can replace your own sequence on a line.
- The verdict belongs to this world. In 20 futures the buffer on vials gives 7.9 points more on time (range 2.2 to 13.7). When we made the gaps rarer or shorter in ten futures each, the gain stayed positive but was mostly no longer clear.
- Service, stock and cost get a verdict each. There is no total score: a plan can be better on time and worse in stock.
- In "Who comes first" the turn of the customers rules the dock and the trucks, not the production plan: MRP still plans by due day. Over 20 futures, putting the hospital group first, then the wholesaler, then the clinics gives €350 more margin on average, but the range goes from €239 less to €939 more, so it is not proven. Wholesaler first costs €772 (range €167 to €1,377). A buffer on the empty vials gives €5,132 (range €427 to €9,837), more than any turn. Prices, fees and customers are made up.
- An order rounded up under a quota is split after rounding, so the two parts need not be full pallets.
- The time fence protects from a replan only. The first plan, on day 1, is made freely; SAP would also keep the fence empty then. It works with demand planning (PD). The master schedule has its own frozen week.
- In ten futures of "Plan the month", a safety time of 2 workdays on the empty vials gave 92.5% on time instead of 85.7%, a time fence of 5 workdays on all materials 81.3% with 82 changed proposals instead of 143. Weekly lots for the packs gave 66.6%, probably because the packs of a whole week are then due at once.
- The availability check of a customer order counts every open proposal as if it will come on its due day, and packs in the plant, not at the customer. It reserves nothing.
- The stock/requirements list shows a purchase on the day it is promised for, and a reservation by hand on its own day. The planner's daily table has both on the day of the need, or at once. The messages of the list change no plan.
- The availability check of components counts stock, bulk in its test and orders that are placed or released, each on its planned day. It only informs: an order is released with missing parts too, and a line takes what lies in stock.
- The SAP documents are written from a finished run. Confirmations and material documents are one a day for each order and material; supplier invoices are written from the goods receipt.
- The books keep the standard prices of day 1 for the whole month. An order is settled when it is complete; SAP does it at the end of the month. Nobody pays, so what is owed only grows, and returned packs get no credit memo. The account numbers are made up.
- The bill in the Schedule view and the books count differently on purpose. The bill counts opening stock that was made here as free, and an order for packs without its vials; the books value both at the standard price.
- The plant works with process orders, master recipes and resources, as SAP does it for medicine. Each operation has one phase. Control recipes, instruction sheets and electronic signatures are not in the game.
- There is one company code, one plant and one storage location for each kind of material; their names are made up. MRP does not plan by storage location.
- Where it differs from SAP on purpose: MRP counts stock in quality from its release date, not at once; the time fence does not hold in the plan of day 1; a quota splits every order instead of giving whole orders to one supplier. The rest is in `docs/SAP-CHECK.md`.
- A range is right about 19 times in 20. Trying many plans on the same 20 futures finds a lucky one sooner or later; use "Check on new futures".
- A study leaves out decisions by hand: they belong to one future.
- Posting by hand (Release tab, off by default). A goods issue takes an order's components, scrap included, out of stock as far as there are any; the order due first is served first; what is not used goes back with movement 262. Output that waits for its confirmation takes its place in the store but is no stock. In the scenarios with a dock, posting late costs deliveries quickly, because trucks leave at fixed hours.
- The month plan is a rough check without cleaning, tests and repairs. Months 2 to 6 are not played.

- With two medicines, a line that waits 30 minutes for a component puts its job aside if it can work on the other one. Otherwise a vial without room in its rack could hold the shared belt, and the line waiting behind it, for good.
- If you add a second operation that sends a product back to a line that also needs it (vials to packing, for example), that line can jam for the rest of the run. The original app does the same, and the parity test keeps it that way.
- A wait after the last operation makes a run take several seconds longer. In the plan, waiting counts around the clock; the original app counted eight hours of it as a day, and `simulate` still does.
- In "Two medicines" a change costs the normal setup only. Cleaning times come with "Scarce lines".
- Each decision runs the 28 days again. That takes about 0.3 s on the standard scenario and a few seconds on the heaviest plants.
- Changing the engine can make old checkpoints rebuild a different state. The app then refuses to restore them.
- Opening stock and store capacities only change with a run from day 1. With a dock you can rent more places during a run.
- One run says little in the scenarios with a dock. Ten packs more or fewer in stock on day 1 move the result by ten points or more. In "Missed pickup" one run puts more storage before the second truck (95.4% and 91.7%); over 20 almost equal starts the second truck is ahead (91.7% and 87.7% on average). "Second truck or more storage" can check this. The jumps stay when failed batches, rejects, returns, repairs and the power limit are switched off, one by one or together.
- An order keeps only the demand links of the last plan that touched it. In "Plan the month", Data flow can then show two orders for the same packs after a replan, and says so.
- The effect of missed trucks is measured by playing the game again, with all of them and with each alone. The single effects do not add up. More trucks do not always mean fewer late packs: with only the truck of D10 back, 101 packs are late; with both back, 296.
- A forklift or a person who is there for a part of the opening hours is paid for the whole day.
- In "Missed pickup" the trucks that stay away are part of the scenario data, not chance. You see them on the screens from the start.
- The bill of a process order holds its materials, people and energy. It pays people only for the hours its lines work; paid hours without work, dock, trucks, power connection, stock and late packs belong to no order. An order that has not made its whole quantity is not compared with its standard.
- Materials count in the total cost when they are used. "Purchase spend" is what was bought, so the two differ.
- A free stock transfer has no price, and neither has opening stock that is made in the plant. An order that uses them looks cheaper than its standard.
- A replan can cancel a shipment whose truck is already at the dock. The truck then also disappears from the 15 minutes before the replan. Stock, machines and movements before it do not change.
- Changing a fixed line that is already placed, even its price, makes it a new proposal. By hand, it must be placed again.

## Licences

Third-party notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES). No licence has been chosen for Lineworks itself.
