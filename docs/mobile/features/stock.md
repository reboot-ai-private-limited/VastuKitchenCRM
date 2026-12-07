# Stock on the phone

For the mobile team. New in the app. Server behaviour: [docs/02-product/stocks.md](../../02-product/stocks.md). Types: `@vastu/contracts` (`stocks.ts`). Web reference: `apps/web/components/stocks/`. The server needs no changes.

## Who sees it

Whoever has the `stocks` section (by default Admin and Office, editable by the Admin). Read it from `GET /api/access/me`, which the app already calls; do not hard-code roles. View access shows the screens; **edit** access is needed to add, change or record. Without access, hide the menu entry (the server answers `403`).

## Where

An entry **Stock** in the More menu.

## Screens

**1. List**
- Top: three counts, **Items / Low / Out of stock**, from `GET /api/stocks/summary` (also returns `categories`).
- Search box, category filter, "Low only" switch.
- Row: name, category, quantity with unit, and a badge from `level`: `OK`, `LOW`, `OUT`.
- Row actions (edit access): **Stock in**, **Stock out**, **Recount**. Tap the row for history.

`GET /api/stocks/items?page=1&pageSize=20&search=&category=&lowOnly=false&includeArchived=false` → `{ items, page, pageSize, total, totalPages }`. Leave out empty `search` and `category`. `pageSize` is 100 at most; scroll to load more.

**2. Record (bottom sheet)**

`POST /api/stocks/items/:itemId/movements` → `{ item, movement }`

```json
{ "type": "OUT", "quantity": 4, "note": "Ghosh kitchen, site visit", "requestId": "<uuid>" }
```

| Button | `type` | `quantity` is |
|---|---|---|
| Stock in | `IN` | amount received |
| Stock out | `OUT` | amount used |
| Recount | `ADJUST` | the **new counted total**, not the difference |

`IN` and `OUT` need more than zero. Decimals are allowed. `note` is optional, 300 characters. Taking out more than there is gives `409`; show its `message` (`data.available` holds the stock left).

**Always send `requestId`** (8 to 64 characters, a UUID is fine). Make one per entry the user is saving, keep it for every retry of that entry, and make a new one when the quantity, note or type changes. Sending it again returns the first result and records nothing, so retrying after a dropped connection is safe. If the server answers `409` "still being saved", refetch the history.

The server remembers the last 50 per item, so do not queue movements offline for later: block the action without a connection.

**3. History**
`GET /api/stocks/items/:itemId/movements?page=1&pageSize=20`, newest first: type, quantity (signed for `ADJUST`), `balanceAfter`, note, `by.name`, date.

**4. Add or edit item**
- Add: `POST /api/stocks/items` `{ name, unit, category?, rate?, minLevel?, openingQuantity? }`
- Edit: `PATCH /api/stocks/items/:itemId` (any of `name, category, unit, rate, minLevel, archived`)
- `unit`: `pcs, sheet, kg, m, ft, box, set, litre`. `rate` is whole rupees.
- Items are archived, never deleted. An archived item takes no movements until restored.

## Test checklist
- [ ] A role without the section sees no Stock entry; view-only sees no action buttons.
- [ ] In, out and recount update the quantity, badge and counts.
- [ ] Taking out too much shows the server's message and changes nothing.
- [ ] Airplane mode: the action is blocked, and nothing is sent later by itself.
- [ ] Drop the connection while saving, then retry: the quantity moves once.
- [ ] Archive and restore an item; its history stays.

Not on the server, so do not build: vendors, purchase orders, stock value, tying stock-out to a project, low-stock alerts.
