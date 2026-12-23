# Stocks

A lean stock ledger: what materials are on hand, what came in, what went out, and what is running low. Admin and Office only; every route is gated in `stocks.route.ts`.

## Items
Name, optional category, a unit (`pcs`, `sheet`, `kg`, `m`, `ft`, `box`, `set`, `litre`), a **low-stock level**, and the current quantity. Adding an item can record the amount in stock now as an opening `IN` line. Items are archived, never deleted, so history stays readable; an archived item takes no new movements until restored.

**Level:** `OUT` at zero, `LOW` at or below the low-stock level, otherwise `OK`.

## Movements (append-only)
| Type | Quantity means | Effect |
|---|---|---|
| `IN` | amount received | adds |
| `OUT` | amount used or issued | subtracts; refused with `409` if more than is in stock |
| `ADJUST` | the counted total | sets the balance; the line stores the signed difference |

Every line keeps the balance after it, who recorded it, and an optional note (for example the project it went to). The balance change is one atomic update, so two people acting at once can never push stock below zero. A movement sent with a `requestId` is counted once, however often it is retried.

## API
`GET /stocks/summary`, `GET|POST /stocks/items`, `PATCH /stocks/items/:itemId`, `GET|POST /stocks/items/:itemId/movements`.

## Not in v1
Vendors, purchase orders, costs and values, tagging stock-out to a project, low-stock notifications.

## Warehouse

Stock, Receipts, Deliveries, Internal moves and Racks are their own sidebar group at `/warehouse/*`, with no prices. They open with the **Warehouse** permission or with **Stocks** (Settings → Roles & permissions; the matrix is per role). Edit: receive, deliver, move stock, cancel a receipt or delivery. Counting, products, orders and vendors stay with Stocks.

## Orders made from a project

A BOQ marks its sales and purchase orders (`source: BOQ`) and fills the purchase order's customer and project. A hand-made purchase order may carry a customer and project as a label; it reserves nothing. Older orders are marked by `apps/api/src/scripts/backfill-order-source.ts` (dry run unless `--apply`).

## Charges, and the customer on an order

Purchase and sales orders take up to 20 **charges** (installation, delivery, anything that is not a product): a name, an amount in whole rupees and a GST %. They add to the total and print on the order and its downloads, and never touch stock, receipts or deliveries. A partly delivered (or received) order counts them in full once anything has moved. An order still needs at least one product.

A sales order needs a customer record. The customer picker on both orders can add a new customer (Customers **Edit** permission). Whoever adds a customer owns them, Back office included; the Sales leader or an Admin can hand them on.
