# WhatsApp inbox acceptance checklist

- [ ] Confirm provider contract and complete a test-number round trip.
- [ ] Store one inbound message and display it once after replay and reload.
- [ ] Verify staff visibility, unmatched contacts and per-user unread state.
- [ ] Send one reply safely through double-click, timeout and retry.
- [ ] Verify real receipts, search, paging and refresh across two browsers.
- [ ] Complete pilot, existing-sender regression checks and rollback rehearsal.

# WhatsApp live chat, media and template send (branch `whatsapp`)

Plan: `docs/superpowers/plans/2026-12-03-whatsapp-crm-live-chat.md`. Verification script: `docs/whatsapp-pilot-release.md` section 5.

- [x] Provider client: templates, header media, media download, error mapping (unit tested)
- [x] Template send into a chat and start a chat with any number (use-case + route tests)
- [x] Authorised inbound media proxy
- [x] Live SSE stream with single-use tickets and per-user access filtering
- [x] Resolve/reopen, status filter, lookup by phone
- [x] Web: live indicator, media, template dialog, filters, open-chat links
- [ ] You: run the end-to-end script against the real number (section 5, items 1-14)
- [ ] Deferred: notification on inbound message, create lead from an unknown number
