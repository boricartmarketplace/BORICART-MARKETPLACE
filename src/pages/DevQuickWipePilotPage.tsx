import React, { useState } from 'react';
import { CheckCircle2, XCircle, Play, ShieldAlert, ArrowLeft, Copy, Check } from 'lucide-react';

interface PilotCheckResult {
  id: string;
  title: string;
  passed: boolean;
  evidence: string;
}

interface PilotReport {
  suite: string;
  ranAt: string;
  storageMode: string;
  firestoreEmulatorAvailable: boolean;
  liveTrackingDisabled: boolean;
  liveNotificationsDisabled: boolean;
  wholesaleCatalogUntouched: boolean;
  sp6Untouched: boolean;
  totalChecks: number;
  passedCount: number;
  failedCount: number;
  checks: PilotCheckResult[];
}

const SAMPLE_SIGNED_REQUEST = `{
  "externalOrderId": "WP-QW-TEST-0001",
  "customerName": "TEST DO NOT FULFIL - Sample Buyer",
  "phone": "08000000001",
  "state": "Lagos",
  "city": "Ikeja",
  "deliveryAddress": "1 Sample Street, Ikeja",
  "currency": "NGN",
  "items": [
    {
      "externalOfferKey": "quickwipe-premium-packs",
      "packageId": "qw-10-packs",
      "quantity": 1,
      "price": 32000
    }
  ],
  "utmSource": "facebook",
  "utmCampaign": "quickwipe_pilot_staging"
}`;

export const DevQuickWipePilotPage: React.FC<{ onNavigate: (page: string) => void }> = ({
  onNavigate,
}) => {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<PilotReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const runSuite = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/dev/quickwipe-pilot/run', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setReport(json as PilotReport);
    } catch (err: any) {
      setError(err?.message || 'Could not run QuickWipe pilot diagnostics.');
    } finally {
      setRunning(false);
    }
  };

  const copySample = async () => {
    try {
      await navigator.clipboard.writeText(SAMPLE_SIGNED_REQUEST);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
              DEV ONLY — ISOLATED TEST STORAGE — LIVE TRACKING & NOTIFICATIONS DISABLED
            </p>
            <p className="text-xs text-amber-800">
              This diagnostic view is only compiled in development builds and its API routes are
              unmounted when <code className="font-mono">NODE_ENV=production</code>. Zero live
              customer data, pixels, WordPress forms, wholesale catalog items, or SP6 are touched.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-5">
          <div>
            <button
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 mb-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to store
            </button>
            <h1 className="text-xl font-extrabold tracking-tight">QuickWipe CRM Pilot Diagnostics</h1>
            <p className="text-xs text-slate-600 mt-1">
              Runs the real Express intake, inventory, deposit, reschedule, auth & outbox checks on
              an isolated in-memory fixture (Firestore emulator unavailable in this workspace).
            </p>
          </div>
          <button
            onClick={runSuite}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Running Pilot Suite…' : 'Run Pilot Checklist'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-bold text-slate-500 uppercase">5 Packs Offer</p>
            <p className="text-lg font-extrabold mt-0.5">₦22,000</p>
            <p className="text-[11px] text-emerald-700 font-semibold">Free nationwide delivery</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-bold text-slate-500 uppercase">10 Packs Offer</p>
            <p className="text-lg font-extrabold mt-0.5">₦32,000</p>
            <p className="text-[11px] text-emerald-700 font-semibold">Free nationwide delivery</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-bold text-slate-500 uppercase">20 Packs Offer</p>
            <p className="text-lg font-extrabold mt-0.5">₦42,000</p>
            <p className="text-[11px] text-emerald-700 font-semibold">Free nationwide delivery</p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2 text-xs text-slate-700">
          <h2 className="font-bold text-sm text-slate-900">Confirmed Payment Term Rule</h2>
          <p>
            <strong>Lagos, FCT - Abuja, Rivers (Port Harcourt):</strong> Payment on Delivery (
            <code className="font-mono">cod_full</code>).
          </p>
          <p>
            <strong>All other states:</strong> Commitment deposit required (
            <code className="font-mono">deposit_required</code>). Amount stays{' '}
            <code className="font-mono">null</code> until manually confirmed — never invented or
            auto-charged, and never counted as full paid revenue.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-800">
            {error}
          </div>
        )}

        {report && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-extrabold">
                  Results: {report.passedCount}/{report.totalChecks} Passed
                </h2>
                <p className="text-[11px] text-slate-500">
                  Storage: {report.storageMode} • Ran at {new Date(report.ranAt).toLocaleString()}
                </p>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                  report.failedCount === 0
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {report.failedCount === 0 ? 'All Pilot Checks Passed' : `${report.failedCount} Failed`}
              </span>
            </div>

            <div className="space-y-2.5">
              {report.checks.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50 p-3"
                >
                  {c.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">
                      {c.id} — {c.title}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5 break-words">{c.evidence}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold">
              Sample Signed Intake Payload (POST /api/integrations/shopatboricart/orders)
            </h2>
            <button
              onClick={copySample}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="text-[11px] bg-slate-900 text-slate-100 p-4 rounded-xl overflow-x-auto">
            {SAMPLE_SIGNED_REQUEST}
          </pre>
        </div>
      </div>
    </div>
  );
};
