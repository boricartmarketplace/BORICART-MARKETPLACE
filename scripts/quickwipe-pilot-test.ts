import { runQuickWipePilotSuite } from '../server/quickwipePilotRunner';

async function main() {
  console.log('\n=== QuickWipe CRM Pilot Verification Suite (ISOLATED TEST STORAGE) ===\n');
  console.log('NOTE: Firestore emulator is unavailable in this workspace (Java missing).');
  console.log('Using real createBoricartApp + InMemoryTransactionalBackend. Zero live data, pixels, or WordPress touched.\n');

  const report = await runQuickWipePilotSuite();

  for (const check of report.checks) {
    const icon = check.passed ? 'PASS' : 'FAIL';
    console.log(`[${icon}] ${check.id} — ${check.title}`);
    console.log(`       ${check.evidence}`);
  }

  console.log(`\nSummary: ${report.passedCount}/${report.totalChecks} checks passed (${report.failedCount} failed).`);
  if (report.failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('QuickWipe pilot suite crashed:', err);
  process.exit(1);
});
