# Boricart order workflow release (review branch)

## Scope
Owner-only order creation and CSV import, order search/status filters, timestamped notes and status history, controlled staff roles (closers and delivery agents see only assigned orders), follow-up time, and manually verified payments. Real order data is never committed. No new customer messages, ads, pixel events, inventory reservations, checkout, or changes to current Sniper forms.

## Release gates
1. Back up the existing deployed source and D1. Do not overwrite a newer live catalog using this checkout.
2. Review and merge the CRM patch into the latest source. Apply additive migration `0005_crm_workflow.sql` to an isolated staging D1 first.
3. Build the catalog release via `bash scripts/build-catalog-release.sh`. Configure `ENABLE_CRM_WORKFLOW=true` on the protected deployment only; keep native checkout and live tracking off. Validate owner authentication, unauthorized requests, staff-access boundaries, customer-data no-store headers, order capture and save flow using synthetic records. Do not put genuine records on staging.
4. Only after those checks, apply the migration to the intended production D1 and deploy the merged release. Verify permissions and existing live storefront/WordPress forms. Leave existing Sniper forms and ads unchanged.
5. Sign in as owner, open Admin > Orders > Import Sniper CSV. Upload the private migration CSV, validate, check count and amount, import, then reload and reconcile by original external order IDs. Duplicate IDs are refused. The current source records have no verified payments; keep them unpaid.
6. Verify authorized owner can update status/comments. Provision individual staff accounts only after confirming their identity and authorization.
7. Keep Sniper running and periodically import new real orders manually until an authenticated automatic integration is separately validated.

Rollback: disable ENABLE_CRM_WORKFLOW, redeploy the known prior release if necessary; preserve the order records and history tables. Do not delete customer data or revert the D1 schema blindly.

## Tests
`npm run lint`, `node --import tsx scripts/crm-workflow-test.ts`, `node --import tsx scripts/catalog-release-test.ts`, `node --import tsx scripts/cloudflare-d1-staging-test.ts`, and `bash scripts/build-catalog-release.sh`.
