import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Headphones,
  Info,
  MessageCircle,
  Package,
  PenTool,
  Phone,
  Play,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type { Product } from '../../types';
import {
  type PremiumBundleOfferSpec,
  isBundleFullPodEligible,
  isBundlePreferredDispatchHub,
  resolveVerifiedBundleMedia,
} from '../../data/premiumBundles';
import { NIGERIAN_STATES } from '../../data/initialCatalog';
import { parseVideoUrl } from '../../utils/videoEmbed';
import {
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_TEL_HREF,
  SUPPORT_WHATSAPP_NUMBER,
  buildSupportWhatsAppUrl,
} from '../../constants/supportConfig';

interface BundleOrderReceipt {
  orderNumber: string;
  totalAmount: number;
  deliveryFee: number;
  paymentTerm: 'cod_full' | 'deposit_required';
  dispatchConfirmationRequired?: boolean;
  dispatchFeasibilityNote?: string;
  packageLabel: string;
  duplicate: boolean;
  lookupToken?: string;
  testMode: boolean;
}

interface PremiumBundleLandingTemplateProps {
  offer: PremiumBundleOfferSpec;
  catalogProducts?: Product[];
  onNavigate: (page: string, params?: Record<string, any>) => void;
  /** True when running in dev preview or server reports testMode/liveDataBlocked. */
  testMode?: boolean;
  liveDataBlocked?: boolean;
  /** Optional override for WhatsApp support number. */
  whatsappNumber?: string;
}

function formatNgn(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

function createIdempotencyKey(slug: string): string {
  const bytes = new Uint8Array(8);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `nb-${slug}-${Date.now()}-${hex}`;
}

function normalizePhoneDigits(val: string): string {
  return (val || '').replace(/\D/g, '');
}

/**
 * Honest, compact editorial product spec panel rendered ONLY when no verified
 * photography exists in catalogProducts or the bundle registry. Never fabricates
 * synthetic product photography or fake before/after imagery.
 */
const HonestProductSpecSummary: React.FC<{
  offer: PremiumBundleOfferSpec;
  selectedPriceNgn: number;
  selectedUnitsLabel: string;
}> = ({ offer, selectedPriceNgn, selectedUnitsLabel }) => (
  <div className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-6 sm:p-8 flex flex-col justify-between gap-6">
    <div className="flex items-center justify-between gap-3">
      <img
        src="/assets/aistudio/boricart_logo.png"
        alt="Boricart"
        referrerPolicy="no-referrer"
        className="h-7 w-auto object-contain"
      />
      <span className="text-xs font-semibold text-neutral-600 tabular-nums">
        {selectedUnitsLabel}
      </span>
    </div>

    <div className="space-y-4 py-2">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#111111] text-[#F5A623] flex items-center justify-center shrink-0">
          <Package className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-[#111111]">{offer.name}</p>
          <p className="text-xs text-neutral-600">
            Selected bundle: <strong className="text-[#111111] tabular-nums">{formatNgn(selectedPriceNgn)}</strong> · Free nationwide delivery (₦0)
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-2">
        {offer.packages.map((pkg) => (
          <div
            key={pkg.id}
            className="rounded-xl bg-white border border-neutral-200 p-3 text-center"
          >
            <p className="text-xs font-semibold text-neutral-600 tabular-nums">
              {pkg.unitsCount} {offer.unitNoun}
            </p>
            <p className="text-sm font-bold text-[#111111] tabular-nums mt-0.5">
              {formatNgn(pkg.priceNgn)}
            </p>
          </div>
        ))}
      </div>
    </div>

    <div className="border-t border-neutral-200 pt-3.5 text-xs text-neutral-500 leading-relaxed">
      {offer.emptyMediaNotice}
    </div>
  </div>
);

export const PremiumBundleLandingTemplate: React.FC<PremiumBundleLandingTemplateProps> = ({
  offer,
  catalogProducts = [],
  onNavigate,
  testMode = false,
  liveDataBlocked = false,
  whatsappNumber = SUPPORT_WHATSAPP_NUMBER,
}) => {
  const defaultPkg =
    offer.packages.find((p) => p.recommended) || offer.packages[0];

  const [selectedPkgId, setSelectedPkgId] = useState<string>(defaultPkg.id);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappInput, setWhatsappInput] = useState('');
  const [stateVal, setStateVal] = useState('');
  const [city, setCity] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [honeypot, setHoneypot] = useState('');

  // Optional unchecked explicit consent for abandoned-cart recovery
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentStatus, setConsentStatus] = useState<string>('');
  const [savedLeadId, setSavedLeadId] = useState<string | null>(null);
  const [savedOptOutToken, setSavedOptOutToken] = useState<string | null>(null);
  const [optingOut, setOptingOut] = useState(false);
  const lastCapturedKeyRef = useRef<string>('');
  const debounceTimerRef = useRef<number | null>(null);

  // Idempotency key kept strictly in page memory (never localStorage/sessionStorage)
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey(offer.slug));

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BundleOrderReceipt | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [isFormInView, setIsFormInView] = useState(false);

  const selectedPkg = useMemo(
    () => offer.packages.find((p) => p.id === selectedPkgId) || defaultPkg,
    [offer.packages, selectedPkgId, defaultPkg]
  );

  const verifiedMedia = useMemo(
    () => resolveVerifiedBundleMedia(offer, catalogProducts),
    [offer, catalogProducts]
  );

  const parsedVideo = useMemo(
    () => (verifiedMedia.videoUrl ? parseVideoUrl(verifiedMedia.videoUrl) : null),
    [verifiedMedia.videoUrl]
  );

  const isFullPod = stateVal ? isBundleFullPodEligible(offer, stateVal, city) : null;
  const isPreferredHub = stateVal ? isBundlePreferredDispatchHub(stateVal, city) : null;

  const scrollToElement = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Auto-hide sticky bottom checkout bar when checkout form is visible
  useEffect(() => {
    const el = document.getElementById('bundle-order-form');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsFormInView(entry.isIntersecting),
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [offer.slug, receipt]);

  // Reset image index cleanly if catalog images change
  useEffect(() => {
    setActiveImageIdx(0);
  }, [offer.slug, verifiedMedia.images.length]);

  // Capture abandoned-cart recovery ONLY after explicit unchecked opt-in consent
  useEffect(() => {
    if (receipt || !consentChecked || liveDataBlocked) return;
    const digits = normalizePhoneDigits(phone);
    if (digits.length < 10 || digits.length > 15) return;

    const captureKey = `${digits}|${selectedPkg.id}|${stateVal}|${customerName.trim()}`;
    if (captureKey === lastCapturedKeyRef.current) return;

    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(async () => {
      try {
        lastCapturedKeyRef.current = captureKey;
        const params = new URLSearchParams(window.location.search || '');
        const res = await fetch('/api/abandoned-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentGiven: true,
            sourceDomain: offer.sourceDomain,
            formType: 'premium_sales',
            productId: offer.id,
            productSlug: offer.slug,
            productName: offer.name,
            offerSlug: offer.slug,
            crmSourceTag: offer.crmSourceTag,
            packageId: selectedPkg.id,
            packageTitle: selectedPkg.label,
            estimatedValue: selectedPkg.priceNgn,
            customerName: customerName.trim(),
            phone: phone.trim(),
            whatsappNumber: whatsappInput.trim() || undefined,
            state: stateVal || undefined,
            utmSource: params.get('utm_source') || undefined,
            utmMedium: params.get('utm_medium') || undefined,
            utmCampaign: params.get('utm_campaign') || undefined,
            utmContent: params.get('utm_content') || undefined,
            fbclid: params.get('fbclid') || undefined,
            ttclid: params.get('ttclid') || undefined,
            gclid: params.get('gclid') || undefined,
          }),
        });
        const json = await res.json();
        if (res.ok && json?.success) {
          setSavedLeadId(json.leadId || null);
          setSavedOptOutToken(json.optOutToken || null);
          setConsentStatus(
            testMode
              ? 'Test recovery contact saved in dev storage. You can opt out anytime.'
              : 'Saved with your permission. You can opt out anytime.'
          );
        } else {
          lastCapturedKeyRef.current = '';
        }
      } catch {
        lastCapturedKeyRef.current = '';
      }
    }, 900);

    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    };
  }, [
    consentChecked,
    phone,
    whatsappInput,
    customerName,
    stateVal,
    selectedPkg.id,
    selectedPkg.label,
    selectedPkg.priceNgn,
    offer.id,
    offer.slug,
    offer.name,
    offer.sourceDomain,
    receipt,
    liveDataBlocked,
    testMode,
  ]);

  const handleOptOut = async () => {
    if (!savedLeadId || !savedOptOutToken) {
      setConsentChecked(false);
      setConsentStatus('');
      return;
    }
    setOptingOut(true);
    try {
      const res = await fetch('/api/abandoned-leads/opt-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: savedLeadId,
          optOutToken: savedOptOutToken,
        }),
      });
      const json = await res.json();
      if (res.ok && json?.optedOut) {
        setSavedLeadId(null);
        setSavedOptOutToken(null);
        setConsentChecked(false);
        lastCapturedKeyRef.current = '';
        setConsentStatus('Opted out. Your follow-up number has been removed.');
      } else {
        setConsentStatus('Could not process opt-out right now. Please retry.');
      }
    } catch {
      setConsentStatus('Connection issue while opting out. Please retry.');
    } finally {
      setOptingOut(false);
    }
  };

  const handleSelectPackage = (pkgId: string, scrollToCheckout = false) => {
    setSelectedPkgId(pkgId);
    if (scrollToCheckout) {
      scrollToElement('bundle-order-form');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || receipt) return;
    setErrorMsg(null);

    if (liveDataBlocked) {
      setErrorMsg('Live bundle orders are currently blocked pending verified Firestore staging approval.');
      return;
    }
    if (honeypot.trim().length > 0) {
      setErrorMsg('Submission rejected.');
      return;
    }
    if (customerName.trim().length < 3) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (normalizePhoneDigits(phone).length < 10) {
      setErrorMsg('Please enter a valid Nigerian phone number.');
      return;
    }
    if (!stateVal) {
      setErrorMsg('Please select your delivery state.');
      return;
    }
    if (city.trim().length < 2) {
      setErrorMsg('Please enter your city or LGA.');
      return;
    }
    if (deliveryAddress.trim().length < 8) {
      setErrorMsg('Please enter your full street delivery address.');
      return;
    }

    setSubmitting(true);
    try {
      const params = new URLSearchParams(window.location.search || '');
      const res = await fetch(`/api/offers/${encodeURIComponent(offer.slug)}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          packageId: selectedPkg.id,
          expectedPriceNgn: selectedPkg.priceNgn,
          currency: offer.currency,
          customerName: customerName.trim(),
          phone: phone.trim(),
          whatsappNumber: whatsappInput.trim() || undefined,
          state: stateVal,
          city: city.trim(),
          deliveryAddress: deliveryAddress.trim(),
          website_url: honeypot,
          utmSource: params.get('utm_source') || undefined,
          utmMedium: params.get('utm_medium') || undefined,
          utmCampaign: params.get('utm_campaign') || undefined,
          utmContent: params.get('utm_content') || undefined,
          fbclid: params.get('fbclid') || undefined,
          ttclid: params.get('ttclid') || undefined,
          gclid: params.get('gclid') || undefined,
        }),
      });
      const json = await res.json();

      // Thank-you screen ONLY after confirmed persisted 201 or 200 duplicate success.
      if (
        res.ok &&
        json?.success === true &&
        json?.durable === true &&
        json?.order &&
        (res.status === 201 || (res.status === 200 && json?.duplicate === true))
      ) {
        if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
        setSavedLeadId(null);
        setSavedOptOutToken(null);
        setReceipt({
          orderNumber: String(json.order.orderNumber || ''),
          totalAmount: Number(json.order.totalAmount || selectedPkg.priceNgn),
          deliveryFee: Number(json.order.deliveryFee ?? 0),
          paymentTerm:
            json.order.paymentTerm === 'deposit_required' ? 'deposit_required' : 'cod_full',
          dispatchConfirmationRequired: Boolean(json.order.dispatchConfirmationRequired),
          dispatchFeasibilityNote:
            typeof json.order.dispatchFeasibilityNote === 'string'
              ? json.order.dispatchFeasibilityNote
              : undefined,
          packageLabel: selectedPkg.label,
          duplicate: Boolean(json.duplicate),
          lookupToken: json.lookupToken,
          testMode: Boolean(json.testMode ?? testMode),
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      setErrorMsg(
        json?.error ||
          'We could not confirm your order yet. Please tap Place Order to retry safely.'
      );
    } catch {
      setErrorMsg(
        'Connection error. Your order reference is preserved so tapping Place Order again will not duplicate your order.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const supportWaUrl = buildSupportWhatsAppUrl(
    whatsappNumber,
    `Hello Boricart Support, I have a question about ${offer.name}.`
  );

  return (
    <div className="min-h-screen bg-white text-[#111111] pb-24 lg:pb-14">
      {/* 1. Slim Sticky Top Offer Bar */}
      <div className="sticky top-0 z-40 bg-[#111111] text-white border-b border-neutral-800">
        <div className="max-w-5xl mx-auto px-4 h-10 flex items-center justify-between gap-3 text-[11px] sm:text-xs font-semibold">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="whitespace-nowrap text-[#F5A623]">FREE DELIVERY</span>
            <span aria-hidden="true" className="text-neutral-600">|</span>
            <span className="truncate text-neutral-200">
              {offer.topStripPaymentText}
            </span>
          </div>
          {!receipt && (
            <button
              type="button"
              onClick={() => scrollToElement('bundle-order-form')}
              className="whitespace-nowrap shrink-0 bg-[#F5A623] hover:bg-[#D98200] text-[#111111] px-3 py-1 rounded-full text-[11px] font-bold tracking-wide transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F5A623]"
            >
              ORDER NOW
            </button>
          )}
        </div>
      </div>

      {/* Non-sticky Development Synthetic Mode Banner (never appears in live production) */}
      {(testMode || offer.status === 'preview_draft') && (
        <div className="bg-[#F5A623] text-[#111111] border-b border-amber-500">
          <div className="max-w-5xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
            <span>
              {offer.previewNoticeText ||
                'Development synthetic mode · Isolated test storage only — live orders, pixels, and messages are disabled.'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate(offer.devRunnerRoute || 'dev-quickwipe-native')}
              className="underline underline-offset-2 font-bold whitespace-nowrap cursor-pointer"
            >
              Open native test runner
            </button>
          </div>
        </div>
      )}

      {/* Clean Sub-Navigation Bar */}
      <header className="max-w-5xl mx-auto px-4 pt-4 pb-3 flex items-center justify-between gap-4 border-b border-neutral-100">
        <button
          type="button"
          onClick={() => onNavigate('shop', { filter: 'bundle' })}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-[#111111] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Bundle Offers
        </button>

        <div className="flex items-center gap-4 text-xs text-neutral-600 shrink-0">
          <a
            href={SUPPORT_TEL_HREF}
            className="hidden sm:inline-flex items-center gap-1.5 font-semibold text-[#111111] hover:text-[#D98200] whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5" />
            <span className="tabular-nums">{SUPPORT_PHONE_DISPLAY}</span>
          </a>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display font-bold text-[#111111] hover:text-[#D98200] whitespace-nowrap cursor-pointer"
          >
            Boricart
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 sm:pt-10 space-y-12 sm:space-y-16">
        {receipt ? (
          /* Confirmation Receipt State (shown ONLY after confirmed durable 201 / 200 duplicate) */
          <section className="max-w-2xl mx-auto my-6 border border-neutral-200 bg-white rounded-2xl p-6 sm:p-10 space-y-6">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-7 h-7 text-[#111111] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-neutral-500">
                  {receipt.testMode ? 'Test order recorded (do not fulfil)' : 'Order confirmed'}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111111]">
                  Thank you — {receipt.orderNumber}
                </h1>
                {receipt.duplicate && (
                  <p className="text-xs text-neutral-600">
                    This request matched your existing order reference. No duplicate order was created.
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-b border-neutral-200 py-5 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-neutral-600">Selected bundle</span>
                <span className="font-semibold text-[#111111]">{receipt.packageLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-neutral-600">Nationwide delivery fee</span>
                <span className="font-semibold tabular-nums text-[#111111]">
                  {receipt.deliveryFee === 0 ? 'FREE (₦0)' : formatNgn(receipt.deliveryFee)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 pt-2 border-t border-neutral-100">
                <span className="font-semibold text-[#111111]">Order total</span>
                <span className="text-lg font-bold tabular-nums text-[#111111]">
                  {formatNgn(receipt.totalAmount)}
                </span>
              </div>
            </div>

            <div className="bg-[#FAF9F6] rounded-xl p-4 text-xs leading-relaxed text-neutral-700 space-y-1.5 border border-neutral-200">
              <p className="font-semibold text-[#111111]">Next steps &amp; payment terms</p>
              {offer.paymentPolicyMode === 'nationwide_pod_confirm_all' ? (
                <p>
                  Nationwide Payment on Delivery applies with free doorstep delivery (₦0). Our
                  support desk will call you to confirm stock availability and your exact delivery
                  address before dispatch. You pay {formatNgn(receipt.totalAmount)} after inspecting
                  your parcel on delivery.
                </p>
              ) : offer.paymentPolicyMode === 'sp6_nationwide_pod_confirm' ? (
                receipt.dispatchConfirmationRequired ? (
                  <p>
                    Nationwide Payment on Delivery applies (no deposit required). Because your
                    address is outside our preferred dispatch hubs (Lagos, FCT - Abuja, or Port
                    Harcourt), our dispatch agent will contact you directly to confirm delivery
                    feasibility before shipping. You pay {formatNgn(receipt.totalAmount)} after
                    inspecting your parcel on delivery.
                  </p>
                ) : (
                  <p>
                    Nationwide Payment on Delivery applies for your preferred dispatch hub (no
                    deposit required). Our agent will call to confirm your delivery window, and you
                    pay {formatNgn(receipt.totalAmount)} after inspecting your sealed parcel on
                    delivery.
                  </p>
                )
              ) : receipt.paymentTerm === 'deposit_required' ? (
                <p>
                  Our dispatch confirmation desk will call you shortly. A commitment deposit is
                  required before dispatch for your delivery location; our team confirms the exact
                  deposit amount with you directly before shipping. Nothing is charged online.
                </p>
              ) : (
                <p>
                  Full Pay on Delivery applies to your location. Our agent will call to confirm
                  dispatch, and you pay {formatNgn(receipt.totalAmount)} after inspecting your parcel
                  on delivery.
                </p>
              )}
              <p className="text-neutral-500">
                Payment status stays unpaid until payment is received and verified. Need help? Call
                or WhatsApp <span className="font-semibold text-[#111111] tabular-nums">{SUPPORT_PHONE_DISPLAY}</span>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="px-5 py-3 rounded-xl bg-[#111111] text-white text-sm font-semibold hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                Return to Boricart
              </button>
              <button
                type="button"
                onClick={() => onNavigate('shop', { filter: 'single' })}
                className="px-5 py-3 rounded-xl border border-neutral-300 text-[#111111] text-sm font-semibold hover:bg-neutral-50 transition-colors cursor-pointer"
              >
                Browse Single Offers
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* =====================================================================
                2. HERO: PRODUCT-SPECIFIC BENEFIT HEADLINE + VERIFIED MEDIA + CTA
               ===================================================================== */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <div className="lg:col-span-6 space-y-5">
                <p className="text-xs font-semibold text-[#B45309]">{offer.eyebrow}</p>
                <h1
                  className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[#111111] leading-[1.12]"
                  style={{ textWrap: 'balance' }}
                >
                  {offer.headline}
                </h1>
                <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-xl">
                  {offer.subheadline}
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600">
                  <span className="font-bold text-[#111111] tabular-nums">
                    {offer.heroPriceSummaryLabel ||
                      `From ${formatNgn(Math.min(...offer.packages.map((p) => p.priceNgn)))}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Free nationwide delivery</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {offer.paymentPolicyMode === 'nationwide_pod_confirm_all'
                      ? 'Pay on delivery (address & stock confirmed first)'
                      : '7-day replacement protection'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => scrollToElement('bundle-order-form')}
                    className="h-12 px-6 rounded-xl bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111]"
                  >
                    <span>Order Now — Free Delivery</span>
                    <ArrowDown className="w-4 h-4 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToElement('bundle-packages')}
                    className="h-12 px-5 rounded-xl border border-neutral-300 hover:border-[#111111] text-[#111111] text-sm font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {offer.unitNoun === 'Kits'
                      ? 'Select 1, 2, or 3 Kits'
                      : `Compare ${offer.unitNoun === 'Tubes' ? 'Bundle' : 'Pack'} Sizes`}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                {verifiedMedia.hasPhotography ? (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage(verifiedMedia.images[activeImageIdx]?.src || null)
                      }
                      className="w-full aspect-[4/3] rounded-2xl overflow-hidden border border-neutral-200 bg-[#FAF9F6] cursor-zoom-in block"
                    >
                      <img
                        src={verifiedMedia.images[activeImageIdx]?.src}
                        alt={verifiedMedia.images[activeImageIdx]?.alt || offer.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </button>
                    {verifiedMedia.images.length > 1 && (
                      <div className="grid grid-cols-4 gap-2.5">
                        {verifiedMedia.images.slice(0, 4).map((img, idx) => (
                          <button
                            key={img.src}
                            type="button"
                            onClick={() => setActiveImageIdx(idx)}
                            className={`aspect-square rounded-xl overflow-hidden border bg-white p-1 cursor-pointer transition-colors ${
                              idx === activeImageIdx
                                ? 'border-[#111111]'
                                : 'border-neutral-200 opacity-75 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={img.src}
                              alt={img.alt}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover rounded-lg"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : offer.conceptIllustrations && offer.conceptIllustrations.length > 0 ? (
                  <div className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2 bg-[#111111] text-[#F5A623] rounded-xl px-3.5 py-2 text-[11px] font-bold tracking-wide">
                      <span className="inline-flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 shrink-0" />
                        CONCEPT ILLUSTRATION · PENDING GENUINE OWNER PHOTOS
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {offer.conceptIllustrations.map((item) => (
                        <div
                          key={item.src}
                          className="rounded-xl border border-neutral-200 bg-white overflow-hidden flex flex-col"
                        >
                          <button
                            type="button"
                            onClick={() => setLightboxImage(item.src)}
                            className="aspect-[4/3] w-full bg-[#FAF9F6] overflow-hidden cursor-zoom-in block relative"
                          >
                            <img
                              src={item.src}
                              alt={item.alt}
                              className="w-full h-full object-cover"
                            />
                          </button>
                          <div className="p-3 space-y-1">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#B45309]">
                              {item.label}
                            </p>
                            <p className="text-xs font-bold text-[#111111]">{item.title}</p>
                            <p className="text-[11px] text-neutral-600 leading-relaxed">
                              {item.note}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-neutral-600 leading-relaxed border-t border-neutral-200 pt-2.5">
                      {offer.emptyMediaNotice}
                    </p>
                  </div>
                ) : (
                  <HonestProductSpecSummary
                    offer={offer}
                    selectedPriceNgn={selectedPkg.priceNgn}
                    selectedUnitsLabel={selectedPkg.unitsLabel}
                  />
                )}
              </div>
            </section>

            {/* =====================================================================
                2B. TWO WAYS PRACTICE & PARENT GUIDANCE (WHEN SPECIFIED BY OFFER)
               ===================================================================== */}
            {offer.twoWaysPractice && (
              <section className="space-y-6 border-t border-neutral-200 pt-10">
                <div className="max-w-2xl space-y-1.5">
                  <p className="text-xs font-semibold text-[#B45309]">Included 2-in-1 workflow</p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111]">
                    {offer.twoWaysPractice.heading}
                  </h2>
                  <p className="text-sm text-neutral-600 leading-relaxed">
                    {offer.twoWaysPractice.subheading}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {offer.twoWaysPractice.cards.map((card, idx) => {
                    const isListen = idx === 0;
                    return (
                      <div
                        key={card.title}
                        className={`rounded-2xl border p-6 space-y-4 ${
                          isListen
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-[#FFFBEB] text-[#111111] border-[#F5A623]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span
                            className={`text-xs font-bold tracking-wide uppercase ${
                              isListen ? 'text-[#F5A623]' : 'text-[#B45309]'
                            }`}
                          >
                            {card.tag}
                          </span>
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                              isListen
                                ? 'bg-[#F5A623] text-[#111111]'
                                : 'bg-[#111111] text-[#F5A623]'
                            }`}
                          >
                            {isListen ? (
                              <Headphones className="w-4 h-4" />
                            ) : (
                              <PenTool className="w-4 h-4" />
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <h3 className="font-display text-xl font-bold">{card.title}</h3>
                          <p
                            className={`text-xs sm:text-sm leading-relaxed ${
                              isListen ? 'text-neutral-300' : 'text-neutral-700'
                            }`}
                          >
                            {card.summary}
                          </p>
                        </div>

                        <ul className="space-y-2 pt-1 text-xs">
                          {card.points.map((pt) => (
                            <li key={pt} className="flex items-start gap-2">
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                  isListen ? 'text-[#F5A623]' : 'text-[#111111]'
                                }`}
                              />
                              <span className={isListen ? 'text-neutral-200' : 'text-neutral-800'}>
                                {pt}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {(offer.parentGuidedSection || offer.pendingSpecsDisclosure) && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 border-t border-neutral-200 pt-10">
                {offer.parentGuidedSection && (
                  <div className="lg:col-span-7 rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-6 space-y-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#111111] text-[#F5A623] flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                      </div>
                      <h2 className="font-display text-xl font-bold text-[#111111]">
                        {offer.parentGuidedSection.heading}
                      </h2>
                    </div>
                    <p className="text-sm text-neutral-700 leading-relaxed">
                      {offer.parentGuidedSection.intro}
                    </p>
                    <ul className="space-y-2 text-xs text-neutral-700">
                      {offer.parentGuidedSection.points.map((pt) => (
                        <li key={pt} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {offer.pendingSpecsDisclosure && (
                  <div className="lg:col-span-5 rounded-2xl border border-amber-300 bg-[#FFFBEB] p-6 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                      <h3 className="text-sm font-bold text-[#111111]">
                        {offer.pendingSpecsDisclosure.title}
                      </h3>
                    </div>
                    <ul className="space-y-1.5 text-xs text-neutral-700 pl-1">
                      {offer.pendingSpecsDisclosure.items.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <span aria-hidden="true" className="font-bold text-[#B45309]">·</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs font-semibold text-[#111111] border-t border-amber-200 pt-2.5 leading-relaxed">
                      {offer.pendingSpecsDisclosure.note}
                    </p>
                  </div>
                )}
              </section>
            )}

            {/* =====================================================================
                3. CONCISE PROBLEM & PRACTICAL BENEFIT SECTION
               ===================================================================== */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch border-t border-neutral-200 pt-10">
              <div className="lg:col-span-5 rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-6 sm:p-7 space-y-4">
                <p className="text-xs font-semibold text-neutral-500">The everyday frustration</p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111111] leading-snug">
                  {offer.problemHeading}
                </h2>
                <ul className="space-y-3 text-sm text-neutral-700 leading-relaxed pt-1">
                  {offer.problemPoints.map((point) => (
                    <li key={point} className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-1" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-neutral-200 bg-white p-6 sm:p-7 space-y-5">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#B45309]">Practical solution</p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111111] leading-snug">
                    {offer.solutionHeading}
                  </h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {offer.benefits.map((b) => (
                    <div
                      key={b.title}
                      className="rounded-xl border border-neutral-200 p-4 space-y-1.5 bg-[#FAF9F6]/60"
                    >
                      <div className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                        <h3 className="text-sm font-bold text-[#111111]">{b.title}</h3>
                      </div>
                      <p className="text-xs text-neutral-600 leading-relaxed pl-6">
                        {b.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* =====================================================================
                4. VERIFIED PRODUCT HOW-TO / USE-CASE GALLERY & DEMO VIDEO
                   (Video rendered ONLY if approved URL exists; gallery photos ONLY
                    when verified assets exist — never shows manufactured photos)
               ===================================================================== */}
            <section className="space-y-6 border-t border-neutral-200 pt-10">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-neutral-500">Quick daily routine</p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111]">
                    How to use {offer.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => scrollToElement('bundle-packages')}
                  className="text-xs font-semibold text-[#111111] hover:text-[#D98200] underline underline-offset-4 cursor-pointer"
                >
                  Choose your bundle tier
                </button>
              </div>

              {parsedVideo && (
                <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-6 space-y-3">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#111111]">
                    <Play className="w-4 h-4 text-[#F5A623] fill-current" />
                    <span>Verified product demonstration</span>
                  </div>
                  {parsedVideo.isDirectVideo ? (
                    <div className="rounded-xl overflow-hidden bg-black border border-neutral-200">
                      <video
                        src={parsedVideo.directUrl}
                        controls
                        playsInline
                        preload="metadata"
                        poster={verifiedMedia.images[0]?.src}
                        className="w-full max-h-[500px] object-contain"
                      >
                        Your browser does not support video playback.
                      </video>
                    </div>
                  ) : parsedVideo.embedUrl ? (
                    <div
                      className={`mx-auto rounded-xl overflow-hidden bg-black border border-neutral-200 ${
                        parsedVideo.isVertical
                          ? 'max-w-[340px] aspect-[9/16] min-h-[480px]'
                          : 'w-full aspect-video'
                      }`}
                    >
                      <iframe
                        src={parsedVideo.embedUrl}
                        title={`${offer.name} demo video`}
                        loading="lazy"
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <a
                      href={parsedVideo.directUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-neutral-300 text-xs font-semibold hover:bg-neutral-50"
                    >
                      <span>Open verified demonstration on {parsedVideo.platformLabel}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              {verifiedMedia.images.length >= 2 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                  {verifiedMedia.images.slice(0, 4).map((img, idx) => (
                    <button
                      key={`${img.src}-${idx}`}
                      type="button"
                      onClick={() => setLightboxImage(img.src)}
                      className="aspect-square rounded-2xl overflow-hidden border border-neutral-200 bg-[#FAF9F6] hover:border-[#111111] transition-colors cursor-zoom-in"
                    >
                      <img
                        src={img.src}
                        alt={img.alt || `${offer.name} use-case view ${idx + 1}`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {offer.howToUse.map((step, idx) => (
                  <li
                    key={step}
                    className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2.5"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#111111] text-[#F5A623] text-xs font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <p className="text-sm text-neutral-800 leading-relaxed">{step}</p>
                  </li>
                ))}
              </ol>
            </section>

            {/* =====================================================================
                5. DEDICATED SELECTABLE PACKAGE CARDS (HIGHEST -> LOWEST)
                   Synchronized with CRM order form & sticky mobile checkout bar
               ===================================================================== */}
            <section
              id="bundle-packages"
              className="space-y-6 border-t border-neutral-200 pt-10 scroll-mt-14"
            >
              <div className="max-w-2xl space-y-1.5">
                <p className="text-xs font-semibold text-[#B45309]">
                  Free Nationwide Bundle Delivery Included (₦0 Shipping)
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111]">
                  {offer.packageSectionTitle || 'Choose your bundle package'}
                </h2>
                <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                  {offer.packageSectionSubtitle ||
                    'Select a package below to pre-fill the order form. All tiers include free nationwide delivery across Nigeria’s 36 states & FCT Abuja.'}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {offer.packages.map((pkg) => {
                  const active = pkg.id === selectedPkg.id;
                  return (
                    <div
                      key={pkg.id}
                      onClick={() => handleSelectPackage(pkg.id, false)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectPackage(pkg.id, false);
                        }
                      }}
                      className={`rounded-2xl p-6 flex flex-col justify-between gap-5 cursor-pointer transition-all ${
                        active
                          ? 'border-2 border-[#111111] bg-[#FFFBEB] shadow-sm'
                          : 'border border-neutral-200 bg-white hover:border-neutral-400'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#B45309]">
                            {pkg.badgeText || pkg.unitsLabel}
                          </span>
                          <span className="tabular-nums text-neutral-500">
                            {pkg.unitsLabel}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-display text-lg font-bold text-[#111111]">
                            {pkg.label}
                          </h3>
                          <p className="text-2xl sm:text-3xl font-bold tabular-nums text-[#111111] mt-1">
                            {formatNgn(pkg.priceNgn)}
                          </p>
                        </div>

                        <p className="text-xs text-neutral-600 leading-relaxed">{pkg.note}</p>
                      </div>

                      <div className="space-y-2.5 pt-2 border-t border-neutral-200/80">
                        <div className="flex items-center gap-2 text-xs font-medium text-[#111111]">
                          <Truck className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                          <span>FREE nationwide delivery (₦0)</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectPackage(pkg.id, true);
                          }}
                          className={`w-full h-10 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#111111] text-[#F5A623] hover:bg-neutral-800'
                              : 'bg-[#F5A623] text-[#111111] hover:bg-[#D98200]'
                          }`}
                        >
                          {active ? `Selected · Order ${formatNgn(pkg.priceNgn)}` : `Select ${pkg.unitsCount} ${offer.unitNoun}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Honest Delivery, Location Payment & Return Protection Policy Strip */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-5 text-xs leading-relaxed">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-[#111111]">
                    <Truck className="w-4 h-4 shrink-0 text-[#B45309]" />
                    <span>Free Nationwide Bundle Delivery</span>
                  </div>
                  <p className="text-neutral-600">
                    Delivery fee is already factored into every approved bundle price (₦0 extra).
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-[#111111]">
                    <Package className="w-4 h-4 shrink-0 text-[#B45309]" />
                    <span>{offer.podRuleSummary}</span>
                  </div>
                  <p className="text-neutral-600">{offer.depositRuleSummary}</p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-semibold text-[#111111]">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-[#B45309]" />
                    <span>{offer.returnProtectionTitle}</span>
                  </div>
                  <p className="text-neutral-600">{offer.returnProtectionText}</p>
                </div>
              </div>
            </section>

            {/* =====================================================================
                6. HOW IT WORKS (4 CLEAR VERIFIED STEPS)
               ===================================================================== */}
            <section className="space-y-6 border-t border-neutral-200 pt-10">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-neutral-500">Transparent dispatch process</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111111]">
                  {offer.orderingSectionHeading || 'How ordering works'}
                </h2>
              </div>

              <div
                className={`grid grid-cols-1 gap-4 ${
                  offer.howItWorks.length === 3
                    ? 'sm:grid-cols-3'
                    : 'sm:grid-cols-2 lg:grid-cols-4'
                }`}
              >
                {offer.howItWorks.map((step, idx) => (
                  <div
                    key={step.title}
                    className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-2.5"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#111111] text-[#F5A623] text-xs font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <h3 className="text-sm font-bold text-[#111111]">{step.title}</h3>
                    <p className="text-xs text-neutral-600 leading-relaxed">{step.description}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* =====================================================================
                7. COMPACT ORDER WARNING & MINIMAL CRM-AUTHORIZED ORDER FORM
               ===================================================================== */}
            <section
              id="bundle-order-form"
              className="scroll-mt-14 border-t border-neutral-200 pt-10 space-y-6"
            >
              <div className="max-w-3xl mx-auto space-y-5">
                {/* Compact, respectful non-shaming readiness note */}
                <div className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-4 sm:p-5 flex items-start gap-3 text-xs leading-relaxed text-neutral-700">
                  <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#111111]">{offer.orderWarningTitle}</p>
                    <p className="mt-0.5">{offer.orderWarningBody}</p>
                  </div>
                </div>

                <form
                  onSubmit={handleSubmit}
                  className="border border-neutral-200 rounded-2xl p-5 sm:p-8 space-y-6 bg-white shadow-xs"
                >
                  <div className="space-y-1">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111111]">
                      Complete your bundle order
                    </h2>
                    <p className="text-xs text-neutral-600">
                      Dedicated bundle checkout — does not alter or mix with your Single Offers cart.
                    </p>
                  </div>

                  {/* Synchronized Package Radio Selector */}
                  <fieldset className="space-y-2.5">
                    <legend className="text-xs font-semibold text-[#111111] mb-1">
                      Selected {offer.unitNoun === 'Tubes' ? 'tube' : 'pack'} bundle (highest to lowest)
                    </legend>
                    {offer.packages.map((pkg) => {
                      const active = pkg.id === selectedPkg.id;
                      return (
                        <label
                          key={pkg.id}
                          className={`flex items-center justify-between gap-4 rounded-xl border p-4 cursor-pointer transition-colors ${
                            active
                              ? 'border-[#111111] bg-[#FFFBEB]'
                              : 'border-neutral-200 hover:border-neutral-400 bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="radio"
                              name="bundlePackage"
                              value={pkg.id}
                              checked={active}
                              onChange={() => setSelectedPkgId(pkg.id)}
                              className="mt-0.5 w-4 h-4 accent-[#111111]"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#111111]">
                                <span>{pkg.label}</span>
                                {pkg.badgeText && (
                                  <span className="text-[11px] font-medium text-[#B45309]">
                                    · {pkg.badgeText}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-neutral-600 mt-0.5">{pkg.note}</p>
                            </div>
                          </div>
                          <span className="text-base sm:text-lg font-bold tabular-nums text-[#111111] shrink-0">
                            {formatNgn(pkg.priceNgn)}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>

                  {/* Delivery Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label htmlFor="nb-name" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        Full name *
                      </label>
                      <input
                        id="nb-name"
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Enter your full name"
                        className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm text-[#111111] focus:outline-none focus:border-[#111111]"
                      />
                    </div>

                    <div>
                      <label htmlFor="nb-phone" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        Active phone number *
                      </label>
                      <input
                        id="nb-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="e.g. 0801 234 5678"
                        className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm text-[#111111] focus:outline-none focus:border-[#111111]"
                      />
                    </div>

                    <div>
                      <label htmlFor="nb-wa" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        WhatsApp number (optional)
                      </label>
                      <input
                        id="nb-wa"
                        type="tel"
                        value={whatsappInput}
                        onChange={(e) => setWhatsappInput(e.target.value)}
                        placeholder="Same as phone if blank"
                        className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm text-[#111111] focus:outline-none focus:border-[#111111]"
                      />
                    </div>

                    <div>
                      <label htmlFor="nb-state" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        Delivery state *
                      </label>
                      <select
                        id="nb-state"
                        required
                        value={stateVal}
                        onChange={(e) => setStateVal(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-neutral-300 text-sm text-[#111111] bg-white focus:outline-none focus:border-[#111111]"
                      >
                        <option value="">Select state</option>
                        {NIGERIAN_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="nb-city" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        City / LGA *
                      </label>
                      <input
                        id="nb-city"
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. Ikeja, Wuse, Port Harcourt"
                        className="w-full h-11 px-3.5 rounded-xl border border-neutral-300 text-sm text-[#111111] focus:outline-none focus:border-[#111111]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="nb-address" className="block text-xs font-semibold text-[#111111] mb-1.5">
                        Street delivery address *
                      </label>
                      <textarea
                        id="nb-address"
                        rows={2}
                        required
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="House number, street name, nearest bus stop or landmark"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 text-sm text-[#111111] focus:outline-none focus:border-[#111111] resize-none"
                      />
                    </div>
                  </div>

                  {/* Honeypot anti-spam trap */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="nb-website">Website</label>
                    <input
                      id="nb-website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={honeypot}
                      onChange={(e) => setHoneypot(e.target.value)}
                    />
                  </div>

                  {/* Selected Package Amount & Delivery Terms Visible Before Submit */}
                  <div className="rounded-xl bg-[#FAF9F6] border border-neutral-200 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-neutral-600">Selected package</span>
                      <span className="font-semibold text-[#111111]">{selectedPkg.label}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-neutral-600">Nationwide bundle delivery</span>
                      <span className="font-semibold text-[#111111] tabular-nums">FREE (₦0)</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 pt-2 border-t border-neutral-200 text-sm">
                      <span className="font-bold text-[#111111]">Total order amount</span>
                      <span className="text-lg font-bold tabular-nums text-[#111111]">
                        {formatNgn(selectedPkg.priceNgn)}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-neutral-200 text-neutral-700 leading-relaxed">
                      {offer.paymentPolicyMode === 'nationwide_pod_confirm_all' ? (
                        <p className="text-[#111111]">
                          <strong>Free Nationwide Delivery (₦0) · Payment on Delivery:</strong>{' '}
                          Support will call to confirm stock availability and your exact delivery
                          address before dispatch. Pay {formatNgn(selectedPkg.priceNgn)} on delivery
                          after inspecting your parcel.
                        </p>
                      ) : offer.paymentPolicyMode === 'sp6_nationwide_pod_confirm' ? (
                        isPreferredHub === null ? (
                          <p>
                            <strong>Delivery payment terms:</strong> Payment on Delivery applies
                            nationwide (no separate deposit policy). Orders outside{' '}
                            <strong>Lagos, FCT - Abuja, and Port Harcourt</strong> will be contacted
                            by an agent to confirm delivery feasibility before dispatch.
                          </p>
                        ) : isPreferredHub ? (
                          <p className="text-[#111111]">
                            <strong>Preferred dispatch hub — Payment on Delivery</strong> for{' '}
                            {city ? `${city}, ` : ''}
                            {stateVal}. Pay {formatNgn(selectedPkg.priceNgn)} after inspecting on
                            arrival (no deposit required).
                          </p>
                        ) : (
                          <p className="text-[#111111]">
                            <strong>Payment on Delivery · Feasibility confirmation required:</strong>{' '}
                            {city ? `${city}, ` : ''}
                            {stateVal} is outside our preferred dispatch hubs. No deposit policy
                            applies; an agent will contact you first to confirm delivery feasibility
                            before dispatch.
                          </p>
                        )
                      ) : isFullPod === null ? (
                        <p>
                          <strong>Delivery payment terms:</strong> Full Pay on Delivery applies
                          strictly to <strong>Lagos, FCT - Abuja, and Port Harcourt</strong>.
                          All other locations require a commitment deposit manually confirmed by our
                          team before dispatch (nothing is charged online).
                        </p>
                      ) : isFullPod ? (
                        <p className="text-[#111111]">
                          <strong>Full Pay on Delivery eligible</strong> for{' '}
                          {city ? `${city}, ` : ''}
                          {stateVal}. Pay {formatNgn(selectedPkg.priceNgn)} after inspecting on arrival.
                        </p>
                      ) : (
                        <p className="text-[#111111]">
                          <strong>Commitment deposit required</strong> for{' '}
                          {city ? `${city}, ` : ''}
                          {stateVal} before dispatch. Our confirmation agent will confirm the
                          deposit details with you directly; nothing is charged online here.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Separate Optional Unchecked Explicit Abandoned-Cart Follow-Up Consent */}
                  <div className="border-t border-neutral-200 pt-4 space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        id="nb-consent"
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          if (!checked && savedLeadId && savedOptOutToken) {
                            handleOptOut();
                          } else {
                            setConsentChecked(checked);
                            if (!checked) setConsentStatus('');
                          }
                        }}
                        className="mt-0.5 w-4 h-4 accent-[#111111] shrink-0"
                      />
                      <span className="text-xs leading-relaxed text-neutral-700">
                        Optional: If I do not finish this checkout, Boricart may contact me once
                        manually by phone/WhatsApp about this unfinished order. I can opt out anytime.
                      </span>
                    </label>

                    {(consentStatus || (savedLeadId && savedOptOutToken)) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-6 text-[11px] text-neutral-600">
                        <span>{consentStatus}</span>
                        {savedLeadId && savedOptOutToken && (
                          <button
                            type="button"
                            onClick={handleOptOut}
                            disabled={optingOut}
                            className="font-semibold text-[#111111] underline underline-offset-2 cursor-pointer"
                          >
                            {optingOut ? 'Removing…' : 'Opt out now'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || liveDataBlocked}
                    className="w-full h-12 rounded-xl bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-sm font-bold transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111]"
                  >
                    {liveDataBlocked
                      ? 'Live orders paused pending staging approval'
                      : submitting
                      ? 'Confirming order…'
                      : testMode
                      ? `Submit test order — ${formatNgn(selectedPkg.priceNgn)}`
                      : `Place Order — ${formatNgn(selectedPkg.priceNgn)}`}
                  </button>
                </form>
              </div>
            </section>

            {/* =====================================================================
                8. VERIFIED CUSTOMER REVIEWS (RENDERED ONLY IF AUTHENTIC DATA EXISTS)
               ===================================================================== */}
            {verifiedMedia.reviews.length > 0 && (
              <section className="space-y-4 border-t border-neutral-200 pt-10 max-w-3xl mx-auto">
                <h2 className="font-display text-2xl font-bold text-[#111111]">
                  Verified customer feedback
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {verifiedMedia.reviews.map((rev, i) => (
                    <blockquote
                      key={`${rev.author}-${i}`}
                      className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-5 space-y-2"
                    >
                      <p className="text-sm text-neutral-800 leading-relaxed">{rev.comment}</p>
                      <footer className="text-xs font-medium text-neutral-500">
                        {rev.author}{rev.location ? ` · ${rev.location}` : ''}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </section>
            )}

            {/* =====================================================================
                9. FAQ, SAFETY/USE NOTES & BORICART SUPPORT (07073917746)
               ===================================================================== */}
            <section className="max-w-3xl mx-auto space-y-8 border-t border-neutral-200 pt-10">
              {/* FAQ */}
              <div className="space-y-3">
                <h2 className="font-display text-2xl font-bold text-[#111111]">
                  Frequently asked questions
                </h2>
                <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200">
                  {offer.faqs.map((faq, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={faq.question}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          className="w-full py-4 flex items-center justify-between gap-4 text-left text-sm font-semibold text-[#111111] cursor-pointer"
                        >
                          <span>{faq.question}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-neutral-500 shrink-0 transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <p className="pb-4 text-sm text-neutral-600 leading-relaxed">
                            {faq.answer}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Safety & Use Notes */}
              <div className="rounded-2xl border border-neutral-200 bg-[#FAF9F6] p-5 sm:p-6 space-y-3">
                <h3 className="text-sm font-bold text-[#111111]">
                  Safety, small-parts &amp; battery care notes
                </h3>
                <ul className="space-y-2 text-xs text-neutral-600 leading-relaxed">
                  {offer.safetyNotes.map((note) => (
                    <li key={note} className="flex items-start gap-2">
                      <span aria-hidden="true" className="font-bold text-[#111111]">·</span>
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Official Support & Contact Details */}
              <footer className="rounded-2xl border border-neutral-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#111111]">
                    Questions before ordering? Talk to Boricart Support
                  </p>
                  <p className="text-xs text-neutral-600">
                    Mon – Sat: 8:30 AM – 6:30 PM WAT · Nationwide dispatch support
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <a
                    href={SUPPORT_TEL_HREF}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-neutral-300 text-xs font-semibold text-[#111111] hover:bg-neutral-50 whitespace-nowrap"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{SUPPORT_PHONE_DISPLAY}</span>
                  </a>
                  <a
                    href={supportWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#111111] hover:bg-neutral-800 text-[#F5A623] text-xs font-bold whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Support</span>
                  </a>
                </div>
              </footer>
            </section>
          </>
        )}
      </main>

      {/* 10. Slim Synchronized Sticky Mobile Checkout Bar */}
      {!receipt && !isFormInView && (
        <div className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-[#111111] border-t border-neutral-800 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-neutral-300 truncate">
              {selectedPkg.label} · Free delivery
            </p>
            <p className="text-sm font-bold tabular-nums text-white">
              {formatNgn(selectedPkg.priceNgn)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => scrollToElement('bundle-order-form')}
            className="inline-flex items-center gap-1.5 px-5 h-10 rounded-xl bg-[#F5A623] hover:bg-[#D98200] text-[#111111] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Order Now
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Lightbox for Verified Product Photography */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxImage}
            alt={offer.name}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain rounded-2xl bg-white p-1"
          />
        </div>
      )}
    </div>
  );
};
