# ADR-0014: AWS S3 for file storage

**Status:** Accepted (supersedes ADR-0003; amends ADR-0010)

## Context
Cloudinary was the MVP store. We are moving to S3. All existing data was demo data, so nothing is migrated. CloudFront is not available on the account.

## Decision
- One **private** bucket per environment (`Block all public access` on). Objects are named `<STORAGE_ROOT_FOLDER>/<area>/<id>/<uuid>`.
- **Uploads** keep the ADR-0010 shape: the API signs a ticket, the app uploads straight to S3. The ticket is an S3 presigned POST policy: the key is fixed by the API, size is capped (`content-length-range`), photo tickets only accept `image/*`. S3 answers 204 with no body, so the ticket also carries `publicId` (the key) and the apps read it from there. Clients send the file's type as a `Content-Type` field before the file. The web uploads directly (bucket CORS), so the old `/uploads/relay` is gone; cancelling an upload (`DELETE /uploads`) stays.
- **Display** URLs are SigV4 presigned GET URLs, valid at least 6 hours. The signing time is rounded to the hour, so a URL is the same for every request within an hour and clients can cache it. Signing is hand-rolled (the port is synchronous) and tested against AWS's published example.
- **No resizing.** A thumbnail is the original photo, and a PDF has no preview; viewers offer open/download instead.
- The API's IAM user may only `PutObject`/`GetObject`/`DeleteObject` on its own bucket and `ListBucket`.

## Consequences
+ Private by default; HR documents are never reachable by a guessable URL.
+ No third-party image service to pay for or depend on.
− Big photos are served at full size (a client-side resize before upload is the cheap fix).
− A screen left open for more than 6 hours shows broken images until it refetches.
− Presigned URLs are not stable across hours, so caches refresh hourly.
