import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Upload,
  Trash2,
  Star,
  Check,
  Plus,
  Image as ImageIcon,
  AlertCircle,
  Sparkles,
  Clock,
  Flame,
  MessageSquare,
  ShieldCheck,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Gift,
  Video,
  Link as LinkIcon,
  Columns,
  ExternalLink,
  Zap,
  Layers,
  Package,
  Truck,
} from 'lucide-react';
import {
  Product,
  Category,
  ProductReview,
  ProductFaq,
  ProductPackageOffer,
  BundleProductItem,
  SalesPageConfig,
  SalesPageCustomSection,
  PagePixelOverride,
} from '../../types';
import {
  slugify,
  uploadProductImage,
  uploadProductVideo,
  formatNaira,
  evaluateDeliveryPolicy,
  FREE_DELIVERY_THRESHOLD,
  normalizeMediaUrl,
} from '../../firebase/services';
import { generateSalesPageWithAI } from '../../services/aiSalesPageService';
import { BORICART_COLLECTIONS } from '../../data/initialCatalog';
import { parseVideoUrl } from '../../utils/videoEmbed';
import { sanitizePagePixelOverride } from '../../services/pixelService';
import { SalesPageEditorPanel } from './SalesPageEditorPanel';
import { CustomSectionsBuilder } from './CustomSectionsBuilder';
import { PixelCodeInput } from './PixelCodeInput';
import { BundleItemsBuilder } from './BundleItemsBuilder';

interface ProductFormModalProps {
  product?: Product | null;
  allProducts?: Product[];
  initialOfferMode?: 'single' | 'bundle' | 'tiered';
  categories: Category[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (productData: Partial<Product> & { name: string }) => Promise<void>;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  product,
  allProducts = [],
  initialOfferMode,
  categories,
  isOpen,
  onClose,
  onSave,
}) => {
  // Navigation tabs inside modal for clean organization
  const [activeTab, setActiveTab] = useState<
    'basics' | 'sales_page' | 'custom_columns' | 'reviews_faqs' | 'pricing' | 'specs' | 'pixels'
  >('basics');

  // Core Basic Info
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [regularPrice, setRegularPrice] = useState<number | ''>('');
  const [promotionalPrice, setPromotionalPrice] = useState<number | ''>('');
  const [stockQuantity, setStockQuantity] = useState<number | ''>(10);
  const [stockStatus, setStockStatus] = useState<'in_stock' | 'low_stock' | 'out_of_stock'>('in_stock');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [specifications, setSpecifications] = useState('');
  const [usageInstructions, setUsageInstructions] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [status, setStatus] = useState<'draft' | 'published' | 'archived'>('draft');
  const [isFeatured, setIsFeatured] = useState(true);
  const [isBestSeller, setIsBestSeller] = useState(true);
  const [showInHeroAds, setShowInHeroAds] = useState(false);
  const [heroAdBadge, setHeroAdBadge] = useState('');
  const [heroAdHeadline, setHeroAdHeadline] = useState('');
  const [productType, setProductType] = useState<'physical' | 'digital' | 'bundle' | 'service'>('physical');
  const [costPrice, setCostPrice] = useState<number | ''>('');
  const [sourcingType, setSourcingType] = useState<'imported' | 'locally_sourced' | 'both'>('imported');
  const [importedCostPrice, setImportedCostPrice] = useState<number | ''>('');
  const [localCostPrice, setLocalCostPrice] = useState<number | ''>('');
  const [adSpend, setAdSpend] = useState<number | ''>('');
  const [offlinePrice, setOfflinePrice] = useState<number | ''>('');
  const [offlineSoldCount, setOfflineSoldCount] = useState<number | ''>('');
  const [deliveryOption, setDeliveryOption] = useState<
    'standard' | 'free_100' | 'free_50' | 'free_30' | 'pay_10' | 'custom_percent' | 'custom'
  >('standard');
  const [customDeliveryDiscount, setCustomDeliveryDiscount] = useState<number | ''>('');
  const [deliveryFeeOverride, setDeliveryFeeOverride] = useState<number | ''>('');

  // Sales Page & Direct Response Fields
  const [headline, setHeadline] = useState('');
  const [storyHeadline, setStoryHeadline] = useState('');
  const [storyText, setStoryText] = useState('');
  const [problem, setProblem] = useState('');
  const [solution, setSolution] = useState('');
  const [benefitsList, setBenefitsList] = useState<string[]>([]);
  const [newBenefitInput, setNewBenefitInput] = useState('');
  const [urgencyNotice, setUrgencyNotice] = useState('');
  const [enableTimer, setEnableTimer] = useState(true);
  const [timerHeadline, setTimerHeadline] = useState('🔥 LIMITED PROMOTIONAL SALE ENDS IN:');
  const [timerHours, setTimerHours] = useState<number>(24);
  const [guaranteeText, setGuaranteeText] = useState('100% Cash on Delivery: Inspect your parcel upon arrival before paying. 7-Day Replacement Warranty.');

  // Customer Reviews & FAQs State
  const [reviewsList, setReviewsList] = useState<ProductReview[]>([]);
  const [faqsList, setFaqsList] = useState<ProductFaq[]>([]);

  // Full Sales Page Text/Visibility Overrides, Custom Columns & Per-Product Pixels
  const [salesPageConfig, setSalesPageConfig] = useState<SalesPageConfig>({});
  const [customSections, setCustomSections] = useState<SalesPageCustomSection[]>([]);
  const [productPixels, setProductPixels] = useState<PagePixelOverride>({
    facebookPixelId: '',
    googleTagId: '',
    tiktokPixelId: '',
    pinterestTagId: '',
    customEventName: '',
    enabled: true,
  });

  // Product Offer Mode & Multi-Product Bundle Items
  const [offerMode, setOfferMode] = useState<'single' | 'bundle' | 'tiered'>('single');
  const [bundleItems, setBundleItems] = useState<BundleProductItem[]>([]);

  // Package Offers & Bundle Deals State (Buy 1, Buy 2, Buy 3 + Free Gifts)
  const [packageOffers, setPackageOffers] = useState<ProductPackageOffer[]>([]);
  const [autoSyncPackagePrices, setAutoSyncPackagePrices] = useState<boolean>(false);

  const buildSyncedPackageOffers = (
    regPrice: number | '',
    promoPrice: number | '',
    existingOffers: ProductPackageOffer[]
  ): ProductPackageOffer[] => {
    const reg = Number(regPrice) || 0;
    const promo = Number(promoPrice) || 0;
    const unitPrice = promo > 0 ? promo : reg;
    if (unitPrice <= 0) return existingOffers;
    const struckUnit = promo > 0 && reg > promo ? reg : Math.round(unitPrice * 1.3);

    const source = existingOffers.length > 0 ? existingOffers : createDefaultPackageOffers(unitPrice);
    return source.map((offer) => {
      const units = Math.max(1, Number(offer.units) || 1);
      const multiplier = units === 1 ? 1 : units === 2 ? 0.92 : units === 3 ? 0.85 : 0.8;
      return {
        ...offer,
        price: units === 1 ? unitPrice : Math.round(unitPrice * multiplier) * units,
        originalPrice: struckUnit * units,
      };
    });
  };

  const handleRegularPriceChange = (rawVal: string) => {
    const nextReg: number | '' = rawVal !== '' ? Number(rawVal) : '';
    setRegularPrice(nextReg);
    if (autoSyncPackagePrices) {
      setPackageOffers((prev) => buildSyncedPackageOffers(nextReg, promotionalPrice, prev));
    }
  };

  const handlePromotionalPriceChange = (rawVal: string) => {
    const nextPromo: number | '' = rawVal !== '' ? Number(rawVal) : '';
    setPromotionalPrice(nextPromo);
    if (autoSyncPackagePrices) {
      setPackageOffers((prev) => buildSyncedPackageOffers(regularPrice, nextPromo, prev));
    }
  };

  const createDefaultPackageOffers = (price: number): ProductPackageOffer[] => {
    const p = price > 0 ? price : 35000;
    return [
      {
        id: 'offer-1',
        title: 'Buy 1 Piece (Single Pack)',
        units: 1,
        price: p,
        originalPrice: Math.round(p * 1.3),
        badge: 'Standard Starter Pack',
        gift: '',
        isFreeDelivery: false,
        isPopular: false,
      },
      {
        id: 'offer-2',
        title: 'Buy 2 Pieces (Double Pack - Most Popular)',
        units: 2,
        price: Math.round(p * 0.92) * 2,
        originalPrice: Math.round(p * 1.3) * 2,
        badge: '🔥 MOST POPULAR',
        gift: 'Free Extra Attachment + Scrub Cloth',
        isFreeDelivery: true,
        isPopular: true,
      },
      {
        id: 'offer-3',
        title: 'Buy 3 Pieces (Family Pack - Best Value)',
        units: 3,
        price: Math.round(p * 0.85) * 3,
        originalPrice: Math.round(p * 1.3) * 3,
        badge: '⚡ BEST VALUE',
        gift: 'Free 2 Extra Attachments + VIP Gift Bag',
        isFreeDelivery: true,
        isPopular: false,
      },
    ];
  };

  // AI Generator state
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [aiSuccessMessage, setAiSuccessMessage] = useState<string | null>(null);

  // Media state: 4 dedicated product pictures + optional extra images + YouTube sales video
  const [photoSlots, setPhotoSlots] = useState<[string, string, string, string]>(['', '', '', '']);
  const [slotUrlInputs, setSlotUrlInputs] = useState<[string, string, string, string]>(['', '', '', '']);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [mainImage, setMainImage] = useState<string>('');
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const hydratedKeyRef = useRef<string | null>(null);
  const photoSlotsRef = useRef<[string, string, string, string]>(['', '', '', '']);
  const mainImageRef = useRef<string>('');
  photoSlotsRef.current = photoSlots;
  mainImageRef.current = mainImage;

  useEffect(() => {
    if (!isOpen) {
      hydratedKeyRef.current = null;
      return;
    }
    const nextKey = product ? `edit:${product.id}` : 'new';
    if (hydratedKeyRef.current === nextKey) return;
    hydratedKeyRef.current = nextKey;

    if (product) {
      setName(product.name);
      setSlug(product.slug);
      setSku(product.sku);
      setCategoryId(product.categoryId);
      setCategoryName(product.categoryName);
      setRegularPrice(product.regularPrice);
      setPromotionalPrice(product.promotionalPrice || '');
      setStockQuantity(product.stockQuantity);
      setStockStatus(product.stockStatus);
      setShortDescription(product.shortDescription || '');
      setDescription(product.description || '');
      setSpecifications(product.specifications || '');
      setUsageInstructions(product.usageInstructions || '');
      setTagsInput(product.tags?.join(', ') || '');
      setStatus(product.status);
      setIsFeatured(product.isFeatured !== undefined ? product.isFeatured : true);
      setIsBestSeller(product.isBestSeller !== undefined ? product.isBestSeller : true);
      setCollectionId(product.collectionId || '');
      setShowInHeroAds(Boolean(product.showInHeroAds));
      setHeroAdBadge(product.heroAdBadge || '');
      setHeroAdHeadline(product.heroAdHeadline || '');
      setProductType(product.productType || 'physical');
      setCostPrice(product.costPrice ?? '');
      setSourcingType(
        product.sourcingType ||
          (product.localCostPrice && !product.importedCostPrice
            ? 'locally_sourced'
            : product.localCostPrice && product.importedCostPrice
            ? 'both'
            : 'imported')
      );
      setImportedCostPrice(product.importedCostPrice ?? '');
      setLocalCostPrice(product.localCostPrice ?? '');
      setAdSpend(product.adSpend ?? '');
      setOfflinePrice(product.offlinePrice ?? '');
      setOfflineSoldCount(product.offlineSoldCount ?? '');
      if (product.isFreeDelivery || product.deliveryDiscountPercent === 100) {
        setDeliveryOption('free_100');
        setCustomDeliveryDiscount(100);
        setDeliveryFeeOverride('');
      } else if (product.deliveryDiscountPercent === 50) {
        setDeliveryOption('free_50');
        setCustomDeliveryDiscount(50);
        setDeliveryFeeOverride('');
      } else if (product.deliveryDiscountPercent === 30) {
        setDeliveryOption('free_30');
        setCustomDeliveryDiscount(30);
        setDeliveryFeeOverride('');
      } else if (product.deliveryDiscountPercent === 90) {
        setDeliveryOption('pay_10');
        setCustomDeliveryDiscount(90);
        setDeliveryFeeOverride('');
      } else if (
        typeof product.deliveryDiscountPercent === 'number' &&
        product.deliveryDiscountPercent > 0
      ) {
        setDeliveryOption('custom_percent');
        setCustomDeliveryDiscount(product.deliveryDiscountPercent);
        setDeliveryFeeOverride('');
      } else if (
        product.deliveryFeeOverride !== undefined &&
        product.deliveryFeeOverride !== null &&
        product.deliveryFeeOverride >= 0
      ) {
        setDeliveryOption('custom');
        setCustomDeliveryDiscount('');
        setDeliveryFeeOverride(product.deliveryFeeOverride);
      } else {
        setDeliveryOption('standard');
        setCustomDeliveryDiscount('');
        setDeliveryFeeOverride('');
      }
      const initialImgs = Array.from(
        new Set(
          [
            product.mainImage,
            ...(Array.isArray(product.images) ? product.images : []),
          ].filter((img): img is string => Boolean(img && img.trim()))
        )
      );
      setPhotoSlots([
        initialImgs[0] || '',
        initialImgs[1] || '',
        initialImgs[2] || '',
        initialImgs[3] || '',
      ]);
      setSlotUrlInputs(['', '', '', '']);
      setImages(initialImgs);
      setMainImage(product.mainImage || initialImgs[0] || '');
      setVideoUrl(product.videoUrl || '');

      // Sales landing page fields
      setHeadline(product.headline || '');
      setStoryHeadline(product.storyHeadline || '');
      setStoryText(product.storyText || '');
      setProblem(product.problem || '');
      setSolution(product.solution || '');
      setBenefitsList(product.benefits && product.benefits.length > 0 ? product.benefits : []);
      setUrgencyNotice(product.urgencyNotice || '⚡ Special Flash Sale: Up to 35% OFF Today + Pay on Delivery!');
      setEnableTimer(product.enableTimer !== undefined ? product.enableTimer : true);
      setTimerHeadline(product.timerHeadline || '🔥 LIMITED PROMOTIONAL SALE ENDS IN:');
      setTimerHours(product.timerHours || 24);
      setGuaranteeText(product.guaranteeText || '100% Cash on Delivery: Inspect your parcel upon arrival before paying.');
      setReviewsList(product.reviewsList || []);
      setFaqsList(product.faqsList || []);
      setSalesPageConfig(product.salesPageConfig || {});
      setCustomSections(Array.isArray(product.customSections) ? product.customSections : []);
      setProductPixels({
        facebookPixelId: product.productPixels?.facebookPixelId || '',
        googleTagId: product.productPixels?.googleTagId || '',
        tiktokPixelId: product.productPixels?.tiktokPixelId || '',
        pinterestTagId: product.productPixels?.pinterestTagId || '',
        customEventName: product.productPixels?.customEventName || '',
        enabled: product.productPixels?.enabled !== false,
      });
      const inferredMode: 'single' | 'bundle' | 'tiered' =
        product.offerMode ||
        (product.productType === 'bundle' || (product.bundleItems && product.bundleItems.length > 0)
          ? 'bundle'
          : product.packageOffers && product.packageOffers.length > 0
          ? 'tiered'
          : 'single');
      setOfferMode(inferredMode);
      setBundleItems(Array.isArray(product.bundleItems) ? product.bundleItems : []);

      if (product.packageOffers && product.packageOffers.length > 0) {
        setPackageOffers(product.packageOffers);
      } else if (inferredMode === 'tiered') {
        const base = product.promotionalPrice || product.regularPrice || 35000;
        setPackageOffers(createDefaultPackageOffers(base));
      } else {
        setPackageOffers([]);
      }
      setAutoSyncPackagePrices(inferredMode === 'tiered');
    } else {
      const startMode: 'single' | 'bundle' | 'tiered' = initialOfferMode || 'single';
      // Defaults for new product
      setName('');
      setSlug('');
      setSku(`BC-${Date.now().toString().slice(-5)}`);
      setCategoryId(categories[0]?.id || '');
      setCategoryName(categories[0]?.name || '');
      setRegularPrice('');
      setPromotionalPrice('');
      setCostPrice('');
      setSourcingType('imported');
      setImportedCostPrice('');
      setLocalCostPrice('');
      setAdSpend('');
      setOfflinePrice('');
      setOfflineSoldCount('');
      setDeliveryOption('standard');
      setCustomDeliveryDiscount('');
      setDeliveryFeeOverride('');
      setOfferMode(startMode);
      setBundleItems([]);
      setProductType(startMode === 'bundle' ? 'bundle' : 'physical');
      setStockQuantity(20);
      setStockStatus('in_stock');
      setShortDescription('');
      setDescription('');
      setSpecifications('');
      setUsageInstructions('');
      setTagsInput('');
      setStatus('draft');
      setIsFeatured(true);
      setIsBestSeller(true);
      setCollectionId('');
      setShowInHeroAds(false);
      setHeroAdBadge('');
      setHeroAdHeadline('');
      setPhotoSlots(['', '', '', '']);
      setSlotUrlInputs(['', '', '', '']);
      setImages([]);
      setMainImage('');
      setVideoUrl('');

      // Sales landing page defaults
      setHeadline('');
      setStoryHeadline('');
      setStoryText('');
      setProblem('');
      setSolution('');
      setBenefitsList([]);
      setUrgencyNotice('⚡ Special Promo Offer Today • Free Boricart Delivery on orders of ₦25,000 or above!');
      setEnableTimer(true);
      setTimerHeadline('🔥 LIMITED PROMOTIONAL SALE ENDS IN:');
      setTimerHours(24);
      setGuaranteeText('Quality inspection & 7-Day Replacement Warranty. Free Boricart Delivery on orders of ₦25,000 or above.');
      setReviewsList([]);
      setFaqsList([]);
      setSalesPageConfig({});
      setCustomSections([]);
      setProductPixels({
        facebookPixelId: '',
        googleTagId: '',
        tiktokPixelId: '',
        pinterestTagId: '',
        customEventName: '',
        enabled: true,
      });
      setPackageOffers(startMode === 'tiered' ? createDefaultPackageOffers(35000) : []);
      setAutoSyncPackagePrices(startMode === 'tiered');
    }
    setErrorMessage(null);
    setAiSuccessMessage(null);
    setActiveTab('basics');
  }, [product?.id, isOpen, initialOfferMode]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (!product) {
      setSlug(slugify(val));
    }
  };

  const handleCategorySelect = (catId: string) => {
    setCategoryId(catId);
    const found = categories.find((c) => c.id === catId);
    if (found) {
      setCategoryName(found.name);
    }
  };

  const handleSwitchOfferMode = (nextMode: 'single' | 'bundle' | 'tiered') => {
    setOfferMode(nextMode);
    if (nextMode === 'bundle') {
      setProductType('bundle');
      setAutoSyncPackagePrices(false);
    } else if (nextMode === 'single') {
      if (productType === 'bundle') setProductType('physical');
      setAutoSyncPackagePrices(false);
    } else if (nextMode === 'tiered') {
      if (productType === 'bundle') setProductType('physical');
      if (packageOffers.length === 0) {
        const base = Number(promotionalPrice) || Number(regularPrice) || 35000;
        setPackageOffers(createDefaultPackageOffers(base));
      }
      setAutoSyncPackagePrices(true);
    }
  };

  // AI-Powered Sales Page Auto-Generation
  const handleGenerateSalesPage = async (forceName?: string, switchToSalesTab = true) => {
    const targetName = (forceName || name).trim();
    if (!targetName) {
      setErrorMessage('Please enter the Product Name first so the AI can generate tailored copy.');
      return;
    }

    setIsGeneratingAI(true);
    setErrorMessage(null);
    setAiSuccessMessage(null);

    try {
      const bundleSummary =
        offerMode === 'bundle' && bundleItems.length > 0
          ? bundleItems.map((b) => `${b.quantity}x ${b.productName}`).join(', ')
          : undefined;

      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const generated = await generateSalesPageWithAI({
        productName: targetName,
        categoryName,
        existingDescription: description || shortDescription,
        specifications,
        offerMode,
        bundleItemsSummary: bundleSummary,
        price: Number(promotionalPrice) || Number(regularPrice) || undefined,
        tags: parsedTags,
      });

      const forceOverwrite = switchToSalesTab;

      // Populate sales landing page fields (manual click refreshes all fields cleanly; onBlur preserves user-typed fields)
      if (generated.headline && (forceOverwrite || !headline.trim())) {
        setHeadline(generated.headline);
      }
      if (generated.shortDescription && (forceOverwrite || !shortDescription.trim())) {
        setShortDescription(generated.shortDescription);
      }
      if (generated.description && (forceOverwrite || !description.trim())) {
        setDescription(generated.description);
      }
      if (generated.storyHeadline && (forceOverwrite || !storyHeadline.trim())) {
        setStoryHeadline(generated.storyHeadline);
      }
      if (generated.storyText && (forceOverwrite || !storyText.trim())) {
        setStoryText(generated.storyText);
      }
      if (generated.problem && (forceOverwrite || !problem.trim())) {
        setProblem(generated.problem);
      }
      if (generated.solution && (forceOverwrite || !solution.trim())) {
        setSolution(generated.solution);
      }
      if (generated.benefits && generated.benefits.length > 0 && (forceOverwrite || benefitsList.length === 0)) {
        setBenefitsList(generated.benefits);
      }
      if (generated.urgencyNotice && (forceOverwrite || !urgencyNotice.trim())) {
        setUrgencyNotice(generated.urgencyNotice);
      }
      if (generated.timerHeadline && (forceOverwrite || !timerHeadline.trim())) {
        setTimerHeadline(generated.timerHeadline);
      }
      if (generated.timerHours && (forceOverwrite || !timerHours)) {
        setTimerHours(generated.timerHours);
      }
      if (generated.guaranteeText && (forceOverwrite || !guaranteeText.trim())) {
        setGuaranteeText(generated.guaranteeText);
      }
      if (
        generated.reviewsList &&
        generated.reviewsList.length > 0 &&
        !salesPageConfig?.customReviewsManaged &&
        (forceOverwrite || reviewsList.length === 0)
      ) {
        setReviewsList(generated.reviewsList);
      }
      if (generated.faqsList && generated.faqsList.length > 0 && (forceOverwrite || faqsList.length === 0)) {
        setFaqsList(generated.faqsList);
      }
      if (generated.specifications && (forceOverwrite || !specifications.trim())) {
        setSpecifications(generated.specifications);
      }
      if (generated.usageInstructions && (forceOverwrite || !usageInstructions.trim())) {
        setUsageInstructions(generated.usageInstructions);
      }

      setAiSuccessMessage(`✨ AI wrote tailored Nigerian-English sales copy, description, story, specs, ${generated.reviewsList?.length || 4} reviews, and FAQs specifically for "${targetName}"!`);
      // Switch to Sales Page tab only when explicitly clicked (never yank user away during onBlur)
      if (switchToSalesTab) {
        setActiveTab('sales_page');
      }
    } catch (err: any) {
      console.error('AI generation error:', err);
      setErrorMessage(
        err?.message || 'Failed to connect to AI generator. You can still fill out the sales page fields manually.'
      );
    } finally {
      setIsGeneratingAI(false);
    }
  };

  // Benefit item handlers
  const handleAddBenefit = () => {
    if (newBenefitInput.trim()) {
      setBenefitsList([...benefitsList, newBenefitInput.trim()]);
      setNewBenefitInput('');
    }
  };

  const handleRemoveBenefit = (index: number) => {
    setBenefitsList(benefitsList.filter((_, i) => i !== index));
  };

  // Review item handlers
  const handleAddReview = () => {
    const newRev: ProductReview = {
      id: `rev-${Date.now()}`,
      author: 'Nigerian Customer',
      location: 'Lagos, Nigeria',
      rating: 5,
      comment: 'Excellent product and arrived very fast with Cash on Delivery.',
      date: 'Recent',
      verifiedBuyer: true,
    };
    setReviewsList([newRev, ...reviewsList]);
  };

  const handleUpdateReview = (id: string, field: keyof ProductReview, value: any) => {
    setReviewsList(
      reviewsList.map((r) => (r.id === id ? { ...r, [field]: value } : r))
    );
  };

  const handleRemoveReview = (id: string) => {
    setReviewsList(reviewsList.filter((r) => r.id !== id));
  };

  // FAQ item handlers
  const handleAddFaq = () => {
    const newFaq: ProductFaq = {
      id: `faq-${Date.now()}`,
      question: 'Can I pay on delivery?',
      answer: 'Yes, 100% Cash on Delivery available nationwide. You inspect before paying.',
    };
    setFaqsList([...faqsList, newFaq]);
  };

  const handleUpdateFaq = (id: string, field: keyof ProductFaq, value: string) => {
    setFaqsList(
      faqsList.map((f) => (f.id === id ? { ...f, [field]: value } : f))
    );
  };

  const handleRemoveFaq = (id: string) => {
    setFaqsList(faqsList.filter((f) => f.id !== id));
  };

  // Package Deals & Bundle Offers Handlers
  const handleAutoCalculateOffers = () => {
    const reg = Number(regularPrice) || 0;
    const promo = Number(promotionalPrice) || 0;
    const base = promo > 0 ? promo : reg || 35000;
    const struckUnit = promo > 0 && reg > promo ? reg : Math.round(base * 1.3);
    setAutoSyncPackagePrices(true);
    setPackageOffers([
      {
        id: packageOffers[0]?.id || 'offer-1',
        title: packageOffers[0]?.title || 'Buy 1 Piece (Single Pack)',
        units: 1,
        price: base,
        originalPrice: struckUnit,
        badge: packageOffers[0]?.badge || 'Standard Starter Pack',
        gift: packageOffers[0]?.gift || '',
        isFreeDelivery: Boolean(packageOffers[0]?.isFreeDelivery),
        isPopular: false,
      },
      {
        id: packageOffers[1]?.id || 'offer-2',
        title: packageOffers[1]?.title || 'Buy 2 Pieces (Double Pack - Most Popular)',
        units: 2,
        price: Math.round(base * 0.92) * 2,
        originalPrice: struckUnit * 2,
        badge: packageOffers[1]?.badge || '🔥 MOST POPULAR',
        gift: packageOffers[1]?.gift || 'Free Extra Attachment + Scrub Cloth',
        isFreeDelivery: true,
        isPopular: true,
      },
      {
        id: packageOffers[2]?.id || 'offer-3',
        title: packageOffers[2]?.title || 'Buy 3 Pieces (Family Pack - Best Value)',
        units: 3,
        price: Math.round(base * 0.85) * 3,
        originalPrice: struckUnit * 3,
        badge: packageOffers[2]?.badge || '⚡ BEST VALUE',
        gift: packageOffers[2]?.gift || 'Free 2 Extra Attachments + VIP Gift Bag',
        isFreeDelivery: true,
        isPopular: false,
      },
    ]);
  };

  const handleAddPackageOffer = () => {
    const nextUnits = packageOffers.length + 1;
    const base = Number(promotionalPrice) || Number(regularPrice) || 35000;
    const newOffer: ProductPackageOffer = {
      id: `offer-${Date.now()}`,
      title: `Buy ${nextUnits} Pieces (Special Bundle)`,
      units: nextUnits,
      price: Math.round(base * 0.8) * nextUnits,
      originalPrice: Math.round(base * 1.3) * nextUnits,
      badge: `Special Tier ${nextUnits}`,
      gift: 'Free Special Deluxe Gift',
      isFreeDelivery: true,
      isPopular: false,
    };
    setPackageOffers([...packageOffers, newOffer]);
  };

  const handleUpdatePackageOffer = (id: string, field: keyof ProductPackageOffer, value: any) => {
    if (field === 'price' || field === 'originalPrice') {
      setAutoSyncPackagePrices(false);
    }
    setPackageOffers(
      packageOffers.map((o) => (o.id === id ? { ...o, [field]: value } : o))
    );
  };

  const handleRemovePackageOffer = (id: string) => {
    setPackageOffers(packageOffers.filter((o) => o.id !== id));
  };

  // Sync helper to keep images array aligned with the 4 dedicated slots
  const syncSlotsToImages = (nextSlots: [string, string, string, string], preferredMain?: string) => {
    const cleanedSlots: [string, string, string, string] = [
      normalizeMediaUrl(nextSlots[0]),
      normalizeMediaUrl(nextSlots[1]),
      normalizeMediaUrl(nextSlots[2]),
      normalizeMediaUrl(nextSlots[3]),
    ];
    const filled = cleanedSlots.filter((u) => Boolean(u && u.trim()));
    photoSlotsRef.current = cleanedSlots;
    setPhotoSlots(cleanedSlots);
    setImages(filled);

    const normalizedPref = normalizeMediaUrl(preferredMain);
    const currentMain = mainImageRef.current;
    let nextMain = filled[0] || '';
    if (normalizedPref && filled.includes(normalizedPref)) {
      nextMain = normalizedPref;
    } else if (currentMain && filled.includes(currentMain)) {
      nextMain = currentMain;
    }
    mainImageRef.current = nextMain;
    setMainImage(nextMain);
  };

  // Upload photo into a specific slot (0 to 3)
  const handleSlotFileUpload = async (
    slotIndex: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingSlot(slotIndex);
    setErrorMessage(null);

    try {
      const uploadedUrl = await uploadProductImage(file);
      const nextSlots: [string, string, string, string] = [...photoSlotsRef.current] as [
        string,
        string,
        string,
        string,
      ];
      nextSlots[slotIndex] = uploadedUrl;
      syncSlotsToImages(
        nextSlots,
        slotIndex === 0 ? uploadedUrl : mainImageRef.current || uploadedUrl
      );
    } catch (err: any) {
      console.error('File upload error:', err);
      setErrorMessage(err?.message || 'Could not upload image. You can also paste an image URL directly.');
    } finally {
      setUploadingSlot(null);
      e.target.value = '';
    }
  };

  // Upload a product demo video file directly (MP4 / WebM / MOV up to 50MB)
  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingVideo(true);
    setErrorMessage(null);
    try {
      const uploadedUrl = await uploadProductVideo(file);
      setVideoUrl(uploadedUrl);
    } catch (err: any) {
      console.error('Video upload error:', err);
      setErrorMessage(
        err?.message || 'Could not upload video. Upload an MP4/WebM/MOV file under 50MB or paste a YouTube/Facebook/TikTok link.'
      );
    } finally {
      setIsUploadingVideo(false);
      e.target.value = '';
    }
  };

  // Apply pasted URL into a specific slot (0 to 3)
  const handleSlotUrlApply = (slotIndex: number) => {
    const raw = normalizeMediaUrl(slotUrlInputs[slotIndex]);
    if (!raw) return;

    const nextSlots: [string, string, string, string] = [...photoSlotsRef.current] as [
      string,
      string,
      string,
      string,
    ];
    nextSlots[slotIndex] = raw;
    syncSlotsToImages(nextSlots, slotIndex === 0 ? raw : mainImageRef.current || raw);

    setSlotUrlInputs((prev) => {
      const nextInputs: [string, string, string, string] = [...prev] as [
        string,
        string,
        string,
        string,
      ];
      nextInputs[slotIndex] = '';
      return nextInputs;
    });
  };

  // Remove photo from a specific slot (0 to 3)
  const handleClearSlot = (slotIndex: number) => {
    const removed = photoSlotsRef.current[slotIndex];
    const nextSlots: [string, string, string, string] = [...photoSlotsRef.current] as [
      string,
      string,
      string,
      string,
    ];
    nextSlots[slotIndex] = '';
    syncSlotsToImages(
      nextSlots,
      mainImageRef.current === removed ? undefined : mainImageRef.current
    );
  };

  // Bulk upload up to 4 images at once from device
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    setErrorMessage(null);

    try {
      const selectedFiles = Array.from(files).slice(0, 4);
      const uploadedUrls = await Promise.all(selectedFiles.map((f) => uploadProductImage(f)));

      const nextSlots: [string, string, string, string] = [...photoSlotsRef.current] as [
        string,
        string,
        string,
        string,
      ];
      let urlCursor = 0;

      // Fill empty slots first
      for (let i = 0; i < 4 && urlCursor < uploadedUrls.length; i++) {
        if (!nextSlots[i]) {
          nextSlots[i] = uploadedUrls[urlCursor++];
        }
      }
      // If all slots were already occupied, replace from the start
      for (let i = 0; i < 4 && urlCursor < uploadedUrls.length; i++) {
        nextSlots[i] = uploadedUrls[urlCursor++];
      }

      syncSlotsToImages(nextSlots, mainImageRef.current || nextSlots[0]);
    } catch (err: any) {
      console.error('File upload error:', err);
      setErrorMessage(err?.message || 'Could not upload image. You can also paste an image URL directly.');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim() || name.trim().length < 2) {
      setErrorMessage('Product name must be at least 2 characters.');
      return;
    }
    const parsedRegular = Number(regularPrice);
    if (!Number.isInteger(parsedRegular) || parsedRegular <= 0) {
      setErrorMessage('Regular price must be a positive whole number in NGN.');
      return;
    }
    if (promotionalPrice !== '' && promotionalPrice !== undefined) {
      const parsedPromo = Number(promotionalPrice);
      if (!Number.isInteger(parsedPromo) || parsedPromo <= 0 || parsedPromo >= parsedRegular) {
        setErrorMessage('Promotional price must be a positive whole number strictly less than Regular price.');
        return;
      }
    }
    const resolvedSlug = (slug.trim() || slugify(name)).toLowerCase();
    const reservedSlugs = new Set([
      'admin', 'api', 'shop', 'cart', 'checkout', 'track-order', 'offers', 'product',
      'products', 'category', 'categories', 'about', 'contact', 'privacy', 'terms', 'delivery-policy', 'wishlist',
    ]);
    if (!/^[a-z0-9-]{2,96}$/.test(resolvedSlug) || reservedSlugs.has(resolvedSlug)) {
      setErrorMessage('Slug must be 2–96 lowercase letters/numbers/hyphens and cannot be a reserved route name.');
      return;
    }
    const hasVerifiedPromo =
      offerMode === 'single' &&
      promotionalPrice !== '' &&
      Number(promotionalPrice) > 0 &&
      Number(promotionalPrice) < parsedRegular;
    if (!hasVerifiedPromo) {
      const falseClaimPatterns = [
        /\b\d+\s*%\s*off\b/i,
        /\bsave\s*(?:₦|ngn\s*)\s*[\d,]+/i,
        /\bbuy\s+\d+\s+get\s+\d+/i,
      ];
      const copyFields = [name, headline, shortDescription, description];
      if (copyFields.some((f) => falseClaimPatterns.some((pat) => pat.test(String(f || ''))))) {
        setErrorMessage(
          'Unverified discount claims ("% off", "buy X get Y", "save ₦") are rejected unless backed by a verified lower promotional price.'
        );
        return;
      }
    }
    if (offerMode === 'bundle' && bundleItems.length > 0) {
      const invalidQty = bundleItems.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1);
      if (invalidQty) {
        setErrorMessage('Every linked bundle component requires a positive whole-number quantity.');
        return;
      }
    }
    const isSafeUrl = (raw: string) => {
      const clean = raw.trim();
      if (!clean) return true;
      if (clean.startsWith('/')) return !clean.startsWith('//') && !clean.includes('\\');
      try {
        const parsed = new URL(clean);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    };
    if (videoUrl.trim() && !isSafeUrl(videoUrl)) {
      setErrorMessage('Video URL must use https://, http://, or a safe relative path.');
      return;
    }

    const fallbackImage =
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80';
    // Automatically merge any pasted URLs left in the 4 slot text boxes without clicking "Set"
    const mergedSlotImages = photoSlotsRef.current.map((slot, idx) => {
      const pendingUrl = normalizeMediaUrl(slotUrlInputs[idx]);
      return pendingUrl || normalizeMediaUrl(slot);
    });
    const filledSlotImages = mergedSlotImages.filter((img) => Boolean(img && img.trim()));
    if (filledSlotImages.some((u) => !isSafeUrl(u))) {
      setErrorMessage('All product image URLs must use https://, http://, or a safe relative path.');
      return;
    }
    const effectiveImages =
      filledSlotImages.length > 0
        ? Array.from(new Set(filledSlotImages))
        : images.length > 0
        ? images
        : [fallbackImage];
    const effectiveMainImage =
      mainImageRef.current && effectiveImages.includes(mainImageRef.current)
        ? mainImageRef.current
        : effectiveImages[0];

    setIsSaving(true);

    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);

      await onSave({
        id: product?.id,
        name: name.trim(),
        slug: slug.trim() || slugify(name),
        sku: sku.trim(),
        categoryId,
        categoryName,
        regularPrice: Number(regularPrice),
        promotionalPrice: promotionalPrice ? Number(promotionalPrice) : undefined,
        stockQuantity: Number(stockQuantity) || 0,
        stockStatus,
        shortDescription: shortDescription.trim(),
        description: description.trim(),
        specifications: specifications.trim(),
        usageInstructions: usageInstructions.trim(),
        tags,
        mainImage: effectiveMainImage,
        images: effectiveImages,
        videoUrl: videoUrl.trim() || undefined,
        status,
        isFeatured,
        isBestSeller,
        collectionId: collectionId.trim() || undefined,
        showInHeroAds,
        heroAdBadge: heroAdBadge.trim() || undefined,
        heroAdHeadline: heroAdHeadline.trim() || undefined,
        productType: offerMode === 'bundle' ? 'bundle' : productType,
        offerMode,
        bundleItems: offerMode === 'bundle' && bundleItems.length > 0 ? bundleItems : undefined,
        costPrice: (() => {
          if (costPrice !== '' && Number(costPrice) > 0) return Number(costPrice);
          if (sourcingType === 'locally_sourced' && localCostPrice !== '') return Number(localCostPrice);
          if (importedCostPrice !== '') return Number(importedCostPrice);
          if (localCostPrice !== '') return Number(localCostPrice);
          return costPrice !== '' ? Number(costPrice) : 0;
        })(),
        sourcingType,
        importedCostPrice: importedCostPrice !== '' ? Number(importedCostPrice) : undefined,
        localCostPrice: localCostPrice !== '' ? Number(localCostPrice) : undefined,
        adSpend: adSpend !== '' ? Number(adSpend) : 0,
        offlinePrice: offlinePrice !== '' ? Number(offlinePrice) : undefined,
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

        // High-converting Sales Landing Page Fields
        headline: headline.trim() || undefined,
        storyHeadline: storyHeadline.trim() || undefined,
        storyText: storyText.trim() || undefined,
        problem: problem.trim() || undefined,
        solution: solution.trim() || undefined,
        benefits: benefitsList.length > 0 ? benefitsList : undefined,
        urgencyNotice: urgencyNotice.trim() || undefined,
        enableTimer,
        timerHeadline: timerHeadline.trim() || undefined,
        timerHours: Number(timerHours) || 24,
        guaranteeText: guaranteeText.trim() || undefined,
        reviewsList: reviewsList.length > 0 ? reviewsList : undefined,
        faqsList: faqsList.length > 0 ? faqsList : undefined,
        packageOffers:
          offerMode === 'single'
            ? []
            : packageOffers.length > 0
            ? packageOffers
            : [],
        salesPageConfig: Object.keys(salesPageConfig).length > 0 ? salesPageConfig : undefined,
        customSections: customSections.length > 0 ? customSections : undefined,
        productPixels: sanitizePagePixelOverride(productPixels),
      });

      onClose();
    } catch (err: any) {
      console.error('Save error:', err);
      setErrorMessage(err.message || 'Error saving product. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose} />

      <div className="flex min-h-full items-center justify-center p-3 sm:p-6">
        <div className="relative w-full max-w-5xl bg-white rounded-3xl shadow-2xl border border-gray-100 overflow-hidden flex flex-col max-h-[92vh]">
          {/* Header */}
          <div className="p-5 sm:p-6 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-20">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-black text-[#111111]">
                  {product ? 'Edit Product & Sales Page' : 'Create High-Converting Sales Page'}
                </h2>
                <span className="text-[10px] bg-amber-100 text-[#D98200] font-black uppercase px-2.5 py-0.5 rounded-full tracking-wider">
                  AI-Powered
                </span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Each product renders as a distraction-free, high-converting sales page with urgency, story & verified reviews.
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-gray-400 hover:text-gray-700 rounded-xl hover:bg-gray-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Tab Navigation */}
          <div className="flex flex-wrap border-b border-gray-100 bg-gray-50/70 px-4 sm:px-6 gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('basics')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                activeTab === 'basics'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              1. Product & Media
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sales_page')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                activeTab === 'sales_page'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-[#F5A623]" />
              <span>2. Sales Page Editor</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('custom_columns')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                activeTab === 'custom_columns'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              <Columns className="w-3.5 h-3.5 text-[#D98200]" />
              <span>3. Custom Columns ({customSections.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reviews_faqs')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                activeTab === 'reviews_faqs'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              <Star className="w-3.5 h-3.5 text-amber-500" />
              <span>4. Reviews ({reviewsList.length}) & FAQs ({faqsList.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pricing')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                activeTab === 'pricing'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              5. Pricing & Unit Margins
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('specs')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                activeTab === 'specs'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              6. Specs &amp; Instructions
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pixels')}
              className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                activeTab === 'pixels'
                  ? 'border-[#F5A623] text-[#D98200] bg-white'
                  : 'border-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-[#D98200]" />
              <span>7. Page Pixels</span>
            </button>
          </div>

          {/* Form Content */}
          <form onSubmit={handleSubmit} id="product-form" className="p-6 sm:p-8 overflow-y-auto space-y-6">
            {errorMessage && (
              <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm rounded-xl flex items-start gap-2">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {aiSuccessMessage && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm rounded-xl flex items-start gap-2 animate-in fade-in">
                <Sparkles className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <span>{aiSuccessMessage}</span>
              </div>
            )}

            {/* AI AUTO-GENERATOR HERO BANNER (ALWAYS VISIBLE AT TOP) */}
            <div className="p-5 bg-linear-to-r from-amber-500/10 via-amber-500/5 to-white rounded-2xl border border-amber-300/80 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#D98200]" />
                  <span className="text-xs font-black text-gray-900 uppercase tracking-wider">
                    AI Sales Page Copywriter
                  </span>
                </div>
                <p className="text-xs text-gray-600">
                  Enter your product name below, then click to auto-craft an authentic story, urgency timer, reviews & benefits tailored for Nigerian buyers.
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleGenerateSalesPage()}
                disabled={isGeneratingAI || !name.trim()}
                className="shrink-0 bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-200 disabled:text-gray-400 text-black font-black px-5 py-2.5 rounded-xl shadow-xs text-xs flex items-center gap-2 transition-all cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${isGeneratingAI ? 'animate-spin' : ''}`} />
                <span>{isGeneratingAI ? 'Writing Sales Copy...' : 'Generate with AI'}</span>
              </button>
            </div>

            {/* TAB 1: BASICS & MEDIA */}
            {activeTab === 'basics' && (
              <div className="space-y-6">
                {/* PRODUCT MODE SELECTOR: SINGLE PRODUCT vs MULTI-PRODUCT BUNDLE vs TIERED OFFER */}
                <div className="p-4 sm:p-5 bg-white rounded-2xl border-2 border-gray-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-gray-900 uppercase tracking-wider">
                        Choose Product Listing Format
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Create a standalone Single Product with its own price, OR combine 3–4+ products into a Bundle Offer.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => handleSwitchOfferMode('single')}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                        offerMode === 'single'
                          ? 'bg-amber-50 border-[#F5A623] ring-2 ring-[#F5A623]/30 shadow-xs'
                          : 'bg-gray-50 border-gray-200 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Package className={`w-4 h-4 ${offerMode === 'single' ? 'text-[#D98200]' : 'text-gray-500'}`} />
                        <span className="text-xs font-black text-gray-900">Single Product</span>
                      </div>
                      <p className="text-[11px] text-gray-600 leading-snug">
                        Individual product with your direct price + auto-generated sales page (no forced pack tiers).
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchOfferMode('bundle')}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                        offerMode === 'bundle'
                          ? 'bg-purple-50 border-purple-600 ring-2 ring-purple-400/30 shadow-xs'
                          : 'bg-gray-50 border-gray-200 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Layers className={`w-4 h-4 ${offerMode === 'bundle' ? 'text-purple-700' : 'text-gray-500'}`} />
                        <span className="text-xs font-black text-gray-900">Bundle Offer (3–4+ Items)</span>
                      </div>
                      <p className="text-[11px] text-gray-600 leading-snug">
                        Pick 3, 4 or more products from your catalog and bundle them together at a special bundle price.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchOfferMode('tiered')}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                        offerMode === 'tiered'
                          ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-400/30 shadow-xs'
                          : 'bg-gray-50 border-gray-200 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Gift className={`w-4 h-4 ${offerMode === 'tiered' ? 'text-emerald-700' : 'text-gray-500'}`} />
                        <span className="text-xs font-black text-gray-900">Buy 1 / 2 / 3 Pack Tiers</span>
                      </div>
                      <p className="text-[11px] text-gray-600 leading-snug">
                        Classic multi-quantity package offers with gifts on the order form.
                      </p>
                    </button>
                  </div>
                </div>

                {/* MULTI-PRODUCT BUNDLE BUILDER (WHEN BUNDLE MODE IS SELECTED) */}
                {offerMode === 'bundle' && (
                  <BundleItemsBuilder
                    allProducts={allProducts}
                    excludeProductId={product?.id}
                    bundleItems={bundleItems}
                    onChange={setBundleItems}
                    onApplyCombinedValue={(combinedVal) => {
                      setRegularPrice(combinedVal);
                    }}
                    onImportBundlePhotos={(imgs) => {
                      const nextSlots: [string, string, string, string] = [
                        imgs[0] || photoSlots[0] || '',
                        imgs[1] || photoSlots[1] || '',
                        imgs[2] || photoSlots[2] || '',
                        imgs[3] || photoSlots[3] || '',
                      ];
                      syncSlotsToImages(nextSlots, nextSlots[0]);
                    }}
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Product Name <span className="text-red-500">*</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        placeholder="e.g. Cordless Electric Spin Scrubber Pro"
                        value={name}
                        onChange={(e) => handleNameChange(e.target.value)}
                        onBlur={() => {
                          if (name.trim() && !headline && !isGeneratingAI) {
                            handleGenerateSalesPage(name, false);
                          }
                        }}
                        className="flex-1 text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                      />
                      <button
                        type="button"
                        onClick={() => handleGenerateSalesPage(undefined, true)}
                        disabled={isGeneratingAI || !name.trim()}
                        className="px-4 py-2 bg-amber-100 hover:bg-amber-200 text-[#D98200] font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors"
                        title="Auto-generate sales page copy"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Copy</span>
                      </button>
                    </div>
                    <span className="text-[10px] text-gray-400 mt-1 block">
                      Tip: Entering product name automatically triggers AI sales copy generation when you click away!
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Unique Slug</label>
                    <input
                      type="text"
                      placeholder="electric-spin-scrubber-pro"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">SKU</label>
                    <input
                      type="text"
                      placeholder="BC-CLN-001"
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Category <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => handleCategorySelect(e.target.value)}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Tags (comma separated)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Bathroom, Kitchen, Cordless"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>
                </div>

                {/* Short Description */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Short Description (Direct offer hook)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="High-torque dual-speed motor designed for quick bathroom and kitchen tile scrubbing without back pain."
                    value={shortDescription}
                    onChange={(e) => setShortDescription(e.target.value)}
                    className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>

                {/* ================= STOREFRONT & HOMEPAGE VISIBILITY ================= */}
                <div className="p-4 bg-gradient-to-r from-emerald-50 via-teal-50/50 to-green-50 rounded-2xl border-2 border-emerald-300 shadow-xs space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-emerald-200">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-black text-xs flex items-center justify-center">
                        ⚡
                      </span>
                      <div>
                        <h4 className="font-black text-sm text-gray-900">
                          Storefront & Homepage Placement
                        </h4>
                        <p className="text-[11px] text-gray-600">
                          Control how this product is pushed across the Boricart Homepage, Category pages & Collections.
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-black bg-emerald-200 text-emerald-950 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                      Auto-Synced Live
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-emerald-200 cursor-pointer hover:border-emerald-400 transition-colors">
                      <input
                        type="checkbox"
                        checked={isFeatured}
                        onChange={(e) => setIsFeatured(e.target.checked)}
                        className="rounded accent-emerald-600 w-4 h-4 mt-0.5"
                      />
                      <div>
                        <span className="text-xs font-bold text-gray-900 block">
                          Push to Homepage New Arrivals
                        </span>
                        <span className="text-[11px] text-gray-500 block leading-tight">
                          Showcases in the top "New Arrivals & Fresh Innovations" grid with a NEW badge.
                        </span>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-emerald-200 cursor-pointer hover:border-emerald-400 transition-colors">
                      <input
                        type="checkbox"
                        checked={isBestSeller}
                        onChange={(e) => setIsBestSeller(e.target.checked)}
                        className="rounded accent-emerald-600 w-4 h-4 mt-0.5"
                      />
                      <div>
                        <span className="text-xs font-bold text-gray-900 block">
                          Top Selling & Hot Deals
                        </span>
                        <span className="text-[11px] text-gray-500 block leading-tight">
                          Displays in the Homepage "Top Selling Products" showcase.
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Homepage Collection Placement
                      </label>
                      <select
                        value={collectionId}
                        onChange={(e) => setCollectionId(e.target.value)}
                        className="w-full text-xs font-semibold bg-white border border-emerald-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-500"
                      >
                        <option value="">Auto (Derived from product Category)</option>
                        {BORICART_COLLECTIONS.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name} {col.badge ? `(${col.badge})` : ''}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-gray-500 mt-1">
                        Pushes this item into the "Shop by Collection" visual gallery cards.
                      </p>
                    </div>

                    <div className="p-2.5 rounded-xl bg-white border border-emerald-200">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900 mb-1">
                        <input
                          type="checkbox"
                          checked={showInHeroAds}
                          onChange={(e) => setShowInHeroAds(e.target.checked)}
                          className="rounded accent-emerald-600 w-4 h-4"
                        />
                        <span>Hero Rotating Banner Ad</span>
                      </label>
                      <p className="text-[10px] text-gray-500">
                        Feature this product in the top auto-scrolling hero promotion.
                      </p>

                      {showInHeroAds && (
                        <div className="space-y-1.5 mt-2 pt-2 border-t border-emerald-100">
                          <input
                            type="text"
                            placeholder="Ad Badge: e.g. HOT DEAL • 30% OFF"
                            value={heroAdBadge}
                            onChange={(e) => setHeroAdBadge(e.target.value)}
                            className="w-full text-xs bg-emerald-50/50 border border-emerald-200 rounded-lg px-2.5 py-1.5"
                          />
                          <input
                            type="text"
                            placeholder="Ad Headline Hook"
                            value={heroAdHeadline}
                            onChange={(e) => setHeroAdHeadline(e.target.value)}
                            className="w-full text-xs bg-emerald-50/50 border border-emerald-200 rounded-lg px-2.5 py-1.5"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* ================= PRIMARY PRICING & DELIVERY MONEY CONFIGURATION ================= */}
                <div className="p-5 bg-gradient-to-r from-amber-50/90 via-orange-50/50 to-yellow-50/70 rounded-2xl border-2 border-amber-300 shadow-xs space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-amber-200/80">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[#F5A623] text-black font-black text-xs flex items-center justify-center">
                        ₦
                      </span>
                      <div>
                        <h4 className="font-black text-sm text-gray-900">
                          Product Pricing & Delivery Money
                        </h4>
                        <p className="text-[11px] text-gray-600">
                          Enter the product selling price and location delivery rules directly.
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-black bg-amber-200 text-amber-950 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                      Required for Checkout
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-900 mb-1">
                        Regular Selling Price (₦) <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs font-black text-gray-500">₦</span>
                        <input
                          type="number"
                          required
                          min="0"
                          placeholder="e.g. 35000"
                          value={regularPrice}
                          onChange={(e) => handleRegularPriceChange(e.target.value)}
                          className="w-full text-sm font-black tabular-nums bg-white border-2 border-gray-300 rounded-xl pl-8 pr-3 py-2.5 focus:border-[#F5A623] focus:outline-none text-gray-950 shadow-2xs"
                        />
                      </div>
                      <span className="text-[10px] text-gray-500 mt-1 block">Full standard retail price</span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-900 mb-1">
                        Discount / Promo Price (₦)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs font-black text-[#D98200]">₦</span>
                        <input
                          type="number"
                          min="0"
                          placeholder="e.g. 26500"
                          value={promotionalPrice}
                          onChange={(e) => handlePromotionalPriceChange(e.target.value)}
                          className="w-full text-sm font-black tabular-nums bg-white border-2 border-gray-300 rounded-xl pl-8 pr-3 py-2.5 focus:border-[#F5A623] focus:outline-none text-[#D98200] shadow-2xs"
                        />
                      </div>
                      <span className="text-[10px] text-gray-500 mt-1 block">Active price on sales page if set (leave blank to use Regular Price)</span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-900 mb-1">
                        Stock Units Available <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={stockQuantity}
                        onChange={(e) => setStockQuantity(e.target.value ? Number(e.target.value) : '')}
                        className="w-full text-sm font-bold tabular-nums bg-white border-2 border-gray-300 rounded-xl px-3 py-2.5 focus:border-[#F5A623] focus:outline-none text-gray-900 shadow-2xs"
                      />
                      <span className="text-[10px] text-gray-500 mt-1 block">Inventory stock counter</span>
                    </div>
                  </div>

                  {/* Cost Price (Imported & Locally Sourced) + Product Sold Offline */}
                  <div className="pt-3 border-t border-amber-200/70 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-black text-gray-900">
                        Cost Price (Imported / Locally Sourced) &amp; Offline Sales
                      </label>
                      <span className="text-[10px] font-semibold text-gray-500">
                        Track acquisition cost by source and offline units sold
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-800 mb-1">
                          Sourcing Origin
                        </label>
                        <select
                          value={sourcingType}
                          onChange={(e) => {
                            const nextType = e.target.value as 'imported' | 'locally_sourced' | 'both';
                            setSourcingType(nextType);
                            if (nextType === 'imported' && importedCostPrice !== '') {
                              setCostPrice(Number(importedCostPrice));
                            } else if (nextType === 'locally_sourced' && localCostPrice !== '') {
                              setCostPrice(Number(localCostPrice));
                            }
                          }}
                          className="w-full text-xs font-bold bg-white border-2 border-gray-300 rounded-xl px-3 py-2 focus:border-[#F5A623] focus:outline-none text-gray-900"
                        >
                          <option value="imported">Imported Item</option>
                          <option value="locally_sourced">Locally Sourced</option>
                          <option value="both">Imported &amp; Local</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-blue-900 mb-1">
                          Imported Cost Price (₦)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-xs font-black text-blue-600">₦</span>
                          <input
                            type="number"
                            min="0"
                            placeholder="e.g. 12000"
                            value={importedCostPrice}
                            onChange={(e) => {
                              const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                              setImportedCostPrice(val);
                              if (val !== '' && (sourcingType === 'imported' || costPrice === '' || costPrice === importedCostPrice)) {
                                setCostPrice(val);
                              }
                            }}
                            className="w-full text-xs font-bold tabular-nums bg-white border-2 border-blue-200 rounded-xl pl-7 pr-3 py-2 focus:border-blue-500 focus:outline-none text-blue-950"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                          Local Sourced Cost (₦)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-xs font-black text-emerald-600">₦</span>
                          <input
                            type="number"
                            min="0"
                            placeholder="e.g. 9500"
                            value={localCostPrice}
                            onChange={(e) => {
                              const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                              setLocalCostPrice(val);
                              if (val !== '' && (sourcingType === 'locally_sourced' || (importedCostPrice === '' && (costPrice === '' || costPrice === localCostPrice)))) {
                                setCostPrice(val);
                              }
                            }}
                            className="w-full text-xs font-bold tabular-nums bg-white border-2 border-emerald-200 rounded-xl pl-7 pr-3 py-2 focus:border-emerald-500 focus:outline-none text-emerald-950"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-900 mb-1">
                          Active Cost Price (₦)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-2 text-xs font-black text-gray-500">₦</span>
                          <input
                            type="number"
                            min="0"
                            placeholder="Auto / COGS"
                            value={costPrice}
                            onChange={(e) =>
                              setCostPrice(e.target.value !== '' ? Number(e.target.value) : '')
                            }
                            className="w-full text-xs font-bold tabular-nums bg-white border-2 border-gray-300 rounded-xl pl-7 pr-3 py-2 focus:border-[#F5A623] focus:outline-none text-gray-900"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-purple-900 mb-1">
                          Units Sold Offline
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="e.g. 0"
                          value={offlineSoldCount}
                          onChange={(e) =>
                            setOfflineSoldCount(e.target.value !== '' ? Math.max(0, Number(e.target.value)) : '')
                          }
                          className="w-full text-xs font-bold tabular-nums bg-white border-2 border-purple-200 rounded-xl px-3 py-2 focus:border-purple-500 focus:outline-none text-purple-950"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Direct-to-Consumer Live Price & ₦25,000 Delivery Policy Preview */}
                  <div className="p-3.5 bg-white rounded-xl border border-amber-200 space-y-2 text-xs">
                    {offerMode === 'tiered' && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-gray-100">
                        <label className="flex items-center gap-2 font-bold text-gray-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoSyncPackagePrices}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setAutoSyncPackagePrices(checked);
                              if (checked) {
                                setPackageOffers((prev) => buildSyncedPackageOffers(regularPrice, promotionalPrice, prev));
                              }
                            }}
                            className="w-4 h-4 accent-[#F5A623] rounded"
                          />
                          <span>Auto-sync Offer Prices (Buy 1, 2, 3) when selling price changes</span>
                        </label>
                      </div>
                    )}

                    {(() => {
                      const activeSelling = Number(promotionalPrice) || Number(regularPrice) || 0;
                      const previewPct =
                        deliveryOption === 'free_100'
                          ? 100
                          : deliveryOption === 'free_50'
                          ? 50
                          : deliveryOption === 'free_30'
                          ? 30
                          : deliveryOption === 'pay_10'
                          ? 90
                          : deliveryOption === 'custom_percent'
                          ? Number(customDeliveryDiscount) || 0
                          : 0;
                      const previewProduct: any = {
                        isFreeDelivery: deliveryOption === 'free_100' || previewPct >= 100,
                        deliveryDiscountPercent: previewPct,
                        deliveryFeeOverride:
                          deliveryOption === 'custom' && deliveryFeeOverride !== ''
                            ? Number(deliveryFeeOverride)
                            : undefined,
                      };
                      const policy = evaluateDeliveryPolicy(activeSelling, null, previewProduct);
                      return (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Truck className={`w-4 h-4 shrink-0 ${policy.isEligibleForBoricartDelivery || previewPct > 0 ? 'text-emerald-600' : 'text-amber-600'}`} />
                            <span className={`font-bold ${policy.isEligibleForBoricartDelivery || previewPct > 0 ? 'text-emerald-700' : 'text-amber-900'}`}>
                              {policy.badgeLabel}
                            </span>
                          </div>
                          {activeSelling > 0 && (
                            <span className="text-[11px] font-black text-gray-900 tabular-nums whitespace-nowrap">
                              Selling Price: {formatNaira(activeSelling)}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Adjustable Delivery Rules for this Product */}
                  <div className="pt-3 border-t border-amber-200/70 space-y-3">
                    <label className="block text-xs font-bold text-gray-900">
                      Adjustable Delivery Fee Rule for this Product:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {[
                        {
                          id: 'standard' as const,
                          title: 'Standard Flat Nationwide Rate (₦5,000)',
                          desc: 'Flat ₦5,000 across all 36 states & FCT (FREE >= ₦25,000).',
                          accent: 'border-[#F5A623] ring-[#F5A623]',
                        },
                        {
                          id: 'free_100' as const,
                          title: '100% Free Delivery (₦0)',
                          desc: 'Customer pays ₦0 delivery fee anywhere in Nigeria.',
                          accent: 'border-emerald-500 ring-emerald-500',
                        },
                        {
                          id: 'free_50' as const,
                          title: '50% Free Delivery',
                          desc: 'Customer pays 50% of the flat nationwide delivery fee.',
                          accent: 'border-emerald-500 ring-emerald-500',
                        },
                        {
                          id: 'free_30' as const,
                          title: '30% Free Delivery',
                          desc: 'Customer gets 30% off (pays 70% of fee).',
                          accent: 'border-amber-500 ring-amber-500',
                        },
                        {
                          id: 'pay_10' as const,
                          title: '10% of Delivery Fee',
                          desc: 'Customer pays only 10% of fee (90% Free).',
                          accent: 'border-emerald-600 ring-emerald-600',
                        },
                        {
                          id: 'custom_percent' as const,
                          title: 'Custom % Free Discount',
                          desc: 'Enter any custom % discount off delivery fee.',
                          accent: 'border-sky-500 ring-sky-500',
                        },
                        {
                          id: 'custom' as const,
                          title: 'Custom Flat Fee (₦)',
                          desc: 'Set an exact Naira delivery price for this item.',
                          accent: 'border-amber-600 ring-amber-600',
                        },
                      ].map((opt) => (
                        <label
                          key={opt.id}
                          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                            deliveryOption === opt.id
                              ? `bg-white shadow-xs ring-1 ${opt.accent}`
                              : 'bg-white/80 border-gray-200 hover:bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name="deliveryOption"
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
                            <span className="text-[10px] text-gray-500 block leading-tight">
                              {opt.desc}
                            </span>
                          </div>
                        </label>
                      ))}
                    </div>

                    {deliveryOption === 'custom_percent' && (
                      <div className="flex flex-wrap items-center gap-3 p-3 bg-white rounded-xl border border-sky-200">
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
                          className="w-28 text-xs font-bold tabular-nums bg-gray-50 border border-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#F5A623]"
                        />
                        <span className="text-[11px] text-gray-600 font-semibold">
                          Customer pays {Math.max(0, 100 - (Number(customDeliveryDiscount) || 0))}% of delivery fee
                        </span>
                      </div>
                    )}

                    {deliveryOption === 'custom' && (
                      <div className="flex flex-wrap items-center gap-3 p-3 bg-white rounded-xl border border-amber-200">
                        <label className="text-xs font-bold text-gray-800">
                          Custom Flat Delivery Fee (₦):
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="e.g. 2500"
                          value={deliveryFeeOverride}
                          onChange={(e) =>
                            setDeliveryFeeOverride(e.target.value !== '' ? Number(e.target.value) : '')
                          }
                          className="w-40 text-xs font-bold tabular-nums bg-gray-50 border border-gray-300 rounded-lg px-3 py-1.5 focus:outline-none focus:border-[#F5A623]"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Package Offers & Bundle Deals Configurator (Only shown when not pure single product, OR toggleable) */}
                {offerMode !== 'single' ? (
                  <div className="space-y-4 p-5 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/40 rounded-2xl border-2 border-amber-300 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-amber-200">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-[#F5A623] text-black font-black flex items-center justify-center shadow-xs">
                          <Gift className="w-4 h-4 text-gray-950" />
                        </div>
                        <div>
                          <h4 className="font-black text-sm text-gray-900 flex items-center gap-2">
                            <span>
                              {offerMode === 'bundle'
                                ? 'Optional Bundle Package Tiers (Or Leave Empty for Direct Bundle Price)'
                                : 'Set Offer Deals & Free Gifts (Buy 1, Buy 2, Buy 3)'}
                            </span>
                          </h4>
                          <p className="text-[11px] text-gray-600">
                            {offerMode === 'bundle'
                              ? 'Leave empty to sell this multi-product bundle at its direct price above, or add optional bundle tier options.'
                              : 'Set bundle prices for 1, 2, or 3 items, and use the Gift Column to specify free gifts included with each package.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAutoCalculateOffers}
                          className="inline-flex items-center gap-1.5 bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-black px-3 py-2 rounded-xl border border-amber-300 transition-colors shadow-2xs"
                          title="Auto-calculate Buy 1, Buy 2, Buy 3 pricing and discounts based on current selling price"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                          <span>Auto-Calculate Buy 1, 2, 3</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleAddPackageOffer}
                          className="inline-flex items-center gap-1 bg-gray-900 hover:bg-black text-white text-xs font-black px-3 py-2 rounded-xl transition-colors shadow-2xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Package</span>
                        </button>
                      </div>
                    </div>

                    {/* List of Offers */}
                    {packageOffers.length === 0 ? (
                      <div className="p-4 bg-white rounded-xl border border-dashed border-amber-300 text-center text-xs text-gray-600">
                        No extra package tiers added — this bundle will display cleanly at its single Bundle Price ({promotionalPrice || regularPrice ? formatNaira(Number(promotionalPrice || regularPrice)) : 'set price above'}).
                      </div>
                    ) : (
                      <div className="space-y-3.5">
                        {packageOffers.map((offer, index) => (
                          <div
                            key={offer.id || index}
                            className={`p-4 rounded-xl border-2 transition-all ${
                              offer.isPopular
                                ? 'bg-amber-50/60 border-amber-400 ring-2 ring-amber-300/40 shadow-xs'
                                : 'bg-white border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            {/* Header bar of package card */}
                            <div className="flex items-center justify-between pb-2 mb-3 border-b border-gray-100">
                              <div className="flex items-center gap-2">
                                <span className="w-6 h-6 rounded-lg bg-gray-900 text-white text-xs font-black flex items-center justify-center">
                                  #{index + 1}
                                </span>
                                <span className="text-xs font-black text-gray-900">
                                  Package Tier {index + 1}: {offer.units} {offer.units === 1 ? 'Piece' : 'Pieces'}
                                </span>
                                {offer.isPopular && (
                                  <span className="text-[10px] font-black bg-[#F5A623] text-black px-2 py-0.5 rounded-full uppercase">
                                    🔥 Most Popular
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-3">
                                <label className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(offer.isPopular)}
                                    onChange={(e) =>
                                      handleUpdatePackageOffer(offer.id, 'isPopular', e.target.checked)
                                    }
                                    className="w-3.5 h-3.5 text-[#F5A623] rounded focus:ring-[#F5A623]"
                                  />
                                  <span>Most Popular</span>
                                </label>

                                <label className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(offer.isFreeDelivery)}
                                    onChange={(e) =>
                                      handleUpdatePackageOffer(offer.id, 'isFreeDelivery', e.target.checked)
                                    }
                                    className="w-3.5 h-3.5 text-emerald-600 rounded focus:ring-emerald-500"
                                  />
                                  <span>Free Shipping</span>
                                </label>

                                <button
                                  type="button"
                                  onClick={() => handleRemovePackageOffer(offer.id)}
                                  className="p-1 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors"
                                  title="Delete offer tier"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                        {/* Top row: Title, Units, Selling Price, Struck Price */}
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                          <div className="sm:col-span-5 space-y-2">
                            <div>
                              <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                Offer Title on Sales Page
                              </label>
                              <input
                                type="text"
                                value={offer.title}
                                onChange={(e) =>
                                  handleUpdatePackageOffer(offer.id, 'title', e.target.value)
                                }
                                placeholder="e.g. Buy 2 Pieces (Double Pack)"
                                className="w-full text-xs font-bold bg-white border border-gray-300 rounded-lg px-2.5 py-2 focus:border-[#F5A623] focus:outline-none text-gray-900"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-gray-500 mb-1">
                                Package Subtitle (Optional)
                              </label>
                              <input
                                type="text"
                                value={offer.subtext || ''}
                                onChange={(e) =>
                                  handleUpdatePackageOffer(offer.id, 'subtext', e.target.value)
                                }
                                placeholder="e.g. 1 for You + 1 for Backup"
                                className="w-full text-[11px] bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 focus:border-[#F5A623] focus:outline-none text-gray-800"
                              />
                            </div>
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Units (Qty)
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={offer.units}
                              onChange={(e) =>
                                handleUpdatePackageOffer(
                                  offer.id,
                                  'units',
                                  Number(e.target.value) || 1
                                )
                              }
                              className="w-full text-xs font-black bg-white border border-gray-300 rounded-lg px-2 py-2 focus:border-[#F5A623] focus:outline-none text-center text-gray-900"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Selling Price (₦) <span className="text-red-500">*</span>
                            </label>
                            <div className="relative">
                              <span className="absolute left-2.5 top-2 text-xs font-black text-[#D98200]">
                                ₦
                              </span>
                              <input
                                type="number"
                                min="0"
                                value={offer.price}
                                onChange={(e) =>
                                  handleUpdatePackageOffer(
                                    offer.id,
                                    'price',
                                    Number(e.target.value) || 0
                                  )
                                }
                                className="w-full text-xs font-black bg-white border border-gray-300 rounded-lg pl-7 pr-2.5 py-2 focus:border-[#F5A623] focus:outline-none text-gray-950"
                              />
                            </div>
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-gray-700 mb-1">
                              Struck Price (₦)
                            </label>
                            <div className="relative">
                              <span className="absolute left-2 top-2 text-xs font-bold text-gray-400">₦</span>
                              <input
                                type="number"
                                min="0"
                                value={offer.originalPrice || ''}
                                onChange={(e) =>
                                  handleUpdatePackageOffer(
                                    offer.id,
                                    'originalPrice',
                                    e.target.value ? Number(e.target.value) : undefined
                                  )
                                }
                                placeholder="Struck out"
                                className="w-full text-xs bg-white border border-gray-300 rounded-lg pl-6 pr-2 py-2 focus:border-[#F5A623] focus:outline-none text-gray-500"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Bottom row: THE DEDICATED FREE GIFT COLUMN & PROMO BADGE */}
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 mt-3 pt-3 border-t border-dashed border-gray-200">
                          {/* DEDICATED GIFT COLUMN */}
                          <div className="sm:col-span-8 bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-300">
                            <label className="block text-[11px] font-black text-emerald-900 mb-1 flex items-center gap-1.5">
                              <Gift className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>GIFT COLUMN: Included Free Gift for this Package</span>
                            </label>
                            <input
                              type="text"
                              value={offer.gift || ''}
                              onChange={(e) =>
                                handleUpdatePackageOffer(offer.id, 'gift', e.target.value)
                              }
                              placeholder="e.g. Free Extra Brush Head + Magic Scrub Sponge (or leave empty)"
                              className="w-full text-xs font-bold bg-white border border-emerald-300 rounded-lg px-3 py-2 text-emerald-950 placeholder:text-gray-400 focus:border-emerald-600 focus:outline-none shadow-2xs"
                            />
                            <p className="text-[10px] text-emerald-700 mt-1 font-medium">
                              Display this gift prominently on the customer sales page and on the order dispatch slip so riders include the gift when packing.
                            </p>
                          </div>

                          {/* Promotional Badge */}
                          <div className="sm:col-span-4 flex flex-col justify-between">
                            <div>
                              <label className="block text-[11px] font-bold text-gray-700 mb-1">
                                Promo Badge Text (Optional)
                              </label>
                              <input
                                type="text"
                                value={offer.badge || ''}
                                onChange={(e) =>
                                  handleUpdatePackageOffer(offer.id, 'badge', e.target.value)
                                }
                                placeholder="e.g. 🔥 MOST POPULAR"
                                className="w-full text-xs font-semibold bg-white border border-gray-300 rounded-lg px-2.5 py-2 focus:border-[#F5A623] focus:outline-none"
                              />
                            </div>
                            <span className="text-[10px] text-gray-500 mt-1 block">
                              Highlights this card to increase click rate
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                      </div>
                    )}
                  </div>
                ) : null}

                {/* ================= 4 PRODUCT PICTURES & YOUTUBE VIDEO SECTION ================= */}
                <div className="space-y-5 p-5 bg-gray-50/80 rounded-2xl border border-gray-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-200">
                    <div>
                      <h3 className="text-sm font-black text-gray-900">
                        Product Pictures (4 Dedicated Slots) <span className="text-red-500">*</span>
                      </h3>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Upload up to 4 different pictures of your product for the landing page gallery. Click the star to pick the Main Photo.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isUploading && (
                        <span className="text-xs text-[#D98200] font-bold">
                          Uploading photos...
                        </span>
                      )}
                      <label className="cursor-pointer inline-flex items-center justify-center gap-2 bg-gray-900 hover:bg-black text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap">
                        <Upload className="w-3.5 h-3.5 text-[#F5A623]" />
                        <span>Upload Multiple (Up to 4)</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* 4 Dedicated Product Image Slots */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { label: 'Picture 1', subtitle: 'Main Hero View' },
                      { label: 'Picture 2', subtitle: 'Close-Up / Detail' },
                      { label: 'Picture 3', subtitle: 'Product In Action' },
                      { label: 'Picture 4', subtitle: 'Box / Before & After' },
                    ].map((slotMeta, idx) => {
                      const imgUrl = photoSlots[idx];
                      const isMain = Boolean(imgUrl && mainImage === imgUrl);
                      const isSlotBusy = uploadingSlot === idx;

                      return (
                        <div
                          key={idx}
                          className={`rounded-2xl border bg-white p-3 flex flex-col gap-2.5 transition-colors ${
                            isMain ? 'border-[#F5A623] ring-1 ring-[#F5A623]' : 'border-gray-200'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-gray-900">{slotMeta.label}</span>
                            <span className="text-[11px] text-gray-500">{slotMeta.subtitle}</span>
                          </div>

                          {/* Preview Box */}
                          <div className="relative aspect-square rounded-xl overflow-hidden bg-gray-50 border border-dashed border-gray-300 flex items-center justify-center">
                            {imgUrl ? (
                              <>
                                <img
                                  src={imgUrl}
                                  alt={`${slotMeta.label} preview`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between">
                                  <button
                                    type="button"
                                    onClick={() => setMainImage(imgUrl)}
                                    title="Set as Main Hero Photo"
                                    className={`p-1.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer ${
                                      isMain
                                        ? 'bg-[#F5A623] text-black'
                                        : 'bg-white/90 text-gray-600 hover:text-[#D98200]'
                                    }`}
                                  >
                                    <Star className={`w-3.5 h-3.5 ${isMain ? 'fill-current' : ''}`} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleClearSlot(idx)}
                                    title="Remove picture"
                                    className="p-1.5 bg-white/90 hover:bg-red-500 hover:text-white text-gray-600 rounded-lg transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                {isMain && (
                                  <div className="absolute bottom-0 inset-x-0 bg-[#111111]/85 text-[#F5A623] text-[10px] font-bold text-center py-1">
                                    Main Hero Photo
                                  </div>
                                )}
                              </>
                            ) : (
                              <label className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-gray-400 hover:text-[#D98200] cursor-pointer p-3 text-center transition-colors">
                                <ImageIcon className="w-7 h-7" />
                                <span className="text-[11px] font-semibold">
                                  {isSlotBusy ? 'Uploading...' : `Upload ${slotMeta.label}`}
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => handleSlotFileUpload(idx, e)}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </div>

                          {/* Slot Upload Button */}
                          <label className="cursor-pointer w-full inline-flex items-center justify-center gap-1.5 bg-gray-100 hover:bg-amber-50 hover:text-[#D98200] border border-gray-200 text-gray-700 px-2.5 py-2 rounded-lg text-[11px] font-bold transition-colors">
                            <Upload className="w-3.5 h-3.5" />
                            <span>
                              {isSlotBusy
                                ? 'Uploading...'
                                : imgUrl
                                ? 'Replace Photo'
                                : 'Choose File'}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleSlotFileUpload(idx, e)}
                              className="hidden"
                            />
                          </label>

                          {/* Slot Direct URL Input */}
                          <div className="flex gap-1">
                            <input
                              type="text"
                              placeholder="Or paste image URL..."
                              value={slotUrlInputs[idx]}
                              onChange={(e) => {
                                const next: [string, string, string, string] = [
                                  ...slotUrlInputs,
                                ] as [string, string, string, string];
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
                              className="min-w-0 flex-1 text-[11px] bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                            />
                            <button
                              type="button"
                              onClick={() => handleSlotUrlApply(idx)}
                              className="px-2 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              Set
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* ================= MULTI-PLATFORM PRODUCT VIDEO + DIRECT FILE UPLOAD ================= */}
                  <div className="pt-4 border-t border-gray-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-gray-900 text-[#F5A623] flex items-center justify-center shrink-0">
                          <Video className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-gray-900">
                            Product Demo Video — Upload Video OR Paste YouTube / Facebook / TikTok Link
                          </h4>
                          <p className="text-xs text-gray-500">
                            Upload an MP4/WebM/MOV video file (up to 50MB) or paste any YouTube, Facebook, TikTok, or Instagram link.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                        <label className="cursor-pointer inline-flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white px-3 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap">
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
                            className="text-xs font-bold text-red-600 hover:text-red-700 px-2.5 py-1 rounded-lg hover:bg-red-50 cursor-pointer"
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
                        placeholder="Paste YouTube, Facebook, TikTok, Instagram link — or upload a video file above..."
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        className="w-full text-xs sm:text-sm bg-white border border-gray-300 rounded-xl pl-10 pr-4 py-2.5 focus:outline-none focus:border-[#F5A623] text-gray-900"
                      />
                    </div>

                    {videoUrl.trim() && (() => {
                      const parsedVideo = parseVideoUrl(videoUrl);
                      if (!parsedVideo) {
                        return (
                          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>
                              Please upload a video file or paste a valid YouTube, Facebook, TikTok, or video URL.
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div className="bg-white p-3.5 rounded-2xl border border-gray-200 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                              <Check className="w-4 h-4 stroke-[3]" />
                              <span>{parsedVideo.platformLabel} ready — Live Sales Page Preview</span>
                            </span>
                            <span className="text-gray-500 font-semibold">
                              {parsedVideo.formatLabel}
                            </span>
                          </div>

                          {parsedVideo.needsFullUrlHint && (
                            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-[11px] rounded-xl">
                              {parsedVideo.needsFullUrlHint}
                            </div>
                          )}

                          {parsedVideo.isDirectVideo ? (
                            <div className="mx-auto max-w-lg rounded-xl overflow-hidden bg-black border border-gray-200">
                              <video
                                src={parsedVideo.directUrl}
                                controls
                                playsInline
                                preload="metadata"
                                className="w-full max-h-[340px] object-contain bg-black"
                              />
                            </div>
                          ) : parsedVideo.embedUrl ? (
                            <div
                              className={`mx-auto rounded-xl overflow-hidden bg-black ${
                                parsedVideo.isVertical
                                  ? 'max-w-[290px] aspect-[9/16]'
                                  : 'max-w-lg aspect-video'
                              }`}
                            >
                              <iframe
                                src={parsedVideo.embedUrl}
                                title={`${parsedVideo.platformLabel} video preview`}
                                className="w-full h-full border-0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                allowFullScreen
                              />
                            </div>
                          ) : (
                            <div className="p-4 bg-gray-900 text-white rounded-xl flex items-center justify-between gap-3">
                              <div className="text-xs">
                                <span className="font-bold block">{parsedVideo.platformLabel} Ready</span>
                                <span className="text-gray-400 break-all">{parsedVideo.directUrl}</span>
                              </div>
                              <a
                                href={parsedVideo.directUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 bg-[#F5A623] text-black text-xs font-bold px-3 py-1.5 rounded-lg shrink-0"
                              >
                                <span>Test Link</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: SALES STORY & URGENCY (CORE SALES PAGE FEATURES) */}
            {activeTab === 'sales_page' && (
              <div className="space-y-6">
                <div className="p-4 bg-amber-50/60 rounded-2xl border border-amber-200/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-[#D98200] uppercase tracking-wider flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-[#F5A623]" />
                      Urgency & Countdown Timer Controls
                    </span>
                    <label className="flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enableTimer}
                        onChange={(e) => setEnableTimer(e.target.checked)}
                        className="rounded accent-[#F5A623] w-4 h-4"
                      />
                      <span>Enable Live Urgency Timer</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Countdown Timer Headline Hook
                      </label>
                      <input
                        type="text"
                        placeholder="🔥 LIMITED PROMOTIONAL SALE ENDS IN:"
                        value={timerHeadline}
                        onChange={(e) => setTimerHeadline(e.target.value)}
                        className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 font-bold text-gray-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Timer Duration (Hours)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="72"
                        value={timerHours}
                        onChange={(e) => setTimerHours(Number(e.target.value) || 24)}
                        className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 font-bold text-gray-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Scarcity / Urgent Warehouse Announcement
                    </label>
                    <input
                      type="text"
                      placeholder="⚡ Flash Promo: 35% Discount today only! Only 8 units left in Lagos warehouse."
                      value={urgencyNotice}
                      onChange={(e) => setUrgencyNotice(e.target.value)}
                      className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 text-gray-900 font-medium"
                    />
                  </div>
                </div>

                {/* Sales Headline */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Direct-Response Sales Headline
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Eliminate Stubborn Bathroom Mold in 1 Application — Without Hard Scrubbing"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    className="w-full text-sm font-bold bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>

                {/* Relatable Story Section */}
                <div className="p-5 bg-gray-50 rounded-2xl border border-gray-200 space-y-4">
                  <div>
                    <span className="text-xs font-black text-gray-900 uppercase tracking-wider block">
                      📖 Relatable Real-Life Story Section
                    </span>
                    <p className="text-[11px] text-gray-500">
                      Storytelling sells! A simple story featuring a relatable everyday situation connects emotionally with Nigerian shoppers and breaks buyer skepticism.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Story Headline
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. The Story: How Mrs. Funke Saved Her Tiles & Her Sanity in Ikeja"
                      value={storyHeadline}
                      onChange={(e) => setStoryHeadline(e.target.value)}
                      className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2 text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Story Content (2 to 3 paragraphs)
                    </label>
                    <textarea
                      rows={6}
                      placeholder="Write a warm, relatable story of someone who struggled with the problem before finding this solution..."
                      value={storyText}
                      onChange={(e) => setStoryText(e.target.value)}
                      className="w-full text-xs bg-white border border-gray-200 rounded-xl p-3 leading-relaxed focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>
                </div>

                {/* Problem & Solution Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-red-700 mb-1">
                      The Everyday Struggle (Problem)
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Explain the frustration, wasted money, or exhausted energy the customer currently endures..."
                      value={problem}
                      onChange={(e) => setProblem(e.target.value)}
                      className="w-full text-xs bg-red-50/50 border border-red-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-red-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-emerald-700 mb-1">
                      The Boricart Solution
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Explain how this product solves it effortlessly, saving time and money..."
                      value={solution}
                      onChange={(e) => setSolution(e.target.value)}
                      className="w-full text-xs bg-emerald-50/50 border border-emerald-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                </div>

                {/* Benefits List */}
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-gray-700">
                    Key Product Advantages & Bullet Benefits
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add benefit e.g. 'Saves 3 Hours Every Saturday: No painful bending or hard scrubbing.'"
                      value={newBenefitInput}
                      onChange={(e) => setNewBenefitInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddBenefit();
                        }
                      }}
                      className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                    />
                    <button
                      type="button"
                      onClick={handleAddBenefit}
                      className="px-4 py-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl"
                    >
                      Add Benefit
                    </button>
                  </div>

                  <div className="space-y-2">
                    {benefitsList.map((benefit, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs"
                      >
                        <span className="text-gray-800 font-medium">✓ {benefit}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveBenefit(idx)}
                          className="text-gray-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Guarantee Text */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Inspection Guarantee & Warranty Text
                  </label>
                  <input
                    type="text"
                    value={guaranteeText}
                    onChange={(e) => setGuaranteeText(e.target.value)}
                    placeholder="100% Cash on Delivery: Inspect your parcel upon arrival before paying."
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-gray-800"
                  />
                </div>

                {/* FULL SALES PAGE TEXT & SECTION VISIBILITY EDITOR */}
                <div className="pt-4 border-t border-gray-200">
                  <SalesPageEditorPanel
                    config={salesPageConfig}
                    productName={name}
                    onChange={setSalesPageConfig}
                  />
                </div>
              </div>
            )}

            {/* TAB 3: CUSTOM COLUMNS & SECTIONS BUILDER */}
            {activeTab === 'custom_columns' && (
              <CustomSectionsBuilder
                sections={customSections}
                onChange={setCustomSections}
              />
            )}

            {/* TAB 3: CUSTOMER REVIEWS & FAQS */}
            {activeTab === 'reviews_faqs' && (
              <div className="space-y-8">
                {/* Reviews Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                        <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                        Verified Customer Reviews ({reviewsList.length})
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Admin can customize, add, or edit reviews displayed on the product sales page.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddReview}
                      className="px-3 py-1.5 bg-[#F5A623] hover:bg-[#D98200] text-black font-bold text-xs rounded-xl flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Review</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {reviewsList.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 flex-1 mr-3">
                            <input
                              type="text"
                              placeholder="Reviewer Name"
                              value={rev.author}
                              onChange={(e) => handleUpdateReview(rev.id, 'author', e.target.value)}
                              className="bg-white border border-gray-200 rounded-lg px-2 py-1 font-bold"
                            />
                            <input
                              type="text"
                              placeholder="City, State e.g. Ikeja, Lagos"
                              value={rev.location || ''}
                              onChange={(e) => handleUpdateReview(rev.id, 'location', e.target.value)}
                              className="bg-white border border-gray-200 rounded-lg px-2 py-1"
                            />
                            <select
                              value={rev.rating}
                              onChange={(e) => handleUpdateReview(rev.id, 'rating', Number(e.target.value))}
                              className="bg-white border border-gray-200 rounded-lg px-2 py-1 font-bold"
                            >
                              <option value="5">⭐⭐⭐⭐⭐ (5 Stars)</option>
                              <option value="4">⭐⭐⭐⭐ (4 Stars)</option>
                              <option value="3">⭐⭐⭐ (3 Stars)</option>
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveReview(rev.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          placeholder="Review text..."
                          value={rev.comment}
                          onChange={(e) => handleUpdateReview(rev.id, 'comment', e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl p-2.5 focus:outline-none focus:border-[#F5A623]"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* FAQs Section */}
                <div className="space-y-4 pt-4 border-t border-gray-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                        <HelpCircle className="w-4 h-4 text-gray-700" />
                        Frequently Asked Questions ({faqsList.length})
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Address objections before customers ask (Cash on delivery, warranty, delivery times).
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddFaq}
                      className="px-3 py-1.5 bg-gray-900 hover:bg-black text-white font-bold text-xs rounded-xl flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add FAQ</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {faqsList.map((faq) => (
                      <div
                        key={faq.id}
                        className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            placeholder="Question"
                            value={faq.question}
                            onChange={(e) => handleUpdateFaq(faq.id, 'question', e.target.value)}
                            className="flex-1 bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 font-bold text-gray-900"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveFaq(faq.id)}
                            className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <textarea
                          rows={2}
                          placeholder="Answer"
                          value={faq.answer}
                          onChange={(e) => handleUpdateFaq(faq.id, 'answer', e.target.value)}
                          className="w-full bg-white border border-gray-200 rounded-xl p-2.5 focus:outline-none focus:border-[#F5A623]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: PRICING & UNIT MARGINS */}
            {activeTab === 'pricing' && (
              <div className="space-y-6">
                <div className="space-y-4 p-5 bg-gray-50/80 rounded-2xl border border-gray-200">
                  <div className="flex items-center justify-between pb-2 border-b border-gray-200">
                    <span className="text-xs font-black text-gray-800 uppercase tracking-wider">
                      Product Type, Pricing & Financial Unit Economics
                    </span>
                    <span className="text-[10px] text-gray-500 font-medium">
                      Used for daily, weekly, monthly profit calculations
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Product Type</label>
                      <select
                        value={productType}
                        onChange={(e) => setProductType(e.target.value as any)}
                        className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623]"
                      >
                        <option value="physical">Physical Product (Standard Goods)</option>
                        <option value="bundle">Product Bundle / Pack</option>
                        <option value="digital">Digital Download / Guide</option>
                        <option value="service">Service / Warranty Add-on</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Stock Quantity</label>
                      <input
                        type="number"
                        min="0"
                        value={stockQuantity}
                        onChange={(e) => {
                          const q = e.target.value ? Number(e.target.value) : 0;
                          setStockQuantity(q);
                          setStockStatus(q === 0 ? 'out_of_stock' : q <= 5 ? 'low_stock' : 'in_stock');
                        }}
                        className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Stock Status</label>
                      <select
                        value={stockStatus}
                        onChange={(e) => setStockStatus(e.target.value as any)}
                        className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623]"
                      >
                        <option value="in_stock">In Stock</option>
                        <option value="low_stock">Low Stock (Restock soon)</option>
                        <option value="out_of_stock">Out of Stock</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Regular Price <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="number"
                        required
                        min="0"
                        placeholder="38000"
                        value={regularPrice}
                        onChange={(e) => handleRegularPriceChange(e.target.value)}
                        className="w-full text-xs tabular-nums bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623] font-bold text-gray-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Promo Price (Online)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="29500"
                        value={promotionalPrice}
                        onChange={(e) => handlePromotionalPriceChange(e.target.value)}
                        className="w-full text-xs tabular-nums bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623] text-gray-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Imported Cost (₦)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="12000"
                        value={importedCostPrice}
                        onChange={(e) => {
                          const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                          setImportedCostPrice(val);
                          if (val !== '' && (sourcingType === 'imported' || costPrice === '')) {
                            setCostPrice(val);
                          }
                        }}
                        className="w-full text-xs bg-white border border-blue-200 rounded-xl px-3 py-2 focus:outline-none focus:border-blue-500 text-blue-900 font-semibold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Local Sourced Cost (₦)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="9500"
                        value={localCostPrice}
                        onChange={(e) => {
                          const val: number | '' = e.target.value !== '' ? Number(e.target.value) : '';
                          setLocalCostPrice(val);
                          if (val !== '' && (sourcingType === 'locally_sourced' || (importedCostPrice === '' && costPrice === ''))) {
                            setCostPrice(val);
                          }
                        }}
                        className="w-full text-xs bg-white border border-emerald-200 rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-500 text-emerald-900 font-semibold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Active COGS (₦)
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="12000"
                        value={costPrice}
                        onChange={(e) => setCostPrice(e.target.value ? Number(e.target.value) : '')}
                        className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623] text-gray-900 font-semibold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Ads Price / CPA
                      </label>
                      <input
                        type="number"
                        min="0"
                        placeholder="2500"
                        value={adSpend}
                        onChange={(e) => setAdSpend(e.target.value ? Number(e.target.value) : '')}
                        className="w-full text-xs bg-white border border-purple-200 rounded-xl px-3 py-2 focus:outline-none focus:border-purple-500 text-purple-900 font-semibold"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Offline Price
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="Optional"
                          value={offlinePrice}
                          onChange={(e) => setOfflinePrice(e.target.value ? Number(e.target.value) : '')}
                          className="w-full text-xs bg-white border border-gray-200 rounded-xl px-2.5 py-2 focus:outline-none focus:border-[#F5A623]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Sold Offline
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="0"
                          value={offlineSoldCount}
                          onChange={(e) => setOfflineSoldCount(e.target.value !== '' ? Math.max(0, Number(e.target.value)) : '')}
                          className="w-full text-xs bg-white border border-purple-200 rounded-xl px-2.5 py-2 focus:outline-none focus:border-purple-500 font-bold text-purple-900"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Margin Calculator */}
                  {(() => {
                    const activePrice = Number(promotionalPrice || regularPrice || 0);
                    const cogs = Number(costPrice || 0);
                    const ads = Number(adSpend || 0);
                    const grossProfit = activePrice - cogs;
                    const netProfit = activePrice - cogs - ads;
                    const marginPercent = activePrice > 0 ? Math.round((netProfit / activePrice) * 100) : 0;

                    return (
                      <div className="p-3 bg-white rounded-xl border border-gray-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-4">
                          <div>
                            <span className="text-[10px] text-gray-400 font-bold uppercase block">Gross Margin</span>
                            <span className="font-extrabold text-gray-900">₦{grossProfit.toLocaleString()}</span>
                          </div>
                          <div className="border-l border-gray-200 pl-4">
                            <span className="text-[10px] text-gray-400 font-bold uppercase block">Net Profit / Unit</span>
                            <span className={`font-black ${netProfit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                              ₦{netProfit.toLocaleString()}
                            </span>
                          </div>
                          <div className="border-l border-gray-200 pl-4">
                            <span className="text-[10px] text-gray-400 font-bold uppercase block">Profit Margin %</span>
                            <span className={`font-black ${marginPercent >= 20 ? 'text-emerald-600' : marginPercent > 0 ? 'text-amber-600' : 'text-red-500'}`}>
                              {marginPercent}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Publish & Badges */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-gray-100">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Publish Status</label>
                    {!product?.id ? (
                      <div className="w-full text-xs bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 font-semibold text-amber-900">
                        Draft first — review &amp; click Publish from the Products table after saving.
                      </div>
                    ) : (
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as 'draft' | 'published' | 'archived')}
                        className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 font-semibold"
                      >
                        <option value="draft">Draft (Hidden from Public)</option>
                        <option value="published">Published (Visible in Shop)</option>
                        <option value="archived">Archived (Hidden &amp; Locked)</option>
                      </select>
                    )}
                  </div>

                  <div className="flex items-center pt-6">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-700">
                      <input
                        type="checkbox"
                        checked={isFeatured}
                        onChange={(e) => setIsFeatured(e.target.checked)}
                        className="rounded accent-[#F5A623] w-4 h-4"
                      />
                      <span>Show in Featured Section</span>
                    </label>
                  </div>

                  <div className="flex items-center pt-6">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-700">
                      <input
                        type="checkbox"
                        checked={isBestSeller}
                        onChange={(e) => setIsBestSeller(e.target.checked)}
                        className="rounded accent-[#F5A623] w-4 h-4"
                      />
                      <span>Mark as Best-Seller</span>
                    </label>
                  </div>
                </div>

                {/* HERO ADS SPOTLIGHT TOGGLE */}
                <div className="p-4 bg-amber-50/70 border border-amber-200/90 rounded-2xl space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-black text-[#D98200]">
                    <input
                      type="checkbox"
                      checked={showInHeroAds}
                      onChange={(e) => setShowInHeroAds(e.target.checked)}
                      className="rounded accent-[#F5A623] w-4 h-4"
                    />
                    <span>Feature in Homepage Hero Ads Section (Auto-Scrolling Spotlight)</span>
                  </label>

                  {showInHeroAds && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Promotional Ad Badge
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. HOT DEAL • 25% OFF"
                          value={heroAdBadge}
                          onChange={(e) => setHeroAdBadge(e.target.value)}
                          className="w-full text-xs bg-white border border-amber-300 rounded-xl px-3 py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Hero Headline Hook
                        </label>
                        <input
                          type="text"
                          placeholder="Catchy advertising title for the slider"
                          value={heroAdHeadline}
                          onChange={(e) => setHeroAdHeadline(e.target.value)}
                          className="w-full text-xs bg-white border border-amber-300 rounded-xl px-3 py-2"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 5: SPECS & INSTRUCTIONS */}
            {activeTab === 'specs' && (
              <div className="space-y-6">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Product Specifications (Key: Value | Key: Value)
                  </label>
                  <textarea
                    rows={4}
                    placeholder="Battery: 2500mAh | Motor: 300 RPM | Waterproof: IPX7 | Runtime: 90 mins"
                    value={specifications}
                    onChange={(e) => setSpecifications(e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Usage Instructions & Care Steps
                  </label>
                  <textarea
                    rows={4}
                    placeholder="1. Charge fully before first use.\n2. Snap the preferred brush head into position.\n3. Press power button once for low speed, twice for high torque."
                    value={usageInstructions}
                    onChange={(e) => setUsageInstructions(e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Full Extended Details (Optional)
                  </label>
                  <textarea
                    rows={4}
                    placeholder="Detailed explanation of warranty, packaging contents, and care tips..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>
            )}

            {/* TAB 7: DEDICATED PRODUCT PAGE PIXELS */}
            {activeTab === 'pixels' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50/60 border border-amber-200">
                  <div>
                    <h4 className="text-sm font-black text-gray-900">
                      Dedicated Tracking Pixels for This Product Page
                    </h4>
                    <p className="text-xs text-gray-600 mt-0.5">
                      Fire dedicated Meta, Google, TikTok, or Pinterest pixels strictly on this product&apos;s sales page and its Cash on Delivery orders.
                    </p>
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
                    <span>Enabled</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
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
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Google Tag ID (GA4 / Ads / GTM)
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
                    <label className="block text-xs font-bold text-gray-700 mb-1">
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
                    <label className="block text-xs font-bold text-gray-700 mb-1">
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
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Custom Page View Event Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. ProductOfferView"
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
          </form>

          {/* Footer Controls */}
          <div className="p-4 sm:p-6 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-3 sticky bottom-0 z-20">
            <div className="text-[11px] text-gray-500 hidden sm:block">
              {activeTab === 'basics' && 'Step 1 of 7: Product, Photos & Video'}
              {activeTab === 'sales_page' && 'Step 2 of 7: Full Sales Page Editor'}
              {activeTab === 'custom_columns' && 'Step 3 of 7: Custom Columns & Sections'}
              {activeTab === 'reviews_faqs' && 'Step 4 of 7: Customer Reviews & FAQs'}
              {activeTab === 'pricing' && 'Step 5 of 7: Pricing & Margins'}
              {activeTab === 'specs' && 'Step 6 of 7: Specs & Care'}
              {activeTab === 'pixels' && 'Step 7 of 7: Dedicated Product Page Pixels'}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                form="product-form"
                disabled={isSaving}
                className="px-6 py-2.5 rounded-xl bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-300 text-black text-xs font-black transition-all shadow-xs flex items-center gap-2 cursor-pointer uppercase tracking-wider"
              >
                {isSaving ? <span>Saving Sales Page...</span> : <span>Save & Publish Sales Page</span>}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
