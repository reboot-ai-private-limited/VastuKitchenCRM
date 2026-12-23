# Proposals (Module 2)

Proposals are generated **inside the software** (not uploaded PDFs). 2D/3D designs remain in AutoCAD/Maya. **No server-side PDF:** a proposal is a public web page with a print stylesheet; "Download PDF" is the browser's Save-as-PDF. Nothing heavy runs on the server.

## What a proposal holds
- `number` — a proposal is `VK-PR-<NAME>-<letter>` (`VK-PR-RAHULSHARMA-A`, `-B` … `-Z`, `-ZA` …); a second customer of the same name is `VK-PR-RAHULSHARMA-1-A`. A brochure is `VK-BR-<year>-<0001>`. Numbers issued earlier are unchanged.
- `productTypes` — one or more product types (Settings → Product types), taken from the lead's interests unless chosen. Editable after sending.
- `convertedAt` — set on the last proposal sent before the lead was won; removed if an Admin takes Won back. The list filters by it ("Won"), by type and by date (India days).
- Link to the lead, plus a **snapshot** of the customer (name, phone, city, site address) so later lead edits never alter a proposal the customer already saw.
- A **flat list of items**: title, optional description, quantity, unit price (whole rupees). Flat discount. No GST line — the default terms say prices exclude taxes.
- `notes`, `terms` (the default comes from the **`proposals.defaultTerms` setting**, editable per proposal; changing it does not touch existing proposals), optional `validUntil`. The company block (name, tagline, address, phone) also comes from settings.
- `status`: `DRAFT` → `SENT`. Seen tracking: `firstSeenAt`, `lastSeenAt`, `seenCount`.

## Rules
- **Drafts are editable; a sent proposal is frozen.** To change a price, **Duplicate** it into a new draft (new number, new link). The customer always sees exactly what was sent.
- Access: Admin, or the Sales person who may access the lead (checked through the leads module, so the "own leads only" rule lives in one place).
- A lead can have many proposals.

## Sending
`POST /proposals/:id/send` marks it sent, moves the lead to **Proposal Sent** (unless it is already Won/Lost), logs it on the lead timeline, and returns the public URL plus a prefilled **`wa.me`** link (customer's number + message). The app opens that link ([ADR-0004](../adr/0004-whatsapp-wa-me.md)). Sending again returns the **same** link and changes nothing.

The public link is an unguessable token stored as-is (it must be resendable unchanged); it shows one proposal only.

## Seen tracking
- `GET /public/proposals/:token` returns the page data and **records nothing** — WhatsApp (and other chat apps) fetch links to build previews, which would otherwise mark every proposal "seen" the moment it is sent.
- The customer's browser then sends `POST /public/proposals/:token/seen` after the page renders. Crawlers do not run JavaScript, and known bot user agents are ignored too.
- The sales person previews through the logged-in `GET /proposals/:id`, which never counts.
- **First view only:** sets `firstSeenAt`, writes "proposal seen" on the lead timeline and emits a `proposal.seen` event. The notifications module turns that into the in-app alert ("Brochure seen" or "Proposal seen") for the sender and the lead's owner; later views only bump `lastSeenAt` and `seenCount`. Staff opening the link while signed in never count.
- **Sent:** the first send emits `proposal.sent`; the lead's owner is told when someone else sent it. A resend is silent.
- **Admins** get neither alert unless Settings → Proposals → "Tell Admins when…" is switched on (two switches, off by default).

## Public page content
Company block (name, tagline, address, company phone), proposal number and date, customer name, items with line totals, subtotal / discount / total, notes, terms, validity, and the **name** of the sales person who sent it. No lead ids, no staff phone numbers, no other customers' data. An expired proposal is still viewable with a notice.

## Reminders (with the notifications module)
Unseen 2 days after sending; seen but lead status unchanged for 2 days; stagnant status — using `sentAt`, `firstSeenAt` and the lead's `statusChangedAt` ([notifications-and-cron](../03-architecture/notifications-and-cron.md)).

## Out of scope
GST/tax lines, customer Accept button (the sales person moves the status), e-signature, payments, item catalog/templates, server-side PDF.

## Cubicle quotations

- **Price lists** (Settings → Cubicle price lists, Admin): one per country and type (All/B2B/B2C): prices, board thickness add-ons (prices are for 12 mm), extras, its terms (one per line) and spare parts. Separately, the choices offered on a line (board colour, hardware colour, any others) with optional pictured options. Seeded with India, Bhutan B2B and Bhutan B2C from the company's estimate sheet.
- **Removing:** on a quotation every line, extra, choice, specification and term can be edited or removed; a one-off field can be added to a line.
- **Builder:** New proposal → Quotation builder → for Normal or Cubicle. The country picks the list. Item names are suggested without prices; the price fills in on pick. Each line has its own thickness, extras and choices (any value can be typed), and is saved as part of the line's name and details.
- A quotation with `cubicle` set prints and shows as **Vaastu Cubicles**. It keeps its own prices.
- **Existing customers:** "New proposal" on the customer page restarts their lead if needed.
- Setup once per environment: `pnpm --filter @vastu/api setup:cubicle` (report), then `--yes`.
- **Phone app:** builds cubicle quotations the same way (the line rules are shared, `cubicleLines.ts`). Price lists and choices are edited on the web only.
