import React, { useState, useEffect } from 'react';
import { Truck, ShieldCheck, RotateCcw, FileText, ArrowLeft } from 'lucide-react';
import { WhatsAppButton } from '../components/common/WhatsAppButton';
import { StoreSettings } from '../types';
import {
  formatNaira,
  FREE_DELIVERY_THRESHOLD,
  STANDARD_SINGLE_DELIVERY_FEE,
} from '../firebase/services';
import { resolveSupportWhatsAppNumber } from '../constants/supportConfig';

interface PolicyPagesProps {
  initialPolicy?: 'delivery' | 'privacy' | 'terms';
  onNavigate: (page: string, params?: Record<string, any>) => void;
  whatsappNumber?: string;
  settings?: StoreSettings;
}

export const PolicyPages: React.FC<PolicyPagesProps> = ({
  initialPolicy = 'delivery',
  onNavigate,
  whatsappNumber: propWhatsapp,
  settings,
}) => {
  const whatsappNumber = resolveSupportWhatsAppNumber(settings?.whatsappNumber || propWhatsapp);
  const content = settings?.pagesContent;
  const deliveryFee = STANDARD_SINGLE_DELIVERY_FEE;
  const freeThreshold = settings?.freeDeliveryThreshold ?? FREE_DELIVERY_THRESHOLD;
  const deliveryHeadline = content?.deliveryHeadline || 'Boricart Delivery & Returns Policy';
  const deliveryHubsTitle = content?.deliveryHubsTitle || 'Major Hubs Express Dispatch';
  const deliveryNationwideTitle = content?.deliveryNationwideTitle || 'Nationwide (All 36 States & FCT)';
  const expressCitiesInfo =
    content?.deliveryLagosInfo ||
    '1 to 2 business days doorstep delivery to major cities & commercial hubs nationwide.';
  const nationwideInfo =
    content?.deliveryNationwideInfo ||
    '2 to 4 business days doorstep delivery across Abuja, Port Harcourt, Ibadan, Kano, Enugu, Lagos, and all 36 Nigerian states.';
  const deliveryCodGuarantee = content?.deliveryCodGuarantee || '';
  const returnsText =
    content?.returnsPolicyText ||
    'If any product purchased from Boricart develops a manufacturer fault within our guarantee window, we will replace it free of charge.';
  const warrantyDays = content?.warrantyPeriodDays || 7;
  const warrantyText =
    content?.warrantyText ||
    content?.warrantyPolicyText ||
    `All Boricart solutions include our standard ${warrantyDays}-Day Factory Replacement Guarantee against any factory or electronic defects. If you encounter any issue, contact us directly on WhatsApp for an immediate swap.`;
  const policyLastUpdated = content?.policyLastUpdated || 'Last revised: November 2026';
  const termsHeadline = content?.termsHeadline || 'Terms and Conditions of Service';
  const termsText =
    content?.termsConditionsText ||
    content?.termsContent ||
    'Boricart operates as a single-brand, direct-to-consumer store. We do not host third-party vendors or multi-vendor sellers. All products displayed are curated, branded, and guaranteed directly by Boricart.';
  const privacyHeadline = content?.privacyHeadline || 'Boricart Privacy Policy';
  const privacyText =
    content?.privacyPolicyText ||
    content?.privacyContent ||
    'We only collect information essential for fulfilling your orders: your full name, phone number, delivery address, state, city, and optional email address. All customer data is guarded securely.';

  const [activePolicy, setActivePolicy] = useState<'delivery' | 'privacy' | 'terms'>(initialPolicy);

  useEffect(() => {
    setActivePolicy(initialPolicy);
  }, [initialPolicy]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-10">
      {/* Back button */}
      <div>
        <button
          onClick={() => onNavigate('home')}
          className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-[#F5A623] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-3 border-b border-gray-100 pb-4 overflow-x-auto">
        <button
          onClick={() => setActivePolicy('delivery')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
            activePolicy === 'delivery'
              ? 'bg-[#333333] text-white shadow-xs'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          <Truck className="w-4 h-4 text-[#F5A623]" />
          <span>Delivery & Returns Policy</span>
        </button>

        <button
          onClick={() => setActivePolicy('terms')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
            activePolicy === 'terms'
              ? 'bg-[#333333] text-white shadow-xs'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          <FileText className="w-4 h-4 text-[#F5A623]" />
          <span>Terms & Conditions</span>
        </button>

        <button
          onClick={() => setActivePolicy('privacy')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
            activePolicy === 'privacy'
              ? 'bg-[#333333] text-white shadow-xs'
              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          <ShieldCheck className="w-4 h-4 text-[#F5A623]" />
          <span>Privacy Policy</span>
        </button>
      </div>

      {/* Policy Content */}
      <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-12 shadow-xs space-y-8 text-gray-700 leading-relaxed text-sm">
        {activePolicy === 'delivery' && (
          <div className="space-y-6">
            <div>
              <span className="text-xs font-bold text-[#F5A623] uppercase tracking-wider">
                Logistics & Returns
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#333333] mt-1">
                {deliveryHeadline}
              </h1>
              <p className="text-xs text-gray-400 mt-1">{policyLastUpdated}</p>
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#333333]">1. Cash on Delivery (COD) Inspection</h3>
              <p>
                At Boricart, customer satisfaction and trust are paramount. When your order arrives:
              </p>
              {deliveryCodGuarantee ? (
                <p className="whitespace-pre-line">{deliveryCodGuarantee}</p>
              ) : (
                <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
                  <li>You have the full right to inspect the external packaging and confirm the contents before paying.</li>
                  <li>Payment can be made to the dispatch rider in cash or via mobile transfer / handheld POS machine.</li>
                  <li>Never pay until the package has been handed to you at your delivery address.</li>
                </ul>
              )}
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#333333]">2. Nationwide Doorstep Delivery Timelines</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100">
                  <h4 className="font-bold text-gray-900 text-sm mb-1">{deliveryHubsTitle}</h4>
                  <p className="text-gray-600">{expressCitiesInfo}</p>
                </div>
                <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100">
                  <h4 className="font-bold text-gray-900 text-sm mb-1">{deliveryNationwideTitle}</h4>
                  <p className="text-gray-600">{nationwideInfo}</p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#333333]">3. Nationwide Online Doorstep Delivery &amp; Pricing</h3>
              <p>
                Boricart operates <strong>100% online nationwide</strong> — we bring orders directly to your
                doorstep across all 36 states &amp; FCT Abuja. Single Offer orders of{' '}
                <strong>{formatNaira(freeThreshold)} or above</strong> automatically qualify for{' '}
                <strong>FREE Nationwide Doorstep Delivery</strong>.
              </p>
              <p>
                For Single Offer orders <strong>below {formatNaira(freeThreshold)}</strong>, a flat{' '}
                <strong>{formatNaira(deliveryFee)} nationwide delivery fee</strong> applies across all
                36 Nigerian states &amp; FCT Abuja (including Lagos &amp; Abuja), visible clearly in your
                cart before checkout. Approved Bundle Offers include{' '}
                <strong>FREE Nationwide Delivery</strong>; for dedicated bundles such as QuickWipe, full Pay on Delivery applies strictly to Lagos, FCT - Abuja, and Port Harcourt, while other locations require a commitment deposit confirmed by our team before dispatch.
              </p>
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-bold text-[#333333]">4. {warrantyDays}-Day Factory Guarantee & Return Policy</h3>
              <p>{returnsText}</p>
              <p className="font-medium text-gray-800">{warrantyText}</p>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
              <span className="text-xs text-gray-500">Need immediate delivery assistance?</span>
              <WhatsAppButton phone={whatsappNumber} label="Chat on WhatsApp" variant="outline" />
            </div>
          </div>
        )}

        {activePolicy === 'terms' && (
          <div className="space-y-6">
            <div>
              <span className="text-xs font-bold text-[#F5A623] uppercase tracking-wider">Legal Terms</span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#333333] mt-1">
                {termsHeadline}
              </h1>
              <p className="text-xs text-gray-400 mt-1">{policyLastUpdated}</p>
            </div>

            <div className="space-y-4 text-gray-600 whitespace-pre-line leading-relaxed">
              <p>{termsText}</p>
            </div>
          </div>
        )}

        {activePolicy === 'privacy' && (
          <div className="space-y-6">
            <div>
              <span className="text-xs font-bold text-[#F5A623] uppercase tracking-wider">Data Protection</span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#333333] mt-1">
                {privacyHeadline}
              </h1>
              <p className="text-xs text-gray-400 mt-1">{policyLastUpdated}</p>
            </div>

            <div className="space-y-4 text-gray-600 whitespace-pre-line leading-relaxed">
              <p>{privacyText}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
