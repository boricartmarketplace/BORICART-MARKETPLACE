import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Save,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Gift,
  Sparkles,
  Flame,
  Video,
  Link as LinkIcon,
  Upload,
  Star,
  Image as ImageIcon,
  Columns,
  Sliders,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Check,
  Clock,
  Tag,
  Zap,
  RefreshCw,
} from 'lucide-react';
import {
  Product,
  ProductPackageOffer,
  ProductReview,
  ProductFaq,
  SalesPageConfig,
  SalesPageCustomSection,
  PagePixelOverride,
  BundleProductItem,
} from '../../types';
import {
  formatNaira,
  uploadProductImage,
  uploadProductVideo,
  FREE_DELIVERY_THRESHOLD,
  normalizeMediaUrl,
} from '../../firebase/services';
import { parseVideoUrl } from '../../utils/videoEmbed';
import { sanitizePagePixelOverride } from '../../services/pixelService';
import { generateSalesPageWithAI } from '../../services/aiSalesPageService';
import { auditProductSalesCopy } from '../../utils/salesCopyAudit';
import { PRE_WRITTEN_PRODUCT_ID_SET } from '../../data/upgradedCatalogCopy';
import { SalesPageEditorPanel } from './SalesPageEditorPanel';
import { CustomSectionsBuilder } from './CustomSectionsBuilder';
import { PixelCodeInput } from './PixelCodeInput';
import { BundleItemsBuilder } from './BundleItemsBuilder';

interface SalesPageManagerTabProps {
  products: Product[];
  initialProductId?: string | null;
  onSaveProduct: (productData: Partial<Product> & { name: string }) => Promise<void>;
  onOpenLiveProduct?: (slug: string) => void;
  compactHeader?: boolean;
}

type EditorSectionTab =
  | 'packages_pricing'
  | 'media_video'
  | 'copy_texts'
  | 'custom_columns'
  | 'reviews_faqs'
  | 'page_pixels';

function createDefaultPackages(unitPrice: number): ProductPackageOffer[] {
  const p = unitPrice > 0 ? unitPrice : 35000;
  return [
    {
      id: `offer-${Date.now()}-1`,
      title: 'Buy 1 Piece (Single Pack)',
      subtext: 'Standard Personal Starter Pack',
      units: 1,
      price: p,
      originalPrice: Math.round(p * 1.3),
      badge: 'Standard Starter Pack',
      gift: '',
      isFreeDelivery: false,
      isPopular: false,
    },
    {
      id: `offer-${Date.now()}-2`,
      title: 'Buy 2 Pieces (Double Pack - Most Popular)',
      subtext: 'Double Pack • 1 for You + 1 for Backup',
      units: 2,
      price: Math.round(p * 0.92) * 2,
      originalPrice: Math.round(p * 1.3) * 2,
      badge: 'MOST POPULAR',
      gift: 'Free Extra Attachment + Scrub Cloth',
      isFreeDelivery: true,
      isPopular: true,
    },
    {
      id: `offer-${Date.now()}-3`,
      title: 'Buy 3 Pieces (Family Pack - Best Value)',
      subtext: '3 Pieces • Complete Family / Household Pack',
      units: 3,
      price: Math.round(p * 0.85) * 3,
      originalPrice: Math.round(p * 1.3) * 3,
      badge: 'BEST VALUE',
      gift: 'Free 2 Extra Attachments + VIP Gift Bag',
      isFreeDelivery: true,
      isPopular: false,
    },
  ];
}

export const SalesPageManagerTab: React.FC<SalesPageManagerTabProps> = ({
  products,
  initialProductId,
  onSaveProduct,
  onOpenLiveProduct,
  compactHeader = false,
}) => {
  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialProductId || products[0]?.id || ''
  );
  const [subTab, setSubTab] = useState<EditorSectionTab>('packages_pricing');

  // Editable fields for the selected product
  const [name, setName] = useState('');
  const [regularPrice, setRegularPrice] = useState<number | ''>('');
  const [promotionalPrice, setPromotionalPrice] = useState<number | ''>('');
  const [stockQuantity, setStockQuantity] = useState<number | ''>(10);
  const [stockStatus, setStockStatus] = useState<'in_stock' | 'low_stock' | 'out_of_stock'>('in_stock');
  const [costPrice, setCostPrice] = useState<number | ''>('');
  const [sourcingType, setSourcingType] = useState<'imported' | 'locally_sourced' | 'both'>('imported');
  const [importedCostPrice, setImportedCostPrice] = useState<number | ''>('');
  const [localCostPrice, setLocalCostPrice] = useState<number | ''>('');
  const [offlineSoldCount, setOfflineSoldCount] = useState<number | ''>('');
  const [deliveryOption, setDeliveryOption] = useState<
    'standard' | 'free_100' | 'free_50' | 'free_30' | 'pay_10' | 'custom_percent' | 'custom'
  >('standard');
  const [customDeliveryDiscount, setCustomDeliveryDiscount] = useState<number | ''>('');
  const [deliveryFeeOverride, setDeliveryFeeOverride] = useState<number | ''>('');
  const [offerMode, setOfferMode] = useState<'single' | 'bundle' | 'tiered'>('tiered');
  const [bundleItems, setBundleItems] = useState<BundleProductItem[]>([]);
  const [packageOffers, setPackageOffers] = useState<ProductPackageOffer[]>([]);

  // Media & Video
  const [photoSlots, setPhotoSlots] = useState<[string, string, string, string]>(['', '', '', '']);
  const [slotUrlInputs, setSlotUrlInputs] = useState<[string, string, string, string]>(['', '', '', '']);
  const [mainImage, setMainImage] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const lastHydratedProductIdRef = useRef<string | null>(null);

  // Core Sales Copy
  const [urgencyNotice, setUrgencyNotice] = useState('');
  const [headline, setHeadline] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [enableTimer, setEnableTimer] = useState(true);
  const [timerHeadline, setTimerHeadline] = useState('');
  const [timerHours, setTimerHours] = useState<number>(24);
  const [storyHeadline, setStoryHeadline] = useState('');
  const [storyText, setStoryText] = useState('');
  const [problem, setProblem] = useState('');
  const [solution, setSolution] = useState('');
  const [benefitsList, setBenefitsList] = useState<string[]>([]);
  const [newBenefitInput, setNewBenefitInput] = useState('');
  const [guaranteeText, setGuaranteeText] = useState('');
  const [description, setDescription] = useState('');
  const [specifications, setSpecifications] = useState('');
  const [usageInstructions, setUsageInstructions] = useState('');

  // Full Sales Page Overrides, Custom Columns, Reviews, FAQs & Dedicated Page Pixels
  const [salesPageConfig, setSalesPageConfig] = useState<SalesPageConfig>({});
  const [customSections, setCustomSections] = useState<SalesPageCustomSection[]>([]);
  const [reviewsList, setReviewsList] = useState<ProductReview[]>([]);
  const [faqsList, setFaqsList] = useState<ProductFaq[]>([]);
  const [productPixels, setProductPixels] = useState<PagePixelOverride>({
    facebookPixelId: '',
    googleTagId: '',
    tiktokPixelId: '',
    pinterestTagId: '',
    customEventName: '',
    enabled: true,
  });

  // Save state
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingCopy, setIsGeneratingCopy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sync external product selection jump
  useEffect(() => {
    if (initialProductId && products.some((p) => p.id === initialProductId)) {
      setSelectedProductId(initialProductId);
    } else if (!selectedProductId && products.length > 0) {
      setSelectedProductId(products[0].id);
    }
  }, [initialProductId, products]);

  const activeProduct = products.find((p) => p.id === selectedProductId) || products[0] || null;

  const copyAudit = useMemo(() => {
    if (!activeProduct) return null;
    return auditProductSalesCopy(
      {
        ...activeProduct,
        name: name || activeProduct.name,
        headline,
        shortDescription,
        description,
        storyHeadline,
        storyText,
        problem,
        solution,
        benefits: benefitsList,
        specifications,
        usageInstructions,
      },
      PRE_WRITTEN_PRODUCT_ID_SET
    );
  }, [
    activeProduct,
    name,
    headline,
    shortDescription,
    description,
    storyHeadline,
    storyText,
    problem,
    solution,
    benefitsList,
    specifications,
    usageInstructions,
  ]);

  // Hydrate editor ONLY when switching to a different product so background refreshes never wipe unsaved photo/video edits
  useEffect(() => {
    if (!activeProduct) return;
    if (lastHydratedProductIdRef.current === activeProduct.id) return;
    lastHydratedProductIdRef.current = activeProduct.id;

    setName(activeProduct.name || '');
    setRegularPrice(activeProduct.regularPrice ?? '');
    setPromotionalPrice(activeProduct.promotionalPrice ?? '');
    setStockQuantity(activeProduct.stockQuantity ?? 10);
    setStockStatus(activeProduct.stockStatus || 'in_stock');
    setCostPrice(activeProduct.costPrice ?? '');
    setSourcingType(
      activeProduct.sourcingType ||
        (activeProduct.localCostPrice && !activeProduct.importedCostPrice
          ? 'locally_sourced'
          : activeProduct.localCostPrice && activeProduct.importedCostPrice
          ? 'both'
          : 'imported')
    );
    setImportedCostPrice(activeProduct.importedCostPrice ?? '');
    setLocalCostPrice(activeProduct.localCostPrice ?? '');
    setOfflineSoldCount(activeProduct.offlineSoldCount ?? '');

    if (activeProduct.isFreeDelivery || activeProduct.deliveryDiscountPercent === 100) {
      setDeliveryOption('free_100');
      setCustomDeliveryDiscount(100);
      setDeliveryFeeOverride('');
    } else if (activeProduct.deliveryDiscountPercent === 50) {
      setDeliveryOption('free_50');
      setCustomDeliveryDiscount(50);
      setDeliveryFeeOverride('');
    } else if (activeProduct.deliveryDiscountPercent === 30) {
      setDeliveryOption('free_30');
      setCustomDeliveryDiscount(30);
      setDeliveryFeeOverride('');
    } else if (activeProduct.deliveryDiscountPercent === 90) {
      setDeliveryOption('pay_10');
      setCustomDeliveryDiscount(90);
      setDeliveryFeeOverride('');
    } else if (
      typeof activeProduct.deliveryDiscountPercent === 'number' &&
      activeProduct.deliveryDiscountPercent > 0
    ) {
      setDeliveryOption('custom_percent');
      setCustomDeliveryDiscount(activeProduct.deliveryDiscountPercent);
      setDeliveryFeeOverride('');
    } else if (
      activeProduct.deliveryFeeOverride !== undefined &&
      activeProduct.deliveryFeeOverride !== null &&
      activeProduct.deliveryFeeOverride >= 0
    ) {
      setDeliveryOption('custom');
      setCustomDeliveryDiscount('');
      setDeliveryFeeOverride(activeProduct.deliveryFeeOverride);
    } else {
      setDeliveryOption('standard');
      setCustomDeliveryDiscount('');
      setDeliveryFeeOverride('');
    }

    const detectedMode: 'single' | 'bundle' | 'tiered' =
      activeProduct.offerMode ||
      (activeProduct.productType === 'bundle' ||
      (activeProduct.bundleItems && activeProduct.bundleItems.length > 0)
        ? 'bundle'
        : Array.isArray(activeProduct.packageOffers) && activeProduct.packageOffers.length === 0
        ? 'single'
        : 'tiered');
    setOfferMode(detectedMode);
    setBundleItems(Array.isArray(activeProduct.bundleItems) ? activeProduct.bundleItems : []);

    const baseUnit = Number(activeProduct.promotionalPrice) || Number(activeProduct.regularPrice) || 35000;
    if (activeProduct.packageOffers && activeProduct.packageOffers.length > 0) {
      setPackageOffers(activeProduct.packageOffers);
    } else if (detectedMode === 'tiered') {
      setPackageOffers(createDefaultPackages(baseUnit));
    } else {
      setPackageOffers([]);
    }

    const imgs = Array.from(
      new Set(
        [
          activeProduct.mainImage,
          ...(Array.isArray(activeProduct.images) ? activeProduct.images : []),
        ].filter((img): img is string => Boolean(img && img.trim()))
      )
    );
    setPhotoSlots([imgs[0] || '', imgs[1] || '', imgs[2] || '', imgs[3] || '']);
    setSlotUrlInputs(['', '', '', '']);
    setMainImage(activeProduct.mainImage || imgs[0] || '');
    setVideoUrl(activeProduct.videoUrl || '');

    setUrgencyNotice(activeProduct.urgencyNotice || '');
    setHeadline(activeProduct.headline || '');
    setShortDescription(activeProduct.shortDescription || '');
    setEnableTimer(activeProduct.enableTimer !== false);
    setTimerHeadline(activeProduct.timerHeadline || "TODAY'S PROMOTIONAL DISCOUNT EXPIRES IN:");
    setTimerHours(activeProduct.timerHours || 24);
    setStoryHeadline(activeProduct.storyHeadline || '');
    setStoryText(activeProduct.storyText || '');
    setProblem(activeProduct.problem || '');
    setSolution(activeProduct.solution || '');
    setBenefitsList(Array.isArray(activeProduct.benefits) ? activeProduct.benefits : []);
    setNewBenefitInput('');
    setGuaranteeText(activeProduct.guaranteeText || '');
    setDescription(activeProduct.description || '');
    setSpecifications(activeProduct.specifications || '');
    setUsageInstructions(activeProduct.usageInstructions || '');

    setSalesPageConfig(activeProduct.salesPageConfig || {});
    setCustomSections(Array.isArray(activeProduct.customSections) ? activeProduct.customSections : []);
    setReviewsList(Array.isArray(activeProduct.reviewsList) ? activeProduct.reviewsList : []);
    setFaqsList(Array.isArray(activeProduct.faqsList) ? activeProduct.faqsList : []);
    setProductPixels({
      facebookPixelId: activeProduct.productPixels?.facebookPixelId || '',
      googleTagId: activeProduct.productPixels?.googleTagId || '',
      tiktokPixelId: activeProduct.productPixels?.tiktokPixelId || '',
      pinterestTagId: activeProduct.productPixels?.pinterestTagId || '',
      customEventName: activeProduct.productPixels?.customEventName || '',
      enabled: activeProduct.productPixels?.enabled !== false,
    });
    setMediaError(null);
    setSaveMessage(null);
  }, [activeProduct?.id]);

  if (!activeProduct) {
    return (
      <div className="bg-white rounded-3xl border border-gray-200 p-10 text-center space-y-2">
        <p className="text-sm font-bold text-gray-800">No products available yet.</p>
        <p className="text-xs text-gray-500">Create a product first in the Products tab, then customize its entire sales page and packages here.</p>
      </div>
    );
  }

  // Package Handlers
  const handleAddPackage = () => {
    const nextUnits = packageOffers.length + 1;
    const base = Number(promotionalPrice) || Number(regularPrice) || 35000;
    const discountedPrice = Math.round(base * (nextUnits === 1 ? 1 : nextUnits === 2 ? 0.92 : 0.82)) * nextUnits;
    const origPrice = (Number(regularPrice) || Math.round(base * 1.3)) * nextUnits;

    setPackageOffers((prev) => [
      ...prev,
      {
        id: `offer-${Date.now()}`,
        title: `Buy ${nextUnits} ${nextUnits === 1 ? 'Piece' : 'Pieces'}`,
        subtext: `${nextUnits} ${nextUnits === 1 ? 'Piece' : 'Pieces'} Value Bundle`,
        units: nextUnits,
        price: discountedPrice,
        originalPrice: origPrice,
        badge: 'SPECIAL DEAL',
        gift: '',
        isFreeDelivery: nextUnits >= 2,
        isPopular: false,
      },
    ]);
  };

  const handleUpdatePackage = (
    id: string,
    field: keyof ProductPackageOffer,
    value: any
  ) => {
    setPackageOffers((prev) =>
      prev.map((pkg) => {
        if (pkg.id !== id) {
          if (field === 'isPopular' && value === true) {
            return { ...pkg, isPopular: false };
          }
          return pkg;
        }
        return { ...pkg, [field]: value };
      })
    );
  };

  const handleRemovePackage = (id: string) => {
    setPackageOffers((prev) => prev.filter((p) => p.id !== id));
  };

  const handleMovePackage = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= packageOffers.length) return;
    const next = [...packageOffers];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setPackageOffers(next);
  };

  const handleAutoCalculatePackages = () => {
    const unitPrice = Number(promotionalPrice) || Number(regularPrice) || 35000;
    const origUnit =
      Number(promotionalPrice) > 0 && Number(regularPrice) > Number(promotionalPrice)
        ? Number(regularPrice)
        : Math.round(unitPrice * 1.3);

    setPackageOffers((prev) =>
      (prev.length > 0 ? prev : createDefaultPackages(unitPrice)).map((pkg) => {
        const units = Math.max(1, Number(pkg.units) || 1);
        const factor = units === 1 ? 1 : units === 2 ? 0.92 : units === 3 ? 0.85 : 0.8;
        return {
          ...pkg,
          price: units === 1 ? unitPrice : Math.round(unitPrice * factor) * units,
          originalPrice: origUnit * units,
        };
      })
    );
  };

  // Photo slot handlers
  const handleSlotUpload = async (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingSlot(idx);
    setMediaError(null);
    try {
      const url = await uploadProductImage(file);
      const next = [...photoSlots] as [string, string, string, string];
      next[idx] = url;
      setPhotoSlots(next);
      if (idx === 0 || !mainImage) setMainImage(url);
    } catch (err: any) {
      console.error('Upload failed:', err);
      setMediaError(err?.message || 'Could not upload photo. Please try a JPG/PNG/WebP image under 10MB.');
    } finally {
      setUploadingSlot(null);
      e.target.value = '';
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingVideo(true);
    setMediaError(null);
    try {
      const uploadedVideoUrl = await uploadProductVideo(file);
      setVideoUrl(uploadedVideoUrl);
    } catch (err: any) {
      console.error('Video upload failed:', err);
      setMediaError(
        err?.message || 'Could not upload video. Please upload an MP4/WebM/MOV file under 50MB or paste a YouTube/Facebook/TikTok link.'
      );
    } finally {
      setIsUploadingVideo(false);
      e.target.value = '';
    }
  };

  const handleSlotUrlApply = (idx: number) => {
    const raw = normalizeMediaUrl(slotUrlInputs[idx]);
    if (!raw) return;
    setMediaError(null);
    const next = [...photoSlots] as [string, string, string, string];
    next[idx] = raw;
    setPhotoSlots(next);
    if (idx === 0 || !mainImage) setMainImage(raw);
    const cleared = [...slotUrlInputs] as [string, string, string, string];
    cleared[idx] = '';
    setSlotUrlInputs(cleared);
  };

  const handleClearSlot = (idx: number) => {
    const removed = photoSlots[idx];
    const next = [...photoSlots] as [string, string, string, string];
    next[idx] = '';
    setPhotoSlots(next);
    if (mainImage === removed) {
      setMainImage(next.find(Boolean) || '');
    }
  };

  // Benefits handlers
  const handleAddBenefit = () => {
    const clean = newBenefitInput.trim();
    if (!clean) return;
    setBenefitsList((prev) => [...prev, clean]);
    setNewBenefitInput('');
  };

  // Reviews & FAQs handlers
  const handleAddReview = () => {
    setReviewsList((prev) => [
      ...prev,
      {
        id: `rev-${Date.now()}`,
        author: '',
        location: 'Lagos',
        rating: 5,
        comment: '',
        date: 'Just now',
        verifiedBuyer: true,
      },
    ]);
  };

  const handleAddFaq = () => {
    setFaqsList((prev) => [
      ...prev,
      {
        id: `faq-${Date.now()}`,
        question: '',
        answer: '',
      },
    ]);
  };

  // AI product-specific Nigerian English copy rewriter (preserves images, video, prices, cost, delivery & pixels)
  const handleRewriteCopyWithAI = async () => {
    if (!activeProduct) return;
    const targetName = (name || activeProduct.name).trim();
    if (!targetName) {
      setSaveMessage({ type: 'error', text: 'Please enter the Product Name before generating AI copy.' });
      return;
    }

    setIsGeneratingCopy(true);
    setSaveMessage(null);
    try {
      const bundleSummary =
        offerMode === 'bundle' && bundleItems.length > 0
          ? bundleItems.map((b) => `${b.quantity}x ${b.productName}`).join(', ')
          : undefined;

      const generated = await generateSalesPageWithAI({
        productName: targetName,
        categoryName: activeProduct.categoryName,
        existingDescription: description || shortDescription,
        specifications,
        offerMode,
        bundleItemsSummary: bundleSummary,
        price: Number(promotionalPrice) || Number(regularPrice) || activeProduct.regularPrice,
        tags: activeProduct.tags,
      });

      if (generated.headline) setHeadline(generated.headline);
      if (generated.shortDescription) setShortDescription(generated.shortDescription);
      if (generated.description) setDescription(generated.description);
      if (generated.storyHeadline) setStoryHeadline(generated.storyHeadline);
      if (generated.storyText) setStoryText(generated.storyText);
      if (generated.problem) setProblem(generated.problem);
      if (generated.solution) setSolution(generated.solution);
      if (Array.isArray(generated.benefits) && generated.benefits.length > 0) {
        setBenefitsList(generated.benefits);
      }
      if (generated.urgencyNotice) setUrgencyNotice(generated.urgencyNotice);
      if (generated.timerHeadline) setTimerHeadline(generated.timerHeadline);
      if (generated.timerHours) setTimerHours(generated.timerHours);
      if (generated.guaranteeText) setGuaranteeText(generated.guaranteeText);
      if (generated.specifications) setSpecifications(generated.specifications);
      if (generated.usageInstructions) setUsageInstructions(generated.usageInstructions);
      if (Array.isArray(generated.faqsList) && generated.faqsList.length > 0) {
        setFaqsList(generated.faqsList);
      }
      if (
        !salesPageConfig?.customReviewsManaged &&
        Array.isArray(generated.reviewsList) &&
        generated.reviewsList.length > 0
      ) {
        setReviewsList(generated.reviewsList);
      }

      setSubTab('copy_texts');
      setSaveMessage({
        type: 'success',
        text: `AI rewrote tailored sales copy for "${targetName}" in natural Nigerian English. Review below and click "Save & Publish All Changes".`,
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'error',
        text: err?.message || 'Failed to generate product-specific sales copy. Please try again.',
      });
    } finally {
      setIsGeneratingCopy(false);
    }
  };

  // Save everything directly to Firestore
  const handleSaveAll = async () => {
    if (!name.trim()) {
      setSaveMessage({ type: 'error', text: 'Product name cannot be empty.' });
      return;
    }

    setIsSaving(true);
    setSaveMessage(null);
    setMediaError(null);
    try {
      // Automatically merge any pasted photo URLs the user typed without clicking "Set"
      const mergedSlots = photoSlots.map((slot, idx) => {
        const pendingUrl = normalizeMediaUrl(slotUrlInputs[idx]);
        return pendingUrl || normalizeMediaUrl(slot);
      }) as [string, string, string, string];

      if (slotUrlInputs.some((u) => Boolean(u && u.trim()))) {
        setPhotoSlots(mergedSlots);
        setSlotUrlInputs(['', '', '', '']);
      }

      const filledImages = mergedSlots.filter((u) => u && u.trim());
      const effectiveMain =
        (mainImage && filledImages.includes(mainImage) ? mainImage : filledImages[0]) ||
        activeProduct.mainImage;
      const effectiveImages = Array.from(
        new Set([effectiveMain, ...filledImages].filter(Boolean))
      );

      await onSaveProduct({
        ...activeProduct,
        id: activeProduct.id,
        name: name.trim(),
        regularPrice: Number(regularPrice) || 0,
        promotionalPrice:
          promotionalPrice !== '' && Number(promotionalPrice) > 0
            ? Number(promotionalPrice)
            : undefined,
        stockQuantity: Number(stockQuantity) || 0,
        stockStatus,
        costPrice: costPrice !== '' ? Number(costPrice) : activeProduct.costPrice || 0,
        sourcingType,
        importedCostPrice: importedCostPrice !== '' ? Number(importedCostPrice) : undefined,
        localCostPrice: localCostPrice !== '' ? Number(localCostPrice) : undefined,
        offlineSoldCount: offlineSoldCount !== '' ? Math.max(0, Number(offlineSoldCount)) : 0,
        deliveryDiscountPercent:
          deliveryOption === 'free_100'
            ? 100
            : deliveryOption === 'free_50'
            ? 50
            : deliveryOption === 'free_30'
            ? 30
            : deliveryOption === 'pay_10'
            ? 90
            : deliveryOption === 'custom_percent'
            ? Math.max(0, Math.min(100, Number(customDeliveryDiscount) || 0))
            : 0,
        isFreeDelivery:
          deliveryOption === 'free_100' ||
          (deliveryOption === 'custom_percent' && Number(customDeliveryDiscount) >= 100),
        deliveryFeeOverride:
          deliveryOption === 'custom' && deliveryFeeOverride !== ''
            ? Number(deliveryFeeOverride)
            : undefined,
        offerMode,
        productType:
          offerMode === 'bundle'
            ? 'bundle'
            : activeProduct.productType === 'bundle'
            ? 'physical'
            : activeProduct.productType || 'physical',
        bundleItems: offerMode === 'bundle' ? bundleItems : [],
        packageOffers: offerMode === 'single' ? [] : packageOffers,
        mainImage: effectiveMain,
        images: effectiveImages,
        videoUrl: videoUrl.trim() || undefined,
        urgencyNotice: urgencyNotice.trim() || undefined,
        headline: headline.trim() || undefined,
        shortDescription: shortDescription.trim(),
        enableTimer,
        timerHeadline: timerHeadline.trim() || undefined,
        timerHours: Number(timerHours) || 24,
        storyHeadline: storyHeadline.trim() || undefined,
        storyText: storyText.trim() || undefined,
        problem: problem.trim() || undefined,
        solution: solution.trim() || undefined,
        benefits: benefitsList.filter((b) => b.trim()).length > 0 ? benefitsList.filter((b) => b.trim()) : undefined,
        guaranteeText: guaranteeText.trim() || undefined,
        description: description.trim(),
        specifications: specifications.trim(),
        usageInstructions: usageInstructions.trim(),
        salesPageConfig: Object.keys(salesPageConfig).length > 0 ? salesPageConfig : undefined,
        customSections: customSections.length > 0 ? customSections : undefined,
        reviewsList: reviewsList.filter((r) => r.author.trim() || r.comment.trim()),
        faqsList: faqsList.filter((f) => f.question.trim() || f.answer.trim()),
        productPixels: sanitizePagePixelOverride(productPixels),
      });

      setSaveMessage({
        type: 'success',
        text: `Saved all prices, packages, custom columns & sales page edits for "${name.trim()}". Live page updated immediately.`,
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'error',
        text: err?.message || 'Failed to save changes. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Product Selector & Live Save Bar */}
      <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className={`font-black text-[#1F1F1F] ${compactHeader ? 'text-lg' : 'text-xl sm:text-2xl'}`}>
              Sales Page &amp; Packages Editor
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Select any product to add/edit packages, change prices, add custom columns, embed YouTube/Facebook/TikTok videos, and edit every single word on its sales page.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenLiveProduct && (
              <button
                type="button"
                onClick={() => onOpenLiveProduct(activeProduct.slug)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Live Page</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-black font-black rounded-xl text-xs shadow-xs transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving Changes...' : 'Save & Publish All Changes'}</span>
            </button>
          </div>
        </div>

        {/* Product Selector Dropdown & Copy Health */}
        <div className="flex flex-col lg:flex-row lg:items-end gap-3 pt-3 border-t border-gray-100">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <img
              src={mainImage || activeProduct.mainImage}
              alt={activeProduct.name}
              className="w-11 h-11 rounded-xl object-cover border border-gray-200 shrink-0 bg-gray-50"
            />
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Currently Editing Product Sales Page:
              </label>
              <select
                value={activeProduct.id}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full text-xs sm:text-sm font-bold bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2 text-gray-900 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              >
                {products.map((p) => {
                  const modeLabel =
                    p.offerMode === 'bundle' || p.productType === 'bundle'
                      ? `Bundle • ${p.bundleItems?.length || 0} items`
                      : p.offerMode === 'single'
                      ? 'Single Offer'
                      : `${p.packageOffers?.length || 3} packages`;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatNaira(p.promotionalPrice || p.regularPrice)} ({modeLabel})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {copyAudit && (
              <span
                title={copyAudit.reasons.join(' • ') || 'Copy matches this product'}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-extrabold border ${
                  copyAudit.needsRewrite
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                }`}
              >
                {copyAudit.needsRewrite ? (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>Copy Status: {copyAudit.label}</span>
              </span>
            )}
            <button
              type="button"
              disabled={isGeneratingCopy}
              onClick={handleRewriteCopyWithAI}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1F1F1F] hover:bg-black disabled:opacity-60 text-[#F5A623] rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {isGeneratingCopy ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isGeneratingCopy ? 'Writing Product Copy...' : 'Rewrite Copy with AI'}</span>
            </button>
          </div>
        </div>

        {/* Sub-navigation Pills (Wrapping cleanly so nothing is ever hidden!) */}
        <div className="flex flex-wrap gap-2 pt-2">
          {[
            {
              id: 'packages_pricing' as EditorSectionTab,
              label:
                offerMode === 'single'
                  ? '1. Single Price & Type'
                  : offerMode === 'bundle'
                  ? `1. Bundle (${bundleItems.length} Items)`
                  : `1. Prices & Packages (${packageOffers.length})`,
              icon: Tag,
            },
            {
              id: 'media_video' as EditorSectionTab,
              label: '2. Photos & Video (YT / FB / TikTok)',
              icon: Video,
            },
            {
              id: 'copy_texts' as EditorSectionTab,
              label: '3. Edit All Sales Page Text',
              icon: Sliders,
            },
            {
              id: 'custom_columns' as EditorSectionTab,
              label: `4. Custom Columns (${customSections.length})`,
              icon: Columns,
            },
            {
              id: 'reviews_faqs' as EditorSectionTab,
              label: `5. Reviews (${reviewsList.length}) & FAQs (${faqsList.length})`,
              icon: Star,
            },
            {
              id: 'page_pixels' as EditorSectionTab,
              label: '6. Page Pixels',
              icon: Zap,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  active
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

        {saveMessage && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              saveMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {saveMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{saveMessage.text}</span>
          </div>
        )}
      </div>

      {/* ====================================================================
          SECTION 1: PRICES, DELIVERY & FULL PACKAGES MANAGER
         ==================================================================== */}
      {subTab === 'packages_pricing' && (
        <div className="space-y-6">
          {/* Base Price, Sale Price & Stock */}
          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
            <div>
              <h4 className="text-sm font-black text-gray-900">
                Base Product Pricing, Stock &amp; Delivery Fee
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Update the main selling price shown at the top of the sales page and control shipping rules for this product.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Product Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full text-xs sm:text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Regular Price (₦)
                </label>
                <input
                  type="number"
                  min="0"
                  value={regularPrice}
                  onChange={(e) =>
                    setRegularPrice(e.target.value !== '' ? Number(e.target.value) : '')
                  }
                  className="w-full text-xs sm:text-sm font-bold tabular-nums bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Promotional / Sale Price (₦)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Optional discount price"
                  value={promotionalPrice}
                  onChange={(e) =>
                    setPromotionalPrice(e.target.value !== '' ? Number(e.target.value) : '')
                  }
                  className="w-full text-xs sm:text-sm font-bold tabular-nums bg-amber-50/60 border border-amber-300 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={stockQuantity}
                    onChange={(e) =>
                      setStockQuantity(e.target.value !== '' ? Number(e.target.value) : '')
                    }
                    className="w-full text-xs sm:text-sm font-bold tabular-nums bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Status
                  </label>
                  <select
                    value={stockStatus}
                    onChange={(e) =>
                      setStockStatus(e.target.value as 'in_stock' | 'low_stock' | 'out_of_stock')
                    }
                    className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-2 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  >
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Low Stock</option>
                    <option value="out_of_stock">Out</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Cost Price (Imported / Local) & Offline Sold */}
            <div className="pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Sourcing Origin
                </label>
                <select
                  value={sourcingType}
                  onChange={(e) => setSourcingType(e.target.value as any)}
                  className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                >
                  <option value="imported">Imported Item</option>
                  <option value="locally_sourced">Locally Sourced</option>
                  <option value="both">Imported &amp; Local</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-blue-900 mb-1">
                  Imported Cost (₦)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 12000"
                  value={importedCostPrice}
                  onChange={(e) => {
                    const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                    setImportedCostPrice(val);
                    if (val !== '' && (sourcingType === 'imported' || costPrice === '')) setCostPrice(val);
                  }}
                  className="w-full text-xs font-bold tabular-nums bg-gray-50 border border-blue-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                  Local Sourced Cost (₦)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 9500"
                  value={localCostPrice}
                  onChange={(e) => {
                    const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                    setLocalCostPrice(val);
                    if (val !== '' && (sourcingType === 'locally_sourced' || (importedCostPrice === '' && costPrice === ''))) setCostPrice(val);
                  }}
                  className="w-full text-xs font-bold tabular-nums bg-gray-50 border border-emerald-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-gray-700 mb-1">
                  Active Cost Price (₦)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="COGS"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value !== '' ? Number(e.target.value) : '')}
                  className="w-full text-xs font-bold tabular-nums bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-purple-900 mb-1">
                  Units Sold Offline
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={offlineSoldCount}
                  onChange={(e) => setOfflineSoldCount(e.target.value !== '' ? Math.max(0, Number(e.target.value)) : '')}
                  className="w-full text-xs font-bold tabular-nums bg-gray-50 border border-purple-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            {/* Adjustable Delivery Option */}
            <div className="pt-3 border-t border-gray-100 space-y-3">
              <label className="block text-xs font-bold text-gray-800">
                Adjustable Delivery Fee Rule for this Product
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {[
                  {
                    id: 'standard' as const,
                    title: 'Standard Flat Nationwide Rate (₦5,000)',
                    desc: `Flat ₦5,000 across all 36 states & FCT (FREE >= ${formatNaira(FREE_DELIVERY_THRESHOLD)})`,
                  },
                  {
                    id: 'free_100' as const,
                    title: '100% Free Delivery',
                    desc: '₦0 delivery fee nationwide for this product',
                  },
                  {
                    id: 'free_50' as const,
                    title: '50% Free Delivery',
                    desc: 'Customer pays 50% of the flat nationwide delivery fee',
                  },
                  {
                    id: 'free_30' as const,
                    title: '30% Free Delivery',
                    desc: '30% off delivery (customer pays 70% of fee)',
                  },
                  {
                    id: 'pay_10' as const,
                    title: '10% of Delivery Fee',
                    desc: 'Customer pays only 10% of delivery fee (90% Free)',
                  },
                  {
                    id: 'custom_percent' as const,
                    title: 'Custom % Free Discount',
                    desc: 'Enter any custom % discount off delivery fee',
                  },
                  {
                    id: 'custom' as const,
                    title: 'Custom Flat Delivery Fee (₦)',
                    desc: 'Set a fixed delivery price specifically for this product',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      deliveryOption === opt.id
                        ? 'bg-amber-50/60 border-[#F5A623]'
                        : 'bg-gray-50 border-gray-200 hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      checked={deliveryOption === opt.id}
                      onChange={() => {
                        setDeliveryOption(opt.id);
                        if (opt.id === 'free_100') setCustomDeliveryDiscount(100);
                        else if (opt.id === 'free_50') setCustomDeliveryDiscount(50);
                        else if (opt.id === 'free_30') setCustomDeliveryDiscount(30);
                        else if (opt.id === 'pay_10') setCustomDeliveryDiscount(90);
                      }}
                      className="mt-0.5 text-[#F5A623] focus:ring-[#F5A623]"
                    />
                    <div>
                      <span className="font-bold text-gray-900 block">{opt.title}</span>
                      <span className="text-[11px] text-gray-500 block">{opt.desc}</span>
                    </div>
                  </label>
                ))}
              </div>

              {deliveryOption === 'custom_percent' && (
                <div className="flex flex-wrap items-center gap-3 p-3 bg-sky-50/60 rounded-xl border border-sky-200">
                  <label className="text-xs font-bold text-gray-800">
                    Custom Delivery Discount (% Free):
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    placeholder="e.g. 25"
                    value={customDeliveryDiscount}
                    onChange={(e) =>
                      setCustomDeliveryDiscount(
                        e.target.value !== '' ? Math.max(0, Math.min(100, Number(e.target.value))) : ''
                      )
                    }
                    className="w-28 text-xs font-bold tabular-nums bg-white border border-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#F5A623]"
                  />
                  <span className="text-[11px] text-gray-600 font-semibold">
                    Customer pays {Math.max(0, 100 - (Number(customDeliveryDiscount) || 0))}% of delivery fee
                  </span>
                </div>
              )}

              {deliveryOption === 'custom' && (
                <div className="flex flex-wrap items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <label className="text-xs font-bold text-gray-800">
                    Custom Delivery Fee (₦):
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 3000"
                    value={deliveryFeeOverride}
                    onChange={(e) =>
                      setDeliveryFeeOverride(e.target.value !== '' ? Number(e.target.value) : '')
                    }
                    className="w-40 text-xs font-bold tabular-nums bg-white border border-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              )}

              {/* Storewide ₦25,000 Delivery Policy Preview */}
              <div className="p-3.5 rounded-2xl border bg-gray-50 border-gray-200 text-xs space-y-1">
                <p className="font-black text-gray-900">
                  Nationwide Doorstep Delivery Rule (Threshold: {formatNaira(FREE_DELIVERY_THRESHOLD)} or above):
                </p>
                <p className="text-gray-600">
                  • Orders of <strong>{formatNaira(FREE_DELIVERY_THRESHOLD)} or above</strong> (or approved Bundle Offers) qualify for{' '}
                  <strong className="text-emerald-700">100% FREE Boricart Nationwide Delivery</strong>.
                  <br />• Single Offer orders <strong>below {formatNaira(FREE_DELIVERY_THRESHOLD)}</strong> apply the{' '}
                  <strong className="text-amber-800">flat ₦5,000 nationwide fee adjusted by the percentage above</strong> across all 36 states &amp; FCT.
                </p>
              </div>
            </div>
          </div>

          {/* LISTING FORMAT SWITCHER (SINGLE vs BUNDLE vs TIERED) */}
          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div>
              <h4 className="text-sm font-black text-gray-900">
                Sales Page Offer Format
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Choose whether visitors see a single direct product checkout, a multi-product bundle (3–4+ items combined), or Buy 1/2/3 quantity tiers.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  id: 'single' as const,
                  title: 'Single Product',
                  desc: 'Clean 1-item sales page with direct qty (- / +) and Add to Cart.',
                },
                {
                  id: 'bundle' as const,
                  title: 'Bundle Offer (3–4+ Items)',
                  desc: 'Select multiple catalog products to sell together as one bundle deal.',
                },
                {
                  id: 'tiered' as const,
                  title: 'Multi-Pack Tiers',
                  desc: 'Show Buy 1 / Buy 2 / Buy 3 radio package cards on the order form.',
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setOfferMode(m.id);
                    if (m.id === 'tiered' && packageOffers.length === 0) {
                      const base = Number(promotionalPrice) || Number(regularPrice) || 35000;
                      setPackageOffers(createDefaultPackages(base));
                    }
                  }}
                  className={`text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer ${
                    offerMode === m.id
                      ? 'bg-amber-50/80 border-[#F5A623]'
                      : 'bg-gray-50/70 border-gray-200 hover:bg-white'
                  }`}
                >
                  <p className="text-xs font-black text-gray-900">{m.title}</p>
                  <p className="text-[11px] text-gray-600 mt-1">{m.desc}</p>
                </button>
              ))}
            </div>

            {offerMode === 'single' && (
              <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
                <p className="font-bold">Single Product Sales Page Active</p>
                <p className="mt-1">
                  Customers will order directly at your price above (
                  <strong>{formatNaira(Number(promotionalPrice) || Number(regularPrice) || 0)}</strong>
                  ) with a quantity selector and Cart option to combine items to reach {formatNaira(FREE_DELIVERY_THRESHOLD)}+ for free delivery. No multi-pack radio cards are forced.
                </p>
              </div>
            )}

            {offerMode === 'bundle' && (
              <BundleItemsBuilder
                allProducts={products}
                excludeProductId={activeProduct.id}
                bundleItems={bundleItems}
                onChange={setBundleItems}
                onApplyCombinedValue={(combined: number) => {
                  setRegularPrice(combined);
                }}
                onImportBundlePhotos={(urls: string[]) => {
                  if (urls.length === 0) return;
                  const nextSlots: [string, string, string, string] = [
                    urls[0] || photoSlots[0] || '',
                    urls[1] || photoSlots[1] || '',
                    urls[2] || photoSlots[2] || '',
                    urls[3] || photoSlots[3] || '',
                  ];
                  setPhotoSlots(nextSlots);
                  if (!mainImage && nextSlots[0]) {
                    setMainImage(nextSlots[0]);
                  }
                }}
              />
            )}
          </div>

          {/* FULL PACKAGES & BUNDLE DEALS MANAGER (Shown for Tiered mode, or optional extra packs for Bundle) */}
          {offerMode !== 'single' && (
          <div className="bg-white rounded-3xl border-2 border-amber-300 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-amber-200">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#F5A623] text-black flex items-center justify-center shrink-0">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm sm:text-base font-black text-gray-900">
                    Order Form Packages, Prices &amp; Free Gifts ({packageOffers.length} Active)
                  </h4>
                  <p className="text-xs text-gray-600 mt-0.5">
                    Add unlimited packages (Buy 1, Buy 2, Buy 3, Buy 5, VIP Pack), change any price or struck-through price, add free gifts, and reorder them freely.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAutoCalculatePackages}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D98200]" />
                  <span>Auto-Calculate Prices</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddPackage}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-black transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F5A623]" />
                  <span>Add New Package</span>
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {packageOffers.map((pkg, idx) => (
                <div
                  key={pkg.id || idx}
                  className={`p-4 sm:p-5 rounded-2xl border-2 space-y-4 transition-colors ${
                    pkg.isPopular
                      ? 'bg-amber-50/40 border-[#F5A623]'
                      : 'bg-gray-50/60 border-gray-200'
                  }`}
                >
                  {/* Package Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-200/80">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-gray-900 text-white text-xs font-black flex items-center justify-center tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-xs sm:text-sm font-black text-gray-900">
                        {pkg.title || `Package #${idx + 1}`}
                      </span>
                      <span className="text-xs font-bold text-[#B91C1C] tabular-nums">
                        — {formatNaira(pkg.price || 0)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-gray-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(pkg.isPopular)}
                          onChange={(e) =>
                            handleUpdatePackage(pkg.id, 'isPopular', e.target.checked)
                          }
                          className="w-3.5 h-3.5 text-[#F5A623] rounded focus:ring-[#F5A623]"
                        />
                        <span>Most Popular</span>
                      </label>

                      <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(pkg.isFreeDelivery)}
                          onChange={(e) =>
                            handleUpdatePackage(pkg.id, 'isFreeDelivery', e.target.checked)
                          }
                          className="w-3.5 h-3.5 text-emerald-600 rounded focus:ring-emerald-500"
                        />
                        <span>Free Delivery</span>
                      </label>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMovePackage(idx, -1)}
                          className="p-1.5 bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-40 rounded-lg text-gray-700 cursor-pointer"
                          title="Move package up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === packageOffers.length - 1}
                          onClick={() => handleMovePackage(idx, 1)}
                          className="p-1.5 bg-white border border-gray-200 hover:bg-gray-100 disabled:opacity-40 rounded-lg text-gray-700 cursor-pointer"
                          title="Move package down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePackage(pkg.id)}
                          className="p-1.5 bg-white border border-red-200 hover:bg-red-50 text-red-600 rounded-lg cursor-pointer"
                          title="Delete package"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Editable Fields Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Package Title (Shown on Order Form)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Buy 2 Pieces (Double Pack)"
                        value={pkg.title}
                        onChange={(e) => handleUpdatePackage(pkg.id, 'title', e.target.value)}
                        className="w-full text-xs font-bold bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Package Subtitle / Short Description
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 1 for You + 1 for Family / Backup"
                        value={pkg.subtext || ''}
                        onChange={(e) => handleUpdatePackage(pkg.id, 'subtext', e.target.value)}
                        className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Quantity / Units
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={pkg.units}
                        onChange={(e) =>
                          handleUpdatePackage(pkg.id, 'units', Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full text-xs font-bold tabular-nums bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-900 mb-1">
                        Package Price (₦) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={pkg.price}
                        onChange={(e) =>
                          handleUpdatePackage(pkg.id, 'price', Number(e.target.value) || 0)
                        }
                        className="w-full text-xs font-black tabular-nums bg-amber-50 border border-amber-400 rounded-xl px-3 py-2 text-gray-900 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Original / Slashed Price (₦)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Optional crossed-out price"
                        value={pkg.originalPrice ?? ''}
                        onChange={(e) =>
                          handleUpdatePackage(
                            pkg.id,
                            'originalPrice',
                            e.target.value !== '' ? Number(e.target.value) : undefined
                          )
                        }
                        className="w-full text-xs tabular-nums bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Package Badge Tag
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. MOST POPULAR"
                        value={pkg.badge || ''}
                        onChange={(e) => handleUpdatePackage(pkg.id, 'badge', e.target.value)}
                        className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                        Included Free Gift (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Free Extra Brush Head + Microfiber Cloth (leave blank if no gift)"
                        value={pkg.gift || ''}
                        onChange={(e) => handleUpdatePackage(pkg.id, 'gift', e.target.value)}
                        className="w-full text-xs font-semibold bg-emerald-50/50 border border-emerald-300 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          )}
        </div>
      )}

      {/* ====================================================================
          SECTION 2: 4 PRODUCT PHOTOS + VIDEO UPLOAD / YOUTUBE / FB / TIKTOK
         ==================================================================== */}
      {subTab === 'media_video' && (
        <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-black text-gray-900">
                Product Pictures (4 Dedicated Slots)
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Upload photos from your device or paste image links. Click the star icon to choose the Main Hero Photo, then click Save below.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving || uploadingSlot !== null || isUploadingVideo}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-black font-black rounded-xl text-xs shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Photos & Video'}</span>
            </button>
          </div>

          {mediaError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{mediaError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {['Picture 1 (Main)', 'Picture 2 (Detail)', 'Picture 3 (In Action)', 'Picture 4 (Box/Extra)'].map(
              (label, idx) => {
                const imgUrl = photoSlots[idx];
                const isMain = Boolean(imgUrl && mainImage === imgUrl);
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3 bg-gray-50/60 space-y-2.5 ${
                      isMain ? 'border-[#F5A623] ring-1 ring-[#F5A623]' : 'border-gray-200'
                    }`}
                  >
                    <span className="text-xs font-bold text-gray-800 block">{label}</span>

                    <div className="relative aspect-square rounded-xl overflow-hidden bg-white border border-dashed border-gray-300 flex items-center justify-center">
                      {imgUrl ? (
                        <>
                          <img
                            src={imgUrl}
                            alt={label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-1.5 inset-x-1.5 flex justify-between">
                            <button
                              type="button"
                              onClick={() => setMainImage(imgUrl)}
                              className={`p-1.5 rounded-lg cursor-pointer ${
                                isMain ? 'bg-[#F5A623] text-black' : 'bg-white/90 text-gray-600'
                              }`}
                              title="Set as Main Photo"
                            >
                              <Star className={`w-3.5 h-3.5 ${isMain ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleClearSlot(idx)}
                              className="p-1.5 bg-white/90 hover:bg-red-500 hover:text-white text-gray-600 rounded-lg cursor-pointer"
                              title="Remove Photo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <label className="w-full h-full flex flex-col items-center justify-center gap-1 text-gray-400 hover:text-[#D98200] cursor-pointer p-3 text-center">
                          <ImageIcon className="w-6 h-6" />
                          <span className="text-[11px] font-semibold">
                            {uploadingSlot === idx ? 'Uploading...' : 'Upload Photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleSlotUpload(idx, e)}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    <label className="cursor-pointer w-full inline-flex items-center justify-center gap-1.5 bg-white hover:bg-amber-50 border border-gray-200 text-gray-700 px-2.5 py-1.5 rounded-lg text-[11px] font-bold">
                      <Upload className="w-3 h-3" />
                      <span>{uploadingSlot === idx ? 'Uploading...' : imgUrl ? 'Replace Photo' : 'Choose File'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleSlotUpload(idx, e)}
                        className="hidden"
                      />
                    </label>

                    <div className="flex gap-1">
                      <input
                        type="text"
                        placeholder="Or paste image URL..."
                        value={slotUrlInputs[idx]}
                        onChange={(e) => {
                          const next = [...slotUrlInputs] as [string, string, string, string];
                          next[idx] = e.target.value;
                          setSlotUrlInputs(next);
                        }}
                        onBlur={() => handleSlotUrlApply(idx)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSlotUrlApply(idx);
                          }
                        }}
                        className="min-w-0 flex-1 text-[11px] bg-white border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-[#F5A623]"
                      />
                      <button
                        type="button"
                        onClick={() => handleSlotUrlApply(idx)}
                        className="px-2 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  </div>
                );
              }
            )}
          </div>

          {/* Multi-Platform Video + Direct Video Upload */}
          <div className="pt-5 border-t border-gray-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-gray-900">
                  Sales Page Demo Video (Upload File OR Paste YouTube / Facebook / TikTok / Instagram Link)
                </h4>
                <p className="text-xs text-gray-500">
                  Upload a video directly from your phone/computer (MP4, WebM, MOV up to 50MB) OR paste any YouTube, Facebook, TikTok, or Instagram link.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-bold transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#F5A623]" />
                  <span>{isUploadingVideo ? 'Uploading Video...' : 'Upload Video File'}</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                    disabled={isUploadingVideo}
                    onChange={handleVideoFileUpload}
                    className="hidden"
                  />
                </label>
                {videoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoUrl('')}
                    className="text-xs font-bold text-red-600 hover:underline px-2 py-1 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <LinkIcon className="w-4 h-4 text-gray-400 absolute left-3.5 top-3" />
              <input
                type="text"
                placeholder="Paste YouTube, Facebook, TikTok, Instagram link — or click 'Upload Video File' above..."
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                className="w-full text-xs sm:text-sm bg-gray-50 border border-gray-300 rounded-xl pl-10 pr-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            {videoUrl.trim() && (() => {
              const parsed = parseVideoUrl(videoUrl);
              if (!parsed) {
                return (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Please upload a video file or paste a valid YouTube, Facebook, TikTok, or video URL.</span>
                  </div>
                );
              }
              return (
                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                      <Check className="w-4 h-4 stroke-[3]" />
                      <span>{parsed.platformLabel} ready — click &ldquo;Save Photos &amp; Video&rdquo; to publish</span>
                    </span>
                    <span className="text-gray-500 font-semibold">{parsed.formatLabel}</span>
                  </div>
                  {parsed.needsFullUrlHint && (
                    <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 p-2.5 rounded-xl">
                      {parsed.needsFullUrlHint}
                    </p>
                  )}
                  {parsed.isDirectVideo ? (
                    <div className="mx-auto max-w-lg rounded-xl overflow-hidden bg-black border border-gray-200">
                      <video
                        src={parsed.directUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[340px] object-contain bg-black"
                      />
                    </div>
                  ) : parsed.embedUrl ? (
                    <div
                      className={`mx-auto rounded-xl overflow-hidden bg-black ${
                        parsed.isVertical ? 'max-w-[290px] aspect-[9/16]' : 'max-w-lg aspect-video'
                      }`}
                    >
                      <iframe
                        src={parsed.embedUrl}
                        title={`${parsed.platformLabel} video preview`}
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <div className="p-3 bg-gray-900 text-white rounded-xl flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">{parsed.directUrl}</span>
                      <a
                        href={parsed.directUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 bg-[#F5A623] text-black font-bold px-2.5 py-1 rounded-lg shrink-0"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ====================================================================
          SECTION 3: ALL SALES PAGE COPY, STORY, BENEFITS & TEXT OVERRIDES
         ==================================================================== */}
      {subTab === 'copy_texts' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#F5A623]" />
                <h4 className="text-sm font-black text-gray-900">
                  Main Headline, Urgency Strip, Countdown, Story &amp; Benefits
                </h4>
              </div>
              <button
                type="button"
                disabled={isGeneratingCopy}
                onClick={handleRewriteCopyWithAI}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 text-[#B45309] border border-amber-300 rounded-xl text-xs font-extrabold transition-colors cursor-pointer"
              >
                {isGeneratingCopy ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {isGeneratingCopy
                    ? 'Generating Product-Specific Copy...'
                    : `Generate / Rewrite "${name || activeProduct.name}" Copy with AI`}
                </span>
              </button>
            </div>

            {copyAudit?.needsRewrite && (
              <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <strong className="font-extrabold">Copy Issue Detected ({copyAudit.label}):</strong>{' '}
                  <span>{copyAudit.reasons.join(' • ')}</span>
                </div>
                <button
                  type="button"
                  disabled={isGeneratingCopy}
                  onClick={handleRewriteCopyWithAI}
                  className="px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Fix With AI Now
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Top Red Urgency Announcement Bar
                </label>
                <input
                  type="text"
                  placeholder="FLASH SALE: PAYMENT ON DELIVERY AVAILABLE NATIONWIDE • OPEN & INSPECT BEFORE PAYMENT!"
                  value={urgencyNotice}
                  onChange={(e) => setUrgencyNotice(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Main Sales Page Headline (H1)
                </label>
                <input
                  type="text"
                  placeholder="Big attention-grabbing sales headline..."
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Price Deal Box Short Description
                </label>
                <textarea
                  rows={2}
                  value={shortDescription}
                  onChange={(e) => setShortDescription(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              {/* Countdown timer controls */}
              <div className="sm:col-span-2 p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#D98200]" />
                    <span>Show Countdown Timer Box</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={enableTimer}
                    onChange={(e) => setEnableTimer(e.target.checked)}
                    className="w-4 h-4 text-[#F5A623] rounded focus:ring-[#F5A623]"
                  />
                </div>
                {enableTimer && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Timer Headline
                      </label>
                      <input
                        type="text"
                        value={timerHeadline}
                        onChange={(e) => setTimerHeadline(e.target.value)}
                        className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Timer Hours
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="72"
                        value={timerHours}
                        onChange={(e) => setTimerHours(Number(e.target.value) || 24)}
                        className="w-full text-xs tabular-nums bg-white border border-gray-200 rounded-xl px-3 py-2"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Story Section Headline
                </label>
                <input
                  type="text"
                  value={storyHeadline}
                  onChange={(e) => setStoryHeadline(e.target.value)}
                  className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Story Body Text
                </label>
                <textarea
                  rows={4}
                  value={storyText}
                  onChange={(e) => setStoryText(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Problem Card Copy
                </label>
                <textarea
                  rows={3}
                  value={problem}
                  onChange={(e) => setProblem(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Solution Card Copy
                </label>
                <textarea
                  rows={3}
                  value={solution}
                  onChange={(e) => setSolution(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              {/* Benefits List */}
              <div className="sm:col-span-2 space-y-2.5">
                <label className="block text-xs font-bold text-gray-700">
                  Key Benefits Bullet Points ({benefitsList.length})
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Add a benefit bullet point..."
                    value={newBenefitInput}
                    onChange={(e) => setNewBenefitInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddBenefit();
                      }
                    }}
                    className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                  <button
                    type="button"
                    onClick={handleAddBenefit}
                    className="px-4 py-2 bg-gray-900 hover:bg-black text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                <div className="space-y-2">
                  {benefitsList.map((benefit, bIdx) => (
                    <div key={bIdx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={benefit}
                        onChange={(e) =>
                          setBenefitsList((prev) =>
                            prev.map((item, i) => (i === bIdx ? e.target.value : item))
                          )
                        }
                        className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBenefitsList((prev) => prev.filter((_, i) => i !== bIdx))
                        }
                        className="p-2 text-gray-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Detailed Product Description
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Specifications &amp; Box Contents
                </label>
                <textarea
                  rows={3}
                  value={specifications}
                  onChange={(e) => setSpecifications(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Guarantee Box Copy
                </label>
                <textarea
                  rows={3}
                  value={guaranteeText}
                  onChange={(e) => setGuaranteeText(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* All Remaining Labels, Buttons, 3-Steps, Checkout Copy & Visibility Toggles */}
          <SalesPageEditorPanel
            config={salesPageConfig}
            productName={name}
            onChange={setSalesPageConfig}
          />
        </div>
      )}

      {/* ====================================================================
          SECTION 4: CUSTOM COLUMNS BUILDER
         ==================================================================== */}
      {subTab === 'custom_columns' && (
        <CustomSectionsBuilder
          sections={customSections}
          onChange={setCustomSections}
        />
      )}

      {/* ====================================================================
          SECTION 5: REVIEWS & FAQS MANAGER
         ==================================================================== */}
      {subTab === 'reviews_faqs' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-gray-900 flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>Customer Reviews ({reviewsList.length})</span>
              </h4>
              <button
                type="button"
                onClick={handleAddReview}
                className="inline-flex items-center gap-1 bg-[#F5A623] hover:bg-[#D98200] text-black text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Review</span>
              </button>
            </div>

            {reviewsList.length === 0 ? (
              <p className="text-xs text-gray-500">
                No custom reviews added yet (default verified Nigerian testimonials are shown until you add yours).
              </p>
            ) : (
              <div className="space-y-3">
                {reviewsList.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Customer Name"
                        value={rev.author}
                        onChange={(e) =>
                          setReviewsList((prev) =>
                            prev.map((r) => (r.id === rev.id ? { ...r, author: e.target.value } : r))
                          )
                        }
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-bold"
                      />
                      <input
                        type="text"
                        placeholder="City, State"
                        value={rev.location || ''}
                        onChange={(e) =>
                          setReviewsList((prev) =>
                            prev.map((r) => (r.id === rev.id ? { ...r, location: e.target.value } : r))
                          )
                        }
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5"
                      />
                      <select
                        value={rev.rating}
                        onChange={(e) =>
                          setReviewsList((prev) =>
                            prev.map((r) =>
                              r.id === rev.id ? { ...r, rating: Number(e.target.value) } : r
                            )
                          )
                        }
                        className="bg-white border border-gray-200 rounded-lg px-2 py-1.5 font-bold"
                      >
                        <option value={5}>5 Stars</option>
                        <option value={4}>4 Stars</option>
                        <option value={3}>3 Stars</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setReviewsList((prev) => prev.filter((r) => r.id !== rev.id))
                        }
                        className="p-1.5 text-gray-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Review comment..."
                      value={rev.comment}
                      onChange={(e) =>
                        setReviewsList((prev) =>
                          prev.map((r) => (r.id === rev.id ? { ...r, comment: e.target.value } : r))
                        )
                      }
                      className="w-full bg-white border border-gray-200 rounded-xl p-2.5"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-gray-900 flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-gray-700" />
                <span>Frequently Asked Questions ({faqsList.length})</span>
              </h4>
              <button
                type="button"
                onClick={handleAddFaq}
                className="inline-flex items-center gap-1 bg-gray-900 hover:bg-black text-white text-xs font-bold px-3 py-1.5 rounded-xl cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add FAQ</span>
              </button>
            </div>

            {faqsList.length === 0 ? (
              <p className="text-xs text-gray-500">
                No custom FAQs added yet (default COD &amp; delivery FAQs are shown until you add yours).
              </p>
            ) : (
              <div className="space-y-3">
                {faqsList.map((faq) => (
                  <div
                    key={faq.id}
                    className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Question"
                        value={faq.question}
                        onChange={(e) =>
                          setFaqsList((prev) =>
                            prev.map((f) => (f.id === faq.id ? { ...f, question: e.target.value } : f))
                          )
                        }
                        className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => setFaqsList((prev) => prev.filter((f) => f.id !== faq.id))}
                        className="p-1.5 text-gray-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Answer"
                      value={faq.answer}
                      onChange={(e) =>
                        setFaqsList((prev) =>
                          prev.map((f) => (f.id === faq.id ? { ...f, answer: e.target.value } : f))
                        )
                      }
                      className="w-full bg-white border border-gray-200 rounded-xl p-2.5"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          SECTION 6: DEDICATED PRODUCT PAGE PIXELS (META, GOOGLE, TIKTOK, PINTEREST)
         ==================================================================== */}
      {subTab === 'page_pixels' && (
        <div className="bg-white rounded-3xl border border-gray-200 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-[#D98200] flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm sm:text-base font-black text-gray-900">
                  Dedicated Pixels for &quot;{name || activeProduct.name}&quot;
                </h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  Paste Pixel IDs or full embed scripts that fire ONLY on this product&apos;s page (<span className="font-mono">/product/{activeProduct.slug}</span>) and its Cash on Delivery orders. Your Global &amp; All-Product-Pages pixels continue firing alongside these.
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={productPixels.enabled !== false}
                onChange={(e) =>
                  setProductPixels((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-4 h-4 rounded text-[#F5A623]"
              />
              <span>Enable Dedicated Pixels</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1">
                Meta (Facebook / Instagram) Pixel ID
              </label>
              <PixelCodeInput
                platform="facebook"
                rows={2}
                placeholder="e.g. 148920192837465 or paste full Meta script"
                value={productPixels.facebookPixelId || ''}
                onChange={(val) =>
                  setProductPixels((prev) => ({ ...prev, facebookPixelId: val }))
                }
                focusBorderClass="focus:border-[#1877F2]"
                className="bg-gray-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1">
                Google Tag ID (GA4 / Google Ads / GTM)
              </label>
              <PixelCodeInput
                platform="google"
                rows={2}
                placeholder="e.g. G-XXXXXXXXXX, AW-XXXXXXXXX, or paste full script"
                value={productPixels.googleTagId || ''}
                onChange={(val) =>
                  setProductPixels((prev) => ({ ...prev, googleTagId: val }))
                }
                focusBorderClass="focus:border-[#EA4335]"
                className="bg-gray-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1">
                TikTok Pixel ID
              </label>
              <PixelCodeInput
                platform="tiktok"
                rows={2}
                placeholder="e.g. C1234567890ABCDEF or paste full TikTok script"
                value={productPixels.tiktokPixelId || ''}
                onChange={(val) =>
                  setProductPixels((prev) => ({ ...prev, tiktokPixelId: val }))
                }
                focusBorderClass="focus:border-black"
                className="bg-gray-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-800 mb-1">
                Pinterest Tag ID (Optional)
              </label>
              <PixelCodeInput
                platform="pinterest"
                rows={2}
                placeholder="e.g. 2612345678901 or paste full Pinterest script"
                value={productPixels.pinterestTagId || ''}
                onChange={(val) =>
                  setProductPixels((prev) => ({ ...prev, pinterestTagId: val }))
                }
                focusBorderClass="focus:border-[#E60023]"
                className="bg-gray-50 focus:bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-gray-800 mb-1">
                Custom Event Name on Page View (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. SpinScrubberView (letters, numbers, spaces, _ or - only)"
                value={productPixels.customEventName || ''}
                onChange={(e) =>
                  setProductPixels((prev) => ({ ...prev, customEventName: e.target.value }))
                }
                className="w-full text-xs bg-gray-50 border border-gray-300 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sticky Save Bar */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSaveAll}
          disabled={isSaving}
          className="inline-flex items-center gap-2 px-6 py-3 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-black font-black rounded-xl text-xs sm:text-sm shadow-sm transition-colors cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Saving Changes...' : 'Save & Publish Sales Page Changes'}</span>
        </button>
      </div>
    </div>
  );
};
