import React, { useState } from 'react';
import { CheckCircle2, ShieldCheck, X } from 'lucide-react';
import {
  optOutAbandonedLead,
  saveAbandonedLeadConsent,
} from '../../firebase/services';
import { getAdAttribution } from '../../services/pixelService';

interface AbandonedRecoveryConsentProps {
  formType: 'general_store' | 'premium_sales';
  customerName?: string;
  phone: string;
  whatsappNumber?: string;
  state?: string;
  productId?: string;
  productSlug?: string;
  productName?: string;
  packageId?: string;
  packageTitle?: string;
  estimatedValue?: number;
}

const CONSENT_VERSION = 'v1-2026-12';
const CONSENT_TEXT =
  'Yes, Boricart may contact me once manually on WhatsApp/phone about this unfinished checkout. My number expires automatically after 7 days and I can opt out anytime.';

export const AbandonedRecoveryConsent: React.FC<AbandonedRecoveryConsentProps> = ({
  formType,
  customerName,
  phone,
  whatsappNumber,
  state,
  productId,
  productSlug,
  productName,
  packageId,
  packageTitle,
  estimatedValue,
}) => {
  const [consentChecked, setConsentChecked] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedState, setSavedState] = useState<{
    leadId: string;
    optOutToken: string;
    expiresAt: string;
  } | null>(null);
  const [optedOut, setOptedOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleToggleConsent = async (checked: boolean) => {
    setErrorMsg(null);
    setConsentChecked(checked);

    // If unchecking after saving, immediately opt out and purge contact fields on the server
    if (!checked && savedState) {
      try {
        await optOutAbandonedLead(savedState.leadId, savedState.optOutToken);
        setSavedState(null);
        setOptedOut(true);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not remove saved follow-up preference.');
      }
      return;
    }

    if (!checked) return;
    setOptedOut(false);

    const candidatePhone = (whatsappNumber || phone || '').trim();
    if (candidatePhone.replace(/\D/g, '').length < 10) {
      setErrorMsg('Enter your phone or WhatsApp number above first, then click Save Reminder.');
      return;
    }

    await persistConsent(candidatePhone);
  };

  const persistConsent = async (phoneValue: string) => {
    setErrorMsg(null);
    setIsSaving(true);
    try {
      const attr = getAdAttribution();
      const res = await saveAbandonedLeadConsent({
        consentGiven: true,
        consentVersion: CONSENT_VERSION,
        consentText: CONSENT_TEXT,
        sourceDomain: 'boricart.com.ng',
        formType,
        customerName: customerName?.trim() || undefined,
        phone: phoneValue,
        whatsappNumber: whatsappNumber?.trim() || undefined,
        state: state || undefined,
        productId,
        productSlug,
        productName,
        packageId,
        packageTitle,
        estimatedValue,
        utmSource: attr?.utmSource,
        utmMedium: attr?.utmMedium,
        utmCampaign: attr?.utmCampaign,
        utmContent: attr?.utmContent,
        fbclid: attr?.fbclid,
        ttclid: attr?.ttclid,
        gclid: attr?.gclid,
      });
      setSavedState({
        leadId: res.leadId,
        optOutToken: res.optOutToken,
        expiresAt: res.expiresAt,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save follow-up permission right now.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExplicitOptOut = async () => {
    if (!savedState) return;
    setErrorMsg(null);
    try {
      await optOutAbandonedLead(savedState.leadId, savedState.optOutToken);
      setSavedState(null);
      setConsentChecked(false);
      setOptedOut(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Opt-out failed. Please try again.');
    }
  };

  return (
    <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2 text-left">
      <label className="flex items-start gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={consentChecked}
          disabled={isSaving}
          onChange={(e) => handleToggleConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-[#D98200] focus:ring-[#F5A623]"
        />
        <span className="text-[11px] leading-relaxed text-gray-700 font-medium">
          <span className="font-bold text-gray-900">Optional help finishing your order:</span>{' '}
          {CONSENT_TEXT}
        </span>
      </label>

      {consentChecked && !savedState && !isSaving && (
        <div className="pl-6">
          <button
            type="button"
            onClick={() => {
              const candidatePhone = (whatsappNumber || phone || '').trim();
              if (candidatePhone.replace(/\D/g, '').length < 10) {
                setErrorMsg('Please enter a valid 10+ digit phone/WhatsApp number above first.');
                return;
              }
              persistConsent(candidatePhone);
            }}
            className="text-[11px] font-bold text-[#B45309] underline hover:text-black cursor-pointer"
          >
            Save follow-up reminder permission
          </button>
        </div>
      )}

      {savedState && (
        <div className="pl-6 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800">
          <span className="inline-flex items-center gap-1 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Permission saved (auto-expires {new Date(savedState.expiresAt).toLocaleDateString('en-GB')})
          </span>
          <button
            type="button"
            onClick={handleExplicitOptOut}
            className="inline-flex items-center gap-1 font-bold text-gray-600 hover:text-red-700 underline cursor-pointer"
          >
            <X className="w-3 h-3" />
            Opt out &amp; delete
          </button>
        </div>
      )}

      {optedOut && (
        <p className="pl-6 text-[11px] text-gray-600 font-medium flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          Opted out. Your unfinished checkout contact info was removed.
        </p>
      )}

      {errorMsg && (
        <p className="pl-6 text-[11px] text-red-600 font-semibold">{errorMsg}</p>
      )}
    </div>
  );
};
