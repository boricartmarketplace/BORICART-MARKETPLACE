/**
 * Scheduled retention cleanup runner for Boricart server-only storage.
 *
 * Intended to be invoked periodically (e.g., hourly/daily via Cloud Run Job or cron)
 * with ORDERS_STORAGE_BACKEND=firestore and production GCP/IAM credentials.
 *
 * Actions performed:
 *  1. Redacts contact fields (phone, whatsappNumber, customerName) on expired abandoned leads
 *     and removes them from the hashed phone suppression index.
 *  2. Hard-deletes abandoned lead tombstones whose contact data was purged more than
 *     HARD_DELETE_AFTER_DAYS ago (default: 30).
 *  3. Purges expired webhook replay nonces from webhook_nonces.
 *
 * Outputs summary counts only — NEVER prints customer PII or tokens.
 */
import { OrderStore } from '../server/orderStore';

async function main() {
  const hardDeleteAfterDays = Math.min(
    365,
    Math.max(1, Number(process.env.HARD_DELETE_AFTER_DAYS || 30))
  );
  const store = new OrderStore();

  if (store.backendMode === 'unconfigured_production') {
    console.error(
      'ABORT: Durable storage backend is not configured (ORDERS_STORAGE_BACKEND must be "firestore" in production).'
    );
    process.exit(1);
  }

  const nowMs = Date.now();
  const leadResult = await store.purgeExpiredAbandonedLeads(nowMs, hardDeleteAfterDays);
  const noncesPurged = await store.purgeExpiredNonces(nowMs);

  await store.appendAudit({
    at: new Date(nowMs).toISOString(),
    action: 'maintenance.scheduled_cleanup',
    actorRole: 'system_cron',
    outcome: 'ok',
    detail: `redacted=${leadResult.redactedCount} hardDeleted=${leadResult.hardDeletedCount} noncesPurged=${noncesPurged}`,
  });

  console.log(
    JSON.stringify({
      ok: true,
      backendMode: store.backendMode,
      hardDeleteAfterDays,
      redactedLeads: leadResult.redactedCount,
      hardDeletedLeads: leadResult.hardDeletedCount,
      noncesPurged,
    })
  );
}

main().catch((err) => {
  console.error('Retention cleanup failed:', err?.message || err);
  process.exit(1);
});
