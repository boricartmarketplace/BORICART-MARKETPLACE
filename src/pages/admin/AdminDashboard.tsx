import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  Layers,
  ShoppingBag,
  Settings,
  Plus,
  Search,
  Eye,
  EyeOff,
  Edit,
  Trash2,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  Phone,
  LogOut,
  ExternalLink,
  RotateCcw,
  Sparkles,
  Filter,
  Upload,
  Image as ImageIcon,
  Layout,
  RefreshCw,
  Users,
  FileText,
  ShieldCheck,
  Truck,
  MessageSquare,
  BarChart3,
  Receipt,
  Flame,
  Sliders,
  Link as LinkIcon,
  Globe,
  Share2,
  Copy,
  Zap,
  Activity,
  Star,
  Store,
  Archive,
} from 'lucide-react';
import {
  isStagingCatalogApiEnabled,
  createStagingProductDraft,
  updateStagingProduct,
  publishStagingProduct,
  unpublishStagingProduct,
  archiveStagingProduct,
  deleteStagingDraftProduct,
  createStagingCategory,
  updateStagingCategory,
  publishStagingCategory,
  unpublishStagingCategory,
  archiveStagingCategory,
  reorderStagingCategories,
  deleteStagingCategory,
  seedStagingLearningKitDraft,
} from '../../services/stagingCatalogService';
import { HomepageBannersTab } from './HomepageBannersTab';
import { resolveCategoryTheme } from '../../utils/themeContrast';
import { useAuth } from '../../context/AuthContext';
import { Product, Category, Order, OrderStatus, PaymentStatus, StoreSettings, AdminRole, PixelSettings, HeroAdSlide } from '../../types';
import { HeroAdsSlider } from '../../components/home/HeroAdsSlider';
import {
  formatNaira,
  PRODUCT_IMAGE_FALLBACK,
  saveProduct,
  deleteProduct,
  saveCategory,
  deleteCategory,
  updateOrderStatus,
  updateStoreSettings,
  seedInitialDatabase,
  uploadProductImage,
  getPageVisits,
  getLagosDateKey,
  getCrmSummary,
  listAbandonedLeads,
  updateOrderCrm,
  updateAbandonedLead,
  runMaintenanceCleanup,
  claimPurchaseTrackingOutbox,
  confirmPurchaseTrackingOutbox,
  failPurchaseTrackingOutbox,
  STANDARD_SINGLE_DELIVERY_FEE,
  CrmSummaryResponse,
} from '../../firebase/services';
import {
  AbandonedLead,
  FulfillmentStage,
  RemittanceStatus,
} from '../../types';
import {
  isPixelDispatchSuppressed,
  trackPurchase,
  generateShareUrl,
  initPixels,
} from '../../services/pixelService';
import {
  SniperCrmWorkspace,
  CrmSettingsSubTab,
  CrmWorkspaceSection,
} from '../../components/admin/SniperCrmWorkspace';
import { ProductFormModal } from './ProductFormModal';
import { CategoryFormModal } from './CategoryFormModal';
import { OrderDetailsModal } from './OrderDetailsModal';
import { StaffManagementTab } from './StaffManagementTab';
import { PagesCmsTab } from './PagesCmsTab';
import { PixelSettingsCard } from './PixelSettingsCard';
import { OfflinePosModal } from './OfflinePosModal';
import { ProfitReportsTab } from './ProfitReportsTab';
import { AdLinksCampaignTab } from './AdLinksCampaignTab';
import { TrafficAnalyticsTab } from './TrafficAnalyticsTab';
import { SalesPageManagerTab } from './SalesPageManagerTab';
import { getCategoryCleanupReason } from '../../utils/publicCatalogSanitizer';
import { ProductReviewsTab } from './ProductReviewsTab';
import { OfflineSalesTab } from './OfflineSalesTab';
import { NIGERIAN_STATES, DEFAULT_STATE_DELIVERY_FEES } from '../../data/initialCatalog';
import { auditProductSalesCopy, SalesCopyAuditResult } from '../../utils/salesCopyAudit';
import {
  PRE_WRITTEN_PRODUCT_ID_SET,
  upgradeUnmodifiedGenericProduct,
} from '../../data/upgradedCatalogCopy';
import { generateSalesPageWithAI } from '../../services/aiSalesPageService';
import { SUPPORT_WHATSAPP_NUMBER } from '../../constants/supportConfig';

interface AdminDashboardProps {
  products: Product[];
  categories: Category[];
  orders: Order[];
  settings: StoreSettings;
  onRefreshData: () => Promise<void>;
  onNavigate: (page: string, params?: Record<string, any>) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  products,
  categories,
  orders,
  settings,
  onRefreshData,
  onNavigate,
}) => {
  const { user, logout, adminRole, baseRole, staffUser, switchRole } = useAuth();
  const isStoreKeeper = adminRole === 'store_keeper';
  const [activeSection, setActiveSection] = useState<CrmWorkspaceSection>('overview');
  const [activeSettingsSubTab, setActiveSettingsSubTab] =
    useState<CrmSettingsSubTab>('store_delivery');
  const [productOfferFilter, setProductOfferFilter] = useState<'all' | 'single' | 'bundle'>('all');
  const [crmSummary, setCrmSummary] = useState<CrmSummaryResponse | null>(null);
  const [abandonedLeads, setAbandonedLeads] = useState<AbandonedLead[]>([]);
  const [crmLoading, setCrmLoading] = useState<boolean>(false);

  const loadCrmState = React.useCallback(async () => {
    if (!user) return;
    if (adminRole === 'store_keeper') {
      setCrmSummary(null);
      setAbandonedLeads([]);
      return;
    }
    setCrmLoading(true);
    try {
      const [summaryRes, leadsRes] = await Promise.all([
        getCrmSummary(),
        listAbandonedLeads({ includeSuppressed: true }),
      ]);
      setCrmSummary(summaryRes);
      setAbandonedLeads(leadsRes);
    } catch {
      // Keep dashboard usable even if summary endpoint briefly errors
    } finally {
      setCrmLoading(false);
    }
  }, [user, adminRole]);

  useEffect(() => {
    void loadCrmState();
  }, [loadCrmState]);

  const handleRefreshWorkspace = async () => {
    await Promise.all([onRefreshData(), loadCrmState()]);
  };

  // POS Walk-in / Offline modal state
  const [isOfflinePosOpen, setIsOfflinePosOpen] = useState(false);
  const [posPreselectedProduct, setPosPreselectedProduct] = useState<Product | null>(null);

  // Product modals state
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productModalOfferMode, setProductModalOfferMode] = useState<'single' | 'bundle' | 'tiered'>('single');
  const [salesEditorProductId, setSalesEditorProductId] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [productFilterStatus, setProductFilterStatus] = useState<string>('all');
  const [isSeedingLearningKit, setIsSeedingLearningKit] = useState(false);

  // Category modals state
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);

  // Order modal state
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);

  // Settings form state (Delivery Details & Support)
  const [whatsappNumber, setWhatsappNumber] = useState(settings.whatsappNumber);
  const [deliveryFee, setDeliveryFee] = useState<number>(settings.deliveryFee);
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number>(settings.freeDeliveryThreshold);
  const [lagosDeliveryFee, setLagosDeliveryFee] = useState<number>(settings.lagosDeliveryFee ?? STANDARD_SINGLE_DELIVERY_FEE);
  const [nationwideDeliveryFee, setNationwideDeliveryFee] = useState<number>(settings.nationwideDeliveryFee ?? STANDARD_SINGLE_DELIVERY_FEE);
  const [deliveryDiscountPercent, setDeliveryDiscountPercent] = useState<number>(
    settings.deliveryDiscountPercent ?? 0
  );
  const [stateDeliveryFees, setStateDeliveryFees] = useState<Record<string, number>>(
    settings.stateDeliveryFees || DEFAULT_STATE_DELIVERY_FEES
  );

  // Inline table edit drafts for Cost Price (Imported / Local) and Sold Offline
  const [importedCostDrafts, setImportedCostDrafts] = useState<Record<string, string>>({});
  const [localCostDrafts, setLocalCostDrafts] = useState<Record<string, string>>({});
  const [offlineSoldDrafts, setOfflineSoldDrafts] = useState<Record<string, string>>({});
  const [savingProductRowId, setSavingProductRowId] = useState<string | null>(null);

  // Sales copy scanner & AI rewriter state (overall_admin only)
  const [showCopyScannerDetails, setShowCopyScannerDetails] = useState(false);
  const [isBatchRewritingCopy, setIsBatchRewritingCopy] = useState(false);
  const [batchCopyProgress, setBatchCopyProgress] = useState<{
    current: number;
    total: number;
    productName: string;
  } | null>(null);
  const [rewritingCopyProductId, setRewritingCopyProductId] = useState<string | null>(null);
  const [stateSearchFilter, setStateSearchFilter] = useState('');
  const [deliveryEstimatedDays, setDeliveryEstimatedDays] = useState<string>(
    settings.deliveryEstimatedDays || '1–2 Days Lagos, 2–4 Days Nationwide'
  );
  const [officeAddress, setOfficeAddress] = useState<string>(
    settings.officeAddress || '14 Admiralty Way, Lekki Phase 1, Lagos, Nigeria'
  );
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [supportPhone, setSupportPhone] = useState(settings.supportPhone);
  const [customDomain, setCustomDomain] = useState<string>(settings.customDomain || 'https://www.boricart.com.ng');

  // Announcement Bar Messages
  const [announcements, setAnnouncements] = useState<string[]>(
    settings.announcementMessages || [
      'Everyday Solutions. Better Living.',
      'Shop Smart. Save More.',
      'Convenient Shopping Across Nigeria.',
    ]
  );
  const [newAnnouncementInput, setNewAnnouncementInput] = useState('');

  // Hero Section Customizer state
  const [heroImage, setHeroImage] = useState<string>(
    settings.heroImage || '/assets/aistudio/image_11326346.png'
  );
  const [heroTagline, setHeroTagline] = useState<string>(
    settings.heroTagline || 'Welcome to Boricart'
  );
  const [heroHeadline, setHeroHeadline] = useState<string>(
    settings.heroHeadline || 'Everyday Solutions.'
  );
  const [heroSubhead, setHeroSubhead] = useState<string>(
    settings.heroSubhead || 'Better Living.'
  );
  const [heroDescription, setHeroDescription] = useState<string>(
    settings.heroDescription ||
      'Discover practical products designed to make everyday life easier, smarter and more convenient.'
  );
  const [heroButtonText, setHeroButtonText] = useState<string>(
    settings.heroButtonText || 'Shop Now'
  );
  const [isUploadingHero, setIsUploadingHero] = useState<boolean>(false);

  // Hero Ads & Products Carousel state
  const [heroSelectedProductIds, setHeroSelectedProductIds] = useState<string[]>(
    settings.heroSelectedProductIds || [
      'bori-mold-remover-gel',
      'bori-drain-blockage-remover',
      'bori-motion-sensor-light',
      'bori-nail-free-glue',
    ]
  );
  const [heroAdsSlides, setHeroAdsSlides] = useState<HeroAdSlide[]>(
    settings.heroAdsSlides || []
  );
  const [heroAutoScrollInterval, setHeroAutoScrollInterval] = useState<number>(
    settings.heroAutoScrollInterval || 5
  );
  const [heroProductSearch, setHeroProductSearch] = useState<string>('');
  const [isAddingCustomSlide, setIsAddingCustomSlide] = useState(false);
  const [newSlideData, setNewSlideData] = useState<Partial<HeroAdSlide>>({
    headline: '',
    subhead: '',
    badge: 'SPECIAL DEAL • 20% OFF',
    description: '',
    buttonText: 'Order Now',
    image: '',
    isActive: true,
  });

  // Marketing & Tracking Pixels state
  const [pixels, setPixels] = useState<PixelSettings>(
    settings.pixels || {
      facebookPixelId: '',
      facebookPixelEnabled: true,
      googleTagId: '',
      googleTagEnabled: true,
      tiktokPixelId: '',
      tiktokPixelEnabled: true,
      pinterestTagId: '',
      pinterestTagEnabled: true,
      testMode: false,
    }
  );
  const pixelsDirtyRef = React.useRef(false);

  const handlePixelsDraftChange = (updatedPixels: PixelSettings) => {
    pixelsDirtyRef.current = true;
    setPixels(updatedPixels);
  };

  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'product' | 'category' | 'reseed';
    id?: string;
    name?: string;
  } | null>(null);

  const showActionNotice = (type: 'success' | 'error', message: string) => {
    setActionNotice({ type, message });
    setTimeout(() => setActionNotice(null), 4000);
  };

  // Sync settings state when prop updates
  useEffect(() => {
    setWhatsappNumber(settings.whatsappNumber);
    setDeliveryFee(settings.deliveryFee);
    setFreeDeliveryThreshold(settings.freeDeliveryThreshold);
    setLagosDeliveryFee(settings.lagosDeliveryFee ?? STANDARD_SINGLE_DELIVERY_FEE);
    setNationwideDeliveryFee(settings.nationwideDeliveryFee ?? STANDARD_SINGLE_DELIVERY_FEE);
    setDeliveryDiscountPercent(settings.deliveryDiscountPercent ?? 0);
    if (settings.stateDeliveryFees) {
      setStateDeliveryFees(settings.stateDeliveryFees);
    }
    setDeliveryEstimatedDays(settings.deliveryEstimatedDays || '1–2 Days Lagos, 2–4 Days Nationwide');
    setOfficeAddress(settings.officeAddress || '14 Admiralty Way, Lekki Phase 1, Lagos, Nigeria');
    setSupportEmail(settings.supportEmail);
    setSupportPhone(settings.supportPhone);
    if (settings.announcementMessages && settings.announcementMessages.length > 0) {
      setAnnouncements(settings.announcementMessages);
    }
    setHeroImage(settings.heroImage || '/assets/aistudio/image_11326346.png');
    setHeroTagline(settings.heroTagline || 'Welcome to Boricart');
    setHeroHeadline(settings.heroHeadline || 'Everyday Solutions.');
    setHeroSubhead(settings.heroSubhead || 'Better Living.');
    setHeroDescription(
      settings.heroDescription ||
        'Discover practical products designed to make everyday life easier, smarter and more convenient.'
    );
    setHeroButtonText(settings.heroButtonText || 'Shop Now');
    if (settings.heroSelectedProductIds) {
      setHeroSelectedProductIds(settings.heroSelectedProductIds);
    }
    if (settings.heroAdsSlides) {
      setHeroAdsSlides(settings.heroAdsSlides);
    }
    if (settings.heroAutoScrollInterval) {
      setHeroAutoScrollInterval(settings.heroAutoScrollInterval);
    }
    if (settings.pixels && !pixelsDirtyRef.current) {
      setPixels(settings.pixels);
    }
    setCustomDomain(settings.customDomain || 'https://www.boricart.com.ng');
  }, [settings]);

  // Handle custom domain update
  const handleUpdateCustomDomain = async (newDomain: string) => {
    setCustomDomain(newDomain);
    await updateStoreSettings({
      ...settings,
      customDomain: newDomain,
    });
    await onRefreshData();
  };

  // Analytics Metrics
  const totalProducts = products.length;
  const publishedProducts = products.filter((p) => p.status === 'published').length;
  const draftProducts = products.filter((p) => p.status === 'draft').length;
  const lowStockProducts = products.filter((p) => p.stockStatus === 'low_stock' || p.stockQuantity <= 5).length;
  const totalOrders = orders.length;
  const totalRevenue = orders.reduce((sum, o) => sum + (o.paymentStatus === 'paid' ? o.totalAmount : 0), 0);
  const pendingOrders = orders.filter((o) => o.status === 'pending').length;

  // Separated Online vs Offline Sales Metrics
  const salesOverview = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'failed_delivery');
    const onlineOrders = activeOrders.filter((o) => o.channel !== 'offline');
    const offlineOrders = activeOrders.filter((o) => o.channel === 'offline');

    const onlineSalesTotal = onlineOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const onlinePaidTotal = onlineOrders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((s, o) => s + (o.totalAmount || 0), 0);
    const onlineUnitsSold = onlineOrders.reduce(
      (s, o) => s + o.items.reduce((q, i) => q + (i.quantity || 0), 0),
      0
    );

    const offlineOrderSalesTotal = offlineOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const offlineOrderUnitsSold = offlineOrders.reduce(
      (s, o) => s + o.items.reduce((q, i) => q + (i.quantity || 0), 0),
      0
    );

    const onlineUnitsByProduct = new Map<string, number>();
    onlineOrders.forEach((ord) => {
      ord.items.forEach((it) => {
        onlineUnitsByProduct.set(
          it.productId,
          (onlineUnitsByProduct.get(it.productId) || 0) + (it.quantity || 0)
        );
      });
    });

    const offlineUnitsByProduct = new Map<string, number>();
    offlineOrders.forEach((ord) => {
      ord.items.forEach((it) => {
        offlineUnitsByProduct.set(
          it.productId,
          (offlineUnitsByProduct.get(it.productId) || 0) + (it.quantity || 0)
        );
      });
    });

    let extraManualUnits = 0;
    let extraManualRevenue = 0;
    products.forEach((p) => {
      const fromPos = offlineUnitsByProduct.get(p.id) || 0;
      const storedManual = p.offlineSoldCount || 0;
      if (storedManual > fromPos) {
        const diff = storedManual - fromPos;
        extraManualUnits += diff;
        extraManualRevenue += diff * (p.offlinePrice || p.promotionalPrice || p.regularPrice || 0);
      }
    });

    const offlineSalesTotal = offlineOrderSalesTotal + extraManualRevenue;
    const offlineUnitsSold = offlineOrderUnitsSold + extraManualUnits;

    return {
      combinedSalesTotal: onlineSalesTotal + offlineSalesTotal,
      combinedOrdersCount: onlineOrders.length + offlineOrders.length,
      combinedUnitsSold: onlineUnitsSold + offlineUnitsSold,
      onlineSalesTotal,
      onlinePaidTotal,
      onlineOrdersCount: onlineOrders.length,
      onlineUnitsSold,
      offlineSalesTotal,
      offlineOrdersCount: offlineOrders.length,
      offlineUnitsSold,
      onlineUnitsByProduct,
      offlineUnitsByProduct,
    };
  }, [orders, products]);

  // Catalog Sales Copy Audit (Scans all products for generic, stiff, mismatched, or incomplete copy)
  const productCopyAuditMap = useMemo(() => {
    const map = new Map<string, SalesCopyAuditResult>();
    products.forEach((p) => {
      map.set(p.id, auditProductSalesCopy(p, PRE_WRITTEN_PRODUCT_ID_SET));
    });
    return map;
  }, [products]);

  const flaggedCopyProducts = useMemo(() => {
    return products.filter((p) => productCopyAuditMap.get(p.id)?.needsRewrite);
  }, [products, productCopyAuditMap]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const isBundle =
        p.offerMode === 'bundle' ||
        p.productType === 'bundle' ||
        Boolean(p.bundleItems && p.bundleItems.length > 0);
      if (productOfferFilter === 'single' && isBundle) return false;
      if (productOfferFilter === 'bundle' && !isBundle) return false;

      if (productFilterStatus === 'published' && p.status !== 'published') return false;
      if (productFilterStatus === 'draft' && p.status !== 'draft') return false;
      if (productFilterStatus === 'low_stock' && p.stockQuantity > 5) return false;
      if (productFilterStatus === 'generic_copy' && !productCopyAuditMap.get(p.id)?.needsRewrite) {
        return false;
      }

      if (productSearch.trim()) {
        const q = productSearch.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, productOfferFilter, productFilterStatus, productSearch, productCopyAuditMap]);

  const usingStagingCatalogApi = isStagingCatalogApiEnabled();
  const hasLearningKitDraft = useMemo(
    () => products.some((p) => p.id === 'draft-learning-kit' || p.slug === 'learning-kit'),
    [products]
  );

  const handleSeedLearningKitDraft = async () => {
    if (!usingStagingCatalogApi || isStoreKeeper) return;
    setIsSeedingLearningKit(true);
    try {
      const res = await seedStagingLearningKitDraft();
      await onRefreshData();
      setSalesEditorProductId(res.bundle.id);
      showActionNotice(
        'success',
        'Created 2-in-1 Learning Kit Draft bundle + 2 draft component SKUs in D1 staging (stock 0, hidden from storefront).'
      );
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to seed Learning Kit draft.');
    } finally {
      setIsSeedingLearningKit(false);
    }
  };

  // Handle Product Save (draft-first when connected to Cloudflare D1 staging API)
  const handleSaveProduct = async (productData: Partial<Product> & { name: string }) => {
    if (isStoreKeeper && productData.id && products.some((p) => p.id === productData.id)) {
      const msg = 'Shopkeepers can only add new products and cannot update existing products.';
      showActionNotice('error', msg);
      throw new Error(msg);
    }
    try {
      let saved: Product;
      if (usingStagingCatalogApi) {
        if (productData.id && products.some((p) => p.id === productData.id)) {
          saved = await updateStagingProduct(productData.id, productData);
        } else {
          saved = await createStagingProductDraft(productData);
        }
        await onRefreshData();
        showActionNotice(
          'success',
          productData.id
            ? `"${saved.name}" updated on D1 staging.`
            : `"${saved.name}" saved as Draft on D1 staging. Click Publish after review.`
        );
      } else {
        saved = await saveProduct(productData);
        await onRefreshData();
        showActionNotice(
          'success',
          `"${saved.name}" successfully saved.`
        );
      }
    } catch (err: any) {
      console.error('Error saving product:', err);
      showActionNotice('error', err?.message || 'Failed to save product.');
      throw err;
    }
  };

  // Trigger Product Delete Modal
  const handleDeleteProduct = (id: string, name: string) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers do not have permission to delete products.');
      return;
    }
    setDeleteConfirm({ isOpen: true, type: 'product', id, name });
  };

  // Toggle publish / unpublish (explicit separate action on D1 staging API)
  const handleTogglePublish = async (product: Product) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers cannot update existing products.');
      return;
    }
    try {
      if (usingStagingCatalogApi) {
        const updated =
          product.status === 'published'
            ? await unpublishStagingProduct(product.id)
            : await publishStagingProduct(product.id);
        await onRefreshData();
        showActionNotice(
          'success',
          `Product "${updated.name}" is now ${updated.status === 'published' ? 'Published' : 'Draft'} on D1 staging.`
        );
      } else {
        const newStatus = product.status === 'published' ? 'draft' : 'published';
        await saveProduct({
          ...product,
          status: newStatus,
        });
        await onRefreshData();
        showActionNotice(
          'success',
          `Product "${product.name}" is now ${newStatus === 'published' ? 'Published' : 'Draft'}.`
        );
      }
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to update product status.');
    }
  };

  // Archive product (hides from public catalog and locks ordering)
  const handleArchiveProduct = async (product: Product) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers cannot archive products.');
      return;
    }
    try {
      if (usingStagingCatalogApi) {
        await archiveStagingProduct(product.id);
      } else {
        await saveProduct({ ...product, status: 'archived' });
      }
      await onRefreshData();
      showActionNotice('success', `Product "${product.name}" has been archived.`);
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to archive product.');
    }
  };

  // Inline save for Cost Price (Imported / Local) & Sold Offline columns
  const handleQuickSaveProductMetrics = async (prod: Product) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers cannot update existing products. Use Record Offline Sale instead.');
      return;
    }
    const rawImported =
      importedCostDrafts[prod.id] !== undefined
        ? importedCostDrafts[prod.id]
        : prod.importedCostPrice !== undefined
        ? String(prod.importedCostPrice)
        : '';
    const rawLocal =
      localCostDrafts[prod.id] !== undefined
        ? localCostDrafts[prod.id]
        : prod.localCostPrice !== undefined
        ? String(prod.localCostPrice)
        : '';
    const rawOfflineSold =
      offlineSoldDrafts[prod.id] !== undefined
        ? offlineSoldDrafts[prod.id]
        : String(prod.offlineSoldCount ?? 0);

    const parsedImported =
      rawImported.trim() !== '' ? Math.max(0, Number(rawImported) || 0) : undefined;
    const parsedLocal =
      rawLocal.trim() !== '' ? Math.max(0, Number(rawLocal) || 0) : undefined;
    const parsedOfflineSold = Math.max(0, Math.floor(Number(rawOfflineSold) || 0));

    let nextSourcingType = prod.sourcingType || 'imported';
    if (parsedImported !== undefined && parsedLocal !== undefined) {
      nextSourcingType = 'both';
    } else if (parsedLocal !== undefined && parsedImported === undefined) {
      nextSourcingType = 'locally_sourced';
    } else if (parsedImported !== undefined && parsedLocal === undefined) {
      nextSourcingType = 'imported';
    }

    const nextActiveCost =
      nextSourcingType === 'locally_sourced'
        ? parsedLocal ?? parsedImported ?? prod.costPrice
        : parsedImported ?? parsedLocal ?? prod.costPrice;

    try {
      setSavingProductRowId(prod.id);
      await saveProduct({
        ...prod,
        sourcingType: nextSourcingType,
        importedCostPrice: parsedImported,
        localCostPrice: parsedLocal,
        costPrice: nextActiveCost,
        offlineSoldCount: parsedOfflineSold,
      });
      setImportedCostDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
      setLocalCostDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
      setOfflineSoldDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
      await onRefreshData();
      showActionNotice('success', `Updated cost prices & offline sales for "${prod.name}".`);
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to update cost / offline metrics.');
    } finally {
      setSavingProductRowId(null);
    }
  };

  // Rewrite a single product's sales copy specifically for that item (preserves images, video, prices, stock, cost & pixels)
  const buildRewrittenProductPayload = async (prod: Product, preferAi = false): Promise<Product> => {
    if (!preferAi) {
      const preUpgraded = upgradeUnmodifiedGenericProduct(prod);
      const postAudit = auditProductSalesCopy(preUpgraded, PRE_WRITTEN_PRODUCT_ID_SET);
      if (!postAudit.needsRewrite) {
        return preUpgraded;
      }
    }

    const bundleSummary =
      prod.offerMode === 'bundle' && prod.bundleItems && prod.bundleItems.length > 0
        ? prod.bundleItems.map((b) => `${b.quantity}x ${b.productName}`).join(', ')
        : undefined;

    const generated = await generateSalesPageWithAI({
      productName: prod.name,
      categoryName: prod.categoryName,
      existingDescription: prod.description || prod.shortDescription,
      specifications: prod.specifications,
      offerMode: prod.offerMode,
      bundleItemsSummary: bundleSummary,
      price: prod.promotionalPrice || prod.regularPrice,
      tags: prod.tags,
    });

    const keepCustomReviews =
      Boolean(prod.salesPageConfig?.customReviewsManaged) &&
      Array.isArray(prod.reviewsList) &&
      prod.reviewsList.length > 0;

    return {
      ...prod,
      headline: generated.headline || prod.headline,
      shortDescription: generated.shortDescription || prod.shortDescription,
      description: generated.description || prod.description,
      storyHeadline: generated.storyHeadline || prod.storyHeadline,
      storyText: generated.storyText || prod.storyText,
      problem: generated.problem || prod.problem,
      solution: generated.solution || prod.solution,
      benefits:
        Array.isArray(generated.benefits) && generated.benefits.length > 0
          ? generated.benefits
          : prod.benefits,
      urgencyNotice: generated.urgencyNotice || prod.urgencyNotice,
      timerHeadline: generated.timerHeadline || prod.timerHeadline,
      timerHours: generated.timerHours || prod.timerHours,
      guaranteeText: generated.guaranteeText || prod.guaranteeText,
      specifications: generated.specifications || prod.specifications,
      usageInstructions: generated.usageInstructions || prod.usageInstructions,
      reviewsList: keepCustomReviews
        ? prod.reviewsList
        : Array.isArray(generated.reviewsList) && generated.reviewsList.length > 0
        ? generated.reviewsList
        : prod.reviewsList,
      faqsList:
        Array.isArray(generated.faqsList) && generated.faqsList.length > 0
          ? generated.faqsList
          : prod.faqsList,
    };
  };

  const handleRewriteSingleProductCopy = async (prod: Product, preferAi = true) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers cannot update existing products.');
      return;
    }
    setRewritingCopyProductId(prod.id);
    try {
      const updated = await buildRewrittenProductPayload(prod, preferAi);
      await saveProduct(updated);
      await onRefreshData();
      showActionNotice(
        'success',
        `Rewrote tailored Nigerian-English sales copy specifically for "${prod.name}".`
      );
    } catch (err: any) {
      showActionNotice(
        'error',
        err?.message || `Could not rewrite copy for "${prod.name}".`
      );
    } finally {
      setRewritingCopyProductId(null);
    }
  };

  const handleBatchRewriteFlaggedProducts = async () => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers cannot update existing products.');
      return;
    }
    const targets = flaggedCopyProducts;
    if (targets.length === 0) {
      showActionNotice('success', 'All products already have tailored, product-specific sales copy.');
      return;
    }

    setIsBatchRewritingCopy(true);
    let fixedCount = 0;
    const failedNames: string[] = [];
    let lastError = '';

    try {
      for (let i = 0; i < targets.length; i++) {
        const prod = targets[i];
        setBatchCopyProgress({
          current: i + 1,
          total: targets.length,
          productName: prod.name,
        });
        try {
          const updated = await buildRewrittenProductPayload(prod, false);
          await saveProduct(updated);
          fixedCount++;
        } catch (err: any) {
          failedNames.push(prod.name);
          lastError = err?.message || 'AI error';
        }
      }

      await onRefreshData();

      if (failedNames.length === 0) {
        showActionNotice(
          'success',
          `Successfully updated ${fixedCount} product${fixedCount === 1 ? '' : 's'} with tailored Nigerian-English sales copy!`
        );
      } else {
        showActionNotice(
          'error',
          `Updated ${fixedCount}/${targets.length} products. Could not rewrite: ${failedNames.join(', ')} (${lastError}).`
        );
      }
    } finally {
      setIsBatchRewritingCopy(false);
      setBatchCopyProgress(null);
    }
  };

  // Handle Category Save (routes to real D1 endpoints when staging API is configured)
  const handleSaveCategory = async (catData: Partial<Category> & { name: string }) => {
    if (isStoreKeeper && catData.id && categories.some((c) => c.id === catData.id)) {
      showActionNotice('error', 'Shopkeepers cannot update existing categories.');
      return;
    }
    try {
      let saved: Category;
      if (usingStagingCatalogApi) {
        if (catData.id) {
          saved = await updateStagingCategory(catData.id, catData);
        } else {
          saved = await createStagingCategory(catData);
        }
      } else {
        saved = await saveCategory(catData);
      }
      await onRefreshData();
      showActionNotice(
        'success',
        `Category "${saved.name}" successfully ${catData.id ? 'updated' : 'created'}!`
      );
    } catch (err: any) {
      console.error('Error saving category:', err);
      showActionNotice('error', err?.message || 'Failed to save category.');
      throw err;
    }
  };

  const handleMoveCategory = async (idx: number, direction: -1 | 1) => {
    if (!usingStagingCatalogApi) {
      showActionNotice('error', 'Connect VITE_STAGING_API_URL to persist category reordering in D1.');
      return;
    }
    const sorted = [...categories].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= sorted.length) return;
    const [moved] = sorted.splice(idx, 1);
    sorted.splice(nextIdx, 0, moved);
    try {
      await reorderStagingCategories(sorted.map((c) => c.id));
      await onRefreshData();
      showActionNotice('success', 'Category order updated.');
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to reorder categories.');
    }
  };

  const handleCategoryStatusAction = async (
    cat: Category,
    action: 'publish' | 'unpublish' | 'archive'
  ) => {
    if (!usingStagingCatalogApi) {
      showActionNotice('error', 'Connect VITE_STAGING_API_URL to publish, unpublish, or archive categories in D1.');
      return;
    }
    try {
      if (action === 'publish') await publishStagingCategory(cat.id);
      else if (action === 'unpublish') await unpublishStagingCategory(cat.id);
      else await archiveStagingCategory(cat.id);
      await onRefreshData();
      showActionNotice(
        'success',
        `Category "${cat.name}" ${action === 'publish' ? 'published' : action === 'unpublish' ? 'moved to draft' : 'archived'}.`
      );
    } catch (err: any) {
      showActionNotice('error', err?.message || `Failed to ${action} category.`);
    }
  };

  // Trigger Category Delete Modal
  const handleDeleteCategory = (id: string, name: string) => {
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers do not have permission to delete categories.');
      return;
    }
    setDeleteConfirm({ isOpen: true, type: 'category', id, name });
  };

  // Execute Confirmed Delete or Action
  const handleExecuteConfirmedAction = async () => {
    if (!deleteConfirm) return;
    if (isStoreKeeper) {
      showActionNotice('error', 'Shopkeepers do not have permission to delete records.');
      setDeleteConfirm(null);
      return;
    }

    if (deleteConfirm.type === 'product' && deleteConfirm.id) {
      try {
        if (usingStagingCatalogApi) {
          await deleteStagingDraftProduct(deleteConfirm.id);
        } else {
          await deleteProduct(deleteConfirm.id);
        }
        await onRefreshData();
        showActionNotice('success', `Product "${deleteConfirm.name}" successfully deleted.`);
      } catch (err: any) {
        showActionNotice('error', err?.message || 'Failed to delete product.');
      }
    } else if (deleteConfirm.type === 'category' && deleteConfirm.id) {
      try {
        if (usingStagingCatalogApi) {
          await deleteStagingCategory(deleteConfirm.id);
        } else {
          await deleteCategory(deleteConfirm.id);
        }
        await onRefreshData();
        showActionNotice('success', `Category "${deleteConfirm.name}" successfully deleted.`);
      } catch (err: any) {
        showActionNotice(
          'error',
          err?.message || 'Failed to delete category. Archive it instead if products reference it.'
        );
      }
    } else if (deleteConfirm.type === 'reseed') {
      try {
        setIsSeeding(true);
        await seedInitialDatabase(true);
        await onRefreshData();
        showActionNotice('success', 'Default store catalog reloaded successfully.');
      } catch (err: any) {
        showActionNotice('error', 'Failed to reload catalog.');
      } finally {
        setIsSeeding(false);
      }
    }

    setDeleteConfirm(null);
  };

  // Handle Order Status Update
  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    paymentStatus?: PaymentStatus
  ) => {
    await updateOrderStatus(orderId, status, paymentStatus);
    await handleRefreshWorkspace();
    if (selectedOrder && selectedOrder.id === orderId) {
      setSelectedOrder({
        ...selectedOrder,
        status,
        ...(paymentStatus ? { paymentStatus } : {}),
      });
    }
  };

  // Explicit Manual CRM Workflow Handlers (zero auto customer messages)
  const handleCrmConfirmOrder = async (order: Order) => {
    try {
      await updateOrderStatus(order.id, 'confirmed');
      await updateOrderCrm(order.id, {
        fulfillmentStage: 'confirmed',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice('success', `Confirmed order ${order.orderNumber}.`);
    } catch (err: any) {
      showActionNotice('error', err?.message || `Failed to confirm ${order.orderNumber}.`);
    }
  };

  const handleCrmAssignOrder = async (
    order: Order,
    agentName: string,
    selfAssign = false
  ) => {
    const cleanName = (
      selfAssign ? staffUser?.name || user?.displayName || 'Assigned Staff' : agentName
    ).trim();
    if (!cleanName) {
      showActionNotice('error', 'Enter a rider or staff agent name before assigning.');
      return;
    }
    try {
      await updateOrderCrm(order.id, {
        assignedAgentUid: selfAssign
          ? user?.uid || 'self-agent'
          : cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64),
        assignedAgentName: cleanName,
        expectedAssignedUid: order.assignedAgentUid || '',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice('success', `Assigned ${order.orderNumber} to ${cleanName}.`);
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Assignment conflict — refresh and retry.');
    }
  };

  const handleCrmMarkShipped = async (order: Order) => {
    try {
      await updateOrderStatus(order.id, 'shipped');
      await updateOrderCrm(order.id, {
        fulfillmentStage: 'dispatched',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice('success', `Marked ${order.orderNumber} as shipped / dispatched.`);
    } catch (err: any) {
      showActionNotice('error', err?.message || `Failed to mark ${order.orderNumber} shipped.`);
    }
  };

  const handleCrmMarkDelivered = async (order: Order) => {
    try {
      // Keep paymentStatus untouched; unpaid COD remains in Uncollected COD until verified paid.
      await updateOrderStatus(order.id, 'delivered');
      await updateOrderCrm(order.id, {
        fulfillmentStage: 'delivered',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice(
        'success',
        `Marked ${order.orderNumber} as delivered. Record Paid separately after verified collection.`
      );
    } catch (err: any) {
      showActionNotice('error', err?.message || `Failed to mark ${order.orderNumber} delivered.`);
    }
  };

  const handleCrmRecordPurchaseEvent = async (order: Order) => {
    if (order.paymentStatus !== 'paid') {
      showActionNotice(
        'error',
        'Purchase event requires verified paid status (delivery alone is not enough).'
      );
      return;
    }
    try {
      const claim = await claimPurchaseTrackingOutbox(order.id);
      if (claim.alreadyTracked || claim.status === 'already_sent') {
        await handleRefreshWorkspace();
        showActionNotice('success', `Purchase event already recorded (${claim.eventId}).`);
        return;
      }
      try {
        const suppressed = isPixelDispatchSuppressed();
        if (!suppressed) {
          trackPurchase(order, undefined, { allowConfirmedOverride: false });
        }
        await confirmPurchaseTrackingOutbox(
          order.id,
          suppressed ? 'dev_suppressed_dry_run' : 'browser_pixel_dispatched'
        );
        await handleRefreshWorkspace();
        showActionNotice(
          'success',
          suppressed
            ? `Recorded Purchase conversion in dev dry-run (${claim.eventId}).`
            : `Purchase conversion recorded once (${claim.eventId}).`
        );
      } catch (dispatchErr: any) {
        await failPurchaseTrackingOutbox(
          order.id,
          dispatchErr?.message || 'Purchase dispatch failed'
        );
        throw dispatchErr;
      }
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Could not record Purchase event.');
    }
  };

  const handleCrmRecordPaid = async (order: Order) => {
    try {
      const nextStatus: OrderStatus =
        order.status === 'pending' || order.status === 'confirmed' ? 'delivered' : order.status;
      await updateOrderStatus(order.id, nextStatus, 'paid');
      await updateOrderCrm(order.id, {
        fulfillmentStage: nextStatus === 'delivered' ? 'delivered' : order.fulfillmentStage,
        collectedAmount: Math.max(Number(order.collectedAmount) || 0, Number(order.totalAmount) || 0),
        remittedAmount: Math.max(Number(order.remittedAmount) || 0, Number(order.totalAmount) || 0),
        remittanceStatus: 'remitted',
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice(
        'success',
        `Recorded verified payment for ${order.orderNumber} (${formatNaira(order.totalAmount)}).`
      );
    } catch (err: any) {
      showActionNotice('error', err?.message || `Could not record payment for ${order.orderNumber}.`);
    }
  };

  const handleCrmUpdateRemittance = async (
    order: Order,
    patch: {
      fulfillmentStage?: FulfillmentStage;
      remittanceStatus?: RemittanceStatus;
      collectedAmount?: number;
      remittedAmount?: number;
    }
  ) => {
    try {
      await updateOrderCrm(order.id, {
        ...patch,
        expectedVersion: order.crmVersion,
      });
      await handleRefreshWorkspace();
      showActionNotice('success', `Saved remittance updates for ${order.orderNumber}.`);
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to update remittance.');
    }
  };

  const handleCrmUpdateLead = async (
    lead: AbandonedLead,
    patch: { status?: string; notes?: string; markContacted?: boolean }
  ) => {
    try {
      await updateAbandonedLead(lead.id, patch);
      await loadCrmState();
      showActionNotice('success', 'Updated abandoned follow-up record.');
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Failed to update abandoned lead.');
    }
  };

  const handleCrmRunRetentionCleanup = async () => {
    try {
      const res = await runMaintenanceCleanup(30);
      await loadCrmState();
      showActionNotice(
        'success',
        `Retention cleanup complete: ${res.redactedCount} redacted, ${res.hardDeletedCount} purged.`
      );
    } catch (err: any) {
      showActionNotice('error', err?.message || 'Retention cleanup failed.');
    }
  };

  // Handle Hero Image File Upload
  const handleHeroFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingHero(true);
      const url = await uploadProductImage(file);
      setHeroImage(url);
    } catch (err) {
      console.error('Error uploading hero image:', err);
    } finally {
      setIsUploadingHero(false);
    }
  };

  // Handle Add Announcement
  const handleAddAnnouncement = () => {
    if (!newAnnouncementInput.trim()) return;
    setAnnouncements((prev) => [...prev, newAnnouncementInput.trim()]);
    setNewAnnouncementInput('');
  };

  // Handle Remove Announcement
  const handleRemoveAnnouncement = (index: number) => {
    setAnnouncements((prev) => prev.filter((_, i) => i !== index));
  };

  // Helper to toggle a product in Hero Ads
  const toggleProductInHeroAds = async (productId: string) => {
    const isCurrentlySelected = heroSelectedProductIds.includes(productId);
    const updatedIds = isCurrentlySelected
      ? heroSelectedProductIds.filter((id) => id !== productId)
      : [...heroSelectedProductIds, productId];

    setHeroSelectedProductIds(updatedIds);

    // Sync product flag
    const target = products.find((p) => p.id === productId);
    if (target) {
      await saveProduct({
        ...target,
        showInHeroAds: !isCurrentlySelected,
      });
      await onRefreshData();
    }
  };

  // Add custom promotional ad slide
  const handleAddCustomSlide = () => {
    if (!newSlideData.headline?.trim()) {
      showActionNotice('error', 'Please enter a headline for the promotional slide.');
      return;
    }

    const slide: HeroAdSlide = {
      id: `custom-slide-${Date.now()}`,
      productId: newSlideData.productId,
      badge: newSlideData.badge?.trim() || 'SPECIAL OFFER',
      headline: newSlideData.headline.trim(),
      subhead: newSlideData.subhead?.trim(),
      description: newSlideData.description?.trim() || 'Discover this special offer from Boricart.',
      buttonText: newSlideData.buttonText?.trim() || 'Order Now',
      image: newSlideData.image?.trim() || heroImage,
      price: newSlideData.price,
      originalPrice: newSlideData.originalPrice,
      discountPercentage: newSlideData.discountPercentage,
      isActive: true,
      sortOrder: heroAdsSlides.length + 1,
    };

    setHeroAdsSlides((prev) => [...prev, slide]);
    setIsAddingCustomSlide(false);
    setNewSlideData({
      headline: '',
      subhead: '',
      badge: 'SPECIAL DEAL • 20% OFF',
      description: '',
      buttonText: 'Order Now',
      image: '',
      isActive: true,
    });
  };

  // Delete custom slide
  const handleDeleteCustomSlide = (slideId: string) => {
    setHeroAdsSlides((prev) => prev.filter((s) => s.id !== slideId));
  };

  // Toggle active state of custom slide
  const handleToggleCustomSlide = (slideId: string) => {
    setHeroAdsSlides((prev) =>
      prev.map((s) => (s.id === slideId ? { ...s, isActive: !s.isActive } : s))
    );
  };

  // Handle Settings Save (Delivery details, hero, support, announcements, hero ads)
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateStoreSettings({
        whatsappNumber,
        deliveryFee: Number(deliveryFee),
        freeDeliveryThreshold: Number(freeDeliveryThreshold),
        lagosDeliveryFee: Number(lagosDeliveryFee),
        nationwideDeliveryFee: Number(nationwideDeliveryFee),
        deliveryDiscountPercent: Math.max(0, Math.min(100, Number(deliveryDiscountPercent) || 0)),
        stateDeliveryFees,
        deliveryEstimatedDays,
        officeAddress,
        pagesContent: {
          ...(settings.pagesContent || {}),
          officeAddress,
        },
        announcementMessages: announcements,
        supportEmail,
        supportPhone,
        heroImage,
        heroTagline,
        heroHeadline,
        heroSubhead,
        heroDescription,
        heroButtonText,
        heroSelectedProductIds,
        heroAdsSlides,
        heroAutoScrollInterval: Number(heroAutoScrollInterval),
        pixels,
      });
      await onRefreshData();
      setSettingsSuccess(true);
      showActionNotice(
        'success',
        'Store, Delivery, and Hero Ads configuration successfully updated and saved!'
      );
      setTimeout(() => setSettingsSuccess(false), 4000);
    } catch (err: any) {
      console.error('Error saving store settings:', err);
      showActionNotice('error', 'Failed to save store settings. Please try again.');
    }
  };

  // Dedicated Pixel Save Handler (Meta, Google, TikTok, Pinterest)
  const handleSavePixels = async (updatedPixels: PixelSettings) => {
    try {
      setPixels(updatedPixels);
      await updateStoreSettings({
        pixels: updatedPixels,
      });
      pixelsDirtyRef.current = false;
      initPixels(updatedPixels);
      await onRefreshData();
      showActionNotice(
        'success',
        'Meta, Google & TikTok Pixels successfully installed and activated across your store!'
      );
    } catch (err: any) {
      console.error('Error saving pixels:', err);
      showActionNotice('error', 'Failed to save pixel configuration. Please try again.');
      throw err;
    }
  };

  // Handle Database Re-seed
  const handleReseed = () => {
    setDeleteConfirm({
      isOpen: true,
      type: 'reseed',
      name: 'Default Store Catalog',
    });
  };

  const renderProductsPanel = () => (
    <div className="space-y-6">
      {isStoreKeeper && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-blue-900">
          <div className="flex items-start gap-2.5">
            <Package className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <strong className="font-extrabold block">Shopkeeper Mode (Add Products &amp; Record Offline Sales)</strong>
              <span className="text-blue-700">
                You can add new products and record manual offline sales here. Editing or deleting existing products is restricted to the Overall Admin.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('inventory')}
            className="bg-blue-700 hover:bg-blue-800 text-white font-bold px-4 py-2 rounded-xl text-xs whitespace-nowrap cursor-pointer"
          >
            Open Offline Sales Desk →
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-neutral-200 shadow-xs">
        <div className="flex flex-1 items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <input
              type="text"
              placeholder="Search by product name, SKU, or category..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
            />
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
          </div>

          <select
            value={productFilterStatus}
            onChange={(e) => setProductFilterStatus(e.target.value)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-[#F5A623] font-semibold"
          >
            <option value="all">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Drafts</option>
            <option value="archived">Archived</option>
            <option value="low_stock">Low Stock (≤ 5)</option>
            {!isStoreKeeper && (
              <option value="generic_copy">
                Needs Tailored Copy ({flaggedCopyProducts.length})
              </option>
            )}
          </select>
          <span
            className={`hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap ${
              usingStagingCatalogApi
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
            }`}
          >
            {usingStagingCatalogApi ? 'D1 Staging API' : 'Firebase Dev'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setProductModalOfferMode('single');
              setIsProductModalOpen(true);
            }}
            className="bg-[#111111] hover:bg-black text-white font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Single</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setProductModalOfferMode('bundle');
              setIsProductModalOpen(true);
            }}
            className="bg-[#F5A623] hover:bg-[#D98200] text-[#111111] font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4" />
            <span>New Bundle Offer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPosPreselectedProduct(null);
              setIsOfflinePosOpen(true);
            }}
            className="bg-[#1F1F1F] hover:bg-black text-[#F5A623] font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <Receipt className="w-4 h-4" />
            <span>Record Offline Sale</span>
          </button>
        </div>
      </div>

      {!isStoreKeeper && (import.meta.env.DEV || (usingStagingCatalogApi && !hasLearningKitDraft)) && (
        <div className="rounded-2xl border border-amber-300 bg-[#FFFBEB] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <p className="font-bold text-[#111111]">
              2-in-1 Learning Kit Draft (₦25,000 · Reader + Cards &amp; LCD Tablet · Pending Stock &amp; Photos)
            </p>
            <p className="text-neutral-700">
              {hasLearningKitDraft
                ? 'Draft bundle and 2 component SKUs are loaded in catalog as Draft (hidden from public storefront).'
                : 'Stays Draft and hidden from public storefront until genuine owner photos, stock, model, screen size, and card count are confirmed.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {usingStagingCatalogApi && !hasLearningKitDraft && (
              <button
                type="button"
                disabled={isSeedingLearningKit}
                onClick={handleSeedLearningKitDraft}
                className="px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-black disabled:opacity-50 text-[#F5A623] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                {isSeedingLearningKit ? 'Creating Draft…' : 'Create Draft in D1 Staging'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('offer', { slug: 'learning-kit' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-[#111111] text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Preview /offers/learning-kit</span>
            </button>
            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={() => onNavigate('dev-learning-kit-native')}
                className="px-3.5 py-2 rounded-xl border border-amber-400 bg-white hover:bg-amber-50 text-[#111111] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Draft QA Suite
              </button>
            )}
          </div>
        </div>
      )}

            {/* Product Sales Copy Scanner (Overall Admin Only) */}
            {!isStoreKeeper && products.length > 0 && (
              <div
                className={`rounded-3xl border p-4 sm:p-5 transition-colors ${
                  flaggedCopyProducts.length > 0
                    ? 'bg-amber-50/90 border-amber-300'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        flaggedCopyProducts.length > 0
                          ? 'bg-amber-500 text-black'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {flaggedCopyProducts.length > 0 ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-gray-900">
                        {flaggedCopyProducts.length > 0
                          ? `Catalog Scan: ${flaggedCopyProducts.length} of ${products.length} Product${
                              flaggedCopyProducts.length === 1 ? '' : 's'
                            } Still Have Generic or Incomplete Sales Copy`
                          : `Catalog Scan Complete: All ${products.length} Products Have Tailored Product-Specific Copy`}
                      </h4>
                      <p className="text-[11px] text-gray-700 mt-0.5">
                        {flaggedCopyProducts.length > 0
                          ? 'Rewrites headline, story, problem, solution, benefits, specs, and usage steps strictly around each product in simple Nigerian English — without changing your photos, prices, stock, or pixels.'
                          : 'Every product page uses clear everyday Nigerian English written around its exact category and benefits.'}
                      </p>
                      {isBatchRewritingCopy && batchCopyProgress && (
                        <p className="text-[11px] font-extrabold text-[#B45309] mt-1">
                          Rewriting {batchCopyProgress.current}/{batchCopyProgress.total}: {batchCopyProgress.productName}...
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {flaggedCopyProducts.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowCopyScannerDetails((prev) => !prev)}
                          className="px-3 py-2 bg-white hover:bg-gray-50 border border-amber-300 text-gray-800 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {showCopyScannerDetails ? 'Hide Flagged List' : `Inspect Flagged (${flaggedCopyProducts.length})`}
                        </button>
                        <button
                          type="button"
                          disabled={isBatchRewritingCopy}
                          onClick={handleBatchRewriteFlaggedProducts}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1F1F1F] hover:bg-black disabled:opacity-60 text-[#F5A623] rounded-xl text-xs font-black cursor-pointer"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${isBatchRewritingCopy ? 'animate-spin' : ''}`} />
                          <span>
                            {isBatchRewritingCopy && batchCopyProgress
                              ? `Rewriting ${batchCopyProgress.current}/${batchCopyProgress.total}...`
                              : `Rewrite All Flagged (${flaggedCopyProducts.length})`}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {flaggedCopyProducts.length > 0 && showCopyScannerDetails && (
                  <div className="mt-4 pt-3 border-t border-amber-200/80 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {flaggedCopyProducts.map((fp) => {
                      const audit = productCopyAuditMap.get(fp.id);
                      const isRowBusy = rewritingCopyProductId === fp.id;
                      return (
                        <div
                          key={fp.id}
                          className="bg-white rounded-2xl p-3 border border-amber-200 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-gray-900 truncate">{fp.name}</p>
                            <p className="text-[11px] text-red-700 font-semibold mt-0.5 line-clamp-1">
                              {audit?.label}: {audit?.reasons[0] || 'Needs product-specific copy'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isRowBusy || isBatchRewritingCopy}
                            onClick={() => handleRewriteSingleProductCopy(fp, true)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 disabled:opacity-50 text-[#B45309] rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            <Sparkles className={`w-3 h-3 ${isRowBusy ? 'animate-spin' : ''}`} />
                            <span>{isRowBusy ? 'Rewriting...' : 'AI Rewrite'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Products Table */}
            <div className="bg-white rounded-3xl border border-gray-100 overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-gray-700">
                  <thead className="bg-gray-50 text-[11px] text-gray-400 uppercase font-bold tracking-wider border-b border-gray-100">
                    <tr>
                      <th className="py-4 px-5">Product</th>
                      <th className="py-4 px-3">SKU</th>
                      <th className="py-4 px-3">Category</th>
                      <th className="py-4 px-3">Price (NGN)</th>
                      <th className="py-4 px-3">Cost Price (Imported / Local)</th>
                      <th className="py-4 px-3">Stock</th>
                      <th className="py-4 px-3">Sold Offline / Online</th>
                      <th className="py-4 px-3">Status</th>
                      <th className="py-4 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-12 text-center text-gray-400">
                          No products found matching your filter criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map((prod) => {
                        const importedDraft =
                          importedCostDrafts[prod.id] !== undefined
                            ? importedCostDrafts[prod.id]
                            : prod.importedCostPrice !== undefined
                            ? String(prod.importedCostPrice)
                            : '';
                        const localDraft =
                          localCostDrafts[prod.id] !== undefined
                            ? localCostDrafts[prod.id]
                            : prod.localCostPrice !== undefined
                            ? String(prod.localCostPrice)
                            : '';
                        const offlineSoldDraft =
                          offlineSoldDrafts[prod.id] !== undefined
                            ? offlineSoldDrafts[prod.id]
                            : String(prod.offlineSoldCount ?? 0);

                        const hasRowEdits =
                          importedCostDrafts[prod.id] !== undefined ||
                          localCostDrafts[prod.id] !== undefined ||
                          offlineSoldDrafts[prod.id] !== undefined;

                        const discountPct = prod.isFreeDelivery
                          ? 100
                          : typeof prod.deliveryDiscountPercent === 'number'
                          ? prod.deliveryDiscountPercent
                          : 0;

                        const onlineSoldForProd = salesOverview.onlineUnitsByProduct.get(prod.id) || 0;
                        const offlineOrderUnits = salesOverview.offlineUnitsByProduct.get(prod.id) || 0;
                        const offlineSoldDisplay = Math.max(offlineOrderUnits, prod.offlineSoldCount ?? 0);

                        return (
                        <tr key={prod.id} className="hover:bg-gray-50/60 transition-colors">
                          <td className="py-3 px-5">
                            <div className="flex items-center gap-3">
                              <img
                                src={prod.mainImage || PRODUCT_IMAGE_FALLBACK}
                                alt={prod.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                                }}
                                className="w-12 h-12 object-cover rounded-xl border border-gray-100 shrink-0"
                              />
                              <div>
                                <p className="font-bold text-gray-900 line-clamp-1 max-w-xs">
                                  {prod.name}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  {prod.offerMode === 'bundle' || prod.productType === 'bundle' || (prod.bundleItems && prod.bundleItems.length > 0) ? (
                                    <span className="bg-purple-100 text-purple-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Bundle{prod.bundleItems?.length ? ` • ${prod.bundleItems.length} Items` : ''}
                                    </span>
                                  ) : prod.offerMode === 'single' ? (
                                    <span className="bg-sky-100 text-sky-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Single Product
                                    </span>
                                  ) : (
                                    <span className="bg-gray-100 text-gray-600 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Multi-Pack Tiers
                                    </span>
                                  )}
                                  {discountPct === 100 ? (
                                    <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      100% Free Del.
                                    </span>
                                  ) : discountPct === 90 ? (
                                    <span className="bg-teal-100 text-teal-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      10% Del. Fee
                                    </span>
                                  ) : discountPct > 0 ? (
                                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      {discountPct}% Free Del.
                                    </span>
                                  ) : typeof prod.deliveryFeeOverride === 'number' ? (
                                    <span className="bg-amber-50 text-amber-800 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Del: {formatNaira(prod.deliveryFeeOverride)}
                                    </span>
                                  ) : null}
                                  {(prod.showInHeroAds || heroSelectedProductIds.includes(prod.id)) && (
                                    <span className="bg-orange-100 text-[#D98200] text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                                      <Flame className="w-2.5 h-2.5 fill-[#D98200]" />
                                      Hero Ad
                                    </span>
                                  )}
                                  {prod.isFeatured && (
                                    <span className="bg-amber-100 text-[#D98200] text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Featured
                                    </span>
                                  )}
                                  {prod.isBestSeller && (
                                    <span className="bg-gray-100 text-gray-700 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      Best Seller
                                    </span>
                                  )}
                                  {!isStoreKeeper && (() => {
                                    const copyAudit = productCopyAuditMap.get(prod.id);
                                    if (!copyAudit) return null;
                                    return copyAudit.needsRewrite ? (
                                      <span
                                        title={copyAudit.reasons.join(' • ')}
                                        className="bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold px-1.5 py-0.5 rounded"
                                      >
                                        {copyAudit.label} Copy
                                      </span>
                                    ) : (
                                      <span className="bg-emerald-50 text-emerald-700 text-[10px] font-bold px-1.5 py-0.5 rounded">
                                        Tailored Copy
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 font-mono text-[11px] text-gray-500">{prod.sku}</td>

                          <td className="py-3 px-3 text-gray-600 font-medium">{prod.categoryName}</td>

                          <td className="py-3 px-3">
                            <span className="font-bold text-gray-900 block">
                              {formatNaira(prod.promotionalPrice || prod.regularPrice)}
                            </span>
                            {prod.promotionalPrice && (
                              <span className="text-[10px] text-gray-400 line-through">
                                {formatNaira(prod.regularPrice)}
                              </span>
                            )}
                          </td>

                          {/* Cost Price (Imported & Locally Sourced) */}
                          <td className="py-3 px-3">
                            {isStoreKeeper ? (
                              <div className="space-y-0.5 text-[11px] min-w-[120px]">
                                {typeof prod.importedCostPrice === 'number' && (
                                  <div className="text-indigo-700 font-bold">
                                    Imp: {formatNaira(prod.importedCostPrice)}
                                  </div>
                                )}
                                {typeof prod.localCostPrice === 'number' && (
                                  <div className="text-emerald-700 font-bold">
                                    Loc: {formatNaira(prod.localCostPrice)}
                                  </div>
                                )}
                                {typeof prod.costPrice === 'number' &&
                                  prod.costPrice > 0 &&
                                  prod.importedCostPrice === undefined &&
                                  prod.localCostPrice === undefined && (
                                    <div className="text-gray-700 font-bold">
                                      {formatNaira(prod.costPrice)}
                                    </div>
                                  )}
                                {prod.importedCostPrice === undefined &&
                                  prod.localCostPrice === undefined &&
                                  (!prod.costPrice || prod.costPrice === 0) && (
                                    <span className="text-gray-400">—</span>
                                  )}
                              </div>
                            ) : (
                              <div className="space-y-1 min-w-[148px]">
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] font-bold text-indigo-700 w-10 shrink-0">Imp ₦</span>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder={prod.costPrice ? String(prod.costPrice) : '0'}
                                    value={importedDraft}
                                    onChange={(e) =>
                                      setImportedCostDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleQuickSaveProductMetrics(prod);
                                      }
                                    }}
                                    className="w-20 text-[11px] font-bold bg-gray-50 border border-gray-200 rounded-md px-1.5 py-0.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] font-bold text-emerald-700 w-10 shrink-0">Loc ₦</span>
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="0"
                                    value={localDraft}
                                    onChange={(e) =>
                                      setLocalCostDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleQuickSaveProductMetrics(prod);
                                      }
                                    }}
                                    className="w-20 text-[11px] font-bold bg-gray-50 border border-gray-200 rounded-md px-1.5 py-0.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                                  />
                                </div>
                                {typeof prod.costPrice === 'number' && prod.costPrice > 0 && (
                                  <span className="text-[9px] text-gray-400 block">
                                    Active COGS: {formatNaira(prod.costPrice)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                prod.stockQuantity <= 0
                                  ? 'bg-red-100 text-red-700'
                                  : prod.stockQuantity <= 5
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {prod.stockQuantity} in stock
                            </span>
                          </td>

                          {/* Sold Offline (Manual) & Sold Online (Auto) Column */}
                          <td className="py-3 px-3">
                            {isStoreKeeper ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="bg-emerald-50 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                    {offlineSoldDisplay} Offline
                                  </span>
                                  <span className="bg-blue-50 text-blue-800 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                    {onlineSoldForProd} Online
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={offlineSoldDraft}
                                    onChange={(e) =>
                                      setOfflineSoldDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleQuickSaveProductMetrics(prod);
                                      }
                                    }}
                                    aria-label={`Units sold offline for ${prod.name}`}
                                    className="w-16 text-xs font-extrabold text-center bg-gray-50 border border-gray-200 rounded-lg px-1.5 py-1 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                                  />
                                  {hasRowEdits && (
                                    <button
                                      type="button"
                                      disabled={savingProductRowId === prod.id}
                                      onClick={() => handleQuickSaveProductMetrics(prod)}
                                      className="px-2 py-1 bg-[#F5A623] hover:bg-[#D98200] text-white text-[10px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                                    >
                                      {savingProductRowId === prod.id ? '...' : 'Save'}
                                    </button>
                                  )}
                                </div>
                                <span className="text-[10px] font-bold text-blue-700 block">
                                  Online (Auto): {onlineSoldForProd}
                                </span>
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3">
                            {isStoreKeeper ? (
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                                  prod.status === 'published'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-gray-200 text-gray-700'
                                }`}
                              >
                                {prod.status === 'published' ? (
                                  <>
                                    <Eye className="w-3 h-3" />
                                    <span>Published</span>
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="w-3 h-3" />
                                    <span>Draft</span>
                                  </>
                                )}
                              </span>
                            ) : (
                              <button
                                onClick={() => handleTogglePublish(prod)}
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  prod.status === 'published'
                                    ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                    : prod.status === 'archived'
                                    ? 'bg-neutral-200 text-neutral-600 hover:bg-neutral-300'
                                    : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                }`}
                                title={
                                  prod.status === 'published'
                                    ? 'Click to unpublish to Draft'
                                    : 'Click to publish explicitly'
                                }
                              >
                                {prod.status === 'published' ? (
                                  <>
                                    <Eye className="w-3 h-3" />
                                    <span>Published</span>
                                  </>
                                ) : prod.status === 'archived' ? (
                                  <>
                                    <Archive className="w-3 h-3" />
                                    <span>Archived</span>
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="w-3 h-3" />
                                    <span>Draft</span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>

                          <td className="py-3 px-5 text-right">
                            {isStoreKeeper ? (
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={prod.stockQuantity <= 0}
                                  onClick={() => {
                                    setPosPreselectedProduct(prod);
                                    setIsOfflinePosOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1F1F1F] hover:bg-black text-[#F5A623] rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                                  title="Record offline sale for this product"
                                >
                                  <Receipt className="w-3.5 h-3.5" />
                                  <span>Record Offline</span>
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={prod.stockQuantity <= 0}
                                  onClick={() => {
                                    setPosPreselectedProduct(prod);
                                    setIsOfflinePosOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
                                  title="Record Offline Sale"
                                >
                                  <Receipt className="w-3 h-3" />
                                  <span>Sell Offline</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setSalesEditorProductId(prod.id);
                                    setActiveSettingsSubTab('sales_reviews');
                                    setActiveSection('settings');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-[#B45309] border border-amber-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
                                  title="Edit Sales Page, Packages, Prices & Custom Columns"
                                >
                                  <Sliders className="w-3.5 h-3.5" />
                                  <span>Sales Page</span>
                                </button>

                                {productCopyAuditMap.get(prod.id)?.needsRewrite && (
                                  <button
                                    type="button"
                                    disabled={rewritingCopyProductId === prod.id || isBatchRewritingCopy}
                                    onClick={() => handleRewriteSingleProductCopy(prod, true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                                    title="Rewrite generic or incomplete copy with AI specifically for this product"
                                  >
                                    <Sparkles className={`w-3 h-3 ${rewritingCopyProductId === prod.id ? 'animate-spin' : ''}`} />
                                    <span>{rewritingCopyProductId === prod.id ? 'Writing...' : 'AI Copy'}</span>
                                  </button>
                                )}

                                <button
                                  onClick={() => {
                                    setEditingProduct(prod);
                                    setIsProductModalOpen(true);
                                  }}
                                  className="p-1.5 text-gray-500 hover:text-[#F5A623] hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                                  title="Edit Product"
                                >
                                  <Edit className="w-4 h-4" />
                                </button>

                                {prod.status !== 'archived' && (
                                  <button
                                    type="button"
                                    onClick={() => handleArchiveProduct(prod)}
                                    className="p-1.5 text-gray-400 hover:text-neutral-800 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                                    title="Archive Product"
                                  >
                                    <Archive className="w-4 h-4" />
                                  </button>
                                )}

                                <button
                                  onClick={() => handleDeleteProduct(prod.id, prod.name)}
                                  className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                  title={
                                    usingStagingCatalogApi
                                      ? 'Delete Draft Product (Published items must be archived)'
                                      : 'Delete Product'
                                  }
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
    </div>
  );

  const renderCategoriesPanel = () => {
    const sortedCats = [...categories].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-extrabold text-lg text-[#333333]">Store Categories</h3>
            <p className="text-xs text-gray-500">
              Manage Browse by Category cards, theme accents, display order, visibility, and archive status. Categories with 0 published products stay hidden publicly.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingCategory(null);
              setIsCategoryModalOpen(true);
            }}
            className="bg-[#F5A623] hover:bg-[#D98200] text-white font-bold px-5 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Category</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {sortedCats.map((cat, idx) => {
            const totalCount =
              typeof cat.totalProductCount === 'number'
                ? cat.totalProductCount
                : products.filter((p) => p.categoryId === cat.id || p.categoryId === cat.slug).length;
            const publishedCount =
              typeof cat.publishedProductCount === 'number'
                ? cat.publishedProductCount
                : products.filter(
                    (p) =>
                      p.status === 'published' &&
                      (p.categoryId === cat.id || p.categoryId === cat.slug)
                  ).length;
            const cleanupReason = cat.cleanupReason ?? getCategoryCleanupReason(cat);
            const catStatus = cat.status || (cat.isVisible === false ? 'draft' : 'published');
            const swatch = resolveCategoryTheme(cat, idx);
            const hiddenPublicly = Boolean(cleanupReason) || catStatus !== 'published' || publishedCount <= 0;

            return (
              <div
                key={cat.id}
                className={`bg-white rounded-3xl border overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between ${
                  cleanupReason ? 'border-amber-400 ring-1 ring-amber-200' : 'border-gray-100'
                }`}
              >
                <div>
                  <div
                    className="aspect-2/1 relative flex items-center justify-center"
                    style={{ backgroundColor: swatch.bg }}
                  >
                    {cat.image ? (
                      <img
                        src={cat.image}
                        alt={cat.imageAlt || cat.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-semibold" style={{ color: swatch.fg }}>
                        {cat.name}
                      </span>
                    )}
                    <span className="absolute top-3 left-3 bg-white/90 text-[#111111] text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border border-black/10">
                      {catStatus}
                    </span>
                    <span className="absolute top-3 right-3 bg-black/70 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                      Sort: #{cat.sortOrder || idx + 1}
                    </span>
                  </div>
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                          style={{ backgroundColor: swatch.bg }}
                          title={`Theme: ${cat.themePreset || 'gold'}`}
                        />
                        <h4 className="font-black text-base text-[#333333] truncate">{cat.name}</h4>
                      </div>
                      <span className="text-[11px] font-bold text-[#124E57] bg-[#E0F0F2] px-2 py-0.5 rounded-full shrink-0 tabular-nums">
                        {publishedCount}/{totalCount} live
                      </span>
                    </div>
                    {cleanupReason && (
                      <div className="mt-2 rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] font-semibold text-amber-900">
                        Needs cleanup: {cleanupReason}. Hidden from public storefront.
                      </div>
                    )}
                    {!cleanupReason && hiddenPublicly && (
                      <p className="mt-2 text-[11px] font-medium text-neutral-500">
                        Hidden publicly ({catStatus !== 'published' ? `status: ${catStatus}` : '0 published products'}).
                      </p>
                    )}
                    <p className="text-xs text-gray-500 mt-2 line-clamp-2">
                      {cat.description || 'No description provided.'}
                    </p>
                    <p className="text-[11px] font-mono text-gray-400 mt-2">Slug: {cat.slug}</p>
                  </div>
                </div>

                {!isStoreKeeper && (
                  <div className="p-3.5 border-t border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void handleMoveCategory(idx, -1)}
                        className="px-2 py-1 text-[11px] font-bold text-gray-600 hover:bg-gray-200 rounded-lg disabled:opacity-40 cursor-pointer"
                        title="Move earlier"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedCats.length - 1}
                        onClick={() => void handleMoveCategory(idx, 1)}
                        className="px-2 py-1 text-[11px] font-bold text-gray-600 hover:bg-gray-200 rounded-lg disabled:opacity-40 cursor-pointer"
                        title="Move later"
                      >
                        ↓
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(cat);
                          setIsCategoryModalOpen(true);
                        }}
                        className="px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:text-[#F5A623] hover:bg-amber-50 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {usingStagingCatalogApi && (
                        catStatus !== 'published' ? (
                          <button
                            type="button"
                            onClick={() => void handleCategoryStatusAction(cat, 'publish')}
                            className="px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Publish</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleCategoryStatusAction(cat, 'unpublish')}
                            className="px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Draft</span>
                          </button>
                        )
                      )}
                      {usingStagingCatalogApi && catStatus !== 'archived' && (
                        <button
                          type="button"
                          onClick={() => void handleCategoryStatusAction(cat, 'archive')}
                          className="px-2.5 py-1.5 text-xs font-bold text-neutral-600 hover:bg-neutral-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat.id, cat.name)}
                        className="px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                        title={totalCount > 0 ? 'Blocked while products reference this category — archive instead' : 'Delete category'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderStoreDeliveryForm = () => (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-black text-xl text-[#111111]">Store, Delivery &amp; Hero Settings</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Configure free delivery thresholds, state fees, announcement bar, and WhatsApp channels.
          </p>
        </div>
        {adminRole === 'overall_admin' && (
          <button
            type="button"
            onClick={handleReseed}
            disabled={isSeeding}
            className="text-xs font-bold text-gray-600 hover:text-[#F5A623] border border-gray-200 bg-white px-3 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isSeeding ? 'animate-spin' : ''}`} />
            <span>{isSeeding ? 'Seeding Catalog...' : 'Sync Standard Catalog'}</span>
          </button>
        )}
      </div>

            {settingsSuccess && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-2xl flex items-center gap-2 shadow-xs">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>Store &amp; Hero settings successfully saved to Cloud Firestore! Homepage will update immediately.</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-8">
              {/* CARD 1: HERO ADS & SCROLLING PRODUCTS SHOWCASE */}
              <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-gray-100 gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center font-bold">
                      <Flame className="w-5 h-5 text-[#F5A623]" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-base text-[#333333]">
                        Hero Ads Section & Scrolling Products Showcase
                      </h4>
                      <p className="text-xs text-gray-500">
                        Determine which products scroll in the hero banner, add promotional ad slides, and adjust carousel rotation speed.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-600">Auto-Scroll:</span>
                    <select
                      value={heroAutoScrollInterval}
                      onChange={(e) => setHeroAutoScrollInterval(Number(e.target.value))}
                      className="text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-[#F5A623]"
                    >
                      <option value={3}>Every 3 seconds</option>
                      <option value={4}>Every 4 seconds</option>
                      <option value={5}>Every 5 seconds (Recommended)</option>
                      <option value={7}>Every 7 seconds</option>
                      <option value={10}>Every 10 seconds</option>
                    </select>
                  </div>
                </div>

                {/* 1. Live Interactive Ads Slider Preview */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-gray-700">
                      Live Hero Ads Carousel Preview
                    </label>
                    <span className="text-[11px] text-gray-400">
                      Hover to pause • Click arrows to test
                    </span>
                  </div>
                  <div className="rounded-2xl overflow-hidden border border-amber-200/60 shadow-xs">
                    <HeroAdsSlider
                      products={products}
                      settings={{
                        ...settings,
                        heroImage,
                        heroTagline,
                        heroHeadline,
                        heroSubhead,
                        heroDescription,
                        heroButtonText,
                        heroSelectedProductIds,
                        heroAdsSlides,
                        heroAutoScrollInterval,
                      }}
                      onNavigate={() => {}}
                    />
                  </div>
                </div>

                {/* 2. CHOOSE WHICH PRODUCTS TO DISPLAY IN THE HERO ADS SLIDER */}
                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h5 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                        <ShoppingBag className="w-4 h-4 text-[#F5A623]" />
                        <span>Select Products to Display in Hero Ads</span>
                      </h5>
                      <p className="text-xs text-gray-500">
                        Check any product below to instantly feature it in the rotating hero ads showcase.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-[#D98200] bg-amber-100 px-3 py-1 rounded-full">
                        {heroSelectedProductIds.length} Products Active
                      </span>
                    </div>
                  </div>

                  {/* Search products filter */}
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Search catalog products to feature in Hero Ads..."
                      value={heroProductSearch}
                      onChange={(e) => setHeroProductSearch(e.target.value)}
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                  </div>

                  {/* Product Cards Selector Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-72 overflow-y-auto p-1 border border-gray-100 rounded-2xl bg-gray-50/50">
                    {products
                      .filter((p) => {
                        if (!heroProductSearch.trim()) return true;
                        const q = heroProductSearch.toLowerCase();
                        return (
                          p.name.toLowerCase().includes(q) ||
                          p.categoryName?.toLowerCase().includes(q) ||
                          p.sku?.toLowerCase().includes(q)
                        );
                      })
                      .map((p) => {
                        const isSelected = heroSelectedProductIds.includes(p.id) || Boolean(p.showInHeroAds);
                        return (
                          <div
                            key={p.id}
                            onClick={() => toggleProductInHeroAds(p.id)}
                            className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                              isSelected
                                ? 'bg-amber-50/90 border-[#F5A623] shadow-xs ring-1 ring-[#F5A623]'
                                : 'bg-white border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <img
                              src={p.mainImage}
                              alt={p.name}
                              className="w-12 h-12 object-cover rounded-lg border border-gray-100 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-gray-900 truncate">
                                {p.name}
                              </p>
                              <p className="text-[11px] text-gray-500">
                                {formatNaira(p.promotionalPrice || p.regularPrice)}
                              </p>
                              <span
                                className={`inline-block text-[9px] font-extrabold px-1.5 py-0.5 rounded mt-1 uppercase ${
                                  isSelected
                                    ? 'bg-[#F5A623] text-black'
                                    : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {isSelected ? '✓ In Hero Ads' : '+ Add to Hero'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* 3. CUSTOM PROMOTIONAL AD SLIDES (CAMPAIGNS & FLASH DEALS) */}
                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <div className="flex items-center justify-between">
                    <div>
                      <h5 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#F5A623]" />
                        <span>Custom Promotional Ad Banners</span>
                      </h5>
                      <p className="text-xs text-gray-500">
                        Create custom campaign slides with custom promotional headlines and discount badges.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsAddingCustomSlide(!isAddingCustomSlide)}
                      className="bg-[#1F1F1F] hover:bg-black text-white font-bold text-xs px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isAddingCustomSlide ? 'Cancel' : 'Create Custom Ad Slide'}</span>
                    </button>
                  </div>

                  {/* Add slide form */}
                  {isAddingCustomSlide && (
                    <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-2xl space-y-4 animate-in fade-in">
                      <div className="flex items-center justify-between pb-2 border-b border-amber-200">
                        <span className="text-xs font-black text-gray-900 uppercase">
                          New Promotional Ad Slide
                        </span>
                        <span className="text-[11px] text-gray-500">
                          Auto-populates from catalog or custom
                        </span>
                      </div>

                      {/* Optional: Pick product to auto-fill */}
                      <div>
                        <label className="block text-xs font-bold text-gray-700 mb-1">
                          Auto-Fill from Product (Optional)
                        </label>
                        <select
                          value={newSlideData.productId || ''}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const prod = products.find((p) => p.id === pid);
                            if (prod) {
                              const disc =
                                prod.promotionalPrice && prod.regularPrice > prod.promotionalPrice
                                  ? Math.round(
                                      ((prod.regularPrice - prod.promotionalPrice) /
                                        prod.regularPrice) *
                                        100
                                    )
                                  : undefined;
                              setNewSlideData({
                                ...newSlideData,
                                productId: prod.id,
                                headline: prod.name,
                                subhead: prod.headline || prod.categoryName,
                                badge: disc ? `HOT DEAL • ${disc}% OFF` : 'POPULAR SOLUTION',
                                description: prod.shortDescription || prod.description.slice(0, 100),
                                image: prod.mainImage,
                                price: prod.promotionalPrice || prod.regularPrice,
                                originalPrice: prod.promotionalPrice ? prod.regularPrice : undefined,
                                discountPercentage: disc,
                                buttonText: 'Order Now',
                              });
                            }
                          }}
                          className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                        >
                          <option value="">-- Select Product or Create Custom Slide --</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({formatNaira(p.promotionalPrice || p.regularPrice)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Ad Badge Pill (e.g. FLASH SALE • 25% OFF)
                          </label>
                          <input
                            type="text"
                            value={newSlideData.badge || ''}
                            onChange={(e) =>
                              setNewSlideData({ ...newSlideData, badge: e.target.value })
                            }
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Button Action Label
                          </label>
                          <input
                            type="text"
                            value={newSlideData.buttonText || ''}
                            onChange={(e) =>
                              setNewSlideData({ ...newSlideData, buttonText: e.target.value })
                            }
                            placeholder="Order Now"
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Ad Headline
                          </label>
                          <input
                            type="text"
                            value={newSlideData.headline || ''}
                            onChange={(e) =>
                              setNewSlideData({ ...newSlideData, headline: e.target.value })
                            }
                            placeholder="e.g. Kitchen Mold Remover Gel"
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2 font-bold"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Ad Subtitle Hook
                          </label>
                          <input
                            type="text"
                            value={newSlideData.subhead || ''}
                            onChange={(e) =>
                              setNewSlideData({ ...newSlideData, subhead: e.target.value })
                            }
                            placeholder="e.g. Instant Stain Elimination"
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Promotional Price in NGN
                          </label>
                          <input
                            type="number"
                            value={newSlideData.price || ''}
                            onChange={(e) =>
                              setNewSlideData({
                                ...newSlideData,
                                price: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            placeholder="4500"
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-gray-700 mb-1">
                            Image URL / Path
                          </label>
                          <input
                            type="text"
                            value={newSlideData.image || ''}
                            onChange={(e) =>
                              setNewSlideData({ ...newSlideData, image: e.target.value })
                            }
                            placeholder="https://... or /assets/..."
                            className="w-full text-xs bg-white border border-gray-300 rounded-xl px-3 py-2"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-gray-700 mb-1">
                          Ad Body Text
                        </label>
                        <textarea
                          rows={2}
                          value={newSlideData.description || ''}
                          onChange={(e) =>
                            setNewSlideData({ ...newSlideData, description: e.target.value })
                          }
                          placeholder="Short, high-converting commercial copy..."
                          className="w-full text-xs bg-white border border-gray-300 rounded-xl p-2.5"
                        />
                      </div>

                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setIsAddingCustomSlide(false)}
                          className="px-4 py-2 border border-gray-300 rounded-xl text-xs font-bold text-gray-700 bg-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleAddCustomSlide}
                          className="px-5 py-2 bg-[#F5A623] hover:bg-[#D98200] text-black font-extrabold rounded-xl text-xs shadow-xs"
                        >
                          Add Slide to Carousel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* List of existing custom slides */}
                  {heroAdsSlides.length > 0 && (
                    <div className="space-y-2">
                      {heroAdsSlides.map((slide, idx) => (
                        <div
                          key={slide.id || idx}
                          className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={slide.image}
                              alt={slide.headline}
                              className="w-12 h-12 object-cover rounded-lg border border-gray-200 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-gray-900 truncate">
                                  {slide.headline}
                                </span>
                                {slide.badge && (
                                  <span className="text-[10px] bg-amber-100 text-[#D98200] font-bold px-1.5 py-0.5 rounded">
                                    {slide.badge}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-gray-500 truncate">
                                {slide.subhead || slide.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleCustomSlide(slide.id)}
                              className={`text-[10px] font-bold px-2 py-1 rounded-lg ${
                                slide.isActive !== false
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-gray-200 text-gray-600'
                              }`}
                            >
                              {slide.isActive !== false ? 'Active' : 'Paused'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomSlide(slide.id)}
                              className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg transition-colors"
                              title="Delete Slide"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 4. BASE BRAND LIFESTYLE BANNER PHOTO & COPY */}
                <div className="space-y-4 pt-4 border-t border-gray-100">
                  <h5 className="font-bold text-sm text-gray-900">
                    Base Brand Lifestyle Slide Copy & Photo
                  </h5>

                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    <div className="w-20 h-24 rounded-2xl border-2 border-gray-100 overflow-hidden bg-gray-50 shrink-0">
                      <img
                        src={heroImage}
                        alt="Brand Hero"
                        className="w-full h-full object-cover object-top"
                      />
                    </div>

                    <div className="flex-1 space-y-2 w-full">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="cursor-pointer bg-white border border-gray-200 hover:border-[#F5A623] hover:text-[#F5A623] text-gray-700 text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-2xs transition-colors">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isUploadingHero ? 'Uploading...' : 'Upload Image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploadingHero}
                            onChange={handleHeroFileUpload}
                            className="hidden"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => setHeroImage('/assets/aistudio/image_11326346.png')}
                          className="bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold px-3 py-1.5 rounded-xl transition-colors"
                        >
                          Use Boy Portrait (Provided)
                        </button>
                      </div>

                      <input
                        type="text"
                        placeholder="Or enter direct image URL..."
                        value={heroImage}
                        onChange={(e) => setHeroImage(e.target.value)}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Brand Pill Tagline
                      </label>
                      <input
                        type="text"
                        value={heroTagline}
                        onChange={(e) => setHeroTagline(e.target.value)}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Brand Headline Line 1
                      </label>
                      <input
                        type="text"
                        value={heroHeadline}
                        onChange={(e) => setHeroHeadline(e.target.value)}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Brand Headline Line 2 (Orange)
                      </label>
                      <input
                        type="text"
                        value={heroSubhead}
                        onChange={(e) => setHeroSubhead(e.target.value)}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 font-bold text-[#D98200]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">
                        Button Label
                      </label>
                      <input
                        type="text"
                        value={heroButtonText}
                        onChange={(e) => setHeroButtonText(e.target.value)}
                        className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* CARD 2: DELIVERY DETAILS & PRICING */}
              <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
                <div className="flex items-center gap-3 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center font-bold">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-base text-[#333333]">Delivery Details & Shipping Pricing</h4>
                    <p className="text-xs text-gray-500">
                      Single Offers use a flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} fee across all 36 states &amp; FCT below ₦25,000, FREE at ₦25,000+, and Approved Bundles ship FREE.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Standard Delivery Fee (NGN)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={deliveryFee}
                      onChange={(e) => setDeliveryFee(Number(e.target.value))}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Free Delivery Threshold (NGN)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={freeDeliveryThreshold}
                      onChange={(e) => setFreeDeliveryThreshold(Number(e.target.value))}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                    <span className="text-[11px] text-emerald-700 font-semibold mt-1 block">
                      Policy Active: Flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} across all 36 states &amp; FCT (including Lagos &amp; Abuja) for Single Offers below {formatNaira(freeDeliveryThreshold)}, FREE at {formatNaira(freeDeliveryThreshold)}+, and Approved Bundle Offers always ship FREE.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Lagos Express Hub Fee (NGN)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={lagosDeliveryFee}
                      onChange={(e) => setLagosDeliveryFee(Number(e.target.value))}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Nationwide Interstate Shipping Fee (NGN)
                    </label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={nationwideDeliveryFee}
                      onChange={(e) => setNationwideDeliveryFee(Number(e.target.value))}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Estimated Delivery Timeline
                    </label>
                    <input
                      type="text"
                      value={deliveryEstimatedDays}
                      onChange={(e) => setDeliveryEstimatedDays(e.target.value)}
                      placeholder="1–4 business days nationwide doorstep delivery"
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  {/* Storewide Adjustable Delivery Fee Discount */}
                  <div className="sm:col-span-2 p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="block text-xs font-extrabold text-gray-900">
                          Storewide Adjustable Delivery Fee Rule
                        </label>
                        <p className="text-[11px] text-gray-600">
                          Apply a storewide delivery discount (100% Free, 50% Free, 30% Free, or Pay 10% of Delivery Fee). Individual products can override this.
                        </p>
                      </div>
                      <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-[#B45309] shrink-0">
                        {deliveryDiscountPercent >= 100
                          ? '100% Free Delivery'
                          : deliveryDiscountPercent === 90
                          ? 'Pay Only 10% of Fee'
                          : deliveryDiscountPercent > 0
                          ? `${deliveryDiscountPercent}% Free`
                          : 'Standard Full Rates'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {[
                        { pct: 0, label: 'Standard Rates (0% Off)' },
                        { pct: 100, label: '100% Free Delivery' },
                        { pct: 50, label: '50% Free Delivery' },
                        { pct: 30, label: '30% Free Delivery' },
                        { pct: 90, label: '10% of Delivery Fee (90% Free)' },
                      ].map((preset) => (
                        <button
                          key={preset.pct}
                          type="button"
                          onClick={() => setDeliveryDiscountPercent(preset.pct)}
                          className={`text-[11px] font-bold px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${
                            deliveryDiscountPercent === preset.pct
                              ? 'bg-[#F5A623] text-white border-[#F5A623] shadow-xs'
                              : 'bg-white text-gray-700 border-gray-200 hover:border-[#F5A623]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-3 pt-1">
                      <label className="text-[11px] font-bold text-gray-700">
                        Or enter custom % free (0–100):
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={deliveryDiscountPercent}
                        onChange={(e) =>
                          setDeliveryDiscountPercent(
                            Math.max(0, Math.min(100, Number(e.target.value) || 0))
                          )
                        }
                        className="w-24 text-xs font-black bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 text-center focus:outline-none focus:border-[#F5A623]"
                      />
                      <span className="text-[11px] text-gray-500">
                        Buyer pays <strong>{Math.max(0, 100 - deliveryDiscountPercent)}%</strong> of location rate
                      </span>
                    </div>
                  </div>
                </div>

                {/* State-by-State Location Delivery Fee Configurator */}
                <div className="pt-6 border-t border-gray-100 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h5 className="font-extrabold text-sm text-gray-900 flex items-center gap-2">
                        <Truck className="w-4 h-4 text-[#F5A623]" />
                        <span>Nationwide State Delivery Schedule (Flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)})</span>
                      </h5>
                      <p className="text-[11px] text-gray-500">
                        All 36 Nigerian states &amp; FCT - Abuja use the flat {formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} standard Single Offer rate below ₦25,000. State selection continues to govern address &amp; POD eligibility.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setStateDeliveryFees(DEFAULT_STATE_DELIVERY_FEES);
                          showActionNotice('success', `Reset all states to flat ${formatNaira(STANDARD_SINGLE_DELIVERY_FEE)} nationwide standard rate.`);
                        }}
                        className="text-[11px] font-bold px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors cursor-pointer"
                      >
                        Reset Defaults
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = { ...stateDeliveryFees };
                          NIGERIAN_STATES.forEach((st) => {
                            if (st === 'Lagos') updated[st] = lagosDeliveryFee;
                            else updated[st] = nationwideDeliveryFee;
                          });
                          setStateDeliveryFees(updated);
                          showActionNotice('success', `Applied Nationwide rate (₦${nationwideDeliveryFee.toLocaleString()}) to all other states.`);
                        }}
                        className="text-[11px] font-bold px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-[#D98200] border border-amber-200 rounded-lg transition-colors cursor-pointer"
                      >
                        Apply Flat to All
                      </button>
                    </div>
                  </div>

                  {/* Search filter for states */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search any of 36 states + FCT (e.g. Abuja, Rivers, Kano, Enugu, Lagos)..."
                      value={stateSearchFilter}
                      onChange={(e) => setStateSearchFilter(e.target.value)}
                      className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>

                  {/* States Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto p-1 bg-gray-50/60 rounded-2xl border border-gray-100">
                    {NIGERIAN_STATES.filter((st) =>
                      st.toLowerCase().includes(stateSearchFilter.toLowerCase().trim())
                    ).map((st) => {
                      const fee = stateDeliveryFees[st] ?? (st === 'Lagos' ? lagosDeliveryFee : nationwideDeliveryFee);
                      return (
                        <div
                          key={st}
                          className="bg-white p-2.5 rounded-xl border border-gray-200/80 shadow-2xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-bold text-gray-900 block truncate">{st}</span>
                            <span className="text-[10px] text-gray-400">
                              {st === 'Lagos' ? 'Express Hub' : st === 'FCT - Abuja' ? 'Federal Capital' : 'Interstate Delivery'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-xs font-bold text-gray-400">₦</span>
                            <input
                              type="number"
                              min="0"
                              step="100"
                              value={fee}
                              onChange={(e) => {
                                const newFee = Number(e.target.value) || 0;
                                setStateDeliveryFees((prev) => ({
                                  ...prev,
                                  [st]: newFee,
                                }));
                                if (st === 'Lagos') {
                                  setLagosDeliveryFee(newFee);
                                }
                              }}
                              className="w-20 text-xs font-black bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-right focus:bg-white focus:outline-none focus:border-[#F5A623]"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* CARD 3: ANNOUNCEMENT BAR MESSAGES */}
              <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
                <div className="flex items-center gap-3 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center font-bold">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-base text-[#333333]">Announcement Bar Messages</h4>
                    <p className="text-xs text-gray-500">
                      Manage the rotating banner alerts at the very top of the customer storefront.
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="New announcement (e.g. Free Delivery on Bundles & Orders ₦25,000+)"
                      value={newAnnouncementInput}
                      onChange={(e) => setNewAnnouncementInput(e.target.value)}
                      className="flex-1 text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                    <button
                      type="button"
                      onClick={handleAddAnnouncement}
                      disabled={!newAnnouncementInput.trim()}
                      className="bg-[#333333] hover:bg-black text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-colors disabled:opacity-40"
                    >
                      Add Message
                    </button>
                  </div>

                  <div className="space-y-2 pt-2">
                    {announcements.map((msg, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-amber-50/50 border border-amber-100 rounded-xl flex items-center justify-between text-xs text-gray-800"
                      >
                        <span className="font-medium">{msg}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAnnouncement(idx)}
                          className="text-gray-400 hover:text-red-600 p-1 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* CARD 4: WHATSAPP & SUPPORT CHANNELS */}
              <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
                <div className="flex items-center gap-3 pb-4 border-b border-gray-100">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <Phone className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-base text-[#333333]">WhatsApp & Customer Support</h4>
                    <p className="text-xs text-gray-500">
                      Configure customer order routing and support channels.
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Boricart WhatsApp Business Number (Click-to-chat)
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={SUPPORT_WHATSAPP_NUMBER}
                      value={whatsappNumber}
                      onChange={(e) => setWhatsappNumber(e.target.value)}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                    <span className="text-[11px] text-gray-400 mt-1 block">
                      All customer inquiry and order tracking buttons route directly to this WhatsApp number.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Support Email</label>
                      <input
                        type="email"
                        value={supportEmail}
                        onChange={(e) => setSupportEmail(e.target.value)}
                        className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1">Support Phone</label>
                      <input
                        type="text"
                        value={supportPhone}
                        onChange={(e) => setSupportPhone(e.target.value)}
                        className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Physical Office / Central Fulfillment Address
                    </label>
                    <input
                      type="text"
                      value={officeAddress}
                      onChange={(e) => setOfficeAddress(e.target.value)}
                      className="w-full text-sm bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                    />
                  </div>
                </div>
              </div>

              {/* CARD 5: MARKETING & TRACKING PIXELS (FACEBOOK, GOOGLE, TIKTOK, PINTEREST) */}
              <PixelSettingsCard
                pixels={pixels}
                onChange={handlePixelsDraftChange}
                onSave={handleSavePixels}
                products={products}
                onSaveProduct={handleSaveProduct}
              />

              {/* Submit Buttons */}
              <div className="pt-2 flex items-center justify-between">
                <button
                  type="submit"
                  className="bg-[#F5A623] hover:bg-[#D98200] text-white font-black py-3.5 px-8 rounded-2xl text-xs sm:text-sm shadow-md hover:shadow-lg transition-all flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save All Store & Delivery Settings</span>
                </button>
              </div>
            </form>
          </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F7F8]">
      <SniperCrmWorkspace
        orders={orders}
        products={products}
        leads={abandonedLeads}
        summary={crmSummary}
        auditEntries={crmSummary?.recentAudit || []}
        adminRole={adminRole}
        baseRole={baseRole}
        staffName={staffUser?.name || user?.displayName || user?.email || 'Authenticated Staff'}
        customDomain={customDomain}
        isLoading={crmLoading}
        activeSection={activeSection}
        onSectionChange={setActiveSection}
        activeSettingsSubTab={activeSettingsSubTab}
        onSettingsSubTabChange={setActiveSettingsSubTab}
        productOfferFilter={productOfferFilter}
        onProductOfferFilterChange={setProductOfferFilter}
        onSwitchRole={switchRole}
        onNavigateStorefront={() => onNavigate('home')}
        onCopyAdminLink={() => {
          const adminLink = generateShareUrl('/admin', { customDomain });
          if (navigator.clipboard) {
            navigator.clipboard.writeText(adminLink);
            showActionNotice('success', `Copied Admin Link: ${adminLink}`);
          }
        }}
        onLogout={async () => {
          await logout();
          onNavigate('home');
        }}
        onRefreshAll={handleRefreshWorkspace}
        onOpenOfflinePos={(prod) => {
          setPosPreselectedProduct(prod || null);
          setIsOfflinePosOpen(true);
        }}
        onAddProduct={(mode) => {
          setEditingProduct(null);
          setProductModalOfferMode(mode);
          setIsProductModalOpen(true);
        }}
        onOpenOrderModal={(ord) => {
          setSelectedOrder(ord);
          setIsOrderModalOpen(true);
        }}
        onConfirmOrder={handleCrmConfirmOrder}
        onAssignOrder={handleCrmAssignOrder}
        onMarkShipped={handleCrmMarkShipped}
        onMarkDelivered={handleCrmMarkDelivered}
        onRecordPaid={handleCrmRecordPaid}
        onUpdateOrderRemittance={handleCrmUpdateRemittance}
        onRecordPurchaseEvent={handleCrmRecordPurchaseEvent}
        onUpdateLead={handleCrmUpdateLead}
        onRunRetentionCleanup={handleCrmRunRetentionCleanup}
        notice={actionNotice}
        onDismissNotice={() => setActionNotice(null)}
        renderProductsSection={() => renderProductsPanel()}
        renderBannersSection={() => (
          <HomepageBannersTab
            products={products}
            categories={categories}
            adminRole={adminRole}
            onShowNotice={showActionNotice}
          />
        )}
        renderOfflineSalesSection={() => (
          <OfflineSalesTab
            products={products}
            orders={orders}
            onRefreshData={onRefreshData}
            onOpenPosModal={(prod) => {
              setPosPreselectedProduct(prod || null);
              setIsOfflinePosOpen(true);
            }}
            cashierName={
              staffUser?.name || user?.displayName || (isStoreKeeper ? 'Shopkeeper' : 'Overall Admin')
            }
          />
        )}
        renderReportsSection={() => <ProfitReportsTab orders={orders} products={products} />}
        renderSettingsSection={(subTab) => {
          if (subTab === 'store_delivery') {
            return renderStoreDeliveryForm();
          }
          if (subTab === 'sales_reviews') {
            return (
              <div className="space-y-8">
                {!isStoreKeeper && (import.meta.env.DEV || usingStagingCatalogApi) && (
                  <div className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs">
                      <p className="font-bold text-[#111111]">
                        Draft Funnel Preview: 2-in-1 Learning Kit (/offers/learning-kit)
                      </p>
                      <p className="text-neutral-600">
                        {hasLearningKitDraft
                          ? 'Select "2-in-1 Learning Kit" in the editor below to customize copy, images, packages, or component SKUs before publishing.'
                          : 'Seed the draft bundle + 2 component SKUs in D1 staging or inspect the isolated draft funnel preview.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {usingStagingCatalogApi && !hasLearningKitDraft && (
                        <button
                          type="button"
                          disabled={isSeedingLearningKit}
                          onClick={handleSeedLearningKitDraft}
                          className="px-3.5 py-2 rounded-xl bg-[#F5A623] hover:bg-[#D98200] disabled:opacity-50 text-[#111111] text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          {isSeedingLearningKit ? 'Creating Draft…' : 'Seed Draft to D1 Staging'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate('offer', { slug: 'learning-kit' })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-black text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open /offers/learning-kit</span>
                      </button>
                    </div>
                  </div>
                )}
                <SalesPageManagerTab
                  products={products}
                  initialProductId={salesEditorProductId}
                  onSaveProduct={handleSaveProduct}
                  onOpenLiveProduct={(slug) => onNavigate('product', { slug })}
                />
                <ProductReviewsTab
                  products={products}
                  onSaveProduct={handleSaveProduct}
                  onOpenLiveProduct={(slug) => onNavigate('product', { slug })}
                />
              </div>
            );
          }
          if (subTab === 'cms_categories') {
            return (
              <div className="space-y-8">
                {renderCategoriesPanel()}
                <PagesCmsTab settings={settings} onRefreshData={onRefreshData} />
              </div>
            );
          }
          if (subTab === 'staff') {
            return <StaffManagementTab currentAdminEmail={user?.email || undefined} />;
          }
          return (
            <div className="space-y-8">
              <PixelSettingsCard
                pixels={pixels}
                onChange={handlePixelsDraftChange}
                onSave={handleSavePixels}
                products={products}
                onSaveProduct={handleSaveProduct}
                standalone
              />
              <TrafficAnalyticsTab products={products} customDomain={customDomain} />
              <AdLinksCampaignTab
                products={products}
                categories={categories}
                settings={settings}
                onUpdateDomain={handleUpdateCustomDomain}
                onShowNotice={showActionNotice}
              />
            </div>
          );
        }}
      />

      {/* Product Modal (Shopkeepers can only add new products, never update existing products) */}
      <ProductFormModal
        isOpen={isProductModalOpen}
        product={isStoreKeeper ? null : editingProduct}
        categories={categories}
        allProducts={products}
        initialOfferMode={productModalOfferMode}
        onClose={() => setIsProductModalOpen(false)}
        onSave={handleSaveProduct}
      />

      {/* Category Modal */}
      <CategoryFormModal
        isOpen={isCategoryModalOpen}
        category={isStoreKeeper ? null : editingCategory}
        onClose={() => setIsCategoryModalOpen(false)}
        onSave={handleSaveCategory}
      />

      {/* Order Details Modal */}
      <OrderDetailsModal
        isOpen={isOrderModalOpen}
        order={selectedOrder}
        onClose={() => setIsOrderModalOpen(false)}
        onUpdateStatus={handleUpdateOrderStatus}
      />

      {/* Walk-in Store / Offline POS Sales Modal */}
      <OfflinePosModal
        isOpen={isOfflinePosOpen}
        products={products}
        initialProduct={posPreselectedProduct}
        onClose={() => {
          setPosPreselectedProduct(null);
          setIsOfflinePosOpen(false);
        }}
        onOrderCreated={onRefreshData}
        cashierName={staffUser?.name || user?.displayName || (isStoreKeeper ? 'Shopkeeper' : 'Overall Admin')}
      />

      {/* In-App Confirmation Modal (Bypasses iframe alert/confirm suppression) */}
      {deleteConfirm?.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-gray-100 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 mx-auto flex items-center justify-center shadow-xs">
              <Trash2 className="w-7 h-7" />
            </div>

            <div>
              <h3 className="font-black text-lg text-gray-900">
                {deleteConfirm.type === 'product' && 'Delete Product?'}
                {deleteConfirm.type === 'category' && 'Delete Category?'}
                {deleteConfirm.type === 'reseed' && 'Reload Default Catalog?'}
              </h3>
              <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                {deleteConfirm.type === 'reseed'
                  ? 'This will ensure standard categories and starter best-sellers are initialized in your store.'
                  : `Are you sure you want to permanently delete "${deleteConfirm.name}"? This action cannot be undone.`}
              </p>
            </div>

            <div className="pt-2 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-5 py-2.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleExecuteConfirmedAction}
                className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                {deleteConfirm.type === 'reseed' ? 'Yes, Reload' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
