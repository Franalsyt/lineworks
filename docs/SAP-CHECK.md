# Lineworks against SAP: 60 questions

Checked against J. T. Dickersbach and G. Keller, *Production Planning and Control with SAP ERP*, Galileo Press,
2nd edition (SAP ERP 6.0). Page numbers are the printed ones. The book was read from a scanned text, so a code
in it can be misread.

The book is about SAP ERP, not S/4HANA. What exists only in S/4HANA (the `MATDOC` table, MRP Live, business
partners) is not covered by it.

**Result:** 31 confirmed, 7 wrong and now fixed, 7 simpler or different, 4 missing, 11 not in the book.

"Own knowledge" means the answer does not come from the book and has not been checked against SAP.

## Organisation and master data

| # | Question | Result | Page |
|---|---|---|---|
| 1 | Organisation units for production planning | **Confirmed**: company code, plant, storage location. MRP controller and production scheduler are not in the game. | 82–89 |
| 2 | MRP per plant? | **Confirmed**. MRP areas are an option, not in the game. | 17, 271 |
| 3 | A storage location for production and one for purchasing? | **Simpler**: SAP has both fields, the game has one location per material. | 444 |
| 4 | Where the planning settings live | **Confirmed**: MRP views of the material master, per plant. | 96–97 |
| 5 | Routing separate from the bill of material | **Confirmed**. | 91–92 |
| 6 | What links them | **Confirmed**: production version, with dates and lot sizes. | 145 |
| 7 | Master recipes and resources in process industry? | **Different**: a bottler would usually run process orders with master recipes. The game shows discrete production orders. | 65, 70–71 |
| 8 | Supplier price and delivery time | **Confirmed**: purchasing info record. | 277 |
| 9 | Which supplier is allowed | **Confirmed**: source list. | 273, 318 |
| 10 | Business partner for customers and suppliers | **Not in the book** (S/4HANA). | |

## Demand

| # | Question | Result | Page |
|---|---|---|---|
| 11 | Forecast as planned independent requirement | **Confirmed**. | 205, 221 |
| 12 | Which planning strategy | **Fixed**: the game behaves as strategy 40, planning with final assembly, and now says so. It is not make-to-stock (10), where sales orders do not change the plan. | 211–215 |
| 13 | Order in which the forecast is used up | **Confirmed**: own day, backward, then forward (consumption mode 2). Forward before backward (mode 4) is not in the game. | 215–216 |
| 14 | Make-to-order | **Missing**. | 212 |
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

## Orders and shop floor

| # | Question | Result | Page |
|---|---|---|---|
| 34 | Planned order after conversion | **Fixed**: it is deleted. The production order keeps its number. | 358 |
| 35 | Requisition after the purchase order | **Not in the book**; it stays (own knowledge). | |
| 36 | Production order statuses | **Fixed**: they build up, for example REL PCNF PDLV, then REL CNF DLV, with TECO when closed short. The game releases at creation, which SAP can be set to do, so CRTD does not show. | 435–458 |
| 37 | Availability check at release | **Missing**: SAP can check components and flag missing parts. | 379–387 |
| 38 | When the reservation is created | **Confirmed**: with the order. | 438 |
| 39 | Confirmation per operation or order | **Confirmed**, per order is allowed; per operation is usual. A routing has one operation unless you add more. | 447–450 |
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
| 57 | Ledger posting of a goods movement | **Missing**: every valued movement creates an accounting document. | 440, 453 |
| 58 | Settlement of a production order | **Missing**: the order's balance goes to a price difference account. | 456–457 |
| 59 | Valuation price | **Different**: SAP uses a standard or moving average price, the game the purchase price. | 457 |
| 60 | Standard cost | **Simpler**: SAP prices routing activities through cost centers. | 38–39, 125 |

## Transaction codes

The book confirms these codes of the game: CM01, CM21, CO02, CO14, CO40, MC81, MD01, MD04, MD12, MD43, MD61,
MM02 and MMBE. The planning board now shows CM21, the book's code; it showed CM25.

The book lists the create and change codes for some screens (CA01/CA02, CS01/CS02, CR01/CR02, CO01/CO02), and the
game shows the display code (…03). Its sales, purchasing, quality and maintenance codes are outside this book.

## Where the book looks wrong

- Pages 457–458 name the statuses TCMP and CMPL. SAP's English system statuses are TECO and CLSD (own knowledge).
- Page 448 writes CONF for the final confirmation; the status is CNF.
- Pages 273 and 277 disagree on whether delivery time counts calendar days or workdays.

Any of these can also be a misreading of the scan.
