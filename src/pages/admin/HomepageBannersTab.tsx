import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Edit,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Category, HomepageBanner, HomepageBannerTargetType, Product } from '../../types';
import {
  archiveStagingBanner,
  createStagingBannerDraft,
  deleteStagingDraftBanner,
  deleteStagingMediaAsset,
  isStagingCatalogApiEnabled,
  listStagingAdminBanners,
  listStagingMediaAssets,
  MAX_STAGING_MEDIA_BYTES,
  publishStagingBanner,
  reorderStagingBanners,
  unpublishStagingBanner,
  updateStagingBanner,
  uploadStagingMediaAsset,
  type StagingMediaAsset,
} from '../../services/stagingCatalogService';
import {
  BANNER_THEME_PRESETS,
  computeContrastRatio,
  isAccessibleContrast,
  isValidHexColor,
  resolveBannerThemeColors,
  type BannerThemePreset,
} from '../../utils/themeContrast';
import {
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../../constants/deliveryConstants';
import { getPublicCategoryLabel } from '../../utils/publicCatalogSanitizer';

interface HomepageBannersTabProps {
  products: Product[];
  categories: Category[];
  adminRole: string;
  onShowNotice?: (type: 'success' | 'error', message: string) => void;
}

const PRESET_KEYS: Array<Exclude<BannerThemePreset, 'custom'>> = [
  'gold',
  'teal',
  'coral',
  'sage',
  'charcoal',
];

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export const HomepageBannersTab: React.FC<HomepageBannersTabProps> = ({
  products,
  categories,
  adminRole,
  onShowNotice,
}) => {
  const apiEnabled = isStagingCatalogApiEnabled();
  const [banners, setBanners] = useState<HomepageBanner[]>([]);
  const [mediaAssets, setMediaAssets] = useState<StagingMediaAsset[]>([]);
  const [loading, setLoading] = useState<boolean>(apiEnabled);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Editor state (defaults to Full-Image Artwork mode per owner specification)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [renderMode, setRenderMode] = useState<'full_image' | 'composed'>('full_image');
  const [heading, setHeading] = useState('');
  const [subheading, setSubheading] = useState('');
  const [eyebrow, setEyebrow] = useState('');
  const [ctaLabel, setCtaLabel] = useState('View Details');
  const [imageUrl, setImageUrl] = useState('');
  const [mobileImageUrl, setMobileImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [desktopDimensions, setDesktopDimensions] = useState<{ w: number; h: number } | null>(null);
  const [mobileDimensions, setMobileDimensions] = useState<{ w: number; h: number } | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'desktop' | 'mobile' | null>(null);

  const [themePreset, setThemePreset] = useState<BannerThemePreset>('gold');
  const [bgColor, setBgColor] = useState('#FFF3CC');
  const [fgColor, setFgColor] = useState('#111111');
  const [accentColor, setAccentColor] = useState('#7C4D00');
  const [btnBgColor, setBtnBgColor] = useState('#111111');
  const [btnFgColor, setBtnFgColor] = useState('#FFFFFF');
  const [targetType, setTargetType] = useState<HomepageBannerTargetType>('product');
  const [targetRef, setTargetRef] = useState('');
  const [isEnabled, setIsEnabled] = useState(true);
  const [sortOrder, setSortOrder] = useState<number>(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');

  const notify = (type: 'success' | 'error', message: string) => {
    onShowNotice?.(type, message);
  };

  const loadBannersAndMedia = useCallback(async () => {
    if (!apiEnabled) {
      setLoading(false);
      setBanners([]);
      setMediaAssets([]);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [list, mediaRes] = await Promise.all([
        listStagingAdminBanners(),
        listStagingMediaAssets().catch(() => ({
          assets: [] as StagingMediaAsset[],
          count: 0,
          totalBytes: 0,
          maxCount: 120,
          maxTotalBytes: 45 * 1024 * 1024,
        })),
      ]);
      setBanners(list);
      setMediaAssets(mediaRes.assets);
    } catch (err) {
      setLoadError((err as Error)?.message || 'Failed to load homepage banners from D1 backend.');
    } finally {
      setLoading(false);
    }
  }, [apiEnabled]);

  useEffect(() => {
    if (adminRole === 'overall_admin') {
      void loadBannersAndMedia();
    }
  }, [adminRole, loadBannersAndMedia]);

  const publishedProducts = useMemo(
    () => products.filter((p) => p.status === 'published'),
    [products]
  );

  const singleOptions = useMemo(
    () =>
      publishedProducts.filter(
        (p) => p.offerMode !== 'bundle' && p.productType !== 'bundle'
      ),
    [publishedProducts]
  );

  const bundleOptions = useMemo(
    () =>
      publishedProducts.filter(
        (p) => p.offerMode === 'bundle' || p.productType === 'bundle'
      ),
    [publishedProducts]
  );

  const catalogImageAssets = useMemo(() => {
    const out: Array<{ label: string; url: string }> = [];
    const seen = new Set<string>();
    for (const p of publishedProducts) {
      const candidates = [p.mainImage, ...(Array.isArray(p.images) ? p.images : [])];
      for (const url of candidates) {
        const clean = String(url || '').trim();
        if (!clean || seen.has(clean) || clean.includes('/assets/aistudio/image_')) continue;
        seen.add(clean);
        out.push({ label: p.name, url: clean });
      }
    }
    return out;
  }, [publishedProducts]);

  // Derived authoritative price & delivery text for composed-mode preview (zero manual price override)
  const previewTargetInfo = useMemo(() => {
    const defaultDelivery = `Free delivery at ${formatNgn(FREE_DELIVERY_THRESHOLD)}+ · Flat ${formatNgn(STANDARD_SINGLE_DELIVERY_FEE)} below`;
    if (targetType === 'shop') {
      const isBundles = targetRef === 'bundle';
      return {
        priceLabel: isBundles ? 'Free Delivery Bundles' : 'Explore Catalog',
        deliveryText: isBundles ? 'Free nationwide delivery included' : defaultDelivery,
      };
    }
    if (targetType === 'category') {
      return {
        priceLabel: 'Browse Category',
        deliveryText: defaultDelivery,
      };
    }
    const matched = publishedProducts.find(
      (p) => p.slug === targetRef || p.id === targetRef
    );
    if (!matched) {
      return {
        priceLabel: 'Select valid linked offer',
        deliveryText: defaultDelivery,
      };
    }
    const isBundle = matched.offerMode === 'bundle' || matched.productType === 'bundle';
    if (isBundle && Array.isArray(matched.packageOffers) && matched.packageOffers.length > 0) {
      const minTier = Math.min(...matched.packageOffers.map((t) => Number(t.price || 0)));
      return {
        priceLabel: `From ${formatNgn(minTier)}`,
        deliveryText: 'Free nationwide delivery included',
      };
    }
    const displayPrice =
      typeof matched.promotionalPrice === 'number' &&
      matched.promotionalPrice > 0 &&
      matched.promotionalPrice < matched.regularPrice
        ? matched.promotionalPrice
        : matched.regularPrice;
    return {
      priceLabel: formatNgn(displayPrice),
      deliveryText:
        isBundle || matched.isFreeDelivery
          ? 'Free nationwide delivery included'
          : defaultDelivery,
    };
  }, [targetType, targetRef, publishedProducts]);

  const previewTheme = useMemo(
    () =>
      resolveBannerThemeColors({
        themePreset,
        bgColor,
        fgColor,
        accentColor,
        btnBgColor,
        btnFgColor,
      }),
    [themePreset, bgColor, fgColor, accentColor, btnBgColor, btnFgColor]
  );

  const textContrastRatio = useMemo(
    () =>
      themePreset === 'custom'
        ? computeContrastRatio(fgColor, bgColor)
        : computeContrastRatio(previewTheme.fg, previewTheme.bg),
    [themePreset, fgColor, bgColor, previewTheme]
  );
  const btnContrastRatio = useMemo(
    () =>
      themePreset === 'custom'
        ? computeContrastRatio(btnFgColor, btnBgColor)
        : computeContrastRatio(previewTheme.btnFg, previewTheme.btnBg),
    [themePreset, btnFgColor, btnBgColor, previewTheme]
  );

  if (adminRole !== 'overall_admin') {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="text-base font-bold text-[#111111]">Overall Admin Access Required</h2>
        <p className="text-xs text-neutral-600">
          Only Overall Admin accounts can create, edit, reorder, publish, or archive Homepage Banners.
        </p>
      </div>
    );
  }

  const openCreateForm = () => {
    const firstProd = singleOptions[0] || publishedProducts[0];
    setEditingId(null);
    setRenderMode('full_image');
    setHeading(firstProd ? firstProd.name : '');
    setSubheading('');
    setEyebrow(firstProd ? getPublicCategoryLabel(firstProd.categoryName, 'Featured') : 'Featured');
    setCtaLabel('View Details');
    setImageUrl('');
    setMobileImageUrl('');
    setImageAlt(firstProd?.name || '');
    setDesktopDimensions(null);
    setMobileDimensions(null);
    setThemePreset('gold');
    setBgColor('#FFF3CC');
    setFgColor('#111111');
    setAccentColor('#7C4D00');
    setBtnBgColor('#111111');
    setBtnFgColor('#FFFFFF');
    setTargetType(firstProd ? 'product' : 'shop');
    setTargetRef(firstProd ? firstProd.slug : 'all');
    setIsEnabled(true);
    setSortOrder(banners.length + 1);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const openEditForm = (b: HomepageBanner) => {
    setEditingId(b.id);
    setRenderMode(b.renderMode === 'composed' ? 'composed' : 'full_image');
    setHeading(b.heading);
    setSubheading(b.subheading || '');
    setEyebrow(b.eyebrow || '');
    setCtaLabel(b.ctaLabel || 'View Details');
    setImageUrl(b.imageUrl || '');
    setMobileImageUrl(b.mobileImageUrl || '');
    setImageAlt(b.imageAlt || '');
    setDesktopDimensions(null);
    setMobileDimensions(null);
    setThemePreset(b.themePreset || 'gold');
    setBgColor(b.bgColor || BANNER_THEME_PRESETS.gold.bg);
    setFgColor(b.fgColor || BANNER_THEME_PRESETS.gold.fg);
    setAccentColor(b.accentColor || BANNER_THEME_PRESETS.gold.eyebrow);
    setBtnBgColor(b.btnBgColor || BANNER_THEME_PRESETS.gold.btnBg);
    setBtnFgColor(b.btnFgColor || BANNER_THEME_PRESETS.gold.btnFg);
    setTargetType(b.targetType);
    setTargetRef(b.targetRef);
    setIsEnabled(b.isEnabled);
    setSortOrder(b.sortOrder || 1);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const handleMediaUpload = async (
    slot: 'desktop' | 'mobile',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);

    if (!apiEnabled) {
      setFormError(
        'Cannot upload banner artwork: VITE_STAGING_API_URL is not configured. Staging media uploads persist to D1 only and are never faked locally.'
      );
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormError('Upload a PNG, JPEG, or WebP image (SVG is blocked for security).');
      return;
    }
    if (file.size > MAX_STAGING_MEDIA_BYTES) {
      setFormError(
        `Image exceeds the 750 KB staging upload limit (${Math.round(file.size / 1024)} KB). Please compress or export WebP/JPEG under 750 KB.`
      );
      return;
    }

    setUploadingSlot(slot);
    try {
      const purpose = slot === 'mobile' ? 'banner_mobile' : 'banner_desktop';
      const asset = await uploadStagingMediaAsset(file, purpose, imageAlt.trim() || heading.trim());
      if (slot === 'desktop') {
        setImageUrl(asset.resolvedUrl);
      } else {
        setMobileImageUrl(asset.resolvedUrl);
      }
      if (!imageAlt.trim()) {
        setImageAlt(heading.trim() || file.name.replace(/\.[^.]+$/, ''));
      }
      setMediaAssets((prev) => [asset, ...prev.filter((a) => a.id !== asset.id)]);
      notify(
        'success',
        `Uploaded ${slot} artwork (${Math.round(asset.byteSize / 1024)} KB) to staging media store.`
      );
    } catch (err) {
      setFormError((err as Error)?.message || 'Failed to upload banner image to staging D1 store.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!apiEnabled) {
      setFormError(
        'Cannot save: VITE_STAGING_API_URL is not configured. Preview edits are never faked into localStorage.'
      );
      return;
    }
    if (heading.trim().length < 3 || heading.trim().length > 90) {
      setFormError('Banner label / heading must be between 3 and 90 characters.');
      return;
    }
    if (renderMode === 'full_image' && !imageUrl.trim()) {
      setFormError('Upload or select a desktop banner image (~1440x505 / 2.85:1) for Full-Image banner mode.');
      return;
    }
    if (imageUrl.trim().toLowerCase().startsWith('data:')) {
      setFormError('Inline data: URLs are not allowed. Upload the image to the staging media store or pick a catalog photo.');
      return;
    }
    if (!targetRef.trim()) {
      setFormError('Select a valid internal product, bundle, category, or shop destination.');
      return;
    }
    if (renderMode === 'composed' && themePreset === 'custom') {
      if (!isValidHexColor(bgColor) || !isValidHexColor(fgColor) || !isAccessibleContrast(fgColor, bgColor, 4.5)) {
        setFormError('Custom banner text/background contrast must be at least 4.5:1 (WCAG AA).');
        return;
      }
      if (!isValidHexColor(btnBgColor) || !isValidHexColor(btnFgColor) || !isAccessibleContrast(btnFgColor, btnBgColor, 4.5)) {
        setFormError('Custom CTA button contrast must be at least 4.5:1 (WCAG AA).');
        return;
      }
    }

    setIsSaving(true);
    try {
      const payload = {
        renderMode,
        heading: heading.trim(),
        subheading: renderMode === 'composed' ? subheading.trim() : '',
        eyebrow: renderMode === 'composed' ? eyebrow.trim() : '',
        ctaLabel: ctaLabel.trim() || 'View Details',
        imageUrl: imageUrl.trim(),
        mobileImageUrl: mobileImageUrl.trim(),
        imageAlt: imageAlt.trim(),
        themePreset,
        bgColor: themePreset === 'custom' ? bgColor : null,
        fgColor: themePreset === 'custom' ? fgColor : null,
        accentColor: themePreset === 'custom' ? accentColor : null,
        btnBgColor: themePreset === 'custom' ? btnBgColor : null,
        btnFgColor: themePreset === 'custom' ? btnFgColor : null,
        targetType,
        targetRef: targetRef.trim(),
        isEnabled,
        sortOrder: Math.max(0, Math.floor(Number(sortOrder) || 0)),
      };
      if (editingId) {
        await updateStagingBanner(editingId, payload);
        notify('success', `Banner "${payload.heading}" updated in D1.`);
      } else {
        await createStagingBannerDraft(payload);
        notify('success', `Banner draft "${payload.heading}" created. Publish explicitly when ready.`);
      }
      setIsEditorOpen(false);
      await loadBannersAndMedia();
    } catch (err) {
      setFormError((err as Error)?.message || 'Failed to save banner.');
    } finally {
      setIsSaving(false);
    }
  };

  const runAction = async (id: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyId(id);
    try {
      await fn();
      await loadBannersAndMedia();
      notify('success', successMsg);
    } catch (err) {
      notify('error', (err as Error)?.message || 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const moveBanner = async (idx: number, direction: -1 | 1) => {
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= banners.length) return;
    const reordered = [...banners];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    await runAction(
      moved.id,
      () => reorderStagingBanners(reordered.map((b) => b.id)),
      'Banner order updated.'
    );
  };

  const activePreviewImage =
    previewMode === 'mobile' ? mobileImageUrl.trim() || imageUrl.trim() : imageUrl.trim();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#111111]">
            Homepage Banners
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            Upload full designed seasonal banner artwork (~1440×505 desktop 2.85:1 + optional 16:9 mobile) or build a composed card, preview inside the centred, rounded sliding cards, reorder, and publish to staging D1.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBannersAndMedia()}
            disabled={!apiEnabled || loading}
            className="h-10 px-3.5 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="h-10 px-4 rounded-xl bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Banner Draft</span>
          </button>
        </div>
      </div>

      {!apiEnabled && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Staging D1 Backend Not Connected (Preview Only)</p>
            <p className="text-amber-900">
              Set <code className="bg-amber-100 px-1 rounded">VITE_STAGING_API_URL</code> to your Cloudflare Worker URL after applying{' '}
              <code className="bg-amber-100 px-1 rounded">0002</code>,{' '}
              <code className="bg-amber-100 px-1 rounded">0003</code>, and{' '}
              <code className="bg-amber-100 px-1 rounded">0004_banner_image_mode_and_media.sql</code>.
              Media uploads and banner saves fail closed without localStorage faking.
            </p>
          </div>
        </div>
      )}

      {loadError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Editor & Live Inset Carousel Preview */}
      {isEditorOpen && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-neutral-200 rounded-3xl p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
            <h2 className="text-base font-bold text-[#111111]">
              {editingId ? 'Edit Banner Card' : 'Create Reusable Banner Draft'}
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode('desktop')}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  previewMode === 'desktop' ? 'bg-[#111111] text-white' : 'bg-neutral-100 text-neutral-600'
                }`}
              >
                Desktop 2.85:1
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mobile')}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  previewMode === 'mobile' ? 'bg-[#111111] text-white' : 'bg-neutral-100 text-neutral-600'
                }`}
              >
                Mobile 16:9
              </button>
            </div>
          </div>

          {/* Primary Banner Mode Switch */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setRenderMode('full_image')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                renderMode === 'full_image'
                  ? 'border-[#111111] bg-[#FFF8E6] ring-2 ring-[#F5A623]'
                  : 'border-neutral-200 bg-neutral-50 hover:bg-neutral-100'
              }`}
            >
              <p className="text-xs font-bold text-[#111111]">
                Full Designed Banner Image (Primary)
              </p>
              <p className="text-[11px] text-neutral-600 mt-0.5">
                Renders your uploaded 2.85:1 desktop (+ optional 16:9 mobile) artwork cleanly inside the rounded carousel with no text overlay.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setRenderMode('composed')}
              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                renderMode === 'composed'
                  ? 'border-[#111111] bg-[#FFF8E6] ring-2 ring-[#F5A623]'
                  : 'border-neutral-200 bg-neutral-50 hover:bg-neutral-100'
              }`}
            >
              <p className="text-xs font-bold text-[#111111]">
                Split Text + Product Card (Secondary)
              </p>
              <p className="text-[11px] text-neutral-600 mt-0.5">
                Auto-renders heading, derived authoritative product price, CTA button, and product cutout side-by-side.
              </p>
            </button>
          </div>

          {/* Live Preview using exact inset rounded card design */}
          <div className="bg-[#F1F1F2] p-3 sm:p-5 rounded-2xl border border-neutral-200/80">
            <div
              className={`mx-auto relative overflow-hidden shadow-sm border border-black/10 ${
                previewMode === 'mobile' ? 'max-w-[360px] rounded-[16px]' : 'w-full rounded-[24px]'
              }`}
              style={
                renderMode === 'composed'
                  ? {
                      backgroundColor: previewTheme.bg,
                      borderColor: previewTheme.border,
                    }
                  : { backgroundColor: '#EAEAEA' }
              }
            >
              {renderMode === 'full_image' ? (
                <div
                  className={`w-full flex items-center justify-center overflow-hidden ${
                    previewMode === 'mobile' ? 'aspect-[16/9]' : 'aspect-[2.85/1]'
                  }`}
                >
                  {activePreviewImage ? (
                    <img
                      src={activePreviewImage}
                      alt={imageAlt || heading || 'Banner preview'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center px-6 py-4 space-y-1 text-neutral-500">
                      <ImageIcon className="w-8 h-8 mx-auto opacity-50" />
                      <p className="text-xs font-semibold text-neutral-700">
                        Upload {previewMode === 'mobile' ? '16:9 mobile or desktop' : '1440×505 (2.85:1) desktop'} banner artwork
                      </p>
                      <p className="text-[11px]">
                        Full-image mode shows your uploaded creative edge-to-edge inside the rounded frame with zero duplicated overlay text.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className={`w-full flex items-center ${
                    previewMode === 'mobile'
                      ? 'aspect-[16/9] min-h-[192px] px-9 pt-3 pb-9'
                      : 'aspect-[2.85/1] px-14 py-6'
                  }`}
                >
                  <div className="w-full h-full grid grid-cols-12 gap-3 items-center">
                    <div className="col-span-7 space-y-1.5 min-w-0">
                      <p
                        className="text-[10px] sm:text-xs font-semibold truncate"
                        style={{ color: previewTheme.eyebrow }}
                      >
                        {eyebrow || 'Featured'}
                      </p>
                      <p
                        className={`font-display font-bold leading-tight line-clamp-2 ${
                          previewMode === 'mobile' ? 'text-sm' : 'text-2xl'
                        }`}
                        style={{ color: previewTheme.fg }}
                      >
                        {heading || 'Banner Heading'}
                      </p>
                      {previewMode === 'desktop' && subheading && (
                        <p
                          className="text-xs line-clamp-2 max-w-md"
                          style={{ color: previewTheme.muted }}
                        >
                          {subheading}
                        </p>
                      )}
                      <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                        <span
                          className={`font-bold ${previewMode === 'mobile' ? 'text-sm' : 'text-xl'}`}
                          style={{ color: previewTheme.fg }}
                        >
                          {previewTargetInfo.priceLabel}
                        </span>
                        <span
                          className="text-[10px] sm:text-xs truncate"
                          style={{ color: previewTheme.muted }}
                        >
                          {previewTargetInfo.deliveryText}
                        </span>
                      </div>
                      <div className="pt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full font-semibold ${
                            previewMode === 'mobile' ? 'h-7 px-3 text-[11px]' : 'h-9 px-4 text-xs'
                          }`}
                          style={{
                            backgroundColor: previewTheme.btnBg,
                            color: previewTheme.btnFg,
                          }}
                        >
                          <span>{ctaLabel || 'View Details'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                    <div className="col-span-5 h-full flex items-center justify-end">
                      <div
                        className="w-full max-w-[300px] h-full rounded-xl overflow-hidden border border-black/10 flex items-center justify-center"
                        style={{ backgroundColor: previewTheme.mediaBg }}
                      >
                        {imageUrl ? (
                          <img
                            src={imageUrl}
                            alt={imageAlt || heading || 'Banner preview'}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="w-8 h-8 opacity-40" style={{ color: previewTheme.fg }} />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <span className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/30 text-white flex items-center justify-center">
                <ChevronLeft className="w-4 h-4" />
              </span>
              <span className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/30 text-white flex items-center justify-center">
                <ChevronRight className="w-4 h-4" />
              </span>
              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 border border-white/15">
                <span className="w-4 h-1.5 rounded-full bg-[#F5A623]" />
                <span className="w-1.5 h-1.5 rounded-full bg-white/60" />
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Banner Artwork Upload & Selection */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-neutral-50 border border-neutral-200 rounded-2xl p-4">
            {/* Desktop Artwork */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#111111]">
                  Desktop Banner Artwork (~1440×505 · 2.85:1) {renderMode === 'full_image' && <span className="text-red-500">*</span>}
                </label>
                {desktopDimensions && (
                  <span className="text-[10px] font-mono text-neutral-500">
                    {desktopDimensions.w}×{desktopDimensions.h}px
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 bg-[#111111] hover:bg-neutral-800 text-white px-3 py-2 rounded-xl text-xs font-semibold">
                  <Upload className="w-3.5 h-3.5 text-[#F5A623]" />
                  <span>{uploadingSlot === 'desktop' ? 'Uploading…' : 'Upload Desktop (≤750 KB)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingSlot !== null}
                    onChange={(e) => void handleMediaUpload('desktop', e)}
                    className="hidden"
                  />
                </label>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      setImageUrl(e.target.value);
                      const fromMedia = mediaAssets.find((m) => m.resolvedUrl === e.target.value);
                      if (fromMedia?.altHint && !imageAlt.trim()) setImageAlt(fromMedia.altHint);
                      const fromCat = catalogImageAssets.find((a) => a.url === e.target.value);
                      if (fromCat && !imageAlt.trim()) setImageAlt(fromCat.label);
                    }
                  }}
                  className="text-xs bg-white border border-neutral-200 rounded-xl px-2.5 py-2 max-w-[210px]"
                >
                  <option value="">Pick uploaded / catalog image…</option>
                  {mediaAssets.map((m) => (
                    <option key={m.id} value={m.resolvedUrl}>
                      [Uploaded] {m.originalFilename || m.id} ({Math.round(m.byteSize / 1024)} KB)
                    </option>
                  ))}
                  {catalogImageAssets.map((a) => (
                    <option key={a.url} value={a.url}>
                      [Catalog] {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="/api/media/med_… or trusted https://…"
                className="w-full text-xs bg-white border border-neutral-200 rounded-xl px-3 py-2"
              />
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt=""
                  onLoad={(e) =>
                    setDesktopDimensions({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    })
                  }
                  className="sr-only"
                />
              )}
            </div>

            {/* Optional Mobile Artwork */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#111111] inline-flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-neutral-500" />
                  <span>Optional Mobile Banner (~16:9)</span>
                </label>
                {mobileDimensions && (
                  <span className="text-[10px] font-mono text-neutral-500">
                    {mobileDimensions.w}×{mobileDimensions.h}px
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 bg-white border border-neutral-300 hover:bg-neutral-100 text-[#111111] px-3 py-2 rounded-xl text-xs font-semibold">
                  <Upload className="w-3.5 h-3.5 text-[#D98200]" />
                  <span>{uploadingSlot === 'mobile' ? 'Uploading…' : 'Upload Mobile (≤750 KB)'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingSlot !== null}
                    onChange={(e) => void handleMediaUpload('mobile', e)}
                    className="hidden"
                  />
                </label>
                {mobileImageUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileImageUrl('');
                      setMobileDimensions(null);
                    }}
                    className="px-2.5 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                  >
                    Clear Mobile
                  </button>
                )}
              </div>
              <input
                type="text"
                value={mobileImageUrl}
                onChange={(e) => setMobileImageUrl(e.target.value)}
                placeholder="Optional: uses desktop banner if left blank"
                className="w-full text-xs bg-white border border-neutral-200 rounded-xl px-3 py-2"
              />
              {mobileImageUrl && (
                <img
                  src={mobileImageUrl}
                  alt=""
                  onLoad={(e) =>
                    setMobileDimensions({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    })
                  }
                  className="sr-only"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                {renderMode === 'full_image' ? 'Banner Title / Admin Label' : 'Short Heading'}{' '}
                <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={90}
                value={heading}
                onChange={(e) => setHeading(e.target.value)}
                placeholder="e.g. Dry-Clean Spray Weekend Offer"
                className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Accessible Alt Text (required to publish) <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                maxLength={180}
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
                placeholder="Describe what customers see in the banner image"
                className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">Click Destination Type</label>
              <select
                value={targetType}
                onChange={(e) => {
                  const next = e.target.value as HomepageBannerTargetType;
                  setTargetType(next);
                  if (next === 'shop') setTargetRef('all');
                  else if (next === 'product') setTargetRef(singleOptions[0]?.slug || '');
                  else if (next === 'bundle') setTargetRef(bundleOptions[0]?.slug || '');
                  else setTargetRef(categories[0]?.slug || '');
                }}
                className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
              >
                <option value="product">Single Product</option>
                <option value="bundle">Bundle Offer</option>
                <option value="category">Category Page</option>
                <option value="shop">Shop Collection</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Linked Internal Page <span className="text-red-500">*</span>
              </label>
              {targetType === 'shop' ? (
                <select
                  value={targetRef}
                  onChange={(e) => setTargetRef(e.target.value)}
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                >
                  <option value="all">All Offers (/shop)</option>
                  <option value="single">Single Offers (/shop?filter=single)</option>
                  <option value="bundle">Bundle Offers (/shop?filter=bundle)</option>
                </select>
              ) : targetType === 'category' ? (
                <select
                  value={targetRef}
                  onChange={(e) => setTargetRef(e.target.value)}
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                >
                  <option value="">Select category…</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name} (/category/{c.slug})
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={targetRef}
                  onChange={(e) => setTargetRef(e.target.value)}
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                >
                  <option value="">Select {targetType}…</option>
                  {(targetType === 'bundle' ? bundleOptions : singleOptions).map((p) => (
                    <option key={p.id} value={p.slug}>
                      {p.name} ({formatNgn(p.promotionalPrice && p.promotionalPrice < p.regularPrice ? p.promotionalPrice : p.regularPrice)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">Sort Order</label>
                <input
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                  className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 pt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                  className="rounded border-neutral-300"
                />
                Enabled when published
              </label>
            </div>

            {renderMode === 'composed' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">Eyebrow Label</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={eyebrow}
                    onChange={(e) => setEyebrow(e.target.value)}
                    placeholder="e.g. Cleaning Essential"
                    className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">Subheading (desktop)</label>
                  <input
                    type="text"
                    maxLength={180}
                    value={subheading}
                    onChange={(e) => setSubheading(e.target.value)}
                    placeholder="Concise factual description (no fake % off claims)."
                    className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">CTA Button Label</label>
                  <input
                    type="text"
                    maxLength={32}
                    value={ctaLabel}
                    onChange={(e) => setCtaLabel(e.target.value)}
                    className="w-full text-sm bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5"
                  />
                </div>

                {/* Theme Preset & Custom Color Contrast Controls */}
                <div className="md:col-span-2 space-y-3 border-t border-neutral-100 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-neutral-700">Card Theme &amp; Contrast</span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        textContrastRatio >= 4.5 && btnContrastRatio >= 4.5
                          ? 'bg-emerald-50 text-emerald-800'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      Text {textContrastRatio}:1 · Button {btnContrastRatio}:1 {textContrastRatio >= 4.5 && btnContrastRatio >= 4.5 ? '(AA Pass)' : '(Too Low)'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PRESET_KEYS.map((key) => {
                      const p = BANNER_THEME_PRESETS[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setThemePreset(key)}
                          className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            themePreset === key ? 'ring-2 ring-[#F5A623] border-[#111111]' : 'border-neutral-200'
                          }`}
                          style={{ backgroundColor: p.bg, color: p.fg }}
                        >
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setThemePreset('custom')}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-semibold bg-white text-neutral-800 cursor-pointer ${
                        themePreset === 'custom' ? 'ring-2 ring-[#F5A623] border-[#111111]' : 'border-neutral-200'
                      }`}
                    >
                      Custom Hex
                    </button>
                  </div>
                  {themePreset === 'custom' && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                        Background
                        <input type="text" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-full text-xs font-mono border border-neutral-200 rounded-lg px-2 py-1.5" />
                      </label>
                      <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                        Text
                        <input type="text" value={fgColor} onChange={(e) => setFgColor(e.target.value)} className="w-full text-xs font-mono border border-neutral-200 rounded-lg px-2 py-1.5" />
                      </label>
                      <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                        Eyebrow
                        <input type="text" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-full text-xs font-mono border border-neutral-200 rounded-lg px-2 py-1.5" />
                      </label>
                      <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                        Button BG
                        <input type="text" value={btnBgColor} onChange={(e) => setBtnBgColor(e.target.value)} className="w-full text-xs font-mono border border-neutral-200 rounded-lg px-2 py-1.5" />
                      </label>
                      <label className="text-[11px] font-semibold text-neutral-600 space-y-1 block">
                        Button Text
                        <input type="text" value={btnFgColor} onChange={(e) => setBtnFgColor(e.target.value)} className="w-full text-xs font-mono border border-neutral-200 rounded-lg px-2 py-1.5" />
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="pt-3 border-t border-neutral-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              className="px-4 py-2 rounded-xl border border-neutral-300 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !apiEnabled}
              className="px-5 py-2 rounded-xl bg-[#111111] hover:bg-neutral-800 disabled:bg-neutral-300 text-white text-xs font-bold cursor-pointer"
            >
              {isSaving ? 'Saving…' : editingId ? 'Save Changes' : 'Save Draft'}
            </button>
          </div>
        </form>
      )}

      {/* Existing Banners List */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center text-xs text-neutral-500">
            Loading banners from staging D1…
          </div>
        ) : banners.length === 0 ? (
          <div className="bg-white border border-dashed border-neutral-300 rounded-2xl p-8 text-center space-y-2">
            <p className="text-sm font-bold text-[#111111]">No homepage banners saved yet</p>
            <p className="text-xs text-neutral-500">
              {apiEnabled
                ? 'Click "New Banner Draft" to upload banner creative and publish your first carousel slide.'
                : 'Connect your Cloudflare staging Worker via VITE_STAGING_API_URL to manage persistent banners.'}
            </p>
          </div>
        ) : (
          banners.map((b, idx) => {
            const theme = resolveBannerThemeColors(b);
            const busy = busyId === b.id;
            const isFullImg = (b.renderMode || 'full_image') === 'full_image';
            return (
              <div
                key={b.id}
                className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className="w-28 h-12 rounded-xl overflow-hidden shrink-0 border border-black/10 flex items-center justify-center"
                    style={isFullImg ? undefined : { backgroundColor: theme.bg }}
                  >
                    {b.imageUrl ? (
                      <img src={b.imageUrl} alt={b.imageAlt || b.heading} className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-5 h-5 opacity-40" style={{ color: theme.fg }} />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono text-neutral-400">#{idx + 1}</span>
                      <p className="text-sm font-bold text-[#111111] truncate">{b.heading}</p>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200">
                        {isFullImg ? 'Full Image' : 'Split Card'}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          b.status === 'published'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : b.status === 'archived'
                            ? 'bg-neutral-100 text-neutral-500 border border-neutral-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-600 truncate">
                      {b.targetHref || `/${b.targetType}/${b.targetRef}`} ·{' '}
                      <span className="font-semibold text-[#111111]">
                        {b.derivedPriceLabel || 'Dynamic link'}
                      </span>{' '}
                      {b.mobileImageUrl ? '· Dedicated 16:9 mobile art' : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    onClick={() => void moveBanner(idx, -1)}
                    aria-label="Move up"
                    className="p-2 rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === banners.length - 1}
                    onClick={() => void moveBanner(idx, 1)}
                    aria-label="Move down"
                    className="p-2 rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEditForm(b)}
                    className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  {b.status !== 'published' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(b.id, () => publishStagingBanner(b.id).then(() => {}), `Published "${b.heading}".`)
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Publish</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(b.id, () => unpublishStagingBanner(b.id), `Moved "${b.heading}" back to draft.`)
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Unpublish</span>
                    </button>
                  )}
                  {b.status !== 'archived' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(b.id, () => archiveStagingBanner(b.id), `Archived "${b.heading}".`)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Archive</span>
                    </button>
                  )}
                  {b.status === 'draft' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(b.id, () => deleteStagingDraftBanner(b.id), `Deleted draft "${b.heading}".`)
                      }
                      className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Uploaded Staging Media Library Summary */}
      {apiEnabled && mediaAssets.length > 0 && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#111111]">
              Staging Media Library ({mediaAssets.length} uploaded assets)
            </h3>
            <span className="text-[11px] text-neutral-500">
              In-use assets are protected from accidental deletion
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            {mediaAssets.slice(0, 12).map((m) => (
              <div key={m.id} className="border border-neutral-200 rounded-xl p-1.5 space-y-1 bg-neutral-50">
                <div className="aspect-[16/9] rounded-lg overflow-hidden bg-white border border-black/5">
                  <img src={m.resolvedUrl} alt={m.altHint || m.originalFilename} className="w-full h-full object-cover" />
                </div>
                <div className="flex items-center justify-between gap-1 text-[10px] text-neutral-600">
                  <span className="truncate">{Math.round(m.byteSize / 1024)} KB</span>
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() =>
                      void runAction(m.id, () => deleteStagingMediaAsset(m.id), `Deleted media "${m.originalFilename || m.id}".`)
                    }
                    className="text-red-600 hover:underline cursor-pointer shrink-0"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
