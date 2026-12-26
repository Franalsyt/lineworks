# Lineworks against SAP: 100 points

Two sources: a textbook on SAP ERP (points 1 to 60) and an SAP course on S/4HANA (points 61 to 100). Both are
told in our own words; the page numbers say where to read them.

"Own knowledge" means the answer comes from neither source and has not been checked against SAP.

# SAP ERP: 60 questions

Checked against J. T. Dickersbach and G. Keller, *Production Planning and Control with SAP ERP*, Galileo Press,
2nd edition (SAP ERP 6.0). Page numbers are the printed ones. The book was read from a scanned text, so a code
in it can be misread.

The book is about SAP ERP, not S/4HANA. What exists only in S/4HANA (the `MATDOC` table, MRP Live, business
partners) is not covered by it, nor by the course below.

**Result:** 31 confirmed, 14 wrong or missing and now fixed, 4 simpler or different, 11 not in the book.

## Organisation and master data

| # | Question | Result | Page |
|---|---|---|---|
| 1 | Organisation units for production planning | **Confirmed**: company code, plant, storage location. MRP controller and production scheduler are not in the game. | 82–89 |
| 2 | MRP per plant? | **Confirmed**. MRP areas are an option, not in the game. | 17, 271 |
| 3 | A storage location for production and one for purchasing? | **Simpler**: SAP has both fields, the game has one location per material. | 444 |
| 4 | Where the planning settings live | **Confirmed**: MRP views of the material master, per plant. | 96–97 |
| 5 | Routing separate from the bill of material | **Confirmed**. Here a master recipe takes the place of the routing, see 7. | 91–92 |
| 6 | What links them | **Confirmed**: production version, with dates and lot sizes. | 145 |
| 7 | Master recipes and resources in process industry? | **Fixed**: the plant makes medicine and shows process orders, master recipes with phases, and resources. It showed production orders, routings and work centers. Control recipes, instruction sheets and process messages are missing. | 65, 70–72 |
| 8 | Supplier price and delivery time | **Confirmed**: purchasing info record. | 277 |
| 9 | Which supplier is allowed | **Confirmed**: source list. | 273, 318 |
| 10 | Business partner for customers and suppliers | **Not in the book** (S/4HANA). | |

## Demand

| # | Question | Result | Page |
|---|---|---|---|
| 11 | Forecast as planned independent requirement | **Confirmed**. | 205, 221 |
| 12 | Which planning strategy | **Fixed**: the game behaves as strategy 40, planning with final assembly, and now says so. It is not make-to-stock (10), where sales orders do not change the plan. | 211–215 |
| 13 | Order in which the forecast is used up | **Confirmed**: own day, backward, then forward (consumption mode 2). Forward before backward (mode 4) is not in the game. | 215–216 |
| 14 | Make-to-order | **Fixed**: planning strategy 20 on a finished product. Each sales order is planned on its own without forecast, its stock is sales order stock, and components are planned for stock (individual/collective 2). Strategy 50 is there too: the forecast that is left has planned orders in a planning segment, which cannot be converted and only order the parts. | 212–217 |
| 15 | Schedule lines of a sales order | **Not in the book**. | |
| 16 | When a sales order is on time | **Not in the book**. | |

## MRP

| # | Question | Result | Page |
|---|---|---|---|
| 17 | Net requirements | **Confirmed**, apart from stock in quality (see 52). | 265 |
| 18 | Order of planning | **Confirmed**: by low-level code. | 266 |
| 19 | Safety stock in MRP | **Confirmed**: planned as a requirement. It does not count against the availability check. | 244 |
| 20 | What triggers VB | **Confirmed**: stock plus open receipts below the reorder point. | 251–254 |
| 21 | How much VB orders | **Confirmed**: the shortfall, then the lot rules. | 253–254 |
| 22 | What M0 is | **Fixed**: master production scheduling. The label now says "Master plan". | 248 |
| 23 | Lot-size keys EX, FX, WB, MB | **Confirmed**. Daily (TB), up to maximum stock (HB) and splitting (FS) are not in the game. | 231 |
| 24 | Due date of a weekly lot | **Confirmed**: first day of need. | 232 |
| 25 | Smallest, largest, rounding | **Confirmed**: for lot-for-lot and period lots, not for fixed lots. | 238 |
| 26 | Safety time in workdays | **Confirmed**. The option "independent requirements only" is not in the game. | 244–245 |
| 27 | Shortage inside the time fence | **Confirmed** for firming type 1. Types 2 to 4 are not in the game. | 278–279 |
| 28 | Fence on the first MRP run | **Different, on purpose**: SAP applies it on every run. The game plans day 1 freely, or the month would start with no supply. | 278 |
| 29 | Can MRP change a firmed order? | **Confirmed**: no. | 284 |
| 30 | Procurement types E, F, X | **Confirmed**, with in-house as the default for X. | 280 |
| 31 | Delivery time in calendar days | **Confirmed**, but the book says workdays on page 277. Calendar days kept (own knowledge). | 273 |
| 32 | How a quota splits | **Different** (own knowledge): SAP gives a whole order to one supplier and evens out over time. The game splits every order. | 491 |
| 33 | MRP ignores capacity | **Confirmed**. | 232 |

The ledger now opens with SAP's stock/requirements list. The book (pages 265–266 and 284–289) confirms: one row for
each element with its date, a receipt as plus and a need as minus, the available quantity after each row, safety stock
as a row of its own, rows for the time fence and the replenishment lead time, a switch to totals per day, an asterisk
for a firmed proposal, and the numbers of the exception messages 06, 07, 10, 30, 56 and 96.

Own knowledge: the short names of the elements, the messages 15 and 20, and the code MD07. The colours of the
overview are the game's own rule; in SAP every company sets them. Message 25, excess stock, is not shown. After every
replan the list agrees with the planner's own balance, which a test checks.

## Orders and shop floor

| # | Question | Result | Page |
|---|---|---|---|
| 34 | Planned order after conversion | **Fixed**: it is deleted. The process order keeps its number. | 358 |
| 35 | Requisition after the purchase order | **Not in the book**; it stays (own knowledge). | |
| 36 | Production order statuses | **Fixed**: they build up, for example REL PCNF GMPS MACM PDLV, then REL CNF GMPS MACM DLV. An order closed short shows TECO in place of REL (own knowledge). The game leaves out PRC and SETC, which every order would have. The game releases at creation, which SAP can be set to do, so CRTD does not show. | 435–458 |
| 37 | Availability check at release | **Fixed**: every released order is checked against stock and open orders, less what orders released before it were promised. It shows MACM or MSPT, and there is a missing parts list (CO24). The game releases in any case; SAP can be set to refuse or to ask. | 379–388 |
| 38 | When the reservation is created | **Confirmed**: with the order. | 438 |
| 39 | Confirmation per operation or order | **Confirmed**, per order is allowed; per operation is usual. A recipe has one operation with one phase unless you add more. | 447–450 |
| 40 | Backflush | **Confirmed**: an option, and what the daily posting amounts to. | 444 |
| 41 | Automatic goods receipt | **Confirmed**: an option. | 455 |
| 42 | Scrap on the confirmation | **Confirmed**. | 447 |
| 43 | TECO and open reservations | **Confirmed**: deleted. The reservation now shows that. | 457 |

## Stock, quality, delivery, buying

| # | Question | Result | Page |
|---|---|---|---|
| 44 | Movement for scrap from quality stock | **Fixed**: 553, not 551 (own knowledge). | |
| 45 | Customer return | **Not in the book**; 653 kept (own knowledge). | |
| 46 | Receipt from another plant | **Fixed**: a stock transport order, received with 101. It was shown as a 301 transfer. | 309–311 |
| 47 | Picking to a dock as 311 | **Not in the book**; one common setup (own knowledge). | |
| 48 | Does a reservation lower unrestricted stock? | **Fixed**: no. Stock drops at goods issue. | 230, 440 |
| 49 | Which batch first | **Confirmed**: oldest first is one possible strategy. | 472, 477 |
| 50 | When the inspection lot is created | **Not in the book**; SAP usually does it at goods receipt (own knowledge). | |
| 51 | Usage decision | **Not in the book**. | |
| 52 | Stock in quality and MRP | **Different, on purpose**: SAP's MRP counts it at once, the game from its release date. | 263, 265 |
| 53 | One delivery for several orders | **Not in the book**. | |
| 54 | When goods issue is posted | **Not in the book**. | |
| 55 | What the availability check counts | **Confirmed**: stock and planned receipts, safety stock included. | 244, 386 |
| 56 | Supplier invoice | **Not in the book**; usually entered by hand, the game writes it from the receipt (own knowledge). | |

## Costs and finance

| # | Question | Result | Page |
|---|---|---|---|
| 57 | Ledger posting of a goods movement | **Fixed**: every movement that changes a value posts a journal entry. | 440, 453 |
| 58 | Settlement of a production order | **Fixed**: the balance of a complete order goes to a price difference account. SAP settles at the end of the month, the game at once. | 456–457 |
| 59 | Valuation price | **Fixed**: a standard price for what is made here, a moving average price for what is bought. | 457 |
| 60 | Standard cost | **Fixed**: a cost estimate adds up the materials and the hours of the recipe at the prices of the cost center. | 38–39, 125 |

Own knowledge, because neither source has it: the kinds of journal entry, the keys that find an account (BSX, GBB,
PRD, WRX), the valuation classes, work in process at the end of the month, and the finance transactions. The account
numbers are made up. Overhead rates, variance categories, payments, taxes and credit memos are missing.

## Transaction codes

Every quantity now has a batch, as in SAP's batch management: a batch master record for a material (S4210 pages
294–295), a where-used list both ways, and for a process order a batch record with the data of its making
(pages 70–72 and 472 of the book). Components are taken from the batch that was free to use first. SAP follows whole
batches, so a recall takes more than the game's piece-by-piece trace finds. Own knowledge: the codes MSC3N and COEBR,
and the tables MCH1 and MCHA. The game has no signature on the record, no shelf life and no batch classification.

Goods issue and confirmation can be posted by hand (Release tab). The book (page 72) gives this order of steps for a
process order: the components are withdrawn and their goods issue is posted, the product is made, the quantities are
confirmed to the order, the product is stored and the goods receipt is posted. Own knowledge: the codes MIGO and COR6N,
movement 262 for a return, and that the hours are charged with the confirmation.

The book confirms these codes of the game: CM01, CM21, MC81, MD01, MD04, MD05, MD12, MD43, MD61, MM02 and MMBE. The
planning board now shows CM21, the book's code; it showed CM25.

For production orders the book has CO02, CO14 and CO40. The game shows the codes for process orders (COR2, COR3,
COR7, CORT), master recipes (C203) and resources (CRC3), with order category 40 and control key PI01: all own
knowledge.

The book lists the create and change codes for some screens (CA01/CA02, CS01/CS02, CR01/CR02, CO01/CO02), and the
game shows the display code (…03). Its sales, purchasing, quality and maintenance codes are outside this book.

## Where the book looks wrong

- Page 380 names the statuses of the availability check in German: NMVP, MABS and FMAT. A picture on page 454 shows
  the English MACM. MSPT is own knowledge.
- Pages 457–458 name the statuses TCMP and CMPL. SAP's English system statuses are TECO and CLSD (own knowledge).
- Page 448 writes CONF for the final confirmation; the status is CNF.
- Pages 273 and 277 disagree on whether delivery time counts calendar days or workdays.

Any of these can also be a misreading of the scan.

# S/4HANA: 40 points

Checked against the participant handbook of SAP course S4210, *Basic Data for Manufacturing and Product
Management*, course version 12. It covers master data and scheduling, not finance, buying or delivery.

**Result:** 14 confirmed, 14 wrong or not shown and now fixed, 3 simpler or different, 9 missing.

## Organisation

| # | Point | Result | Page |
|---|---|---|---|
| 61 | Client: the highest level, three digits | **Fixed**: now shown. | 7 |
| 62 | Company code: four characters, its own accounts | **Confirmed**. | 8 |
| 63 | Controlling area: holds one or more company codes | **Fixed**: now shown. | 8 |
| 64 | Stock is valued per plant when products are costed | **Confirmed**: one plant, one value per material. | 8 |
| 65 | Purchasing organisation and purchasing group | **Fixed**: now on requisitions and purchase orders. | 9–10 |
| 66 | Sales area: organisation, channel and division; each sales document has one | **Fixed**: now on sales orders, deliveries and bills. | 11 |
| 67 | Shipping point: every delivery leaves from one | **Fixed**: now on deliveries. | 11 |
| 68 | Storage location: four characters, unique in its plant | **Confirmed**. | 286–287 |
| 69 | MRP areas | **Missing**. | 289–291 |

## Material master and bill of material

| # | Point | Result | Page |
|---|---|---|---|
| 70 | Finished products (FERT) are made, never ordered by purchasing | **Fixed**: the game let you buy packs. | 29 |
| 71 | Raw materials (ROH) are always bought | **Fixed**: the game let you make the broth, which it only buys. | 29 |
| 72 | Semifinished products (HALB) can be made or bought | **Confirmed**. | 29 |
| 73 | What is made in-house has procurement type E or X | **Confirmed**. | 12 |
| 74 | The material master is divided into views and tables | **Fixed**: "Master data" shows the views with table and field. | 24–26 |
| 75 | Material status that locks a material | **Missing**. | 51–52 |
| 76 | Bill of material: header with base quantity, items of one level | **Confirmed**. | 13 |
| 77 | Usage: a bill of material for production | **Confirmed**. | 70–71 |
| 78 | The low-level code gives the order of planning | **Confirmed**. | 71–72 |
| 79 | Component scrap raises the need for that component only | **Fixed**: it did, under another name. | 219 |
| 80 | Assembly scrap and operation scrap | **Missing**. | 219–220 |
| 81 | Phantom assemblies | **Missing**. | 171–173 |
| 82 | Co-products and by-products | **Missing**. | 174–176 |
| 83 | Components that run out, alternative components | **Missing**. | 177–182 |
| 84 | Change numbers | **Missing**. Only versions have dates. | 88–92 |

## Work center, routing and production version

| # | Point | Result | Page |
|---|---|---|---|
| 85 | Standard values of an operation: setup, machine, labor | **Confirmed**. | 117 |
| 86 | A work center belongs to one cost center at a time | **Fixed**: now shown. | 124 |
| 87 | Pooled capacity: people that several lines share | **Confirmed**: the crew of the plant. | 126–128 |
| 88 | A production order needs a production version | **Fixed**: every order now names its version. | 150 |
| 89 | The version that fits the lot size is taken | **Fixed**: MRP can now choose it by date and lot size. | 143, 151 |
| 90 | Components without an operation go to the first one | **Confirmed**: an order needs all of them at its start. | 144 |
| 91 | The order copies operations, work centers and control keys | **Confirmed**. | 137 |
| 92 | Alternative sequences | **Simpler**: only hand packing in place of the packing line. | 201–203 |
| 93 | Process industry uses master recipes | **Fixed**, see 7. | 135 |

## Scheduling

| # | Point | Result | Page |
|---|---|---|---|
| 94 | Dates from in-house production time or delivery time | **Confirmed**: scheduling "Basic". | 209–210 |
| 95 | Lead-time scheduling: dates from the operations | **Confirmed**: scheduling "Routing". | 209–210 |
| 96 | Planned orders load the lines only with lead-time scheduling | **Different**: the game always shows the load. | 210 |
| 97 | Floats before and after production | **Missing**. | 211–212 |
| 98 | Parts of an operation: queue, setup, processing, teardown, wait | **Simpler**: setup, processing and wait. Queues arise in the run. | 212–213 |
| 99 | Wait time does not follow the factory calendar | **Fixed**: the plan counted eight hours of waiting as a day, so one day became three. | 213 |
| 100 | Splitting, overlapping and shortening of operations | **Missing**. | 214–216 |

## Found on the way

- Stock reserved by hand had no document. It now has a reservation and a goods issue with movement 201, to a cost
  center (own knowledge).
- A batch taken back after its release was received a second time, with 101. Now only 322 is posted.
- The table and field names under "Master data" are own knowledge; the handbook names only the tables.
