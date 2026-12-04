# Risks

| Risk | Impact | Mitigation |
|---|---|---|
| WhatsApp outside the 24-hour window needs an approved template; WA AGENT plan quota can run out (`402`) | Staff cannot message a customer | Send an approved template to reopen the chat; watch quota; `wa.me` stays as a manual fallback ([ADR-0013](../adr/0013-whatsapp-wa-agent-inbox.md)) |
| The live-update bus is per API process | Updates missed if the API is scaled to several instances | Run one instance, or add Redis pub/sub; the web falls back to polling automatically |
| Call-log access is Android-only and needs permission | Call tracking gaps | Sideloaded APK so no Play restrictions; manual outcome entry as fallback |
| Cron needs a persistent server | Reminders fail on Vercel | API hosted on our VPS (PM2/Docker), not Vercel |
| Scope creep ("Basecamp-like" everything) | Miss deadline | Follow [mvp-scope](../01-scope/mvp-scope.md); cut order in [roadmap](roadmap.md) |
| Push notifications (FCM + RN setup) eat time | Day 9 overrun | In-app notifications are baseline; push is cut item #1 |
| Real biometric (Hikvision) needs registration + LAN | Can't demo live | Simulated punches for MVP; real integration post-pricing |
| Cloudinary free-tier limits with unlimited photos | Uploads blocked | Fine for demo; plan S3 switch via storage interface |
| Missing client branding/proposal format | Rework | Generic clean template; swap branding later |
