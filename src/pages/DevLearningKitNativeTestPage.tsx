import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Play,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

interface NativeCheckResult {
  id: string;
  title: string;
  passed: boolean;
  evidence: string;
}

interface NativeLearningKitSuiteReport {
  suite: string;
  ranAt: string;
  storageMode: string;
  firestoreEmulatorAvailable: boolean;
  liveDataBlocked: boolean;
  liveTrackingDisabled: boolean;
  liveNotificationsDisabled: boolean;
  wholesaleCatalogUntouched: boolean;
  quickwipeUntouched: boolean;
  externalSp6Untouched: boolean;
  totalChecks: number;
  passedCount: number;
  failedCount: number;
  checks: NativeCheckResult[];
}

export const DevLearningKitNativeTestPage: React.FC<{
  onNavigate: (page: string, params?: Record<string, any>) => void;
}> = ({ onNavigate }) => {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<NativeLearningKitSuiteReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runTest = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/dev/learning-kit-native/run', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setReport(json as NativeLearningKitSuiteReport);
    } catch (err: any) {
      setError(err?.message || 'Failed to run native Learning Kit synthetic test.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-[#111111] py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-2xl border border-amber-300 bg-[#FFFBEB] p-4 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <p className="font-bold text-[#111111]">
              Development preview only · Isolated 2-in-1 Learning Kit draft test runner
            </p>
            <p className="text-neutral-700 leading-relaxed">
              This route is compiled only in development builds and returns 404 when{' '}
              <code className="font-mono">NODE_ENV=production</code>. Zero live catalog records,
              Firebase writes, WordPress/Sniper orders, pixels, or customer messages are touched.
            </p>
          </div>
        </div>

        <div className="bg-white border border-neutral-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-[#111111] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to store
            </button>
            <h1 className="text-xl font-bold tracking-tight">
              2-in-1 Learning Kit Draft Test (/dev/learning-kit-native)
            </h1>
            <p className="text-xs text-neutral-600 max-w-xl">
              Verifies strict non-discounted 1/2/3 kit pricing (₦25k / ₦50k / ₦75k), ₦0 nationwide
              delivery, address &amp; stock confirmation flag, fail-closed production lock, draft
              storefront exclusion, and zero magic copybook or fake review copy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('offer', { slug: 'learning-kit' })}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl border border-neutral-300 text-xs font-semibold text-[#111111] hover:bg-neutral-50 cursor-pointer"
            >
              Open /offers/learning-kit
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={runTest}
              disabled={running}
              className="inline-flex items-center gap-2 px-4 h-10 rounded-xl bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Running Learning Kit draft flow…' : 'Run Learning Kit draft test'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-white border border-neutral-200 rounded-xl p-4">
            <p className="text-neutral-500">1 Kit (2-in-1)</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">₦25,000</p>
            <p className="text-neutral-600 mt-0.5">Free nationwide delivery (₦0)</p>
          </div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4">
            <p className="text-neutral-500">2 Kits (No Discount)</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">₦50,000</p>
            <p className="text-neutral-600 mt-0.5">Free nationwide delivery (₦0)</p>
          </div>
          <div className="bg-white border border-neutral-200 rounded-xl p-4">
            <p className="text-neutral-500">3 Kits (No Discount)</p>
            <p className="text-lg font-bold tabular-nums mt-0.5">₦75,000</p>
            <p className="text-neutral-600 mt-0.5">Free nationwide delivery (₦0)</p>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800">
            {error}
          </div>
        )}

        {report && (
          <div className="bg-white border border-neutral-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
              <div>
                <h2 className="text-sm font-bold tabular-nums">
                  {report.passedCount}/{report.totalChecks} checks passed
                </h2>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Storage: {report.storageMode} · Firestore emulator available: no ·{' '}
                  {new Date(report.ranAt).toLocaleString()}
                </p>
              </div>
              <span className="text-xs font-semibold text-[#111111]">
                {report.failedCount === 0 ? 'All checks passed' : `${report.failedCount} failed`}
              </span>
            </div>

            <div className="space-y-2.5">
              {report.checks.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start gap-2.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5"
                >
                  {c.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-neutral-900 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111111]">
                      {c.id} · {c.title}
                    </p>
                    <p className="text-xs text-neutral-600 mt-0.5 break-words">{c.evidence}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
