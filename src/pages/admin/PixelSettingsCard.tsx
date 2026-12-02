import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  CheckCircle2,
  Play,
  Save,
  Zap,
  Sparkles,
  Globe,
  FileText,
  Package,
  Radio,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  AlertCircle,
} from 'lucide-react';
import {
  PixelSettings,
  PagePixelOverride,
  StorePagePixelKey,
  Product,
} from '../../types';
import {
  getRecentPixelEvents,
  subscribeToPixelEvents,
  FiredPixelEvent,
  trackPageView,
  trackViewContent,
  trackSearch,
  trackContact,
  extractPixelId,
  sanitizePagePixelOverride,
  resolveActivePixelsForContext,
  STORE_PAGE_PIXEL_DEFINITIONS,
  PixelScope,
  initPixels,
} from '../../services/pixelService';

interface PixelSettingsCardProps {
  pixels?: PixelSettings;
  onChange: (updatedPixels: PixelSettings) => void;
  onSave?: (updatedPixels: PixelSettings) => Promise<void>;
  products?: Product[];
  onSaveProduct?: (productData: Partial<Product> & { name: string }) => Promise<void>;
  standalone?: boolean;
}

type PixelManagerTab = 'global' | 'pages' | 'products' | 'monitor';

function normalizePixelSettings(pixels?: PixelSettings): PixelSettings {
  return {
    facebookPixelId: pixels?.facebookPixelId || '',
    facebookPixelEnabled: pixels?.facebookPixelEnabled ?? true,
    googleTagId: pixels?.googleTagId || '',
    googleTagEnabled: pixels?.googleTagEnabled ?? true,
    tiktokPixelId: pixels?.tiktokPixelId || '',
    tiktokPixelEnabled: pixels?.tiktokPixelEnabled ?? true,
    pinterestTagId: pixels?.pinterestTagId || '',
    pinterestTagEnabled: pixels?.pinterestTagEnabled ?? true,
    testMode: pixels?.testMode ?? false,
    allProductPagesPixels: pixels?.allProductPagesPixels
      ? {
          facebookPixelId: pixels.allProductPagesPixels.facebookPixelId || '',
          googleTagId: pixels.allProductPagesPixels.googleTagId || '',
          tiktokPixelId: pixels.allProductPagesPixels.tiktokPixelId || '',
          pinterestTagId: pixels.allProductPagesPixels.pinterestTagId || '',
          customEventName: pixels.allProductPagesPixels.customEventName || '',
          enabled: pixels.allProductPagesPixels.enabled !== false,
        }
      : {
          facebookPixelId: '',
          googleTagId: '',
          tiktokPixelId: '',
          pinterestTagId: '',
          customEventName: '',
          enabled: true,
        },
    pagePixels: pixels?.pagePixels ? { ...pixels.pagePixels } : {},
  };
}

function countOverridePixels(override?: PagePixelOverride): number {
  if (!override || override.enabled === false) return 0;
  return [
    override.facebookPixelId?.trim(),
    override.googleTagId?.trim(),
    override.tiktokPixelId?.trim(),
    override.pinterestTagId?.trim(),
  ].filter(Boolean).length;
}

function getScopeLabel(scope?: PixelScope): string {
  switch (scope) {
    case 'global':
      return 'ALL PAGES';
    case 'all_products':
      return 'ALL PRODUCTS';
    case 'page':
      return 'PAGE';
    case 'product':
      return 'PRODUCT';
    default:
      return 'GLOBAL';
  }
}

function isScriptSnippet(rawValue: string): boolean {
  return (
    rawValue.includes('<script') ||
    rawValue.includes('fbq(') ||
    rawValue.includes('gtag(') ||
    rawValue.includes('ttq.load(') ||
    rawValue.includes('pintrk(')
  );
}

export const PixelSettingsCard: React.FC<PixelSettingsCardProps> = ({
  pixels,
  onChange,
  onSave,
  products = [],
  onSaveProduct,
  standalone = false,
}) => {
  const [activeTab, setActiveTab] = useState<PixelManagerTab>('global');
  const [localPixels, setLocalPixels] = useState<PixelSettings>(() =>
    normalizePixelSettings(pixels)
  );

  // Per-product pixel drafts keyed by product.id
  const [productPixelDrafts, setProductPixelDrafts] = useState<
    Record<string, PagePixelOverride>
  >({});
  const [savingProductId, setSavingProductId] = useState<string | null>(null);
  const [savedProductNotice, setSavedProductNotice] = useState<Record<string, string>>({});
  const [productSearch, setProductSearch] = useState('');
  const [expandedPageKeys, setExpandedPageKeys] = useState<Record<string, boolean>>({
    home: true,
    checkout: true,
    'order-confirmation': true,
  });
  const [expandedProductIds, setExpandedProductIds] = useState<Record<string, boolean>>({});

  const [recentEvents, setRecentEvents] = useState<FiredPixelEvent[]>(getRecentPixelEvents());
  const [testFiringKey, setTestFiringKey] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [extractedNotice, setExtractedNotice] = useState<Record<string, string>>({});

  useEffect(() => {
    if (pixels) {
      setLocalPixels(normalizePixelSettings(pixels));
    }
  }, [pixels]);

  useEffect(() => {
    setProductPixelDrafts((prev) => {
      const next: Record<string, PagePixelOverride> = {};
      products.forEach((p) => {
        // Keep unsaved local edits if the product was already in drafts, else hydrate from product
        if (prev[p.id]) {
          next[p.id] = prev[p.id];
        } else {
          next[p.id] = {
            facebookPixelId: p.productPixels?.facebookPixelId || '',
            googleTagId: p.productPixels?.googleTagId || '',
            tiktokPixelId: p.productPixels?.tiktokPixelId || '',
            pinterestTagId: p.productPixels?.pinterestTagId || '',
            customEventName: p.productPixels?.customEventName || '',
            enabled: p.productPixels?.enabled !== false,
          };
        }
      });
      return next;
    });
  }, [products]);

  useEffect(() => {
    const unsubscribe = subscribeToPixelEvents(() => {
      setRecentEvents(getRecentPixelEvents());
    });
    return () => unsubscribe();
  }, []);

  const flashExtracted = (noticeKey: string, cleaned: string) => {
    setExtractedNotice((prev) => ({
      ...prev,
      [noticeKey]: `Auto-extracted ID: ${cleaned}`,
    }));
    setTimeout(() => {
      setExtractedNotice((prev) => {
        const next = { ...prev };
        delete next[noticeKey];
        return next;
      });
    }, 4500);
  };

  const updateField = (field: keyof PixelSettings, val: any) => {
    const updated = {
      ...localPixels,
      [field]: val,
    };
    setLocalPixels(updated);
    onChange(updated);
  };

  const handleGlobalPixelInput = (
    platform: 'facebook' | 'google' | 'tiktok' | 'pinterest',
    field: 'facebookPixelId' | 'googleTagId' | 'tiktokPixelId' | 'pinterestTagId',
    rawValue: string
  ) => {
    const scriptPaste = isScriptSnippet(rawValue);
    const cleaned = scriptPaste ? extractPixelId(platform, rawValue) : rawValue.trim();

    if (scriptPaste && cleaned && cleaned !== rawValue.trim()) {
      flashExtracted(`global_${platform}`, cleaned);
    }

    updateField(field, cleaned);
  };

  const updateAllProductPagesField = (
    field: keyof PagePixelOverride,
    rawValue: any,
    platform?: 'facebook' | 'google' | 'tiktok' | 'pinterest'
  ) => {
    let val = rawValue;
    if (platform && typeof rawValue === 'string') {
      const scriptPaste = isScriptSnippet(rawValue);
      val = scriptPaste ? extractPixelId(platform, rawValue) : rawValue.trim();
      if (scriptPaste && val && val !== rawValue.trim()) {
        flashExtracted(`all_products_${platform}`, val);
      }
    }

    const updated: PixelSettings = {
      ...localPixels,
      allProductPagesPixels: {
        enabled: true,
        ...(localPixels.allProductPagesPixels || {}),
        [field]: val,
      },
    };
    setLocalPixels(updated);
    onChange(updated);
  };

  const updateStorePageField = (
    pageKey: StorePagePixelKey,
    field: keyof PagePixelOverride,
    rawValue: any,
    platform?: 'facebook' | 'google' | 'tiktok' | 'pinterest'
  ) => {
    let val = rawValue;
    if (platform && typeof rawValue === 'string') {
      const scriptPaste = isScriptSnippet(rawValue);
      val = scriptPaste ? extractPixelId(platform, rawValue) : rawValue.trim();
      if (scriptPaste && val && val !== rawValue.trim()) {
        flashExtracted(`page_${pageKey}_${platform}`, val);
      }
    }

    const existing = localPixels.pagePixels?.[pageKey] || { enabled: true };
    const updated: PixelSettings = {
      ...localPixels,
      pagePixels: {
        ...(localPixels.pagePixels || {}),
        [pageKey]: {
          ...existing,
          [field]: val,
        },
      },
    };
    setLocalPixels(updated);
    onChange(updated);
  };

  const updateProductDraftField = (
    productId: string,
    field: keyof PagePixelOverride,
    rawValue: any,
    platform?: 'facebook' | 'google' | 'tiktok' | 'pinterest'
  ) => {
    let val = rawValue;
    if (platform && typeof rawValue === 'string') {
      const scriptPaste = isScriptSnippet(rawValue);
      val = scriptPaste ? extractPixelId(platform, rawValue) : rawValue.trim();
      if (scriptPaste && val && val !== rawValue.trim()) {
        flashExtracted(`product_${productId}_${platform}`, val);
      }
    }

    setProductPixelDrafts((prev) => ({
      ...prev,
      [productId]: {
        enabled: true,
        ...(prev[productId] || {}),
        [field]: val,
      },
    }));
  };

  const buildSanitizedSettings = (): PixelSettings => {
    const sanitizedPagePixels: Partial<Record<StorePagePixelKey, PagePixelOverride>> = {};
    if (localPixels.pagePixels) {
      (Object.keys(localPixels.pagePixels) as StorePagePixelKey[]).forEach((key) => {
        const cleaned = sanitizePagePixelOverride(localPixels.pagePixels?.[key]);
        if (cleaned) {
          sanitizedPagePixels[key] = cleaned;
        }
      });
    }

    const sanitizedAllProducts = sanitizePagePixelOverride(localPixels.allProductPagesPixels);

    return {
      ...localPixels,
      facebookPixelId: extractPixelId('facebook', localPixels.facebookPixelId || ''),
      googleTagId: extractPixelId('google', localPixels.googleTagId || ''),
      tiktokPixelId: extractPixelId('tiktok', localPixels.tiktokPixelId || ''),
      pinterestTagId: extractPixelId('pinterest', localPixels.pinterestTagId || ''),
      allProductPagesPixels: sanitizedAllProducts,
      pagePixels: Object.keys(sanitizedPagePixels).length > 0 ? sanitizedPagePixels : undefined,
    };
  };

  const handleSavePixels = async () => {
    if (!onSave) return;
    setIsSaving(true);
    setSaveNotice(null);
    try {
      const sanitized = buildSanitizedSettings();
      setLocalPixels(normalizePixelSettings(sanitized));
      onChange(sanitized);
      await onSave(sanitized);
      initPixels(sanitized);
      setRecentEvents(getRecentPixelEvents());
      setSaveNotice({
        type: 'success',
        text: 'Saved Global, All-Product-Pages, and Per-Page Pixel settings. Active across the live storefront immediately.',
      });
    } catch (err: any) {
      setSaveNotice({
        type: 'error',
        text: err?.message || 'Could not save pixel settings. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSingleProductPixel = async (product: Product) => {
    if (!onSaveProduct) return;
    setSavingProductId(product.id);
    try {
      const draft = productPixelDrafts[product.id];
      const cleaned = sanitizePagePixelOverride(draft);
      await onSaveProduct({
        ...product,
        id: product.id,
        name: product.name,
        productPixels: cleaned,
      });
      setProductPixelDrafts((prev) => ({
        ...prev,
        [product.id]: cleaned || {
          facebookPixelId: '',
          googleTagId: '',
          tiktokPixelId: '',
          pinterestTagId: '',
          customEventName: '',
          enabled: true,
        },
      }));
      setSavedProductNotice((prev) => ({
        ...prev,
        [product.id]: 'Saved & active on live sales page',
      }));
      setTimeout(() => {
        setSavedProductNotice((prev) => {
          const next = { ...prev };
          delete next[product.id];
          return next;
        });
      }, 4000);
    } catch (err: any) {
      setSavedProductNotice((prev) => ({
        ...prev,
        [product.id]: err?.message || 'Failed to save product pixel',
      }));
    } finally {
      setSavingProductId(null);
    }
  };

  const handleTestFireGlobal = () => {
    setTestFiringKey('global');
    const sanitized = buildSanitizedSettings();
    initPixels(sanitized);
    trackPageView('Homepage (Global Verification)', '/', {
      pageKey: 'home',
      pageName: 'Homepage',
      path: '/',
      product: null,
    });
    trackSearch('Boricart Verification Search');
    trackContact('WhatsApp');
    setTimeout(() => {
      setTestFiringKey(null);
      setRecentEvents(getRecentPixelEvents());
    }, 350);
  };

  const handleTestFireStorePage = (pageKey: StorePagePixelKey, label: string, path: string) => {
    setTestFiringKey(`page:${pageKey}`);
    const sanitized = buildSanitizedSettings();
    initPixels(sanitized);
    trackPageView(`${label} (Test)`, path, {
      pageKey,
      pageName: label,
      path,
      product: null,
    });
    setTimeout(() => {
      setTestFiringKey(null);
      setRecentEvents(getRecentPixelEvents());
    }, 350);
  };

  const handleTestFireProductPage = (product: Product) => {
    setTestFiringKey(`product:${product.id}`);
    const sanitized = buildSanitizedSettings();
    initPixels(sanitized);
    const mergedProduct: Product = {
      ...product,
      productPixels: sanitizePagePixelOverride(productPixelDrafts[product.id] || product.productPixels),
    };
    const path = `/product/${product.slug}`;
    trackPageView(`${product.name} (Test)`, path, {
      pageKey: 'product',
      pageName: product.name,
      path,
      product: mergedProduct,
    });
    trackViewContent(mergedProduct);
    setTimeout(() => {
      setTestFiringKey(null);
      setRecentEvents(getRecentPixelEvents());
    }, 350);
  };

  const globalInstalledCount = [
    localPixels.facebookPixelId?.trim() && localPixels.facebookPixelEnabled,
    localPixels.googleTagId?.trim() && localPixels.googleTagEnabled,
    localPixels.tiktokPixelId?.trim() && localPixels.tiktokPixelEnabled,
    localPixels.pinterestTagId?.trim() && localPixels.pinterestTagEnabled,
  ].filter(Boolean).length;

  const allProductsPixelCount = countOverridePixels(localPixels.allProductPagesPixels);

  const configuredStorePagesCount = useMemo(() => {
    return STORE_PAGE_PIXEL_DEFINITIONS.filter(
      (def) => countOverridePixels(localPixels.pagePixels?.[def.key]) > 0
    ).length;
  }, [localPixels.pagePixels]);

  const configuredProductsCount = useMemo(() => {
    return products.filter(
      (p) => countOverridePixels(productPixelDrafts[p.id] || p.productPixels) > 0
    ).length;
  }, [products, productPixelDrafts]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
    );
  }, [products, productSearch]);

  const sanitizedPreviewConfig = useMemo(
    () => buildSanitizedSettings(),
    [localPixels]
  );

  const togglePageExpanded = (key: string) => {
    setExpandedPageKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleProductExpanded = (id: string) => {
    setExpandedProductIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-gray-100">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-[#D98200] flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h4 className="font-extrabold text-base sm:text-lg text-[#1F1F1F]">
                Multi-Page &amp; Per-Product Pixel Manager
              </h4>
              <span className="text-[11px] font-bold text-gray-600 tabular-nums">
                {globalInstalledCount} Global • {allProductsPixelCount} All-Products • {configuredStorePagesCount} Store Pages • {configuredProductsCount} Products
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Install and monitor Meta, Google, TikTok &amp; Pinterest pixels globally across all pages, across all product pages, on any individual store page, or per single product.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleTestFireGlobal}
            disabled={testFiringKey === 'global'}
            className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Fire test events to verify your installed global pixels"
          >
            <Play className="w-3.5 h-3.5 text-[#D98200]" />
            <span>{testFiringKey === 'global' ? 'Testing...' : 'Test Global Pixels'}</span>
          </button>

          {onSave && (
            <button
              type="button"
              onClick={handleSavePixels}
              disabled={isSaving}
              className="bg-[#F5A623] hover:bg-[#D98200] text-black font-extrabold text-xs px-5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save Pixel Settings'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Save Feedback */}
      {saveNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            saveNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {saveNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{saveNotice.text}</span>
        </div>
      )}

      {/* 4-Layer Scope Navigation Bar */}
      <div className="flex flex-wrap gap-2 border-b border-gray-100 pb-4">
        {[
          {
            id: 'global' as PixelManagerTab,
            label: `1. All Pages (Global) (${globalInstalledCount})`,
            icon: Globe,
          },
          {
            id: 'pages' as PixelManagerTab,
            label: `2. Each Store Page & All Products (${configuredStorePagesCount + (allProductsPixelCount > 0 ? 1 : 0)})`,
            icon: FileText,
          },
          ...(products.length > 0
            ? [
                {
                  id: 'products' as PixelManagerTab,
                  label: `3. Each Product Page (${configuredProductsCount}/${products.length})`,
                  icon: Package,
                },
              ]
            : []),
          {
            id: 'monitor' as PixelManagerTab,
            label: `4. Page & Pixel Monitor (${recentEvents.length})`,
            icon: Radio,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#1F1F1F] text-[#F5A623] border-[#1F1F1F]'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================================
          TAB 1: GLOBAL (ALL PAGES) PIXELS
         =================================================================== */}
      {activeTab === 'global' && (
        <div className="space-y-5">
          <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200 text-xs text-gray-700">
            <span className="font-extrabold text-gray-900">Global Scope (All Storefront Pages): </span>
            Pixels added here fire automatically on every single page of your site—Homepage, Shop, Categories, Cart, Checkout, Thank You page, and every Product Sales Page.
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
                      <span className="text-[11px] text-gray-500">Facebook &amp; Instagram Ads</span>
                    </div>
                  </div>

                  <label
                    className="relative inline-flex items-center cursor-pointer"
                    title="Enable/Disable Meta Pixel"
                  >
                    <input
                      type="checkbox"
                      checked={localPixels.facebookPixelEnabled}
                      onChange={(e) => updateField('facebookPixelEnabled', e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#1877F2]" />
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    Global Meta Pixel ID (or paste Meta script)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 148920192837465"
                    value={localPixels.facebookPixelId || ''}
                    onChange={(e) =>
                      handleGlobalPixelInput('facebook', 'facebookPixelId', e.target.value)
                    }
                    className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-[#1877F2] font-mono text-gray-900"
                  />
                  {extractedNotice.global_facebook && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>{extractedNotice.global_facebook}</span>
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
                      <span className="text-[11px] text-gray-500">Google Analytics 4 &amp; Ads</span>
                    </div>
                  </div>

                  <label
                    className="relative inline-flex items-center cursor-pointer"
                    title="Enable/Disable Google Tag"
                  >
                    <input
                      type="checkbox"
                      checked={localPixels.googleTagEnabled}
                      onChange={(e) => updateField('googleTagEnabled', e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#EA4335]" />
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    Global Google Tag ID (or paste gtag script)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. G-XXXXXXXXXX or AW-XXXXXXXXX"
                    value={localPixels.googleTagId || ''}
                    onChange={(e) =>
                      handleGlobalPixelInput('google', 'googleTagId', e.target.value)
                    }
                    className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-[#EA4335] font-mono text-gray-900"
                  />
                  {extractedNotice.global_google && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>{extractedNotice.global_google}</span>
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

                  <label
                    className="relative inline-flex items-center cursor-pointer"
                    title="Enable/Disable TikTok Pixel"
                  >
                    <input
                      type="checkbox"
                      checked={localPixels.tiktokPixelEnabled}
                      onChange={(e) => updateField('tiktokPixelEnabled', e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-black" />
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-1.5">
                    Global TikTok Pixel ID (or paste TikTok script)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. C1234567890ABCDEF"
                    value={localPixels.tiktokPixelId || ''}
                    onChange={(e) =>
                      handleGlobalPixelInput('tiktok', 'tiktokPixelId', e.target.value)
                    }
                    className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3.5 py-2.5 focus:outline-none focus:border-black font-mono text-gray-900"
                  />
                  {extractedNotice.global_tiktok && (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>{extractedNotice.global_tiktok}</span>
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

          {/* Optional Pinterest + Debug Mode */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/40 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-2.5 shrink-0">
                <div className="w-8 h-8 rounded-lg bg-[#E60023] text-white flex items-center justify-center font-black text-xs">
                  P
                </div>
                <div>
                  <span className="text-xs font-bold text-gray-900 block">
                    Pinterest Tag (Optional)
                  </span>
                  <span className="text-[10px] text-gray-500">Global Pinterest Tag ID</span>
                </div>
              </div>
              <input
                type="text"
                placeholder="Pinterest Tag ID e.g. 2612345678901"
                value={localPixels.pinterestTagId || ''}
                onChange={(e) =>
                  handleGlobalPixelInput('pinterest', 'pinterestTagId', e.target.value)
                }
                className="flex-1 text-xs bg-white border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:border-[#E60023] font-mono"
              />
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={localPixels.pinterestTagEnabled}
                  onChange={(e) => updateField('pinterestTagEnabled', e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-gray-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#E60023]" />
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
                <div className="w-9 h-5 bg-gray-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#F5A623]" />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 2: ALL PRODUCT PAGES + EACH STORE PAGE INDIVIDUALLY
         =================================================================== */}
      {activeTab === 'pages' && (
        <div className="space-y-6">
          {/* Master Layer: ALL PRODUCT PAGES */}
          <div className="p-5 rounded-2xl border-2 border-amber-300 bg-amber-50/35 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-amber-200">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F5A623] text-black flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h5 className="font-black text-sm text-gray-900">
                      All Product Pages (Master Product Sales Page Pixel)
                    </h5>
                    <span className="text-[11px] font-bold text-amber-900 tabular-nums">
                      {allProductsPixelCount} active
                    </span>
                  </div>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Fires automatically on EVERY product sales page (<span className="font-mono">/product/*</span>) alongside your Global pixels. Ideal when one ad account tracks all your product funnels.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={localPixels.allProductPagesPixels?.enabled !== false}
                  onChange={(e) => updateAllProductPagesField('enabled', e.target.checked)}
                  className="w-4 h-4 rounded text-[#F5A623] focus:ring-[#F5A623]"
                />
                <span>Active on All Product Pages</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Meta Pixel ID
                </label>
                <input
                  type="text"
                  placeholder="Pixel ID or script"
                  value={localPixels.allProductPagesPixels?.facebookPixelId || ''}
                  onChange={(e) =>
                    updateAllProductPagesField('facebookPixelId', e.target.value, 'facebook')
                  }
                  className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-mono focus:outline-none focus:border-[#1877F2]"
                />
                {extractedNotice.all_products_facebook && (
                  <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
                    {extractedNotice.all_products_facebook}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Google Tag ID
                </label>
                <input
                  type="text"
                  placeholder="G-... or AW-..."
                  value={localPixels.allProductPagesPixels?.googleTagId || ''}
                  onChange={(e) =>
                    updateAllProductPagesField('googleTagId', e.target.value, 'google')
                  }
                  className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-mono focus:outline-none focus:border-[#EA4335]"
                />
                {extractedNotice.all_products_google && (
                  <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
                    {extractedNotice.all_products_google}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  TikTok Pixel ID
                </label>
                <input
                  type="text"
                  placeholder="C1234567890..."
                  value={localPixels.allProductPagesPixels?.tiktokPixelId || ''}
                  onChange={(e) =>
                    updateAllProductPagesField('tiktokPixelId', e.target.value, 'tiktok')
                  }
                  className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-mono focus:outline-none focus:border-black"
                />
                {extractedNotice.all_products_tiktok && (
                  <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
                    {extractedNotice.all_products_tiktok}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Pinterest Tag ID
                </label>
                <input
                  type="text"
                  placeholder="2612345678901"
                  value={localPixels.allProductPagesPixels?.pinterestTagId || ''}
                  onChange={(e) =>
                    updateAllProductPagesField('pinterestTagId', e.target.value, 'pinterest')
                  }
                  className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-mono focus:outline-none focus:border-[#E60023]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Custom Event (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. SalesPageVisit"
                  value={localPixels.allProductPagesPixels?.customEventName || ''}
                  onChange={(e) =>
                    updateAllProductPagesField('customEventName', e.target.value)
                  }
                  className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* Individual Store Pages List */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h5 className="font-extrabold text-sm text-gray-900">
                  Individual Storefront Pages ({STORE_PAGE_PIXEL_DEFINITIONS.length} Pages)
                </h5>
                <p className="text-xs text-gray-500">
                  Assign dedicated pixels or custom tracking events to monitor any individual store page separately.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {STORE_PAGE_PIXEL_DEFINITIONS.map((pageDef) => {
                const override = localPixels.pagePixels?.[pageDef.key] || { enabled: true };
                const activeCount = countOverridePixels(override);
                const isExpanded = Boolean(expandedPageKeys[pageDef.key]);
                const testKey = `page:${pageDef.key}`;

                return (
                  <div
                    key={pageDef.key}
                    className={`rounded-2xl border transition-colors ${
                      activeCount > 0
                        ? 'border-amber-300 bg-amber-50/20'
                        : 'border-gray-200 bg-gray-50/50'
                    }`}
                  >
                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => togglePageExpanded(pageDef.key)}
                        className="flex items-center gap-3 text-left flex-1 min-w-[200px] cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-700 shrink-0">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs sm:text-sm font-extrabold text-gray-900">
                              {pageDef.label}
                            </span>
                            <span className="text-[11px] font-mono text-gray-500">
                              {pageDef.path}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-500 truncate">
                            {pageDef.description}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-[11px] font-bold tabular-nums ${
                            activeCount > 0 ? 'text-emerald-700' : 'text-gray-400'
                          }`}
                        >
                          {activeCount > 0
                            ? `${activeCount} Dedicated Pixel${activeCount > 1 ? 's' : ''}`
                            : 'Inherits Global'}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            handleTestFireStorePage(pageDef.key, pageDef.label, pageDef.path)
                          }
                          disabled={testFiringKey === testKey}
                          className="px-2.5 py-1.5 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg text-[11px] font-bold text-gray-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 text-[#D98200]" />
                          <span>{testFiringKey === testKey ? 'Firing...' : 'Test Fire'}</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 border-t border-gray-200/70 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-gray-600">
                            Paste Pixel IDs or full script snippets for <span className="text-gray-900">{pageDef.label}</span>:
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={override.enabled !== false}
                              onChange={(e) =>
                                updateStorePageField(pageDef.key, 'enabled', e.target.checked)
                              }
                              className="w-3.5 h-3.5 rounded text-[#F5A623]"
                            />
                            <span>Enable Page Override</span>
                          </label>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Meta Pixel ID
                            </label>
                            <input
                              type="text"
                              placeholder="Meta ID or script"
                              value={override.facebookPixelId || ''}
                              onChange={(e) =>
                                updateStorePageField(
                                  pageDef.key,
                                  'facebookPixelId',
                                  e.target.value,
                                  'facebook'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#1877F2]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Google Tag ID
                            </label>
                            <input
                              type="text"
                              placeholder="G-... or AW-..."
                              value={override.googleTagId || ''}
                              onChange={(e) =>
                                updateStorePageField(
                                  pageDef.key,
                                  'googleTagId',
                                  e.target.value,
                                  'google'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#EA4335]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              TikTok Pixel ID
                            </label>
                            <input
                              type="text"
                              placeholder="TikTok ID or script"
                              value={override.tiktokPixelId || ''}
                              onChange={(e) =>
                                updateStorePageField(
                                  pageDef.key,
                                  'tiktokPixelId',
                                  e.target.value,
                                  'tiktok'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-black"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Pinterest Tag ID
                            </label>
                            <input
                              type="text"
                              placeholder="Pinterest Tag ID"
                              value={override.pinterestTagId || ''}
                              onChange={(e) =>
                                updateStorePageField(
                                  pageDef.key,
                                  'pinterestTagId',
                                  e.target.value,
                                  'pinterest'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#E60023]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Custom Event Name
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. CheckoutVisit"
                              value={override.customEventName || ''}
                              onChange={(e) =>
                                updateStorePageField(
                                  pageDef.key,
                                  'customEventName',
                                  e.target.value
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {onSave && (
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={handleSavePixels}
                  disabled={isSaving}
                  className="bg-[#F5A623] hover:bg-[#D98200] text-black font-extrabold text-xs px-5 py-2.5 rounded-xl inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Saving...' : 'Save All Store & Product-Wide Page Pixels'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          TAB 3: EACH INDIVIDUAL PRODUCT PAGE
         =================================================================== */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h5 className="font-extrabold text-sm text-gray-900">
                Dedicated Pixel Per Product Sales Page ({products.length} Products)
              </h5>
              <p className="text-xs text-gray-500">
                Each product can have its own Meta, Google, TikTok, and Pinterest pixels that fire ONLY on that product&apos;s page and order conversions (in addition to Global &amp; All-Product-Pages pixels).
              </p>
            </div>

            <div className="relative w-full sm:w-64 shrink-0">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search products..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-8 text-center text-xs text-gray-500 bg-gray-50 rounded-2xl border border-gray-200">
              No products matched your search.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredProducts.map((product) => {
                const draft = productPixelDrafts[product.id] || {
                  facebookPixelId: product.productPixels?.facebookPixelId || '',
                  googleTagId: product.productPixels?.googleTagId || '',
                  tiktokPixelId: product.productPixels?.tiktokPixelId || '',
                  pinterestTagId: product.productPixels?.pinterestTagId || '',
                  customEventName: product.productPixels?.customEventName || '',
                  enabled: product.productPixels?.enabled !== false,
                };
                const dedicatedCount = countOverridePixels(draft);
                const resolved = resolveActivePixelsForContext(
                  {
                    pageKey: 'product',
                    pageName: product.name,
                    path: `/product/${product.slug}`,
                    product: {
                      ...product,
                      productPixels: sanitizePagePixelOverride(draft),
                    },
                  },
                  sanitizedPreviewConfig
                );
                const totalActiveOnPage =
                  resolved.facebook.length +
                  resolved.google.length +
                  resolved.tiktok.length +
                  resolved.pinterest.length;
                const isExpanded =
                  expandedProductIds[product.id] !== undefined
                    ? expandedProductIds[product.id]
                    : filteredProducts.length <= 4;
                const testKey = `product:${product.id}`;

                return (
                  <div
                    key={product.id}
                    className={`rounded-2xl border transition-colors ${
                      dedicatedCount > 0
                        ? 'border-amber-300 bg-amber-50/20'
                        : 'border-gray-200 bg-gray-50/50'
                    }`}
                  >
                    <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => toggleProductExpanded(product.id)}
                        className="flex items-center gap-3 text-left flex-1 min-w-[220px] cursor-pointer"
                      >
                        <img
                          src={product.mainImage}
                          alt={product.name}
                          className="w-10 h-10 rounded-xl object-cover border border-gray-200 bg-white shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs sm:text-sm font-extrabold text-gray-900 truncate">
                              {product.name}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-gray-500 truncate">
                            /product/{product.slug}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                        <span
                          className={`text-[11px] font-bold tabular-nums ${
                            dedicatedCount > 0 ? 'text-emerald-700' : 'text-gray-500'
                          }`}
                        >
                          {dedicatedCount} Dedicated • {totalActiveOnPage} Total Active
                        </span>

                        <button
                          type="button"
                          onClick={() => handleTestFireProductPage(product)}
                          disabled={testFiringKey === testKey}
                          className="px-2.5 py-1.5 bg-white hover:bg-gray-100 border border-gray-200 rounded-lg text-[11px] font-bold text-gray-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3 text-[#D98200]" />
                          <span>{testFiringKey === testKey ? 'Firing...' : 'Test Fire'}</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-3 border-t border-gray-200/70 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-gray-600">
                            Dedicated pixels for <span className="font-bold text-gray-900">{product.name}</span> (isolated to this product page &amp; its orders):
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.enabled !== false}
                              onChange={(e) =>
                                updateProductDraftField(product.id, 'enabled', e.target.checked)
                              }
                              className="w-3.5 h-3.5 rounded text-[#F5A623]"
                            />
                            <span>Enable Product Pixel</span>
                          </label>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Meta Pixel ID
                            </label>
                            <input
                              type="text"
                              placeholder="Meta ID or script"
                              value={draft.facebookPixelId || ''}
                              onChange={(e) =>
                                updateProductDraftField(
                                  product.id,
                                  'facebookPixelId',
                                  e.target.value,
                                  'facebook'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#1877F2]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Google Tag ID
                            </label>
                            <input
                              type="text"
                              placeholder="G-... or AW-..."
                              value={draft.googleTagId || ''}
                              onChange={(e) =>
                                updateProductDraftField(
                                  product.id,
                                  'googleTagId',
                                  e.target.value,
                                  'google'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#EA4335]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              TikTok Pixel ID
                            </label>
                            <input
                              type="text"
                              placeholder="TikTok ID or script"
                              value={draft.tiktokPixelId || ''}
                              onChange={(e) =>
                                updateProductDraftField(
                                  product.id,
                                  'tiktokPixelId',
                                  e.target.value,
                                  'tiktok'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-black"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Pinterest Tag ID
                            </label>
                            <input
                              type="text"
                              placeholder="Pinterest Tag ID"
                              value={draft.pinterestTagId || ''}
                              onChange={(e) =>
                                updateProductDraftField(
                                  product.id,
                                  'pinterestTagId',
                                  e.target.value,
                                  'pinterest'
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 font-mono focus:outline-none focus:border-[#E60023]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-600 mb-1">
                              Custom Event Name
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. ScrubberLead"
                              value={draft.customEventName || ''}
                              onChange={(e) =>
                                updateProductDraftField(
                                  product.id,
                                  'customEventName',
                                  e.target.value
                                )
                              }
                              className="w-full text-xs bg-white border border-gray-300 rounded-lg px-2.5 py-2 focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="text-[11px]">
                            {savedProductNotice[product.id] && (
                              <span className="font-bold text-emerald-700 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {savedProductNotice[product.id]}
                              </span>
                            )}
                          </div>

                          {onSaveProduct && (
                            <button
                              type="button"
                              onClick={() => handleSaveSingleProductPixel(product)}
                              disabled={savingProductId === product.id}
                              className="px-4 py-2 bg-[#1F1F1F] hover:bg-black text-[#F5A623] font-extrabold text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>
                                {savingProductId === product.id
                                  ? 'Saving...'
                                  : 'Save Product Pixel'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================
          TAB 4: PAGE & PRODUCT PIXEL MONITOR (COVERAGE MATRIX + LIVE LOG)
         =================================================================== */}
      {activeTab === 'monitor' && (
        <div className="space-y-6">
          {/* Coverage Summary Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70">
              <div className="text-[11px] font-bold text-gray-500">Global (All Pages)</div>
              <div className="text-xl font-black text-gray-900 tabular-nums mt-0.5">
                {globalInstalledCount}
              </div>
              <div className="text-[11px] text-gray-500">Active site-wide pixels</div>
            </div>
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70">
              <div className="text-[11px] font-bold text-gray-500">All Product Pages</div>
              <div className="text-xl font-black text-gray-900 tabular-nums mt-0.5">
                {allProductsPixelCount}
              </div>
              <div className="text-[11px] text-gray-500">Master product pixels</div>
            </div>
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70">
              <div className="text-[11px] font-bold text-gray-500">Custom Store Pages</div>
              <div className="text-xl font-black text-gray-900 tabular-nums mt-0.5">
                {configuredStorePagesCount} / {STORE_PAGE_PIXEL_DEFINITIONS.length}
              </div>
              <div className="text-[11px] text-gray-500">Pages with dedicated IDs</div>
            </div>
            <div className="p-4 rounded-xl border border-gray-200 bg-gray-50/70">
              <div className="text-[11px] font-bold text-gray-500">Custom Product Pages</div>
              <div className="text-xl font-black text-gray-900 tabular-nums mt-0.5">
                {configuredProductsCount} / {products.length}
              </div>
              <div className="text-[11px] text-gray-500">Products with dedicated IDs</div>
            </div>
          </div>

          {/* Full Page & Product Coverage Table */}
          <div className="space-y-2.5">
            <h5 className="font-extrabold text-xs text-gray-900 uppercase tracking-wider">
              Live Monitoring Coverage Across Every Page &amp; Product
            </h5>
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold text-gray-600 uppercase">
                      <th className="py-2.5 px-4">Page / Product</th>
                      <th className="py-2.5 px-3">Meta</th>
                      <th className="py-2.5 px-3">Google</th>
                      <th className="py-2.5 px-3">TikTok</th>
                      <th className="py-2.5 px-3">Custom Event</th>
                      <th className="py-2.5 px-4 text-right">Verify</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {/* Storefront Pages */}
                    {STORE_PAGE_PIXEL_DEFINITIONS.map((def) => {
                      const resolved = resolveActivePixelsForContext(
                        { pageKey: def.key, pageName: def.label, path: def.path, product: null },
                        sanitizedPreviewConfig
                      );
                      const testKey = `page:${def.key}`;
                      return (
                        <tr key={def.key} className="hover:bg-gray-50/70">
                          <td className="py-2.5 px-4">
                            <div className="font-bold text-gray-900">{def.label}</div>
                            <div className="text-[10px] font-mono text-gray-500">{def.path}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.facebook.length > 0 ? (
                              resolved.facebook.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-blue-700 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.google.length > 0 ? (
                              resolved.google.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-red-700 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.tiktok.length > 0 ? (
                              resolved.tiktok.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-gray-900 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            {resolved.customEvents.length > 0 ? (
                              resolved.customEvents.map((ce) => (
                                <div key={`${ce.scope}-${ce.name}`} className="font-semibold text-amber-800">
                                  {ce.name}
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleTestFireStorePage(def.key, def.label, def.path)}
                              disabled={testFiringKey === testKey}
                              className="px-2.5 py-1 bg-gray-100 hover:bg-gray-200 rounded-lg text-[11px] font-bold text-gray-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3 text-[#D98200]" />
                              <span>{testFiringKey === testKey ? '...' : 'Test'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {/* Product Pages */}
                    {products.map((product) => {
                      const mergedProduct: Product = {
                        ...product,
                        productPixels: sanitizePagePixelOverride(
                          productPixelDrafts[product.id] || product.productPixels
                        ),
                      };
                      const resolved = resolveActivePixelsForContext(
                        {
                          pageKey: 'product',
                          pageName: product.name,
                          path: `/product/${product.slug}`,
                          product: mergedProduct,
                        },
                        sanitizedPreviewConfig
                      );
                      const testKey = `product:${product.id}`;
                      return (
                        <tr key={product.id} className="hover:bg-amber-50/30">
                          <td className="py-2.5 px-4">
                            <div className="font-bold text-gray-900">{product.name}</div>
                            <div className="text-[10px] font-mono text-amber-700">
                              /product/{product.slug}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.facebook.length > 0 ? (
                              resolved.facebook.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-blue-700 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.google.length > 0 ? (
                              resolved.google.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-red-700 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {resolved.tiktok.length > 0 ? (
                              resolved.tiktok.map((t) => (
                                <div key={`${t.scope}-${t.id}`} className="text-gray-900 font-semibold">
                                  {t.id}{' '}
                                  <span className="text-[9px] text-gray-400">
                                    ({getScopeLabel(t.scope)})
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            {resolved.customEvents.length > 0 ? (
                              resolved.customEvents.map((ce) => (
                                <div key={`${ce.scope}-${ce.name}`} className="font-semibold text-amber-800">
                                  {ce.name}
                                </div>
                              ))
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleTestFireProductPage(product)}
                              disabled={testFiringKey === testKey}
                              className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 rounded-lg text-[11px] font-bold text-amber-950 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3 text-[#D98200]" />
                              <span>{testFiringKey === testKey ? '...' : 'Test'}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Live Session Pixel Event Verification Log */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h5 className="font-extrabold text-xs text-gray-900 uppercase tracking-wider">
                Live Session Pixel Event Verification Log
              </h5>
              <span className="text-[11px] text-gray-500 tabular-nums">
                {recentEvents.length} events recorded this session
              </span>
            </div>

            <div className="bg-[#18181B] text-gray-200 rounded-xl p-4 font-mono text-[11px] max-h-64 overflow-y-auto space-y-1.5">
              {recentEvents.length === 0 ? (
                <div className="py-4 text-center text-gray-400 text-xs">
                  No pixel events fired yet in this session. Click &quot;Test&quot; on any page or product row above to verify its exact pixel IDs fire properly.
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
                      className="flex items-start justify-between gap-2 border-b border-gray-800 pb-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="text-gray-500 text-[10px] tabular-nums">
                          [{evt.timestamp}]
                        </span>
                        <span className={`font-bold uppercase ${platformColor}`}>
                          [{evt.platform}]
                        </span>
                        {evt.scope && (
                          <span className="text-[10px] text-amber-300 font-bold">
                            [{getScopeLabel(evt.scope)}]
                          </span>
                        )}
                        {evt.pixelId && (
                          <span className="text-gray-300 text-[10px]">#{evt.pixelId}</span>
                        )}
                        <span className="text-white font-semibold">{evt.eventName}</span>
                        {(evt.pagePath || evt.pageName) && (
                          <span className="text-gray-400 text-[10px] truncate">
                            @ {evt.pagePath || evt.pageName}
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
        </div>
      )}

      {/* Standalone Quick Log Preview on non-monitor tabs */}
      {standalone && activeTab !== 'monitor' && (
        <div className="space-y-2 pt-2 border-t border-gray-100">
          <div className="flex items-center justify-between">
            <h5 className="font-extrabold text-xs text-gray-900 uppercase tracking-wider">
              Recent Pixel Fires
            </h5>
            <button
              type="button"
              onClick={() => setActiveTab('monitor')}
              className="text-[11px] font-bold text-[#D98200] hover:underline cursor-pointer"
            >
              Open Full Page &amp; Product Monitor ({recentEvents.length})
            </button>
          </div>
          <div className="bg-[#18181B] text-gray-200 rounded-xl p-3.5 font-mono text-[11px] max-h-40 overflow-y-auto space-y-1.5">
            {recentEvents.length === 0 ? (
              <div className="py-2 text-center text-gray-400 text-xs">
                Save your Pixel IDs and click &quot;Test Global Pixels&quot; or &quot;Test Fire&quot; on any page to verify.
              </div>
            ) : (
              recentEvents.slice(0, 8).map((evt) => {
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
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-gray-500 text-[10px] tabular-nums">
                        [{evt.timestamp}]
                      </span>
                      <span className={`font-bold uppercase ${platformColor}`}>
                        [{evt.platform}]
                      </span>
                      {evt.scope && (
                        <span className="text-[10px] text-amber-300 font-bold">
                          [{getScopeLabel(evt.scope)}]
                        </span>
                      )}
                      {evt.pixelId && (
                        <span className="text-gray-300 text-[10px]">#{evt.pixelId}</span>
                      )}
                      <span className="text-white font-semibold">{evt.eventName}</span>
                      {evt.pagePath && (
                        <span className="text-gray-400 text-[10px] truncate">@ {evt.pagePath}</span>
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
