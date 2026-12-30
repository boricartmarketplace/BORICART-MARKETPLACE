# Boricart private sales CRM

The independent Cloudflare Pages project is `boricart-crm`. Its URL is https://boricart-crm.pages.dev/. It does not replace the marketplace website, WordPress landing pages, or Sniper forms.

## Rebuild and deploy
Run `npm run lint`, `node --import tsx scripts/crm-workflow-test.ts --standalone`, and `bash scripts/build-crm-standalone.sh`. Upload the **contents** of dist-crm (not the parent folder) to the existing CRM project as a new deployment. The artifact contains no customer records. Preserve runtime configuration and existing D1 data. Verify `/` loads the login screen, `/api/admin/crm/orders` returns 401 for an anonymous request, `/_worker.js` and `/api/orders` are 404, and the owner can see existing order history.

The project uses its own D1 database `boricart-crm-orders-db`, bound as DB; it must never use the catalog or staging database. The schema uses orders, staff_admins, audit_logs and the tables from migration 0005. `ENABLE_CRM_WORKFLOW=true`, `FIREBASE_PROJECT_ID` and `ROOT_ADMIN_EMAIL` are set in the Pages production configuration, with fail-closed enabled. The exact CRM host is authorized in existing Firebase authentication. Do not commit environment secrets or exported real orders.

## Daily use
Sign in as owner, view orders, open any record to update status, add timestamped comments, set next follow-up or assign staff. Payment received must be verified by the owner; an order request is never counted as paid revenue. Add closers and agents by their verified Google email with Manage staff only after confirming they are authorized. They see assigned orders only. Import new genuine Sniper orders using the CRM's CSV template, preserving original IDs, original local time (WAT) and unpaid status. Import is idempotent: existing external IDs are not duplicated. Abandoned carts, test requests, and deleted records are not orders to dispatch.

## Owner finance and date filters
Migration 0006 adds the separate expense ledger. Only the configured root owner email with verified owner role can use finance APIs. Staff roles cannot view, infer from order APIs, or mutate the ledger. All order filters operate in WAT and can be combined with workflow stage and payment status. Financial date filters use order creation, actual recorded payment date, and actual expense date for the respective metrics. No estimated expenses or unverified collections are synthesized. Record each actual expense once, including advertising spend; void corrections preserve original entries and reasons. Recorded net cash result is collections minus recorded expenses, not final profit until all expenditures and refunds are entered.
