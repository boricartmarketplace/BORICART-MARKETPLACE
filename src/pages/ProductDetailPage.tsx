import React, { useState, useEffect } from 'react';
import {
  Star,
  ShieldCheck,
  Truck,
  RotateCcw,
  CheckCircle2,
  Plus,
  Minus,
  ShoppingBag,
  MessageCircle,
  Clock,
  Sparkles,
  AlertCircle,
  Flame,
  Check,
  ChevronDown,
  ChevronUp,
  UserCheck,
  MapPin,
  Eye,
  Share2,
  Copy,
  Lock,
  Gift,
  HelpCircle,
  ArrowDown,
  Play,
  X,
  ExternalLink,
  Package,
  Home,
  Store,
  Layers,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  Product,
  ProductReview,
  ProductFaq,
  StoreSettings,
  SalesPageCustomSection,
} from '../types';
import {
  formatNaira,
  createPublicOrder,
  generateClientRequestId,
  evaluateDeliveryPolicy,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
  PRODUCT_IMAGE_FALLBACK,
} from '../firebase/services';
import { WhatsAppButton } from '../components/common/WhatsAppButton';
import { useCart } from '../context/CartContext';
import { NIGERIAN_STATES } from '../data/initialCatalog';
import { getProductReviewsWithMinimum } from '../data/verifiedReviews';
import {
  trackViewContent,
  trackLead,
  getAdAttribution,
  generateShareUrl,
  detectAdTrafficSource,
} from '../services/pixelService';
import { AbandonedRecoveryConsent } from '../components/common/AbandonedRecoveryConsent';
import { parseVideoUrl } from '../utils/videoEmbed';
import {
  SUPPORT_WHATSAPP_NUMBER,
  buildSupportWhatsAppUrl,
} from '../constants/supportConfig';

interface ProductDetailPageProps {
  product: Product;
  allProducts: Product[];
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
  deliveryFee?: number;
  settings?: StoreSettings;
}

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({
  product,
  allProducts,
  onNavigate,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
  deliveryFee = STANDARD_SINGLE_DELIVERY_FEE,
  settings,
}) => {
  const { addToCart, setIsCartOpen, totalItems } = useCart();
  const [selectedImage, setSelectedImage] = useState<string>(product.mainImage || PRODUCT_IMAGE_FALLBACK);
  const [quantity, setQuantity] = useState<number>(1);
  const [selectedPackage, setSelectedPackage] = useState<string | number>(() => {
    if (product.packageOffers && product.packageOffers.length > 0) {
      const pop = product.packageOffers.find((p) => p.isPopular) || product.packageOffers[0];
      return pop.id;
    }
    return 1;
  });
  const [activeFaq, setActiveFaq] = useState<number | null>(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [isCheckoutVisible, setIsCheckoutVisible] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Sync selected package & image smoothly whenever live product data updates from backend
  useEffect(() => {
    const directMode =
      product.offerMode === 'single' ||
      ((product.offerMode === 'bundle' || product.productType === 'bundle') &&
        (!product.packageOffers || product.packageOffers.length === 0)) ||
      (Array.isArray(product.packageOffers) &&
        product.packageOffers.length === 0 &&
        product.offerMode !== 'tiered');

    if (directMode) {
      setQuantity(1);
      return;
    }

    if (product.packageOffers && product.packageOffers.length > 0) {
      setSelectedPackage((prev) => {
        const stillExists = product.packageOffers!.find((p) => String(p.id) === String(prev));
        if (stillExists) {
          setQuantity(stillExists.units || 1);
          return prev;
        }
        const pop = product.packageOffers!.find((p) => p.isPopular) || product.packageOffers![0];
        setQuantity(pop.units || 1);
        return pop.id;
      });
    }
  }, [product.id, product.offerMode, product.productType, product.packageOffers, product.regularPrice, product.promotionalPrice, product.updatedAt]);

  useEffect(() => {
    const validImgs = [product.mainImage, ...(Array.isArray(product.images) ? product.images : [])].filter(Boolean);
    if (product.mainImage && (!selectedImage || !validImgs.includes(selectedImage))) {
      setSelectedImage(product.mainImage);
    }
  }, [product.mainImage, product.images]);

  // Live Countdown Timer state
  const timerHoursInitial = product.timerHours || 24;
  const [timeLeft, setTimeLeft] = useState<{ hours: number; minutes: number; seconds: number }>({
    hours: timerHoursInitial,
    minutes: 41,
    seconds: 18,
  });

  // Live Viewers Counter (Conversion Social Proof)
  const [activeViewers, setActiveViewers] = useState<number>(31);

  // Live Recent Buyer Notification Corner
  const [recentBuyer, setRecentBuyer] = useState<{ name: string; city: string; timeAgo: string } | null>(null);

  // In-page Instant Order Form state
  const [orderForm, setOrderForm] = useState({
    fullName: '',
    phone: '',
    whatsapp: '',
    altPhone: '',
    state: '',
    city: '',
    address: '',
    deliveryDay: 'As soon as possible (1-2 days)',
    notes: '',
  });
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const orderIdempotencyKeyRef = React.useRef<string | null>(null);

  // Smooth scroll to in-page order form / #checkout
  const scrollToOrderForm = (behavior?: ScrollBehavior | React.MouseEvent) => {
    const scrollMode: ScrollBehavior = typeof behavior === 'string' ? behavior : 'smooth';
    const el = document.getElementById('checkout') || document.getElementById('order-now-section');
    if (el) {
      el.scrollIntoView({ behavior: scrollMode, block: 'start' });
    }
  };

  // Track checkout section visibility to toggle sticky conversion bar
  useEffect(() => {
    const el = document.getElementById('checkout');
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsCheckoutVisible(entry.isIntersecting);
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [product.id]);

  // Trigger pixel ViewContent on mount / product change
  useEffect(() => {
    trackViewContent(product);
    setSelectedImage(product.mainImage);
  }, [product.id]);

  // Automated smooth scroll to the Order Form when arriving from Facebook, Instagram, TikTok, or any advert link
  useEffect(() => {
    const adSignal = detectAdTrafficSource();
    if (!adSignal.isFromAd) return;

    let userInteracted = false;
    const cancelAutoScroll = () => {
      userInteracted = true;
    };

    window.addEventListener('touchstart', cancelAutoScroll, { passive: true, once: true });
    window.addEventListener('wheel', cancelAutoScroll, { passive: true, once: true });
    window.addEventListener('pointerdown', cancelAutoScroll, { passive: true, once: true });
    window.addEventListener('keydown', cancelAutoScroll, { passive: true, once: true });

    const runScroll = () => {
      if (!userInteracted) {
        scrollToOrderForm('smooth');
      }
    };

    // Automated smooth scroll down to the order form after initial paint,
    // with follow-up alignment passes in case images or YouTube video adjust page height
    const timer1 = setTimeout(runScroll, 350);
    const timer2 = setTimeout(runScroll, 950);
    const timer3 = setTimeout(runScroll, 1600);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(timer3);
      window.removeEventListener('touchstart', cancelAutoScroll);
      window.removeEventListener('wheel', cancelAutoScroll);
      window.removeEventListener('pointerdown', cancelAutoScroll);
      window.removeEventListener('keydown', cancelAutoScroll);
    };
  }, [product.id]);

  // Countdown timer effect
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev.seconds > 0) {
          return { ...prev, seconds: prev.seconds - 1 };
        } else if (prev.minutes > 0) {
          return { ...prev, minutes: prev.minutes - 1, seconds: 59 };
        } else if (prev.hours > 0) {
          return { hours: prev.hours - 1, minutes: 59, seconds: 59 };
        }
        return { hours: 23, minutes: 59, seconds: 59 };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Randomized Live Shoppers Counter
  useEffect(() => {
    const viewerInterval = setInterval(() => {
      setActiveViewers((v) => Math.max(19, Math.min(48, v + (Math.random() > 0.5 ? 1 : -1))));
    }, 4500);

    return () => clearInterval(viewerInterval);
  }, []);

  // Subtle social proof notification ticker (Nigerian buyers)
  useEffect(() => {
    const buyers = [
      { name: 'Dr. Musa I.', city: 'Gwarinpa, Abuja', timeAgo: '2 minutes ago' },
      { name: 'Blessing K.', city: 'Port Harcourt, Rivers', timeAgo: '4 minutes ago' },
      { name: 'Emeka U.', city: 'Independence Layout, Enugu', timeAgo: '7 minutes ago' },
      { name: 'Mrs. Funke A.', city: 'Bodija, Ibadan', timeAgo: '9 minutes ago' },
      { name: 'Alhaji Sani M.', city: 'Nasarawa GRA, Kano', timeAgo: '11 minutes ago' },
      { name: 'Chidinma O.', city: 'Lekki, Lagos', timeAgo: '14 minutes ago' },
      { name: 'Engr. Babatunde A.', city: 'Ikeja, Lagos', timeAgo: '16 minutes ago' },
    ];

    let bIdx = 0;
    const ticker = setInterval(() => {
      setRecentBuyer(buyers[bIdx]);
      bIdx = (bIdx + 1) % buyers.length;
      setTimeout(() => setRecentBuyer(null), 5500);
    }, 15000);

    return () => clearInterval(ticker);
  }, []);

  const images = Array.from(
    new Set(
      [
        product.mainImage,
        ...(Array.isArray(product.images) ? product.images : []),
      ].filter((img): img is string => Boolean(img && img.trim()))
    )
  ).slice(0, 4);
  const parsedVideo = parseVideoUrl(product.videoUrl);
  const cfg = product.salesPageConfig || {};
  const customSections = Array.isArray(product.customSections)
    ? product.customSections
    : [];

  const howItWorksSteps =
    cfg.howItWorksSteps && cfg.howItWorksSteps.length === 3
      ? cfg.howItWorksSteps
      : [
          {
            title: 'Fill The 60-Sec Form',
            description:
              'Choose your package below and enter your delivery details. You pay ₦0 upfront.',
          },
          {
            title: 'Express Dispatch',
            description:
              'We call to confirm and immediately dispatch to our local rider in your city.',
          },
          {
            title: 'Inspect & Pay',
            description:
              'Open your parcel at your doorstep, verify the item, then pay with cash or transfer.',
          },
        ];

  const renderCustomSections = (
    placement: SalesPageCustomSection['placement']
  ) => {
    const matched = customSections.filter((s) => s.placement === placement);
    if (matched.length === 0) return null;

    return matched.map((section) => {
      const styleMap = {
        light: {
          wrapper: 'bg-white border border-gray-200 text-gray-900',
          heading: 'text-[#111111]',
          subheading: 'text-gray-600',
          card: 'bg-gray-50/80 border border-gray-200 text-gray-800',
          cardTitle: 'text-gray-900',
          cardText: 'text-gray-700',
        },
        amber: {
          wrapper:
            'bg-gradient-to-b from-amber-50 to-orange-50/40 border-2 border-[#F5A623] text-gray-900',
          heading: 'text-[#111111]',
          subheading: 'text-gray-700',
          card: 'bg-white border border-amber-200 text-gray-800',
          cardTitle: 'text-gray-900',
          cardText: 'text-gray-700',
        },
        dark: {
          wrapper: 'bg-[#111111] border border-gray-800 text-white',
          heading: 'text-white',
          subheading: 'text-gray-300',
          card: 'bg-[#1F1F1F] border border-gray-700 text-gray-200',
          cardTitle: 'text-white',
          cardText: 'text-gray-300',
        },
        emerald: {
          wrapper:
            'bg-gradient-to-r from-emerald-50 via-teal-50 to-green-50 border-2 border-emerald-300 text-emerald-950',
          heading: 'text-emerald-950',
          subheading: 'text-emerald-800',
          card: 'bg-white/90 border border-emerald-200 text-emerald-950',
          cardTitle: 'text-emerald-950',
          cardText: 'text-emerald-900',
        },
      }[section.style || 'light'];

      const gridColsClass =
        section.layout === '3-col'
          ? 'grid-cols-1 sm:grid-cols-3'
          : section.layout === '2-col'
          ? 'grid-cols-1 sm:grid-cols-2'
          : 'grid-cols-1';

      return (
        <section
          key={section.id}
          className={`rounded-3xl p-6 sm:p-8 shadow-sm space-y-5 ${styleMap.wrapper}`}
        >
          {(section.heading || section.subheading) && (
            <div className="text-center space-y-1.5">
              {section.heading && (
                <h2
                  className={`text-lg sm:text-2xl font-black leading-snug ${styleMap.heading}`}
                >
                  {section.heading}
                </h2>
              )}
              {section.subheading && (
                <p
                  className={`text-xs sm:text-sm max-w-xl mx-auto leading-relaxed ${styleMap.subheading}`}
                >
                  {section.subheading}
                </p>
              )}
            </div>
          )}

          <div className={`grid ${gridColsClass} gap-4`}>
            {section.columns.map((col) => (
              <div
                key={col.id}
                className={`rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3 ${styleMap.card}`}
              >
                <div className="space-y-3">
                  {col.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setLightboxImage(col.imageUrl!)}
                      className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-gray-100 border border-gray-200/60 cursor-zoom-in block"
                    >
                      <img
                        src={col.imageUrl}
                        alt={col.title || section.heading}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  )}

                  {col.title && (
                    <h3
                      className={`text-sm sm:text-base font-black leading-snug ${styleMap.cardTitle}`}
                    >
                      {col.title}
                    </h3>
                  )}

                  {col.content && (
                    <div
                      className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line ${styleMap.cardText}`}
                    >
                      {col.content}
                    </div>
                  )}
                </div>

                {col.buttonText && (
                  <button
                    type="button"
                    onClick={() => scrollToOrderForm('smooth')}
                    className="w-full bg-[#F5A623] hover:bg-[#D98200] text-black font-black text-xs sm:text-sm py-2.5 px-4 rounded-xl shadow-xs transition-colors cursor-pointer"
                  >
                    {col.buttonText}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    });
  };

  const basePrice = product.promotionalPrice || product.regularPrice;
  const isDiscounted =
    product.promotionalPrice && product.promotionalPrice < product.regularPrice;
  const discountPercent = isDiscounted
    ? Math.round(((product.regularPrice - product.promotionalPrice!) / product.regularPrice) * 100)
    : 0;

  const isOutOfStock = product.stockStatus === 'out_of_stock' || product.stockQuantity === 0;
  const isBundleProduct =
    product.offerMode === 'bundle' ||
    product.productType === 'bundle' ||
    Boolean(product.bundleItems && product.bundleItems.length > 0);
  const hasExplicitPackages = Boolean(product.packageOffers && product.packageOffers.length > 0);
  const isDirectSingleMode =
    product.offerMode === 'single' ||
    (isBundleProduct && !hasExplicitPackages) ||
    (Array.isArray(product.packageOffers) &&
      product.packageOffers.length === 0 &&
      product.offerMode !== 'tiered');

  const bundleItemsList = Array.isArray(product.bundleItems) ? product.bundleItems : [];
  const bundleCombinedRetailValue = bundleItemsList.reduce(
    (sum, item) => sum + (Number(item.regularPrice) || 0) * (Number(item.quantity) || 1),
    0
  );

  // Package Deals Configuration (Dynamic from Admin or smart tiered fallbacks for legacy/tiered offers)
  const packageDeals =
    product.packageOffers && product.packageOffers.length > 0
      ? product.packageOffers.map((off, idx) => ({
          id: off.id || `offer-${idx + 1}`,
          title: off.title,
          subtext:
            off.subtext?.trim() ||
            (off.units === 1
              ? 'Standard Personal Starter Pack'
              : off.units === 2
              ? 'Double Pack • 1 for You + 1 for Backup'
              : `${off.units} Pieces • Complete Family / Household Pack`),
          units: off.units || 1,
          pricePerUnit: Math.round(off.price / (off.units || 1)),
          totalPrice: off.price,
          originalPrice: off.originalPrice,
          badge: off.badge,
          gift: off.gift,
          popular: Boolean(off.isPopular),
          freeDelivery: Boolean(off.isFreeDelivery),
        }))
      : [
          {
            id: 'offer-1',
            title: '1 Piece (Single Pack)',
            subtext: 'Standard Personal Pack',
            units: 1,
            pricePerUnit: basePrice,
            totalPrice: basePrice,
            originalPrice: Math.round(basePrice * 1.3),
            badge: 'Standard Starter Pack',
            gift: '',
            popular: false,
            freeDelivery: false,
          },
          {
            id: 'offer-2',
            title: 'Buy 2 Pieces (Double Pack - Most Popular)',
            subtext: '1 for You + 1 for Family / Backup',
            units: 2,
            pricePerUnit: Math.round(basePrice * 0.92),
            totalPrice: Math.round(basePrice * 0.92) * 2,
            originalPrice: Math.round(basePrice * 1.3) * 2,
            badge: `🔥 MOST POPULAR • SAVE EXTRA ₦${(basePrice * 2 - Math.round(basePrice * 0.92) * 2).toLocaleString()}`,
            gift: 'Free Extra Attachment + Scrub Cloth',
            popular: true,
            freeDelivery: true,
          },
          {
            id: 'offer-3',
            title: 'Buy 3 Pieces (Family Pack - Best Value)',
            subtext: 'Complete Household Set + Extra Discount',
            units: 3,
            pricePerUnit: Math.round(basePrice * 0.85),
            totalPrice: Math.round(basePrice * 0.85) * 3,
            originalPrice: Math.round(basePrice * 1.3) * 3,
            badge: `⚡ BEST VALUE • SAVE EXTRA ₦${(basePrice * 3 - Math.round(basePrice * 0.85) * 3).toLocaleString()}`,
            gift: 'Free 2 Extra Attachments + VIP Gift Bag',
            popular: false,
            freeDelivery: true,
          },
        ];

  // Active selected deal
  const currentDeal =
    packageDeals.find((d) => String(d.id) === String(selectedPackage)) ||
    packageDeals.find((d) => d.popular) ||
    packageDeals[0];

  const activeQuantity = isDirectSingleMode ? Math.max(1, quantity) : currentDeal.units;
  const itemSubtotal = isDirectSingleMode ? basePrice * activeQuantity : currentDeal.totalPrice;

  // Enforce Boricart Delivery Arrangement Policy (₦25,000+ or Approved Bundles FREE; flat ₦5,000 nationwide below threshold)
  const deliveryPolicy = evaluateDeliveryPolicy(itemSubtotal, settings, product, orderForm.state);
  const isSelfArrangedDelivery = deliveryPolicy.deliveryMode === 'self_arranged';
  const isFreeDelivery = deliveryPolicy.isEligibleForBoricartDelivery;
  const currentDeliveryFee = deliveryPolicy.deliveryFee;
  const totalAmountDue = itemSubtotal + currentDeliveryFee;

  // Select package handler
  const handleSelectPackage = (pkgId: string | number) => {
    setSelectedPackage(pkgId);
    const chosen = packageDeals.find((d) => String(d.id) === String(pkgId));
    if (chosen) {
      setQuantity(chosen.units);
    }
  };

  // Preserve all existing product reviews intact and ensure at least 10 verified reviews unless admin explicitly managed the list
  const activeReviews: ProductReview[] = product.salesPageConfig?.customReviewsManaged
    ? (product.reviewsList || [])
    : getProductReviewsWithMinimum(product.reviewsList, product.name, 10);

  // Fallback FAQs if not provided by admin
  const defaultFaqs: ProductFaq[] = [
    {
      id: 'faq-def-1',
      question: 'How do I pay? Is payment strictly on delivery?',
      answer:
        'YES! You do NOT pay in advance. You only pay when our dispatch rider delivers the package directly to your doorstep. You can pay with Cash or make an instant Bank Transfer/POS to the rider.',
    },
    {
      id: 'faq-def-2',
      question: 'Can I open and inspect the product before paying?',
      answer:
        'ABSOLUTELY! We operate a 100% transparent delivery policy. You have the right to open the package and inspect the item with the courier before parting with your money.',
    },
    {
      id: 'faq-def-3',
      question: 'How long does delivery take to my state?',
      answer:
        'We operate 100% online and deliver directly to your doorstep across all 36 Nigerian states & FCT Abuja within 1 to 4 business days via express nationwide dispatch.',
    },
    {
      id: 'faq-def-4',
      question: 'What if the product has an issue after delivery?',
      answer: `Every purchase is covered by the Boricart 7-Day Replacement Warranty. If anything is amiss, contact our WhatsApp support team (${whatsappNumber}) and a brand-new replacement unit will be dispatched immediately.`,
    },
  ];

  const activeFaqs = product.faqsList && product.faqsList.length > 0 ? product.faqsList : defaultFaqs;

  // Handle Form Submission
  const handleQuickOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingOrder) return;
    setOrderError(null);

    if (!orderForm.fullName.trim() || orderForm.fullName.trim().length < 3) {
      setOrderError('Please enter your full name.');
      return;
    }
    if (!orderForm.phone.trim() || orderForm.phone.trim().length < 10) {
      setOrderError('Please enter a valid phone number for the rider to reach you.');
      return;
    }
    if (!orderForm.state.trim()) {
      setOrderError('Please select your delivery state.');
      return;
    }
    if (!orderForm.city.trim()) {
      setOrderError('Please enter your city / town / LGA.');
      return;
    }
    if (!orderForm.address.trim() || orderForm.address.trim().length < 8) {
      setOrderError('Please enter your complete street delivery address.');
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const attribution = getAdAttribution();
      if (!orderIdempotencyKeyRef.current) {
        orderIdempotencyKeyRef.current = await generateClientRequestId('pdp');
      }
      const idempotencyKey: string = orderIdempotencyKeyRef.current;

      const selectedLabel = isDirectSingleMode
        ? `${isBundleProduct ? 'Bundle Offer' : 'Single Product'} × ${activeQuantity}`
        : currentDeal.title;

      const result = await createPublicOrder(
        {
          customerName: orderForm.fullName.trim(),
          phone: orderForm.phone.trim(),
          whatsappNumber: orderForm.whatsapp.trim() || orderForm.phone.trim(),
          state: orderForm.state,
          city: orderForm.city.trim(),
          deliveryAddress: orderForm.address.trim(),
          items: [
            {
              productId: product.id,
              quantity: activeQuantity,
              packageId: !isDirectSingleMode ? String(currentDeal.id) : undefined,
              packageTitle: !isDirectSingleMode ? currentDeal.title : undefined,
            },
          ],
          notes: `Offer: ${selectedLabel}. Preference: ${orderForm.deliveryDay}. ${orderForm.notes ? 'Notes: ' + orderForm.notes.trim() : ''}`,
          utmSource: attribution?.utmSource,
          utmMedium: attribution?.utmMedium,
          utmCampaign: attribution?.utmCampaign,
          utmContent: attribution?.utmContent,
          utmTerm: attribution?.utmTerm,
          fbclid: attribution?.fbclid,
          ttclid: attribution?.ttclid,
          gclid: attribution?.gclid,
        },
        idempotencyKey
      );

      // Clear idempotency key after server accepts the order so a brand-new attempt gets a fresh key
      orderIdempotencyKeyRef.current = null;

      // Trigger Pixel Lead Event exactly once for qualified COD submission (Purchase fires only when paid/delivered)
      trackLead(result.order, product, { isDuplicate: result.duplicate });

      try {
        confetti({
          particleCount: 120,
          spread: 85,
          origin: { y: 0.6 },
          colors: ['#F5A623', '#25D366', '#111111', '#E63946'],
        });
      } catch (err) {
        console.warn(err);
      }

      onNavigate('order-confirmation', {
        order: result.order,
        orderId: result.order.id,
        lookupToken: result.lookupToken,
        isDuplicate: result.duplicate,
      });
    } catch (err: any) {
      setOrderError(
        err?.message ||
          'Failed to submit order. Please check connection or order directly via WhatsApp.'
      );
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  return (
    <div className="bg-[#FAF9F6] min-h-screen pb-28 sm:pb-36 font-sans selection:bg-[#F5A623] selection:text-black">
      {/* =========================================================================
          1. TOP URGENCY STRIP (Alloh Brands High Scarcity Announcement)
         ========================================================================= */}
      {cfg.showUrgencyStrip !== false && (
        <div className="bg-[#B91C1C] text-white text-center py-2 px-3 text-xs sm:text-sm font-black tracking-wide shadow-md">
          <div className="max-w-4xl mx-auto flex items-center justify-center gap-2">
            <Flame className="w-4 h-4 text-yellow-300 shrink-0" />
            <span>
              {product.urgencyNotice ||
                'FLASH SALE: PAYMENT ON DELIVERY AVAILABLE NATIONWIDE • OPEN & INSPECT BEFORE PAYMENT!'}
            </span>
          </div>
        </div>
      )}

      {/* =========================================================================
          2. BRANDING HEADER WITH COMPACT MINI NAVIGATION MENU
         ========================================================================= */}
      <header className="bg-white border-b border-gray-200 py-2.5 sm:py-3.5 sticky top-0 z-30 shadow-xs">
        <div className="max-w-5xl mx-auto px-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="flex items-center gap-2.5 text-left cursor-pointer group shrink-0"
              title="Back to Boricart Home"
            >
              <img
                src="/assets/aistudio/boricart_logo.png"
                alt="BORICART"
                className="h-9 sm:h-10 w-auto object-contain group-hover:opacity-90 transition-opacity"
              />
              <div className="hidden lg:block border-l border-gray-200 pl-2.5">
                <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider block">
                  {cfg.headerStoreLabel || 'Official Direct Store'}
                </span>
                <span className="text-xs font-bold text-gray-800">
                  {cfg.headerSubLabel || 'Nationwide Cash on Delivery'}
                </span>
              </div>
            </button>

            {/* Compact Mini Navigation Menu (Desktop) */}
            <nav
              aria-label="Store mini navigation"
              className="hidden md:flex items-center gap-1 lg:gap-2 bg-gray-50 border border-gray-200/80 rounded-xl px-2 py-1"
            >
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:bg-white hover:text-[#D98200] transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Home</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('shop')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:bg-white hover:text-[#D98200] transition-colors cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>Shop All</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('shop', { filter: 'deals' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:bg-white hover:text-[#D98200] transition-colors cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5 text-[#F5A623]" />
                <span>Hot Deals</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('shop', { filter: 'bundle' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-gray-700 hover:bg-white hover:text-[#D98200] transition-colors cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-purple-600" />
                <span>Bundles</span>
              </button>
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2.5 relative shrink-0">
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="relative flex items-center gap-1 px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                title="View Cart"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#D98200]" />
                <span className="hidden sm:inline">Cart</span>
                {totalItems > 0 && (
                  <span className="bg-[#F5A623] text-black text-[10px] font-black px-1.5 py-0.2 rounded-full leading-tight">
                    {totalItems}
                  </span>
                )}
              </button>

              <div className="relative">
                <button
                  onClick={() => setShareMenuOpen(!shareMenuOpen)}
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  title="Share this product page"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Share</span>
                </button>

                {shareMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-60 bg-white rounded-2xl shadow-2xl border border-gray-200 p-2 z-50 animate-in fade-in zoom-in-95">
                    <div className="text-[10px] font-black uppercase text-gray-400 px-3 py-1 tracking-wider">
                      Share Link with Card Preview
                    </div>

                    <button
                      onClick={() => {
                        const url = generateShareUrl(`/product/${product.slug}#checkout`);
                        if (navigator.clipboard) {
                          navigator.clipboard.writeText(url);
                          setCopiedLink(true);
                          setTimeout(() => {
                            setCopiedLink(false);
                            setShareMenuOpen(false);
                          }, 1800);
                        }
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-bold text-gray-800 hover:bg-amber-50 hover:text-[#D98200] rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-600 stroke-[3]" />
                          <span className="text-emerald-700">Ad Link Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 text-gray-500" />
                          <span>Copy Ad Link (Direct to Offer)</span>
                        </>
                      )}
                    </button>

                    <a
                      href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                        `🔥 *${product.name}*\n\n${(product.shortDescription || product.headline || '').slice(0, 140)}\n\n👉 Pay on Delivery & Order Here: ${generateShareUrl(`/product/${product.slug}#checkout`)}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setShareMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs font-bold text-gray-800 hover:bg-emerald-50 hover:text-emerald-700 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4 text-emerald-600" />
                      <span>Share on WhatsApp</span>
                    </a>

                    <a
                      href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
                        generateShareUrl(`/product/${product.slug}`)
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setShareMenuOpen(false)}
                      className="w-full text-left px-3 py-2 text-xs font-bold text-gray-800 hover:bg-blue-50 hover:text-blue-700 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <svg className="w-4 h-4 fill-[#1877F2]" viewBox="0 0 24 24">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                      </svg>
                      <span>Share on Facebook</span>
                    </a>
                  </div>
                )}
              </div>

              <button
                onClick={() => scrollToOrderForm('smooth')}
                className="bg-[#F5A623] hover:bg-[#D98200] text-black font-black text-xs sm:text-sm px-3.5 sm:px-4 py-2 rounded-xl shadow-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>{cfg.headerButtonText || 'Order Now'}</span>
              </button>
            </div>
          </div>

          {/* Mobile Compact Mini Navigation Strip */}
          <nav
            aria-label="Mobile store navigation"
            className="flex md:hidden items-center justify-center gap-3 border-t border-gray-100 mt-2 pt-2 text-[11px] font-bold text-gray-700"
          >
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-amber-50 hover:text-[#D98200] cursor-pointer"
            >
              <Home className="w-3 h-3" />
              <span>Home</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-amber-50 hover:text-[#D98200] cursor-pointer"
            >
              <Store className="w-3 h-3" />
              <span>Shop</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shop', { filter: 'deals' })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-amber-50 hover:text-[#D98200] cursor-pointer"
            >
              <Flame className="w-3 h-3 text-[#F5A623]" />
              <span>Deals</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shop', { filter: 'bundle' })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-amber-50 hover:text-[#D98200] cursor-pointer"
            >
              <Layers className="w-3 h-3 text-purple-600" />
              <span>Bundles</span>
            </button>
          </nav>
        </div>
      </header>

      {/* =========================================================================
          3. MAIN SALES LETTER & CONVERSION CONTAINER (Centered 880px container)
         ========================================================================= */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-8 sm:space-y-12">
        {/* Main Hook & Attention-Grabbing Headline */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-[#B45309] font-black text-[11px] sm:text-xs uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5 text-[#D98200]" />
            <span>{cfg.heroEyebrow || product.categoryName || 'Verified Everyday Essential'}</span>
          </div>

          <h1 className="text-2xl sm:text-4xl lg:text-[42px] font-black text-[#111111] leading-[1.2] tracking-tight">
            {product.headline || product.name}
          </h1>

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
            <div className="flex items-center text-amber-500">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-4 h-4 fill-current" />
              ))}
            </div>
            <span className="font-black text-gray-900 tabular-nums">
              {cfg.ratingText || '4.9 / 5.0'}
            </span>
            <span className="text-gray-500 font-medium">
              {cfg.buyerCountText ||
                `(Over ${product.reviewCount ? product.reviewCount * 30 : '350+'} Verified Nigerian Buyers)`}
            </span>
            <span className="text-emerald-700 font-bold flex items-center gap-1">
              <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[3]" />
              {cfg.stockBadgeText || 'In Stock & Ready to Dispatch'}
            </span>
          </div>
        </div>

        {/* ================= AD CONVERSION QUICK JUMP BANNER + LIVE DTC PRICE ================= */}
        {cfg.showQuickBanner !== false && (
          <div className="bg-gradient-to-r from-amber-50 via-orange-50/80 to-yellow-50 border-2 border-[#F5A623] rounded-2xl p-4 sm:p-5 shadow-xs text-center space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-black text-[#D98200] uppercase tracking-wider">
              <Flame className="w-4 h-4 text-[#D98200] fill-current" />
              <span>
                {cfg.quickBannerTitle ||
                  "TODAY'S DIRECT PROMOTIONAL SALE • 100% PAY ON DELIVERY"}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline justify-center gap-2.5 pt-0.5 tabular-nums">
              <span className="text-2xl sm:text-3xl font-black text-[#111111]">
                {formatNaira(basePrice)}
              </span>
              {isDiscounted && (
                <>
                  <span className="text-sm sm:text-base font-bold text-gray-400 line-through">
                    {formatNaira(product.regularPrice)}
                  </span>
                  <span className="text-xs font-extrabold text-[#B91C1C]">
                    Save {discountPercent}%
                  </span>
                </>
              )}
            </div>

            <p className="text-xs sm:text-sm text-gray-800 font-bold max-w-xl mx-auto leading-relaxed">
              {cfg.quickBannerText ||
                'Ready to claim your discount package? Skip the long text and fill the 60-second delivery form below with ₦0 upfront payment.'}
            </p>
            <div className="pt-0.5">
              <button
                onClick={() => scrollToOrderForm('smooth')}
                className="inline-flex items-center gap-2 bg-[#F5A623] hover:bg-[#D98200] text-black hover:text-white font-black text-xs sm:text-sm px-6 py-2.5 rounded-xl shadow-md transition-all cursor-pointer"
              >
                <span>
                  {cfg.quickBannerButtonText ||
                    'Go Directly to Package Deals & Order Form'}
                </span>
                <ArrowDown className="w-4 h-4 stroke-[3]" />
              </button>
            </div>
          </div>
        )}

        {/* Hero Visual Media Showcase */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border-2 border-gray-200 shadow-md space-y-4">
          <div
            onClick={() => setLightboxImage(selectedImage)}
            className="aspect-square bg-gray-50 rounded-2xl border border-gray-100 overflow-hidden relative group flex items-center justify-center p-2 cursor-zoom-in"
          >
            <img
              src={selectedImage || PRODUCT_IMAGE_FALLBACK}
              alt={product.name}
              loading="eager"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
              }}
              className="w-full h-full object-contain"
            />
            {isDiscounted && (
              <div className="absolute top-3 left-3 bg-[#B91C1C] text-white text-xs sm:text-sm font-black px-3.5 py-1.5 rounded-xl shadow-lg uppercase tracking-wider">
                SAVE {discountPercent}% TODAY
              </div>
            )}
            <div className="absolute bottom-3 inset-x-3 bg-black/75 backdrop-blur-xs text-white text-center py-2 px-3 rounded-xl text-xs font-bold">
              {cfg.heroImageCaption ||
                'Pay on Delivery Available Nationwide • Zero Upfront Risk'}
            </div>
          </div>

          {/* 4-Photo Thumbnail Strip */}
          {images.length > 1 && (
            <div className="grid grid-cols-4 gap-2 sm:gap-3 pt-1">
              {images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedImage(img)}
                  className={`aspect-square rounded-xl border-2 p-1 bg-white overflow-hidden transition-all cursor-pointer ${
                    selectedImage === img
                      ? 'border-[#F5A623] shadow-md ring-2 ring-[#F5A623]/30'
                      : 'border-gray-200 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={img}
                    alt={`${product.name} photo ${idx + 1}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = PRODUCT_IMAGE_FALLBACK;
                    }}
                    className="w-full h-full object-cover rounded-lg"
                  />
                </button>
              ))}
            </div>
          )}

          {/* 3 Trust Seals */}
          {cfg.showTrustSeals !== false && (
            <div className="grid grid-cols-3 gap-2 pt-2 text-[11px] sm:text-xs text-gray-800 font-bold text-center">
              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                <ShieldCheck className="w-5 h-5 text-[#F5A623] mx-auto mb-1" />
                <span>{cfg.trustSeal1 || 'Inspect Before Paying'}</span>
              </div>
              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                <Truck className="w-5 h-5 text-[#F5A623] mx-auto mb-1" />
                <span>{cfg.trustSeal2 || 'Speedy Dispatch'}</span>
              </div>
              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                <RotateCcw className="w-5 h-5 text-[#F5A623] mx-auto mb-1" />
                <span>{cfg.trustSeal3 || '7-Day Replacement'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Custom Sections placed Below Hero */}
        {renderCustomSections('below_hero')}

        {/* ================= MULTI-PLATFORM PRODUCT DEMO VIDEO SECTION (YOUTUBE, FACEBOOK, TIKTOK) ================= */}
        {parsedVideo && (
          <section className="bg-white rounded-3xl p-5 sm:p-7 border border-gray-200 shadow-sm space-y-4">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#B91C1C]">
                <Play className="w-4 h-4 fill-current" />
                <span>{cfg.videoEyebrow || 'Product Video Demonstration'}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-[#111111]">
                {cfg.videoHeading || `Watch ${product.name} In Action`}
              </h2>
              <p className="text-xs sm:text-sm text-gray-600 max-w-lg mx-auto">
                {cfg.videoSubheading ||
                  'See the real quality and performance before placing your Pay-on-Delivery order.'}
              </p>
            </div>

            {parsedVideo.isDirectVideo ? (
              <div className="mx-auto w-full rounded-2xl overflow-hidden bg-black shadow-lg border border-gray-200">
                <video
                  src={parsedVideo.directUrl}
                  controls
                  playsInline
                  preload="metadata"
                  poster={product.mainImage || undefined}
                  className="w-full max-h-[540px] object-contain bg-black"
                >
                  Your browser does not support embedded video playback.
                </video>
              </div>
            ) : parsedVideo.embedUrl ? (
              <div
                className={`mx-auto rounded-2xl overflow-hidden bg-black shadow-lg border border-gray-200 ${
                  parsedVideo.isVertical
                    ? 'max-w-[340px] aspect-[9/16] min-h-[520px]'
                    : 'w-full aspect-video'
                }`}
              >
                <iframe
                  src={parsedVideo.embedUrl}
                  title={`${product.name} ${parsedVideo.platformLabel} Video Demo`}
                  loading="lazy"
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              </div>
            ) : (
              <div className="max-w-md mx-auto bg-[#111111] text-white rounded-2xl p-6 text-center space-y-3 border border-gray-800">
                <div className="w-12 h-12 rounded-full bg-[#F5A623] text-black flex items-center justify-center mx-auto">
                  <Play className="w-6 h-6 fill-current ml-0.5" />
                </div>
                <p className="text-sm font-bold">
                  Watch {product.name} Demo on {parsedVideo.platformLabel}
                </p>
                <a
                  href={parsedVideo.directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 bg-white hover:bg-gray-100 text-black font-black text-xs px-5 py-2.5 rounded-xl transition-colors"
                >
                  <span>Open Video on {parsedVideo.platformLabel}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {!parsedVideo.isDirectVideo &&
              parsedVideo.platform !== 'youtube' &&
              parsedVideo.embedUrl && (
                <div className="text-center">
                  <a
                    href={parsedVideo.directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900"
                  >
                    <span>Having trouble playing? Watch directly on {parsedVideo.platformLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => scrollToOrderForm('smooth')}
                className="inline-flex items-center justify-center gap-2 bg-[#F5A623] hover:bg-[#D98200] text-black font-black text-xs sm:text-sm px-6 py-3 rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                <span>{cfg.videoButtonText || 'Order Now — Pay on Delivery'}</span>
                <ArrowDown className="w-4 h-4 stroke-[3]" />
              </button>
            </div>
          </section>
        )}

        {/* ================= 4-PHOTO VISUAL GALLERY SECTION ================= */}
        {cfg.showGallery !== false && images.length >= 2 && (
          <section className="bg-white rounded-3xl p-5 sm:p-7 border border-gray-200 shadow-sm space-y-4">
            <div className="text-center space-y-1">
              <h2 className="text-lg sm:text-2xl font-black text-[#111111]">
                {cfg.galleryHeading || 'Closer Look: Product Gallery'}
              </h2>
              <p className="text-xs sm:text-sm text-gray-500">
                {cfg.gallerySubheading ||
                  'Tap any photo to inspect every angle and detail up close.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSelectedImage(img);
                    setLightboxImage(img);
                  }}
                  className="group relative aspect-square rounded-2xl overflow-hidden bg-gray-50 border border-gray-200 hover:border-[#F5A623] transition-colors cursor-zoom-in text-left"
                >
                  <img
                    src={img}
                    alt={`${product.name} angle ${idx + 1}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-200"
                  />
                  <span className="absolute bottom-2 left-2 bg-black/70 text-white text-[11px] font-bold px-2.5 py-0.5 rounded-md">
                    Photo {idx + 1}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Custom Sections placed Below Video & Gallery */}
        {renderCustomSections('below_video')}

        {/* WHAT'S INCLUDED IN THIS BUNDLE OFFER (3-4+ PRODUCTS COMBINED) */}
        {isBundleProduct && bundleItemsList.length > 0 && (
          <section className="bg-white rounded-3xl p-5 sm:p-8 border-2 border-purple-200 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-purple-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider text-purple-700 block">
                    Complete Value Combo ({bundleItemsList.length} Products Included)
                  </span>
                  <h2 className="text-lg sm:text-2xl font-black text-gray-900">
                    What You Get Inside This Bundle
                  </h2>
                </div>
              </div>

              {bundleCombinedRetailValue > basePrice && (
                <span className="inline-flex items-center gap-1.5 bg-emerald-100 text-emerald-900 font-black text-xs px-3 py-1.5 rounded-full self-start sm:self-auto">
                  <span>Save {formatNaira(bundleCombinedRetailValue - basePrice)} vs Buying Individually</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {bundleItemsList.map((bItem, bIdx) => (
                <div
                  key={`${bItem.productId}-${bIdx}`}
                  className="flex items-center gap-3 p-3 rounded-2xl bg-purple-50/40 border border-purple-100"
                >
                  <img
                    src={bItem.productImage}
                    alt={bItem.productName}
                    className="w-14 h-14 rounded-xl object-cover bg-white border border-purple-100 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold text-gray-900 line-clamp-2">
                      {bItem.quantity > 1 ? `${bItem.quantity}× ` : ''}
                      {bItem.productName}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      Individual value: <span className="line-through">{formatNaira(bItem.regularPrice * (bItem.quantity || 1))}</span>
                    </p>
                  </div>
                  <span className="text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 px-2 py-1 rounded-lg shrink-0">
                    Included
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Live Urgency Countdown Box */}
        {product.enableTimer !== false && (
          <div className="bg-[#111111] text-white rounded-3xl p-5 sm:p-7 border-2 border-yellow-500 shadow-xl text-center space-y-4">
            <div className="inline-flex items-center gap-2 text-yellow-400 text-xs sm:text-sm font-black uppercase tracking-wider">
              <Clock className="w-4 h-4 text-[#F5A623]" />
              <span>{product.timerHeadline || "🔥 TODAY'S PROMOTIONAL DISCOUNT EXPIRES IN:"}</span>
            </div>

            <div className="flex items-center justify-center gap-2 sm:gap-3 font-mono font-black text-xl sm:text-3xl tabular-nums">
              <div className="bg-[#222222] border border-gray-700 px-3 sm:px-4 py-2 rounded-xl">
                <span>{String(timeLeft.hours).padStart(2, '0')}</span>
                <span className="block text-[9px] sm:text-[10px] font-sans font-bold text-gray-400 uppercase">Hours</span>
              </div>
              <span className="text-yellow-400 font-sans">:</span>
              <div className="bg-[#222222] border border-gray-700 px-3 sm:px-4 py-2 rounded-xl">
                <span>{String(timeLeft.minutes).padStart(2, '0')}</span>
                <span className="block text-[9px] sm:text-[10px] font-sans font-bold text-gray-400 uppercase">Mins</span>
              </div>
              <span className="text-yellow-400 font-sans">:</span>
              <div className="bg-[#222222] border border-gray-700 px-3 sm:px-4 py-2 rounded-xl text-[#F5A623]">
                <span>{String(timeLeft.seconds).padStart(2, '0')}</span>
                <span className="block text-[9px] sm:text-[10px] font-sans font-bold text-gray-400 uppercase">Secs</span>
              </div>
            </div>

            <p className="text-xs text-gray-300">
              {cfg.timerScarcityText || (
                <>
                  ⚠️ <strong>Warning:</strong> Only <strong>{product.stockQuantity || 7} units</strong> remaining in warehouse at this promotional rate. Once sold out, price reverts to regular retail price.
                </>
              )}
            </p>
          </div>
        )}

        {/* Pricing Stack & Big CTA Button */}
        <div className="bg-gradient-to-b from-amber-50 to-orange-50/40 rounded-3xl p-6 sm:p-8 border-2 border-[#F5A623] shadow-md text-center space-y-5">
          <span className="text-xs font-black uppercase text-[#D98200] tracking-widest block">
            {isBundleProduct
              ? 'Special Multi-Item Bundle Offer'
              : cfg.dealEyebrow || 'Special Direct-To-Consumer Deal'}
          </span>

          <div className="flex items-center justify-center gap-3 sm:gap-4 flex-wrap tabular-nums">
            {isDiscounted && (
              <span className="text-lg sm:text-2xl text-gray-400 line-through font-bold">
                {formatNaira(product.regularPrice)}
              </span>
            )}
            <span className="text-3xl sm:text-5xl font-black text-[#B91C1C]">
              {formatNaira(basePrice)}
            </span>
            {isDiscounted && (
              <span className="text-xs sm:text-sm font-black bg-emerald-600 text-white px-3 py-1 rounded-md uppercase">
                Save {formatNaira(product.regularPrice - basePrice)}
              </span>
            )}
          </div>

          <p className="text-xs sm:text-sm text-gray-700 max-w-lg mx-auto font-medium leading-relaxed">
            {product.shortDescription ||
              'Zero advance payment required. Inspect your parcel at your doorstep and pay only when you are 100% satisfied.'}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-lg mx-auto">
            <button
              onClick={() => scrollToOrderForm('smooth')}
              className="w-full bg-[#F5A623] hover:bg-[#D98200] text-black font-black text-base sm:text-lg py-4 px-6 rounded-2xl shadow-xl hover:shadow-2xl transition-all uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transform hover:scale-[1.01] active:scale-[0.98]"
            >
              <span>
                {cfg.dealButtonText || '👉 CLICK HERE TO ORDER NOW'}
              </span>
            </button>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                addToCart(product, activeQuantity);
                setIsCartOpen(true);
              }}
              className="w-full sm:w-auto shrink-0 bg-white hover:bg-gray-100 text-gray-900 border-2 border-gray-900 font-black text-xs sm:text-sm py-4 px-5 rounded-2xl transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Add to Cart</span>
            </button>
          </div>

          {(() => {
            const heroPolicy = evaluateDeliveryPolicy(basePrice, settings, product, orderForm.state);
            return (
              <div
                className={`max-w-lg mx-auto p-3 rounded-xl border text-xs font-bold ${
                  heroPolicy.isEligibleForBoricartDelivery
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-100/70 border-amber-300 text-amber-950'
                }`}
              >
                {heroPolicy.isEligibleForBoricartDelivery
                  ? `🚚 ${heroPolicy.badgeLabel}`
                  : heroPolicy.deliveryFee > 0
                  ? `🚚 Flat Nationwide Delivery: ${formatNaira(heroPolicy.deliveryFee)} • Order ${formatNaira(heroPolicy.threshold)} or above for FREE Delivery!`
                  : `🚚 Nationwide Doorstep Delivery • Order ${formatNaira(heroPolicy.threshold)} or above for FREE Delivery!`}
              </div>
            );
          })()}

          <div className="flex items-center justify-center gap-2 text-xs text-gray-600 font-semibold">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              {cfg.dealSecurityNote ||
                `Guaranteed Safe Shopping • Orders ${formatNaira(settings?.freeDeliveryThreshold ?? FREE_DELIVERY_THRESHOLD)} or above get Free Delivery`}
            </span>
          </div>
        </div>

        {/* Custom Sections placed Below Price Deal Box */}
        {renderCustomSections('below_price')}

        {/* =========================================================================
            4. RELATABLE STORY & PAIN POINTS (Nigerian Direct Response Angle)
           ========================================================================= */}
        {(product.storyText || product.storyHeadline) && (
          <section className="bg-white rounded-3xl p-6 sm:p-10 border border-gray-200 shadow-sm space-y-6">
            <div className="space-y-1 text-center sm:text-left">
              <span className="text-[11px] font-black uppercase text-[#D98200] tracking-widest block">
                {cfg.storyEyebrow || 'The Relatable Story Behind This Innovation'}
              </span>
              <h2 className="text-xl sm:text-3xl font-black text-[#111111] leading-snug">
                {product.storyHeadline || 'How This Simple Tool Is Saving Everyday Nigerians Time, Stress & Money'}
              </h2>
            </div>

            <div className="text-gray-700 text-sm sm:text-base leading-relaxed space-y-4 font-normal whitespace-pre-line border-l-4 border-[#F5A623] pl-4 sm:pl-6 bg-gray-50/70 py-4 rounded-r-2xl">
              {product.storyText}
            </div>

            <div className="text-right">
              <button
                onClick={scrollToOrderForm}
                className="text-xs sm:text-sm font-black text-[#D98200] hover:underline cursor-pointer"
              >
                {cfg.storyCtaText || 'Claim This Solution Today →'}
              </button>
            </div>
          </section>
        )}

        {/* Problem vs Solution Contrast */}
        {(product.problem || product.solution) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {product.problem && (
              <div className="bg-red-50/80 rounded-2xl p-5 border border-red-200 space-y-2">
                <div className="flex items-center gap-2 text-red-700 font-bold text-xs uppercase">
                  <AlertCircle className="w-4 h-4" />
                  <span>{cfg.problemHeading || 'The Problem You Face'}</span>
                </div>
                <p className="text-xs sm:text-sm text-gray-800 leading-relaxed font-medium">
                  {product.problem}
                </p>
              </div>
            )}

            {product.solution && (
              <div className="bg-emerald-50/80 rounded-2xl p-5 border border-emerald-200 space-y-2">
                <div className="flex items-center gap-2 text-emerald-700 font-bold text-xs uppercase">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{cfg.solutionHeading || `How ${product.name} Helps`}</span>
                </div>
                <p className="text-xs sm:text-sm text-gray-800 leading-relaxed font-medium">
                  {product.solution}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Key Features & Benefits */}
        {product.benefits && product.benefits.length > 0 && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-5">
            <h3 className="text-lg sm:text-2xl font-black text-gray-900 text-center">
              {cfg.benefitsHeading || `Why You Need ${product.name} In Your Home`}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
              {product.benefits.map((benefit, bIdx) => (
                <div
                  key={bIdx}
                  className="flex items-start gap-3 p-3.5 bg-gray-50 rounded-xl border border-gray-200"
                >
                  <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 font-bold">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                  <span className="text-xs sm:text-sm font-semibold text-gray-800 leading-tight">
                    {benefit}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Detailed Product Description & Specifications */}
        {product.description && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-4">
            <h3 className="text-lg sm:text-xl font-black text-gray-900">
              {cfg.descriptionHeading || 'Detailed Product Description & Features'}
            </h3>
            <div className="text-xs sm:text-sm text-gray-700 leading-relaxed whitespace-pre-line">
              {product.description}
            </div>

            {product.specifications && (
              <div className="mt-4 pt-4 border-t border-gray-100 space-y-2">
                <h4 className="text-xs font-bold uppercase text-gray-400">
                  {cfg.specificationsHeading || 'Specifications & Box Contents'}
                </h4>
                <div className="text-xs text-gray-600 whitespace-pre-line bg-gray-50 p-3.5 rounded-xl border border-gray-200">
                  {product.specifications}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Custom Sections placed Below Story, Benefits & Specs */}
        {renderCustomSections('below_story')}

        {/* How It Works in 3 Simple Steps */}
        {cfg.showHowItWorks !== false && (
          <div className="bg-[#111111] text-white rounded-3xl p-6 sm:p-8 border border-gray-800 space-y-6 text-center">
            <h3 className="text-lg sm:text-2xl font-black text-white">
              {cfg.howItWorksHeading || 'How It Works in 3 Easy Steps'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
              {howItWorksSteps.map((step, sIdx) => (
                <div
                  key={sIdx}
                  className="p-4 bg-[#222222] rounded-2xl border border-gray-700 space-y-2"
                >
                  <span className="w-8 h-8 rounded-full bg-[#F5A623] text-black font-black text-sm flex items-center justify-center mx-auto tabular-nums">
                    {sIdx + 1}
                  </span>
                  <h4 className="font-bold text-sm text-white">{step.title}</h4>
                  <p className="text-xs text-gray-300">{step.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =========================================================================
            5. VERIFIED CUSTOMER REVIEWS
           ========================================================================= */}
        {cfg.showReviews !== false && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-6">
            <div className="text-center space-y-2">
              <span className="text-[11px] font-black uppercase text-[#D98200] tracking-widest block">
                {cfg.reviewsEyebrow || 'Real Testimonials'}
              </span>
              <h3 className="text-xl sm:text-2xl font-black text-gray-900">
                {cfg.reviewsHeading || 'What Customers Across Nigeria Are Saying'}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {activeReviews.map((rev) => (
                <div
                  key={rev.id}
                  className="bg-gray-50/80 p-4 sm:p-5 rounded-2xl border border-gray-200 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1 text-amber-400">
                      {[...Array(rev.rating || 5)].map((_, i) => (
                        <Star key={i} className="w-3.5 h-3.5 fill-current" />
                      ))}
                    </div>
                    <span className="text-[10px] text-gray-400 font-medium">{rev.date}</span>
                  </div>

                  <p className="text-xs sm:text-sm text-gray-700 italic leading-relaxed">
                    "{rev.comment}"
                  </p>

                  <div className="flex items-center justify-between pt-1 border-t border-gray-200/60 text-xs">
                    <span className="font-bold text-gray-900">{rev.author}</span>
                    <span className="text-emerald-700 font-bold text-[11px] flex items-center gap-1">
                      <UserCheck className="w-3 h-3 text-emerald-600" />
                      {rev.location || 'Verified Buyer'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =========================================================================
            6. OFFICIAL GUARANTEE SEAL
           ========================================================================= */}
        {cfg.showGuarantee !== false && (
          <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-green-50 rounded-3xl p-6 sm:p-8 border-2 border-emerald-300 shadow-sm text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-md">
              <ShieldCheck className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-black text-emerald-950">
              {cfg.guaranteeHeading || 'Our 100% Iron-Clad Cash on Delivery Guarantee'}
            </h3>
            <p className="text-xs sm:text-sm text-emerald-900 max-w-xl mx-auto leading-relaxed">
              {product.guaranteeText ||
                "Do not pay a kobo until the delivery courier brings the parcel to your doorstep and you inspect it with your own eyes. Plus, enjoy our 7-Day Replacement Warranty if there's any factory defect!"}
            </p>
          </div>
        )}

        {/* FAQs Accordion */}
        {cfg.showFaqs !== false && (
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-4">
            <h3 className="text-lg sm:text-xl font-black text-gray-900 text-center">
              {cfg.faqsHeading || 'Frequently Asked Questions'}
            </h3>

            <div className="space-y-2 pt-2">
              {activeFaqs.map((faq, idx) => {
                const isOpen = activeFaq === idx;
                return (
                  <div
                    key={faq.id || idx}
                    className="border border-gray-200 rounded-xl overflow-hidden transition-colors"
                  >
                    <button
                      onClick={() => setActiveFaq(isOpen ? null : idx)}
                      className="w-full p-4 text-left flex items-center justify-between gap-3 bg-gray-50/50 hover:bg-gray-50 cursor-pointer"
                    >
                      <span className="text-xs sm:text-sm font-bold text-gray-900">{faq.question}</span>
                      {isOpen ? <ChevronUp className="w-4 h-4 text-gray-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />}
                    </button>
                    {isOpen && (
                      <div className="p-4 text-xs sm:text-sm text-gray-700 leading-relaxed bg-white border-t border-gray-200">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Sections placed Directly Above Checkout Form */}
        {renderCustomSections('above_checkout')}

        {/* =========================================================================
            7. IN-PAGE CASH ON DELIVERY CHECKOUT FORM (#checkout)
           ========================================================================= */}
        <section
          id="checkout"
          className="bg-[#111111] text-white rounded-3xl p-6 sm:p-10 shadow-2xl border-4 border-[#F5A623] space-y-8 scroll-mt-12"
        >
          <div className="text-center space-y-2">
            <span className="text-xs font-black uppercase text-[#F5A623] tracking-wider inline-block">
              {cfg.checkoutBadge || 'Zero Upfront Payment • Pay on Arrival'}
            </span>
            <h2 className="text-2xl sm:text-4xl font-black text-white">
              {cfg.checkoutHeading || 'Claim Your Order Now'}
            </h2>
            <p className="text-xs sm:text-sm text-gray-300 max-w-lg mx-auto">
              {cfg.checkoutSubheading ||
                'Please fill the 60-second delivery form below accurately. A customer service agent will contact you to dispatch your package.'}
            </p>
          </div>

          {/* Important Notice */}
          {cfg.showImportantNotice !== false && (
            <div className="p-4 bg-red-950/70 border-2 border-red-500 rounded-2xl text-xs text-red-200 space-y-1">
              <div className="flex items-center gap-2 font-black text-red-300 uppercase tracking-wide">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{cfg.importantNoticeTitle || 'Important Delivery Instructions:'}</span>
              </div>
              {cfg.importantNoticeBody ? (
                <p className="leading-relaxed whitespace-pre-line">
                  {cfg.importantNoticeBody}
                </p>
              ) : (
                <p className="leading-relaxed">
                  1. Please ONLY place this order if you are ready to receive your parcel within <strong>1 to 4 business days</strong>.
                  <br />
                  2. Ensure you have the cash or bank transfer ready upon delivery.
                  <br />
                  3. If you will be traveling or unavailable, please do not order now.
                </p>
              )}
            </div>
          )}

          {orderError && (
            <div className="p-3 bg-red-900 border border-red-400 text-white text-xs rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-300" />
              <span>{orderError}</span>
            </div>
          )}

          <form onSubmit={handleQuickOrderSubmit} className="space-y-6">
            {/* Step 1: Direct Quantity for Single/Bundle OR Package Cards for Tiered */}
            {isDirectSingleMode ? (
              <div className="space-y-3">
                <label className="block text-xs font-black uppercase text-[#F5A623] tracking-wider">
                  {isBundleProduct
                    ? 'Step 1: Confirm Your Bundle Quantity *'
                    : 'Step 1: Choose Quantity *'}
                </label>

                <div className="p-4 sm:p-5 rounded-2xl border-2 border-[#F5A623] bg-[#1C1C1C] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={product.mainImage}
                        alt={product.name}
                        className="w-14 h-14 rounded-xl object-cover bg-white border border-gray-700 shrink-0"
                      />
                      <div>
                        <span className="font-extrabold text-sm sm:text-base text-white block">
                          {product.name}
                        </span>
                        <span className="text-xs text-gray-400 block">
                          {isBundleProduct
                            ? `Bundle Combo (${bundleItemsList.length} items) • ${formatNaira(basePrice)} per bundle`
                            : `Single Product Offer • ${formatNaira(basePrice)} each`}
                        </span>
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="flex items-center justify-between sm:justify-end gap-4">
                      <div className="flex items-center bg-[#111111] border border-gray-700 rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="p-2.5 text-gray-300 hover:bg-gray-800 hover:text-white cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="px-4 text-sm font-black text-white tabular-nums">
                          {activeQuantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => q + 1)}
                          className="p-2.5 text-gray-300 hover:bg-gray-800 hover:text-white cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <span className="text-lg sm:text-xl font-black text-[#F5A623] tabular-nums">
                        {formatNaira(itemSubtotal)}
                      </span>
                    </div>
                  </div>

                  {/* Delivery Arrangement Eligibility Notice */}
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                      isFreeDelivery
                        ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-200'
                        : 'bg-amber-950/60 border-amber-500/60 text-amber-200'
                    }`}
                  >
                    <p className="font-bold">
                      {isFreeDelivery
                        ? `✅ ${deliveryPolicy.shortLabel} — Your order is above ${formatNaira(deliveryPolicy.threshold)}!`
                        : `📦 ${deliveryPolicy.shortLabel}`}
                    </p>
                    <p className="text-[11px] leading-relaxed opacity-90">
                      {deliveryPolicy.explanation}
                    </p>
                    {isSelfArrangedDelivery && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => q + 1)}
                          className="px-3 py-1.5 rounded-lg bg-[#F5A623] hover:bg-[#D98200] text-black font-black text-[11px] cursor-pointer"
                        >
                          + Add 1 More Unit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            addToCart(product, activeQuantity);
                            setIsCartOpen(true);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold text-[11px] cursor-pointer"
                        >
                          Add to Cart &amp; Combine Other Items
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-xs font-black uppercase text-[#F5A623] tracking-wider">
                  {cfg.step1Heading || 'Step 1: Choose Your Preferred Package Deal *'}
                </label>

                <div className="space-y-2.5">
                  {packageDeals.map((deal) => {
                    const isSelected = String(selectedPackage) === String(deal.id);
                    const dealPolicy = evaluateDeliveryPolicy(
                      deal.totalPrice,
                      settings,
                      product,
                      orderForm.state
                    );
                    const qualifiesFreeDelivery = dealPolicy.isEligibleForBoricartDelivery;
                    return (
                      <div
                        key={deal.id}
                        onClick={() => handleSelectPackage(deal.id)}
                        className={`p-4 sm:p-5 rounded-2xl border-2 transition-all cursor-pointer relative ${
                          isSelected
                            ? 'bg-[#222222] border-[#F5A623] shadow-xl ring-2 ring-[#F5A623]/40'
                            : 'bg-[#181818] border-gray-800 hover:border-gray-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="packageSelection"
                              checked={isSelected}
                              onChange={() => handleSelectPackage(deal.id)}
                              className="w-4 h-4 text-[#F5A623] focus:ring-[#F5A623] cursor-pointer"
                            />
                            <div>
                              <span className="font-extrabold text-sm sm:text-base text-white block">
                                {deal.title}
                              </span>
                              <span className="text-[11px] text-gray-400 block">
                                {deal.subtext}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            {deal.originalPrice && deal.originalPrice > deal.totalPrice && (
                              <span className="text-xs text-gray-500 line-through block font-semibold">
                                {formatNaira(deal.originalPrice)}
                              </span>
                            )}
                            <span className="text-base sm:text-xl font-black text-[#F5A623] block">
                              {formatNaira(deal.totalPrice)}
                            </span>
                            {qualifiesFreeDelivery ? (
                              <span className="text-[10px] font-black text-emerald-400 block uppercase tracking-wide">
                                + Free Nationwide Doorstep Delivery
                              </span>
                            ) : dealPolicy.deliveryFee > 0 ? (
                              <span className="text-[10px] font-bold text-amber-400 block">
                                + {formatNaira(dealPolicy.deliveryFee)} (Flat Nationwide Delivery)
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-400 block">
                                Nationwide Doorstep Delivery
                              </span>
                            )}
                          </div>
                        </div>

                        {/* DEDICATED FREE GIFT HIGHLIGHT BOX */}
                        {deal.gift && (
                          <div className="mt-3 flex items-center gap-2 bg-gradient-to-r from-emerald-950/80 via-emerald-900/50 to-emerald-950/80 border border-emerald-500/60 text-emerald-300 px-3 py-2 rounded-xl text-xs font-black shadow-inner">
                            <Gift className="w-4 h-4 text-emerald-400 shrink-0 animate-pulse" />
                            <span>🎁 INCLUDED FREE GIFT: {deal.gift}</span>
                          </div>
                        )}

                        {deal.badge && (
                          <span
                            className={`inline-block text-[10px] font-black px-2.5 py-0.5 rounded-full mt-2.5 uppercase tracking-wide ${
                              deal.popular
                                ? 'bg-amber-500/20 text-[#F5A623] border border-amber-500/50'
                                : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/50'
                            }`}
                          >
                            {deal.badge}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 2: Customer Delivery Information */}
            <div className="space-y-4 pt-2">
              <label className="block text-xs font-black uppercase text-[#F5A623] tracking-wider">
                {cfg.step2Heading || 'Step 2: Enter Your Delivery Details *'}
              </label>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">Your Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Babatunde Johnson"
                  value={orderForm.fullName}
                  onChange={(e) => setOrderForm({ ...orderForm, fullName: e.target.value })}
                  className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Phone Number (Active & Reachable) *
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="08012345678"
                    value={orderForm.phone}
                    onChange={(e) => setOrderForm({ ...orderForm, phone: e.target.value })}
                    className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    WhatsApp Number (for dispatch coordination)
                  </label>
                  <input
                    type="tel"
                    placeholder="Same as phone if left empty"
                    value={orderForm.whatsapp}
                    onChange={(e) => setOrderForm({ ...orderForm, whatsapp: e.target.value })}
                    className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">Delivery State (Nationwide) *</label>
                  <select
                    required
                    value={orderForm.state}
                    onChange={(e) => setOrderForm({ ...orderForm, state: e.target.value })}
                    className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                  >
                    <option value="">-- Select Your State (All 36 States + FCT) --</option>
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">City / Town / LGA *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Wuse 2, Port Harcourt, Ikeja, Ibadan, Kano"
                    value={orderForm.city}
                    onChange={(e) => setOrderForm({ ...orderForm, city: e.target.value })}
                    className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Complete Street Address (Include House Number & Nearest Landmark) *
                </label>
                <textarea
                  rows={2}
                  required
                  placeholder="e.g. House 12, Ahmadu Bello Way, Beside Main Plaza (House / Flat No. & Nearest Landmark)"
                  value={orderForm.address}
                  onChange={(e) => setOrderForm({ ...orderForm, address: e.target.value })}
                  className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl p-3.5 text-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  When Do You Want Delivery?
                </label>
                <select
                  value={orderForm.deliveryDay}
                  onChange={(e) => setOrderForm({ ...orderForm, deliveryDay: e.target.value })}
                  className="w-full text-xs sm:text-sm bg-[#222222] border border-gray-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-[#F5A623]"
                >
                  <option value="As soon as possible (1-2 days)">⚡ As soon as possible (1–2 days)</option>
                  <option value="Tomorrow">Tomorrow</option>
                  <option value="Within 3 to 4 days">Within 3 to 4 business days</option>
                  <option value="This Weekend">This Weekend (Saturday/Sunday)</option>
                </select>
              </div>
            </div>

            {/* Order Review Breakdown */}
            <div className="bg-[#1C1C1C] p-5 rounded-2xl border border-gray-800 space-y-2.5 text-xs">
              <div className="flex justify-between text-gray-400">
                <span>{isDirectSingleMode ? 'Selected Item:' : 'Selected Package:'}</span>
                <span className="text-white font-bold">
                  {isDirectSingleMode
                    ? `${product.name} (× ${activeQuantity})`
                    : currentDeal.title}
                </span>
              </div>
              {!isDirectSingleMode && currentDeal.gift && (
                <div className="flex justify-between items-center text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 p-2.5 rounded-xl">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Gift className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Free Gift Included:</span>
                  </span>
                  <span className="font-black text-right">{currentDeal.gift}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-400">
                <span>Order Subtotal:</span>
                <span>{formatNaira(itemSubtotal)}</span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Doorstep Delivery ({orderForm.state || 'Nationwide'}):</span>
                <span className={isFreeDelivery ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                  {isFreeDelivery
                    ? `FREE NATIONWIDE DOORSTEP DELIVERY (> ${formatNaira(deliveryPolicy.threshold)})`
                    : currentDeliveryFee > 0
                    ? `${formatNaira(currentDeliveryFee)} (${orderForm.state ? `${orderForm.state} Rate` : 'Nationwide Rate'})`
                    : 'Nationwide Doorstep Delivery'}
                </span>
              </div>
              <div className="flex justify-between font-black text-base sm:text-lg text-white pt-2.5 border-t border-gray-700">
                <span>Total Amount Payable:</span>
                <span className="text-[#F5A623]">{formatNaira(totalAmountDue)}</span>
              </div>
            </div>

            {/* Optional consent-based abandoned checkout follow-up */}
            <div className="bg-white rounded-2xl p-1">
              <AbandonedRecoveryConsent
                formType="premium_sales"
                customerName={orderForm.fullName}
                phone={orderForm.phone}
                whatsappNumber={orderForm.whatsapp}
                state={orderForm.state}
                productId={product.id}
                productSlug={product.slug}
                productName={product.name}
                packageId={!isDirectSingleMode ? String(currentDeal.id) : undefined}
                packageTitle={!isDirectSingleMode ? currentDeal.title : undefined}
                estimatedValue={totalAmountDue}
              />
            </div>

            {/* Big Action Submit Button */}
            <button
              type="submit"
              disabled={isSubmittingOrder || isOutOfStock}
              className="w-full bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-700 text-black font-black py-4 sm:py-5 px-6 rounded-2xl shadow-2xl transition-all text-base sm:text-xl uppercase tracking-wider cursor-pointer transform hover:scale-[1.01] active:scale-[0.99]"
            >
              {isSubmittingOrder
                ? 'Submitting Order to Dispatch...'
                : cfg.checkoutButtonText || '✅ CONFIRM MY ORDER — PAY ON DELIVERY'}
            </button>
          </form>
        </section>

        {/* Custom Sections placed Below Checkout Form */}
        {renderCustomSections('below_checkout')}

        {/* =========================================================================
            8. MINIMALIST DIRECT-RESPONSE FOOTER (No Header/Footer Leaks)
           ========================================================================= */}
        <footer className="pt-8 border-t border-gray-200 text-center space-y-4 text-xs text-gray-500">
          <div className="flex items-center justify-center gap-2">
            <img
              src="/assets/aistudio/boricart_logo.png"
              alt="BORICART"
              className="h-7 w-auto object-contain opacity-80"
            />
          </div>

          <p className="max-w-md mx-auto text-[11px] leading-relaxed text-gray-400 whitespace-pre-line">
            {cfg.footerDisclaimer ||
              '© 2026 Boricart. All Rights Reserved. Nationwide Delivery Across Nigeria.\nDisclaimer: This site is not a part of Facebook or Meta Inc. Boricart is an independent direct-to-consumer store.'}
          </p>

          <div className="pt-1">
            <a
              href={buildSupportWhatsAppUrl(
                whatsappNumber,
                `Hello Boricart, I have a question about ${product.name}`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-emerald-600 hover:text-emerald-700 font-bold text-xs"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>
                {cfg.footerWhatsappText ||
                  'Need Help Before Ordering? Chat With Us on WhatsApp'}
              </span>
            </a>
          </div>
        </footer>
      </main>

      {/* =========================================================================
          9. SUBTLE RECENT BUYER POPUP (Social Proof Ticker)
         ========================================================================= */}
      {cfg.showRecentBuyerPopup !== false && recentBuyer && (
        <div className="fixed bottom-20 sm:bottom-6 left-4 z-50 bg-[#111111]/95 text-white p-3.5 rounded-2xl shadow-2xl border border-gray-800 flex items-center gap-3 text-xs max-w-xs animate-in fade-in slide-in-from-bottom-2">
          <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-gray-200">
              {recentBuyer.name} from {recentBuyer.city}
            </p>
            <p className="text-[10px] text-gray-400">
              Just ordered {product.name} ({recentBuyer.timeAgo})
            </p>
          </div>
        </div>
      )}

      {/* =========================================================================
          10. FIXED STICKY CONVERSION BAR (Immediately jumps directly to #checkout)
         ========================================================================= */}
      {!isCheckoutVisible && (
        <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t-2 border-[#F5A623] px-4 py-2.5 z-40 shadow-2xl transition-all animate-in fade-in slide-in-from-bottom-2">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <img
                src={selectedImage}
                alt={product.name}
                loading="lazy"
                className="w-10 h-10 rounded-lg object-contain bg-gray-50 border border-gray-200 shrink-0"
              />
              <div className="min-w-0">
                <span className="font-black text-xs sm:text-sm text-gray-900 block truncate">
                  {product.name}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-black text-[#B91C1C] tabular-nums">
                    {formatNaira(totalAmountDue)}
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700">
                    Pay on Delivery
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={() => scrollToOrderForm('smooth')}
              disabled={isOutOfStock}
              className="bg-[#F5A623] hover:bg-[#D98200] disabled:bg-gray-400 text-black font-black py-2.5 sm:py-3 px-4 sm:px-6 rounded-xl text-xs sm:text-sm uppercase tracking-wider shadow-md text-center cursor-pointer shrink-0 flex items-center gap-1.5"
            >
              <span>
                {isOutOfStock
                  ? 'Sold Out'
                  : cfg.stickyButtonText || 'Order Now • Pay on Arrival'}
              </span>
              <ArrowDown className="w-3.5 h-3.5 stroke-[3]" />
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close full image preview"
            className="absolute top-4 right-4 p-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxImage}
            alt={product.name}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl bg-white p-1"
          />
        </div>
      )}
    </div>
  );
};
