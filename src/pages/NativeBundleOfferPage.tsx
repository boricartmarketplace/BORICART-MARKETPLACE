import React, { useEffect, useState } from 'react';
import {
  getPremiumBundleBySlug,
  isNativeOfferAccessibleOnClient,
} from '../data/premiumBundles';
import { PremiumBundleLandingTemplate } from '../components/bundles/PremiumBundleLandingTemplate';

import type { Product } from '../types';

interface NativeBundleOfferPageProps {
  slug: string;
  products?: Product[];
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
}

interface OfferStatusResponse {
  enabled: boolean;
  testMode: boolean;
  liveDataBlocked: boolean;
}

export const NativeBundleOfferPage: React.FC<NativeBundleOfferPageProps> = ({
  slug,
  products = [],
  onNavigate,
  whatsappNumber,
}) => {
  const offer = getPremiumBundleBySlug(slug);
  const clientFlagEnabled = isNativeOfferAccessibleOnClient(offer);

  const [status, setStatus] = useState<OfferStatusResponse>({
    enabled: clientFlagEnabled,
    testMode: Boolean(import.meta.env?.DEV),
    liveDataBlocked: !import.meta.env?.DEV,
  });

  useEffect(() => {
    if (!offer || !clientFlagEnabled) return;
    let cancelled = false;
    fetch(`/api/offers/${encodeURIComponent(offer.slug)}/status`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json) {
          setStatus({
            enabled: Boolean(json.enabled),
            testMode: Boolean(json.testMode),
            liveDataBlocked: Boolean(json.liveDataBlocked),
          });
        }
      })
      .catch(() => {
        // Keep safe fail-closed defaults on error
      });
    return () => {
      cancelled = true;
    };
  }, [offer, clientFlagEnabled]);

  if (!offer || !clientFlagEnabled || !status.enabled) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center px-6 py-20 text-center space-y-4">
        <h1 className="text-xl font-bold text-[#111111]">Bundle offer unavailable</h1>
        <p className="text-sm text-neutral-600 max-w-md">
          This dedicated bundle page is not currently active. You can continue browsing our regular
          Single Offers catalog unchanged.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('shop', { filter: 'single' })}
          className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-xs font-semibold hover:bg-neutral-800 cursor-pointer"
        >
          Browse Single Offers
        </button>
      </div>
    );
  }

  return (
    <PremiumBundleLandingTemplate
      offer={offer}
      catalogProducts={products}
      onNavigate={onNavigate}
      testMode={status.testMode}
      liveDataBlocked={status.liveDataBlocked}
      whatsappNumber={whatsappNumber}
    />
  );
};
