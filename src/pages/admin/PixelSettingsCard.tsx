import React, { useState, useEffect } from 'react';
import {
  Activity,
  CheckCircle2,
  Play,
  Save,
  Zap,
  Sparkles,
} from 'lucide-react';
import { PixelSettings } from '../../types';
import {
  getRecentPixelEvents,
  subscribeToPixelEvents,
  FiredPixelEvent,
  trackPageView,
  trackSearch,
  trackContact,
  extractPixelId,
  initPixels,
} from '../../services/pixelService';

interface PixelSettingsCardProps {
  pixels?: PixelSettings;
  onChange: (updatedPixels: PixelSettings) => void;
  onSave?: (updatedPixels: PixelSettings) => Promise<void>;
  standalone?: boolean;
}

export const PixelSettingsCard: React.FC<PixelSettingsCardProps> = ({
  pixels,
  onChange,
  onSave,
  standalone = false,
}) => {
  const [localPixels, setLocalPixels] = useState<PixelSettings>({
    facebookPixelId: pixels?.facebookPixelId || '',
    facebookPixelEnabled: pixels?.facebookPixelEnabled ?? true,
    googleTagId: pixels?.googleTagId || '',
    googleTagEnabled: pixels?.googleTagEnabled ?? true,
    tiktokPixelId: pixels?.tiktokPixelId || '',
    tiktokPixelEnabled: pixels?.tiktokPixelEnabled ?? true,
    pinterestTagId: pixels?.pinterestTagId || '',
    pinterestTagEnabled: pixels?.pinterestTagEnabled ?? true,
    testMode: pixels?.testMode ?? false,
  });

  const [recentEvents, setRecentEvents] = useState<FiredPixelEvent[]>(getRecentPixelEvents());
  const [testFiring, setTestFiring] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [extractedNotice, setExtractedNotice] = useState<Record<string, string>>({});

  useEffect(() => {
    if (pixels) {
      setLocalPixels({
        facebookPixelId: pixels.facebookPixelId || '',
        facebookPixelEnabled: pixels.facebookPixelEnabled ?? true,
        googleTagId: pixels.googleTagId || '',
        googleTagEnabled: pixels.googleTagEnabled ?? true,
        tiktokPixelId: pixels.tiktokPixelId || '',
        tiktokPixelEnabled: pixels.tiktokPixelEnabled ?? true,
        pinterestTagId: pixels.pinterestTagId || '',
        pinterestTagEnabled: pixels.pinterestTagEnabled ?? true,
        testMode: pixels.testMode ?? false,
      });
    }
  }, [pixels]);

  useEffect(() => {
    const unsubscribe = subscribeToPixelEvents(() => {
      setRecentEvents(getRecentPixelEvents());
    });
    return () => unsubscribe();
  }, []);

  const updateField = (field: keyof PixelSettings, val: any) => {
    const updated = {
      ...localPixels,
      [field]: val,
    };
    setLocalPixels(updated);
    onChange(updated);
  };

  const handlePixelInput = (
    platform: 'facebook' | 'google' | 'tiktok' | 'pinterest',
    field: 'facebookPixelId' | 'googleTagId' | 'tiktokPixelId' | 'pinterestTagId',
    rawValue: string
  ) => {
    const isScriptPaste =
      rawValue.includes('<script') ||
      rawValue.includes('fbq(') ||
      rawValue.includes('gtag(') ||
      rawValue.includes('ttq.load(') ||
      rawValue.includes('pintrk(');

    const cleaned = isScriptPaste ? extractPixelId(platform, rawValue) : rawValue.trim();

    if (isScriptPaste && cleaned && cleaned !== rawValue.trim()) {
      setExtractedNotice((prev) => ({
        ...prev,
        [platform]: `Auto-extracted ID: ${cleaned}`,
      }));
      setTimeout(() => {
        setExtractedNotice((prev) => {
          const next = { ...prev };
          delete next[platform];
          return next;
        });
      }, 4500);
    }

    updateField(field, cleaned);
  };

  const handleSavePixels = async () => {
    if (!onSave) return;
    setIsSaving(true);
    try {
      const sanitized: PixelSettings = {
        ...localPixels,
        facebookPixelId: extractPixelId('facebook', localPixels.facebookPixelId || ''),
        googleTagId: extractPixelId('google', localPixels.googleTagId || ''),
        tiktokPixelId: extractPixelId('tiktok', localPixels.tiktokPixelId || ''),
        pinterestTagId: extractPixelId('pinterest', localPixels.pinterestTagId || ''),
      };
      setLocalPixels(sanitized);
      onChange(sanitized);
      await onSave(sanitized);
      initPixels(sanitized);
      setRecentEvents(getRecentPixelEvents());
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestFire = () => {
    setTestFiring(true);
    initPixels(localPixels);
    trackPageView('Admin Pixel Verification', '/admin/pixels');
    trackSearch('Boricart Test Product');
    trackContact('WhatsApp');
    setTimeout(() => {
      setTestFiring(false);
      setRecentEvents(getRecentPixelEvents());
    }, 400);
  };

  const installedCount = [
    localPixels.facebookPixelId?.trim() && localPixels.facebookPixelEnabled,
    localPixels.googleTagId?.trim() && localPixels.googleTagEnabled,
    localPixels.tiktokPixelId?.trim() && localPixels.tiktokPixelEnabled,
  ].filter(Boolean).length;

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-gray-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-[#D98200] flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h4 className="font-extrabold text-base sm:text-lg text-[#1F1F1F]">
                Meta, Google & TikTok Pixel Installation
              </h4>
              <span className="text-[11px] font-bold text-gray-600 tabular-nums">
                {installedCount} / 3 Core Pixels Active
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Paste your Pixel ID or full script code below. Every storefront visit, product view, and order conversion is tracked automatically.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleTestFire}
            disabled={testFiring}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Fire test events to verify your installed pixels"
          >
            <Play className="w-3.5 h-3.5 text-[#D98200]" />
            <span>{testFiring ? 'Testing...' : 'Test Fire Pixels'}</span>
          </button>

          {onSave && (
            <button
              type="button"
              onClick={handleSavePixels}
              disabled={isSaving}
              className="bg-[#F5A623] hover:bg-[#D98200] text-black font-extrabold text-xs px-5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Installing...' : 'Save & Install Pixels'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 3-Column Primary Ad Platform Installation Grid: Meta, Google, TikTok */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. META (FACEBOOK & INSTAGRAM) PIXEL */}
        <div className="p-5 rounded-2xl border border-gray-200 bg-gray-50/60 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#1877F2] text-white flex items-center justify-center font-black text-base">
                  f
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-gray-900">Meta Pixel</h5>
                  <span className="text-[11px] text-gray-500">Facebook & Instagram Ads</span>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer" title="Enable/Disable Meta Pixel">
                <input
                  type="checkbox"
                  checked={localPixels.facebookPixelEnabled}
                  onChange={(e) => updateField('facebookPixelEnabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#1877F2]"></div>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1.5">
                Meta Pixel ID (or paste Meta script)
              </label>
              <input
                type="text"
                placeholder="e.g. 148920192837465"
                value={localPixels.facebookPixelId || ''}
                onChange={(e) => handlePixelInput('facebook', 'facebookPixelId', e.target.value)}
                className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-[#1877F2] font-mono text-gray-900"
              />
              {extractedNotice.facebook && (
                <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{extractedNotice.facebook}</span>
                </p>
              )}
              <span className="text-[11px] text-gray-500 mt-1.5 block">
                Meta Events Manager &gt; Data Sources &gt; Pixel / Dataset ID.
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between text-[11px]">
            <span
              className={`font-bold flex items-center gap-1 ${
                localPixels.facebookPixelId?.trim() && localPixels.facebookPixelEnabled
                  ? 'text-emerald-700'
                  : 'text-gray-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {localPixels.facebookPixelId?.trim() && localPixels.facebookPixelEnabled
                ? 'Installed & Active'
                : 'Not Installed'}
            </span>
            <span className="text-gray-400">PageView, ViewContent, Purchase</span>
          </div>
        </div>

        {/* 2. GOOGLE TAG (GA4 / GOOGLE ADS) */}
        <div className="p-5 rounded-2xl border border-gray-200 bg-gray-50/60 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white border border-gray-200 text-[#EA4335] flex items-center justify-center font-black text-base">
                  G
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-gray-900">Google Tag</h5>
                  <span className="text-[11px] text-gray-500">Google Analytics 4 & Ads</span>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer" title="Enable/Disable Google Tag">
                <input
                  type="checkbox"
                  checked={localPixels.googleTagEnabled}
                  onChange={(e) => updateField('googleTagEnabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#EA4335]"></div>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1.5">
                Google Tag ID (or paste gtag script)
              </label>
              <input
                type="text"
                placeholder="e.g. G-XXXXXXXXXX or AW-XXXXXXXXX"
                value={localPixels.googleTagId || ''}
                onChange={(e) => handlePixelInput('google', 'googleTagId', e.target.value)}
                className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-[#EA4335] font-mono text-gray-900"
              />
              {extractedNotice.google && (
                <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{extractedNotice.google}</span>
                </p>
              )}
              <span className="text-[11px] text-gray-500 mt-1.5 block">
                Google Analytics Measurement ID (G-) or Google Ads ID (AW-).
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between text-[11px]">
            <span
              className={`font-bold flex items-center gap-1 ${
                localPixels.googleTagId?.trim() && localPixels.googleTagEnabled
                  ? 'text-emerald-700'
                  : 'text-gray-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {localPixels.googleTagId?.trim() && localPixels.googleTagEnabled
                ? 'Installed & Active'
                : 'Not Installed'}
            </span>
            <span className="text-gray-400">page_view, view_item, purchase</span>
          </div>
        </div>

        {/* 3. TIKTOK PIXEL */}
        <div className="p-5 rounded-2xl border border-gray-200 bg-gray-50/60 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#111111] text-white flex items-center justify-center font-black text-base">
                  T
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-gray-900">TikTok Pixel</h5>
                  <span className="text-[11px] text-gray-500">TikTok Ads Manager</span>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer" title="Enable/Disable TikTok Pixel">
                <input
                  type="checkbox"
                  checked={localPixels.tiktokPixelEnabled}
                  onChange={(e) => updateField('tiktokPixelEnabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-black"></div>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1.5">
                TikTok Pixel ID (or paste TikTok script)
              </label>
              <input
                type="text"
                placeholder="e.g. C1234567890ABCDEF"
                value={localPixels.tiktokPixelId || ''}
                onChange={(e) => handlePixelInput('tiktok', 'tiktokPixelId', e.target.value)}
                className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-black font-mono text-gray-900"
              />
              {extractedNotice.tiktok && (
                <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{extractedNotice.tiktok}</span>
                </p>
              )}
              <span className="text-[11px] text-gray-500 mt-1.5 block">
                TikTok Ads Manager &gt; Assets &gt; Events &gt; Web Events.
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between text-[11px]">
            <span
              className={`font-bold flex items-center gap-1 ${
                localPixels.tiktokPixelId?.trim() && localPixels.tiktokPixelEnabled
                  ? 'text-emerald-700'
                  : 'text-gray-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {localPixels.tiktokPixelId?.trim() && localPixels.tiktokPixelEnabled
                ? 'Installed & Active'
                : 'Not Installed'}
            </span>
            <span className="text-gray-400">ViewContent, CompletePayment</span>
          </div>
        </div>
      </div>

      {/* Optional Additional Platform + Debug Mode */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/40 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#E60023] text-white flex items-center justify-center font-black text-xs">
              P
            </div>
            <div>
              <span className="text-xs font-bold text-gray-900 block">Pinterest Tag (Optional)</span>
              <span className="text-[10px] text-gray-500">Optional extra tag ID</span>
            </div>
          </div>
          <input
            type="text"
            placeholder="Pinterest Tag ID e.g. 2612345678901"
            value={localPixels.pinterestTagId || ''}
            onChange={(e) => handlePixelInput('pinterest', 'pinterestTagId', e.target.value)}
            className="flex-1 text-xs bg-white border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-[#E60023] font-mono"
          />
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={localPixels.pinterestTagEnabled}
              onChange={(e) => updateField('pinterestTagEnabled', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-gray-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#E60023]"></div>
          </label>
        </div>

        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Activity className="w-4 h-4 text-[#D98200] shrink-0" />
            <div>
              <span className="text-xs font-bold text-gray-900 block">Console Debug Mode</span>
              <span className="text-[11px] text-gray-500">
                Log fired pixel events in browser console for QA verification.
              </span>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={localPixels.testMode}
              onChange={(e) => updateField('testMode', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-9 h-5 bg-gray-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#F5A623]"></div>
          </label>
        </div>
      </div>

      {/* Live Pixel Activity Stream */}
      {standalone && (
        <div className="space-y-2.5 pt-2">
          <div className="flex items-center justify-between">
            <h5 className="font-extrabold text-xs text-gray-900 uppercase tracking-wider">
              Session Pixel Event Verification Log
            </h5>
            <span className="text-[11px] text-gray-500 tabular-nums">
              {recentEvents.length} events recorded this session
            </span>
          </div>

          <div className="bg-[#18181B] text-gray-200 rounded-xl p-4 font-mono text-[11px] max-h-52 overflow-y-auto space-y-1.5">
            {recentEvents.length === 0 ? (
              <div className="py-4 text-center text-gray-400 text-xs">
                No pixel events fired in this session yet. Save your Pixel IDs and click "Test Fire Pixels" above to verify.
              </div>
            ) : (
              recentEvents.map((evt) => {
                const platformColor =
                  evt.platform === 'facebook'
                    ? 'text-blue-400'
                    : evt.platform === 'google'
                    ? 'text-red-400'
                    : evt.platform === 'tiktok'
                    ? 'text-cyan-400'
                    : 'text-rose-400';

                return (
                  <div
                    key={evt.id}
                    className="flex items-start justify-between gap-2 border-b border-gray-800 pb-1"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-gray-500 text-[10px] tabular-nums">[{evt.timestamp}]</span>
                      <span className={`font-bold uppercase ${platformColor}`}>[{evt.platform}]</span>
                      <span className="text-white font-semibold">{evt.eventName}</span>
                      {evt.data && (
                        <span className="text-gray-400 text-[10px] truncate hidden sm:inline">
                          {JSON.stringify(evt.data)}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-emerald-400 font-bold shrink-0">Fired</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
