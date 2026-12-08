# Accepted enquiry measurement

## What is counted

One contact enquiry durably inserted after required-field validation and the existing honeypot/fill-time checks. A database-unique per-submission UUID prevents retries from creating a second measured row or repeating notifications. The UUID identifies the form submission, not a person or browsing session. Known bot rejections, validation failures, thank-you-page visits and legacy fallback rows are excluded. This is an accepted-enquiry count, not proof every enquiry was human or qualified.

Notification status (`pending`, `sent`, `failed`) is separate from acceptance. A saved enquiry still exists in the staff enquiry inbox if its team email fails, so it remains counted and the failure appears in the report. Receipt email failure is logged separately and does not reject a saved enquiry. Staff should check the existing enquiry inbox as well as email.

## Attribution and privacy

The browser keeps a coarse source category and canonical public landing-page path in tab-scoped session storage for up to 30 minutes. On submission the server accepts only known public page paths and one of the fixed source categories. Query strings, fragments, campaign values, referring URLs, search terms and form contents never become measurement dimensions. No per-page telemetry request, visitor identifier or new third-party analytics service is introduced.

Sources: `google-search`, `bing-search`, `other-search`, `referral`, `direct`, `paid`, `email`, `social`, `unknown`. Google/Bing categories are inferred from referrers, not verified organic attribution. Known ad markers or paid `utm_medium` values override the referrer. Missing referrers, restricted storage, unrecognized search hosts and spoofed client data limit accuracy. No-JavaScript enquiries work and are counted, with unknown source and no landing page. Source data is not a reliable identity or security signal.

The privacy page discloses the tab storage, enquiry attribution and retention with enquiry records. Existing names, contact information and messages stay in the established enquiry record/email workflow. The aggregate report excludes those details.

## Reporting

`GET /api/admin/enquiry-metrics?days=28` requires the existing `x-admin-key` header. The allowed window is 1–90 rolling days, default 28. Days are grouped in America/Edmonton. Rows contain day, channel, landing path, a recognized topic label, accepted count, team notification sent count, failed count and pending count. Free-text legacy subjects are grouped as “Other enquiry”, never returned verbatim. The response is uncached.

Filter the four employer topic labels to measure employer enquiries separately from software, careers and other topics. The endpoint reports counts, not conversion rates: this release does not collect total visits. Continue using Search Console's aggregate query/landing-page reports separately; do not claim an exact search query generated an individual enquiry.

## Database and deployment

An additive, idempotent migration adds `submission_id`, `acquisition_channel`, `landing_path`, `accepted_at` and `notification_status` to the existing `enquiries` table, plus a unique index on `submission_id`. Old rows are untouched and excluded from the new totals. The migration runs before the server listens when `DATABASE_URL` is configured. Existing DB credentials must permit these ALTER/CREATE INDEX operations. `/api/admin/setup` runs it after the base schema; an operator can also run:

```sh
node scripts/migrate-enquiry-measurement.js
```

If migration or measured storage fails, the site logs `enquiry_measurement_migration_failed` or `enquiry_measurement_storage_failed`. It attempts the original enquiry insert and email path so enquiries can still reach the team. Such fallback records do not enter measured totals; persistent storage outages mean undercounting. Retry suppression is strongest with healthy database storage. Resend additionally receives per-submission idempotency keys (provider retention: 24 hours); ambiguous network failures can still require reconciliation.

The server logs `enquiry_storage_failed`, `enquiry_notification_failed`, `enquiry_notification_status_failed` or `enquiry_receipt_failed` for the corresponding operational failures, without form contents. If updating a notification status fails, a row can remain pending and needs staff reconciliation. There is no automatic retry worker in this release. Failed notifications can be followed up from the existing staff enquiry inbox.

## Validation

Run `npm run check` and `npm test`. The measurement suite covers concurrent retries, bot and invalid-input rejection, database and mail failures, no-JavaScript form IDs, report authorization/data minimization, attribution expiry and navigation, blocked storage and Resend idempotency options. Route tests use an isolated database/mailer double. A separate local PostgreSQL/WASM check verified the actual additive migration twice, concurrent insertion uniqueness, legacy-row exclusion, the report SQL and local date grouping. The local browser form also submitted and reset successfully with development mail handling. These checks do not contact production or prove production migration/delivery. Verify the actual migration, protected report and a controlled test enquiry after deployment before treating totals as operationally verified.
