import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Plus,
  Trash2,
  Save,
  Phone,
  Globe,
  Edit3,
} from 'lucide-react';
import { SiteFaq, SitePagesContent, StoreSettings } from '../../types';
import { updateStoreSettings } from '../../firebase/services';
import { DEFAULT_PAGES_CONTENT } from '../../data/initialCatalog';
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_WHATSAPP_NUMBER,
  resolveSupportPhoneDisplay,
  resolveSupportWhatsAppNumber,
} from '../../constants/supportConfig';

interface PagesCmsTabProps {
  settings: StoreSettings;
  onRefreshData: () => Promise<void>;
}

export const PagesCmsTab: React.FC<PagesCmsTabProps> = ({ settings, onRefreshData }) => {
  const [activeSubTab, setActiveSubTab] = useState<
    'contact' | 'home_footer' | 'about' | 'delivery' | 'legal'
  >('contact');
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Store-wide contact, branding & hero fields (synced directly to top-level StoreSettings)
  const [storeName, setStoreName] = useState(settings.storeName || 'BORICART');
  const [whatsappNumber, setWhatsappNumber] = useState(resolveSupportWhatsAppNumber(settings.whatsappNumber));
  const [supportPhone, setSupportPhone] = useState(resolveSupportPhoneDisplay(settings.supportPhone));
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail || SUPPORT_EMAIL);
  const [customDomain, setCustomDomain] = useState(settings.customDomain || 'https://www.boricart.com.ng');
  const [heroTagline, setHeroTagline] = useState(settings.heroTagline || 'Welcome to Boricart');
  const [heroHeadline, setHeroHeadline] = useState(settings.heroHeadline || 'Everyday Solutions.');
  const [heroSubhead, setHeroSubhead] = useState(settings.heroSubhead || 'Better Living.');
  const [heroDescription, setHeroDescription] = useState(
    settings.heroDescription ||
      'Discover practical products designed to make everyday life easier, smarter and more convenient.'
  );
  const [heroButtonText, setHeroButtonText] = useState(settings.heroButtonText || 'Shop Now');

  // CMS Content State initialized from settings or default (merging alias fields cleanly)
  const buildMergedContent = (src?: Partial<SitePagesContent>): SitePagesContent => {
    const merged: SitePagesContent = {
      ...DEFAULT_PAGES_CONTENT,
      ...(src || {}),
    };
    if (!merged.officeAddress && settings.officeAddress) {
      merged.officeAddress = settings.officeAddress;
    }
    if (!merged.termsContent && merged.termsConditionsText) {
      merged.termsContent = merged.termsConditionsText;
    }
    if (!merged.termsConditionsText && merged.termsContent) {
      merged.termsConditionsText = merged.termsContent;
    }
    if (!merged.privacyContent && merged.privacyPolicyText) {
      merged.privacyContent = merged.privacyPolicyText;
    }
    if (!merged.privacyPolicyText && merged.privacyContent) {
      merged.privacyPolicyText = merged.privacyContent;
    }
    if (!merged.warrantyPolicyText && merged.warrantyText) {
      merged.warrantyPolicyText = merged.warrantyText;
    }
    if (!merged.warrantyText && merged.warrantyPolicyText) {
      merged.warrantyText = merged.warrantyPolicyText;
    }
    return merged;
  };

  const [content, setContent] = useState<SitePagesContent>(() => buildMergedContent(settings.pagesContent));

  // FAQs management state
  const normalizeFaqs = (source?: any[]): SiteFaq[] => {
    const list = source && source.length > 0 ? source : (DEFAULT_PAGES_CONTENT.contactFaqs || []);
    return list.map((f: any, idx: number) => ({
      id: f.id || `faq-${idx}`,
      question: f.question || f.q || '',
      answer: f.answer || f.a || '',
      category: f.category || 'orders',
      q: f.q || f.question || '',
      a: f.a || f.answer || '',
    }));
  };

  const [faqs, setFaqs] = useState<SiteFaq[]>(() =>
    normalizeFaqs((settings.pagesContent?.contactFaqs || settings.pagesContent?.faqs) as any[] | undefined)
  );

  // New FAQ inputs
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newCategory, setNewCategory] = useState<'orders' | 'delivery' | 'payments' | 'products'>('orders');

  // Values list
  const [valuesInput, setValuesInput] = useState<string>(() => {
    return (content.aboutValues || DEFAULT_PAGES_CONTENT.aboutValues).join('\n');
  });

  useEffect(() => {
    setStoreName(settings.storeName || 'BORICART');
    setWhatsappNumber(resolveSupportWhatsAppNumber(settings.whatsappNumber));
    setSupportPhone(resolveSupportPhoneDisplay(settings.supportPhone));
    setSupportEmail(settings.supportEmail || SUPPORT_EMAIL);
    setCustomDomain(settings.customDomain || 'https://www.boricart.com.ng');
    if (settings.heroTagline) setHeroTagline(settings.heroTagline);
    if (settings.heroHeadline) setHeroHeadline(settings.heroHeadline);
    if (settings.heroSubhead) setHeroSubhead(settings.heroSubhead);
    if (settings.heroDescription) setHeroDescription(settings.heroDescription);
    if (settings.heroButtonText) setHeroButtonText(settings.heroButtonText);

    if (settings.pagesContent) {
      setContent(buildMergedContent(settings.pagesContent));
      const sourceFaqs = (settings.pagesContent.contactFaqs || settings.pagesContent.faqs) as any[] | undefined;
      if (sourceFaqs) {
        setFaqs(normalizeFaqs(sourceFaqs));
      }
      if (settings.pagesContent.aboutValues) {
        setValuesInput(settings.pagesContent.aboutValues.join('\n'));
      }
    }
  }, [settings]);

  const handleFieldChange = (key: keyof SitePagesContent, val: any) => {
    setContent((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const handleAddFaq = () => {
    if (!newQuestion.trim() || !newAnswer.trim()) return;
    const newFaqItem: SiteFaq = {
      id: `faq-${Date.now()}`,
      question: newQuestion.trim(),
      answer: newAnswer.trim(),
      category: newCategory,
      q: newQuestion.trim(),
      a: newAnswer.trim(),
    };
    setFaqs((prev) => [...prev, newFaqItem]);
    setNewQuestion('');
    setNewAnswer('');
  };

  const handleUpdateFaq = (index: number, field: 'question' | 'answer' | 'category', value: string) => {
    setFaqs((prev) =>
      prev.map((f, idx) => {
        if (idx !== index) return f;
        if (field === 'question') return { ...f, question: value, q: value };
        if (field === 'answer') return { ...f, answer: value, a: value };
        return { ...f, category: value };
      })
    );
  };

  const handleRemoveFaq = (identifier: string | undefined, index: number) => {
    setFaqs((prev) => prev.filter((f, idx) => (identifier ? f.id !== identifier : idx !== index)));
  };

  const handleSaveAllPages = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setIsSaving(true);
      setErrorMessage(null);
      const parsedValues = valuesInput
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean);

      const syncedFaqs: SiteFaq[] = faqs.map((f, idx) => {
        const qText = (f.question || f.q || '').trim();
        const aText = (f.answer || f.a || '').trim();
        return {
          id: f.id || `faq-${idx}`,
          question: qText,
          answer: aText,
          q: qText,
          a: aText,
          category: f.category || 'orders',
        };
      });

      const warrantyTextFinal = (content.warrantyText || content.warrantyPolicyText || '').trim();
      const termsTextFinal = (content.termsConditionsText || content.termsContent || '').trim();
      const privacyTextFinal = (content.privacyPolicyText || content.privacyContent || '').trim();
      const officeFinal = (content.officeAddress || settings.officeAddress || '').trim();

      const updatedPagesContent: SitePagesContent = {
        ...content,
        officeAddress: officeFinal,
        warrantyText: warrantyTextFinal,
        warrantyPolicyText: warrantyTextFinal,
        termsConditionsText: termsTextFinal,
        termsContent: termsTextFinal,
        privacyPolicyText: privacyTextFinal,
        privacyContent: privacyTextFinal,
        faqs: syncedFaqs,
        contactFaqs: syncedFaqs,
        aboutValues: parsedValues,
      };

      await updateStoreSettings({
        storeName: storeName.trim() || 'BORICART',
        whatsappNumber: whatsappNumber.trim() || SUPPORT_WHATSAPP_NUMBER,
        supportPhone: supportPhone.trim(),
        supportEmail: supportEmail.trim(),
        customDomain: customDomain.trim() || 'https://www.boricart.com.ng',
        officeAddress: officeFinal,
        heroTagline: heroTagline.trim(),
        heroHeadline: heroHeadline.trim(),
        heroSubhead: heroSubhead.trim(),
        heroDescription: heroDescription.trim(),
        heroButtonText: heroButtonText.trim(),
        pagesContent: updatedPagesContent,
      });

      await onRefreshData();
      setSuccessMessage('All website text, WhatsApp, Contact page, Footer, and policy changes saved live!');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      console.error('Error updating pages CMS:', err);
      setErrorMessage(err?.message || 'Unable to save page changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      {/* Top CMS Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-black text-2xl text-[#333333]">Website Content &amp; Contact Editor (CMS)</h3>
          <p className="text-xs text-gray-500 mt-1">
            Edit your WhatsApp number, Contact page, FAQs, Homepage text, Footer links, About page, Delivery &amp; Legal policies anytime.
          </p>
        </div>

        <button
          onClick={() => handleSaveAllPages()}
          disabled={isSaving}
          className="bg-[#F5A623] hover:bg-[#D98200] text-white font-bold px-6 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs transition-all disabled:opacity-50 shrink-0 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Saving Changes...' : 'Save All Site Changes'}</span>
        </button>
      </div>

      {successMessage && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold rounded-2xl flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-800 text-xs font-bold rounded-2xl shadow-xs">
          {errorMessage}
        </div>
      )}

      {/* CMS Sub-Navigation Tabs */}
      <div className="flex space-x-2 border-b border-gray-200 pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveSubTab('contact')}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
            activeSubTab === 'contact'
              ? 'bg-[#333333] text-white'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          Contact, WhatsApp &amp; FAQs
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('home_footer')}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
            activeSubTab === 'home_footer'
              ? 'bg-[#333333] text-white'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          Home, Header &amp; Footer
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('about')}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
            activeSubTab === 'about'
              ? 'bg-[#333333] text-white'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          About Page
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('delivery')}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
            activeSubTab === 'delivery'
              ? 'bg-[#333333] text-white'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          Delivery &amp; Returns Policy
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('legal')}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all whitespace-nowrap cursor-pointer ${
            activeSubTab === 'legal'
              ? 'bg-[#333333] text-white'
              : 'text-gray-600 hover:bg-gray-100'
          }`}
        >
          Terms &amp; Privacy Policy
        </button>
      </div>

      {/* ================= SUB-TAB 1: CONTACT, WHATSAPP & FAQS ================= */}
      {activeSubTab === 'contact' && (
        <div className="space-y-8">
          {/* Card A: Live WhatsApp, Phone, Email & Location */}
          <div className="bg-white rounded-3xl border border-emerald-200 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-gray-100">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-extrabold text-base text-[#333333]">
                  Store WhatsApp Number &amp; Direct Support Channels
                </h4>
                <p className="text-xs text-gray-500">
                  Changes here update the Floating WhatsApp button, Header, Footer, Contact Page, Cart, Order Confirmation, and Product Sales Pages across the entire website.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  WhatsApp Business Number *
                </label>
                <input
                  type="text"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder={SUPPORT_WHATSAPP_NUMBER}
                  className="w-full text-xs sm:text-sm font-bold bg-emerald-50/40 border border-emerald-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
                <span className="text-[11px] text-gray-400 mt-1 block">
                  Include country code (e.g. {SUPPORT_WHATSAPP_NUMBER}).
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Customer Care Phone Number
                </label>
                <input
                  type="text"
                  value={supportPhone}
                  onChange={(e) => setSupportPhone(e.target.value)}
                  placeholder={SUPPORT_PHONE_DISPLAY}
                  className="w-full text-xs sm:text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Support Email Address
                </label>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="support@boricart.com.ng"
                  className="w-full text-xs sm:text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Store Domain / Website Link
                </label>
                <input
                  type="text"
                  value={customDomain}
                  onChange={(e) => setCustomDomain(e.target.value)}
                  placeholder="https://www.boricart.com.ng"
                  className="w-full text-xs sm:text-sm bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* Card B: Full Contact Page Text & Labels */}
          <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="pb-4 border-b border-gray-100">
              <h4 className="font-extrabold text-base text-[#333333]">Contact Page Headings, Cards &amp; Form Copy</h4>
              <p className="text-xs text-gray-500">
                Customize every heading, card label, WhatsApp card text, address line, and contact form message on the /contact page.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Top Small Eyebrow Text</label>
                <input
                  type="text"
                  value={content.contactEyebrow || ''}
                  onChange={(e) => handleFieldChange('contactEyebrow', e.target.value)}
                  placeholder="Get in Touch"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Contact Page Main Heading</label>
                <input
                  type="text"
                  value={content.contactHeading || ''}
                  onChange={(e) => handleFieldChange('contactHeading', e.target.value)}
                  placeholder="We Are Here to Assist You"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Contact Subheading</label>
                <input
                  type="text"
                  value={content.contactSubheading || ''}
                  onChange={(e) => handleFieldChange('contactSubheading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Location / Dispatch Section Label</label>
                <input
                  type="text"
                  value={content.contactHqLabel || ''}
                  onChange={(e) => handleFieldChange('contactHqLabel', e.target.value)}
                  placeholder="Online Fulfillment Network"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Phone Card Label</label>
                <input
                  type="text"
                  value={content.contactPhoneLabel || ''}
                  onChange={(e) => handleFieldChange('contactPhoneLabel', e.target.value)}
                  placeholder="Customer Care Line"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Store Coverage / Dispatch Location Line
                </label>
                <input
                  type="text"
                  value={content.officeAddress || ''}
                  onChange={(e) => handleFieldChange('officeAddress', e.target.value)}
                  placeholder="100% Online Store • Nationwide Doorstep Delivery (All 36 States + FCT)"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Business Operating Hours</label>
                <input
                  type="text"
                  value={content.businessHours || ''}
                  onChange={(e) => handleFieldChange('businessHours', e.target.value)}
                  placeholder="Monday – Saturday: 8:00 AM – 7:00 PM | Sunday: 10:00 AM – 4:00 PM"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">WhatsApp Card Heading</label>
                <input
                  type="text"
                  value={content.contactWhatsappTitle || ''}
                  onChange={(e) => handleFieldChange('contactWhatsappTitle', e.target.value)}
                  placeholder="Instant WhatsApp Support"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">WhatsApp Button Text</label>
                <input
                  type="text"
                  value={content.contactWhatsappBtn || ''}
                  onChange={(e) => handleFieldChange('contactWhatsappBtn', e.target.value)}
                  placeholder="Chat on WhatsApp Now"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">WhatsApp Card Description</label>
                <textarea
                  rows={2}
                  value={content.contactWhatsappDesc || ''}
                  onChange={(e) => handleFieldChange('contactWhatsappDesc', e.target.value)}
                  placeholder="Skip the wait! Chat directly with our support team on WhatsApp..."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Message Form Heading</label>
                <input
                  type="text"
                  value={content.contactFormTitle || ''}
                  onChange={(e) => handleFieldChange('contactFormTitle', e.target.value)}
                  placeholder="Send Us a Message"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Message Form Submit Button</label>
                <input
                  type="text"
                  value={content.contactFormButton || ''}
                  onChange={(e) => handleFieldChange('contactFormButton', e.target.value)}
                  placeholder="Submit Message"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Message Form Subtitle</label>
                <input
                  type="text"
                  value={content.contactFormSubtitle || ''}
                  onChange={(e) => handleFieldChange('contactFormSubtitle', e.target.value)}
                  placeholder="Fill out the form below and we will respond within 2 to 4 business hours."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* Card C: Editable FAQs Manager */}
          <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100">
              <div>
                <h4 className="font-extrabold text-base text-[#333333]">Contact Page FAQs (Edit, Add or Remove)</h4>
                <p className="text-xs text-gray-500">
                  All questions and answers below appear directly on the Contact page. Edit any text inline or insert new questions.
                </p>
              </div>
              <span className="text-xs font-bold text-[#F5A623] bg-amber-50 px-3 py-1 rounded-full">
                {faqs.length} FAQs Live
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">FAQ Section Title</label>
              <input
                type="text"
                value={content.contactFaqsTitle || ''}
                onChange={(e) => handleFieldChange('contactFaqsTitle', e.target.value)}
                placeholder="Frequently Asked Questions"
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            {/* Add FAQ form */}
            <div className="bg-gray-50/70 p-4 rounded-2xl border border-gray-200/70 space-y-3">
              <span className="text-xs font-bold text-gray-800 block">Add New Question &amp; Answer</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    placeholder="Customer Question (e.g. Can I check the product before paying?)"
                    value={newQuestion}
                    onChange={(e) => setNewQuestion(e.target.value)}
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as any)}
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
                  >
                    <option value="payments">Payments &amp; COD</option>
                    <option value="delivery">Delivery &amp; Shipping</option>
                    <option value="orders">Orders &amp; Tracking</option>
                    <option value="products">Quality &amp; Warranties</option>
                  </select>
                </div>
              </div>

              <textarea
                rows={2}
                placeholder="Clear, simple answer for the customer..."
                value={newAnswer}
                onChange={(e) => setNewAnswer(e.target.value)}
                className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-[#F5A623]"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddFaq}
                  disabled={!newQuestion.trim() || !newAnswer.trim()}
                  className="bg-[#333333] hover:bg-black text-white text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Insert Question</span>
                </button>
              </div>
            </div>

            {/* Inline-editable List of current FAQs */}
            <div className="space-y-3">
              {faqs.map((faq, index) => (
                <div
                  key={faq.id || index}
                  className="p-4 rounded-2xl border border-gray-200/80 bg-white shadow-2xs space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Edit3 className="w-3.5 h-3.5 text-[#F5A623]" />
                      <span className="text-[11px] font-bold text-gray-500">FAQ #{index + 1}</span>
                      <select
                        value={faq.category || 'orders'}
                        onChange={(e) => handleUpdateFaq(index, 'category', e.target.value)}
                        className="text-[11px] font-bold bg-gray-100 text-gray-700 px-2 py-0.5 rounded-lg border border-gray-200 focus:outline-none"
                      >
                        <option value="payments">Payments &amp; COD</option>
                        <option value="delivery">Delivery &amp; Shipping</option>
                        <option value="orders">Orders &amp; Tracking</option>
                        <option value="products">Quality &amp; Warranties</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFaq(faq.id, index)}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 transition-colors cursor-pointer"
                      title="Remove Question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={faq.question || faq.q || ''}
                    onChange={(e) => handleUpdateFaq(index, 'question', e.target.value)}
                    placeholder="FAQ Question"
                    className="w-full text-xs font-bold bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />

                  <textarea
                    rows={2}
                    value={faq.answer || faq.a || ''}
                    onChange={(e) => handleUpdateFaq(index, 'answer', e.target.value)}
                    placeholder="FAQ Answer"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 2: HOME, HEADER & FOOTER ================= */}
      {activeSubTab === 'home_footer' && (
        <div className="space-y-8">
          {/* Header & Hero Banner Copy */}
          <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-gray-100">
              <div className="w-10 h-10 rounded-2xl bg-amber-50 text-[#F5A623] flex items-center justify-center">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-extrabold text-base text-[#333333]">Header, Storefront Hero &amp; Banners</h4>
                <p className="text-xs text-gray-500">
                  Edit your brand name, header badge, hero copy, delivery policy strip, trust cards, and VIP WhatsApp section.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Store Brand Name</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="BORICART"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Header Cash on Delivery Pill Text</label>
                <input
                  type="text"
                  value={content.headerCodBadge || ''}
                  onChange={(e) => handleFieldChange('headerCodBadge', e.target.value)}
                  placeholder="Cash on Delivery Available"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Tagline Pill</label>
                <input
                  type="text"
                  value={heroTagline}
                  onChange={(e) => setHeroTagline(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Headline Line 1</label>
                <input
                  type="text"
                  value={heroHeadline}
                  onChange={(e) => setHeroHeadline(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Headline Line 2 (Orange)</label>
                <input
                  type="text"
                  value={heroSubhead}
                  onChange={(e) => setHeroSubhead(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Button Text</label>
                <input
                  type="text"
                  value={heroButtonText}
                  onChange={(e) => setHeroButtonText(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Description</label>
                <textarea
                  rows={2}
                  value={heroDescription}
                  onChange={(e) => setHeroDescription(e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* Home Sections */}
          <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="pb-4 border-b border-gray-100">
              <h4 className="font-extrabold text-base text-[#333333]">Home Page Strips, Promo Banner &amp; VIP Box</h4>
              <p className="text-xs text-gray-500">
                Leave any field blank to keep the default wording, or customize every heading and button label below.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Delivery Strip Headline</label>
                <input
                  type="text"
                  value={content.homeDeliveryBannerTitle || ''}
                  onChange={(e) => handleFieldChange('homeDeliveryBannerTitle', e.target.value)}
                  placeholder="Free Delivery on Bundle Offers & Single Orders ₦25,000+"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Delivery Strip Subtitle</label>
                <textarea
                  rows={2}
                  value={content.homeDeliveryBannerSubtitle || ''}
                  onChange={(e) => handleFieldChange('homeDeliveryBannerSubtitle', e.target.value)}
                  placeholder="Everything is 100% online — we bring your order directly to your doorstep across all 36 Nigerian states & FCT Abuja..."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Dark Promo Banner Tagline</label>
                <input
                  type="text"
                  value={content.homePromoTag || ''}
                  onChange={(e) => handleFieldChange('homePromoTag', e.target.value)}
                  placeholder="Everyday Solutions"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Dark Promo Banner Title</label>
                <input
                  type="text"
                  value={content.homePromoTitle || ''}
                  onChange={(e) => handleFieldChange('homePromoTitle', e.target.value)}
                  placeholder="Shop Smart. Save More."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Dark Promo Description</label>
                <input
                  type="text"
                  value={content.homePromoDesc || ''}
                  onChange={(e) => handleFieldChange('homePromoDesc', e.target.value)}
                  placeholder="Discover practical everyday products at great prices with nationwide delivery."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Dark Promo Button Label</label>
                <input
                  type="text"
                  value={content.homePromoBtn || ''}
                  onChange={(e) => handleFieldChange('homePromoBtn', e.target.value)}
                  placeholder="Start Shopping"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Trust Card 1 Title / Subtitle</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={content.homeWhy1Title || ''}
                    onChange={(e) => handleFieldChange('homeWhy1Title', e.target.value)}
                    placeholder="Secure Shopping"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <input
                    type="text"
                    value={content.homeWhy1Desc || ''}
                    onChange={(e) => handleFieldChange('homeWhy1Desc', e.target.value)}
                    placeholder="Your data is safe"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Trust Card 2 Title / Subtitle</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={content.homeWhy2Title || ''}
                    onChange={(e) => handleFieldChange('homeWhy2Title', e.target.value)}
                    placeholder="Fast Delivery"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <input
                    type="text"
                    value={content.homeWhy2Desc || ''}
                    onChange={(e) => handleFieldChange('homeWhy2Desc', e.target.value)}
                    placeholder="Across Nigeria"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Trust Card 3 Title / Subtitle</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={content.homeWhy3Title || ''}
                    onChange={(e) => handleFieldChange('homeWhy3Title', e.target.value)}
                    placeholder="Dedicated Support"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <input
                    type="text"
                    value={content.homeWhy3Desc || ''}
                    onChange={(e) => handleFieldChange('homeWhy3Desc', e.target.value)}
                    placeholder="We're here to help"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Trust Card 4 Title / Subtitle</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={content.homeWhy4Title || ''}
                    onChange={(e) => handleFieldChange('homeWhy4Title', e.target.value)}
                    placeholder="Satisfaction Guaranteed"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <input
                    type="text"
                    value={content.homeWhy4Desc || ''}
                    onChange={(e) => handleFieldChange('homeWhy4Desc', e.target.value)}
                    placeholder="Shop with confidence"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">VIP WhatsApp Section Heading</label>
                <input
                  type="text"
                  value={content.homeVipTitle || ''}
                  onChange={(e) => handleFieldChange('homeVipTitle', e.target.value)}
                  placeholder="Join Our VIP WhatsApp Community"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">VIP WhatsApp Button Text</label>
                <input
                  type="text"
                  value={content.homeVipBtn || ''}
                  onChange={(e) => handleFieldChange('homeVipBtn', e.target.value)}
                  placeholder="Join WhatsApp Community"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">VIP WhatsApp Description</label>
                <input
                  type="text"
                  value={content.homeVipDesc || ''}
                  onChange={(e) => handleFieldChange('homeVipDesc', e.target.value)}
                  placeholder="Discover new products, practical solutions, and receive special discount offers directly on your WhatsApp."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>

          {/* Footer & Social Links */}
          <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="pb-4 border-b border-gray-100">
              <h4 className="font-extrabold text-base text-[#333333]">Footer Text, Social Links &amp; Copyright</h4>
              <p className="text-xs text-gray-500">
                Customize the footer description, social media URLs (Header &amp; Footer), location note, dispatch schedule, and copyright line.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Footer Brand Bio</label>
                <textarea
                  rows={2}
                  value={content.footerBio || ''}
                  onChange={(e) => handleFieldChange('footerBio', e.target.value)}
                  placeholder="BORICART (boricart.com.ng) is a direct-to-consumer consumer brand..."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Footer Location Line</label>
                <input
                  type="text"
                  value={content.footerLocationLine || ''}
                  onChange={(e) => handleFieldChange('footerLocationLine', e.target.value)}
                  placeholder="100% Online Store • Nationwide Nigeria"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Footer Dispatch Schedule</label>
                <input
                  type="text"
                  value={content.footerDispatchHours || ''}
                  onChange={(e) => handleFieldChange('footerDispatchHours', e.target.value)}
                  placeholder="Doorstep delivery active Mon - Sat across all 36 States + FCT."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Footer Copyright Text</label>
                <input
                  type="text"
                  value={content.footerCopyright || ''}
                  onChange={(e) => handleFieldChange('footerCopyright', e.target.value)}
                  placeholder="© 2026 BORICART (boricart.com.ng). Everyday Solutions. Better Living. All rights reserved."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Facebook Page URL</label>
                <input
                  type="text"
                  value={content.socialFacebookUrl || ''}
                  onChange={(e) => handleFieldChange('socialFacebookUrl', e.target.value)}
                  placeholder="https://facebook.com/yourpage"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Instagram URL</label>
                <input
                  type="text"
                  value={content.socialInstagramUrl || ''}
                  onChange={(e) => handleFieldChange('socialInstagramUrl', e.target.value)}
                  placeholder="https://instagram.com/yourhandle"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">TikTok URL</label>
                <input
                  type="text"
                  value={content.socialTiktokUrl || ''}
                  onChange={(e) => handleFieldChange('socialTiktokUrl', e.target.value)}
                  placeholder="https://tiktok.com/@yourhandle"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">YouTube / Pinterest URL</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={content.socialYoutubeUrl || ''}
                    onChange={(e) => handleFieldChange('socialYoutubeUrl', e.target.value)}
                    placeholder="YouTube URL"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <input
                    type="text"
                    value={content.socialPinterestUrl || ''}
                    onChange={(e) => handleFieldChange('socialPinterestUrl', e.target.value)}
                    placeholder="Pinterest URL"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 3: ABOUT PAGE ================= */}
      {activeSubTab === 'about' && (
        <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="pb-4 border-b border-gray-100">
            <h4 className="font-extrabold text-base text-[#333333]">About Us Page Customizer</h4>
            <p className="text-xs text-gray-500">
              Shape the brand narrative, customer promise, the 4 pillars, and call-to-action presented on the /about page.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Eyebrow Label</label>
                <input
                  type="text"
                  value={content.aboutHeroEyebrow || ''}
                  onChange={(e) => handleFieldChange('aboutHeroEyebrow', e.target.value)}
                  placeholder="The Boricart Story"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Page Title</label>
                <input
                  type="text"
                  value={content.aboutTitle || ''}
                  onChange={(e) => handleFieldChange('aboutTitle', e.target.value)}
                  placeholder="Everyday Solutions. Better Living."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Mission Subtitle / Lead Paragraph</label>
              <textarea
                rows={2}
                value={content.aboutSubtitle || ''}
                onChange={(e) => handleFieldChange('aboutSubtitle', e.target.value)}
                placeholder="Boricart is an authentic Nigerian consumer brand..."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Story Section Heading</label>
              <input
                type="text"
                value={content.aboutWhyHeading || ''}
                onChange={(e) => handleFieldChange('aboutWhyHeading', e.target.value)}
                placeholder="Eliminating the Guesswork in Nigerian E-Commerce"
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Our Origin Story</label>
              <textarea
                rows={4}
                value={content.aboutStory || ''}
                onChange={(e) => handleFieldChange('aboutStory', e.target.value)}
                placeholder="Detail why Boricart was created..."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">The Boricart Mission</label>
                <textarea
                  rows={3}
                  value={content.aboutMission || ''}
                  onChange={(e) => handleFieldChange('aboutMission', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Customer Quality Promise</label>
                <textarea
                  rows={3}
                  value={content.aboutPromise || ''}
                  onChange={(e) => handleFieldChange('aboutPromise', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            {/* Editable 4 Pillars */}
            <div className="pt-4 border-t border-gray-100 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Core Pillars Heading</label>
                  <input
                    type="text"
                    value={content.aboutPillarsHeading || ''}
                    onChange={(e) => handleFieldChange('aboutPillarsHeading', e.target.value)}
                    placeholder="What Defines Boricart"
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">About Feature Photo URL</label>
                  <input
                    type="text"
                    value={content.aboutImage || ''}
                    onChange={(e) => handleFieldChange('aboutImage', e.target.value)}
                    placeholder="https://..."
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200/70 space-y-2">
                  <input
                    type="text"
                    value={content.aboutPillar1Title || ''}
                    onChange={(e) => handleFieldChange('aboutPillar1Title', e.target.value)}
                    placeholder="01 Pillar Title: Single-Brand Accountability"
                    className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <textarea
                    rows={2}
                    value={content.aboutPillar1Desc || ''}
                    onChange={(e) => handleFieldChange('aboutPillar1Desc', e.target.value)}
                    placeholder="01 Pillar Description..."
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>

                <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200/70 space-y-2">
                  <input
                    type="text"
                    value={content.aboutPillar2Title || ''}
                    onChange={(e) => handleFieldChange('aboutPillar2Title', e.target.value)}
                    placeholder="02 Pillar Title: 100% Cash on Delivery"
                    className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <textarea
                    rows={2}
                    value={content.aboutPillar2Desc || ''}
                    onChange={(e) => handleFieldChange('aboutPillar2Desc', e.target.value)}
                    placeholder="02 Pillar Description..."
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>

                <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200/70 space-y-2">
                  <input
                    type="text"
                    value={content.aboutPillar3Title || ''}
                    onChange={(e) => handleFieldChange('aboutPillar3Title', e.target.value)}
                    placeholder="03 Pillar Title: Nationwide Express Dispatch"
                    className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <textarea
                    rows={2}
                    value={content.aboutPillar3Desc || ''}
                    onChange={(e) => handleFieldChange('aboutPillar3Desc', e.target.value)}
                    placeholder="03 Pillar Description..."
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>

                <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200/70 space-y-2">
                  <input
                    type="text"
                    value={content.aboutPillar4Title || ''}
                    onChange={(e) => handleFieldChange('aboutPillar4Title', e.target.value)}
                    placeholder="04 Pillar Title: Human Customer Care"
                    className="w-full text-xs font-bold bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                  <textarea
                    rows={2}
                    value={content.aboutPillar4Desc || ''}
                    onChange={(e) => handleFieldChange('aboutPillar4Desc', e.target.value)}
                    placeholder="04 Pillar Description..."
                    className="w-full text-xs bg-white border border-gray-200 rounded-xl px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Core Brand Values (One value per line)
              </label>
              <textarea
                rows={4}
                value={valuesInput}
                onChange={(e) => setValuesInput(e.target.value)}
                placeholder="100% Guaranteed Authenticity&#10;Nationwide Cash on Delivery&#10;Rigorous Real-World Testing&#10;7-Day No-Hassle Swap Guarantee"
                className="w-full text-xs font-mono bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Bottom CTA Heading</label>
                <input
                  type="text"
                  value={content.aboutCtaHeading || ''}
                  onChange={(e) => handleFieldChange('aboutCtaHeading', e.target.value)}
                  placeholder="Ready to Upgrade Your Daily Living?"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Bottom CTA Button Label</label>
                <input
                  type="text"
                  value={content.aboutCtaButtonText || ''}
                  onChange={(e) => handleFieldChange('aboutCtaButtonText', e.target.value)}
                  placeholder="Explore Boricart Catalog"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 4: DELIVERY & RETURNS POLICY ================= */}
      {activeSubTab === 'delivery' && (
        <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="pb-4 border-b border-gray-100">
            <h4 className="font-extrabold text-base text-[#333333]">Delivery Details &amp; Returns CMS</h4>
            <p className="text-xs text-gray-500">
              Set the delivery timelines, Cash on Delivery doorstep rules, and swap guarantee copy shown on /delivery-policy.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Delivery Policy Page Title</label>
                <input
                  type="text"
                  value={content.deliveryHeadline || ''}
                  onChange={(e) => handleFieldChange('deliveryHeadline', e.target.value)}
                  placeholder="Boricart Delivery & Returns Policy"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Warranty Guarantee Period (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={content.warrantyPeriodDays ?? 7}
                  onChange={(e) => handleFieldChange('warrantyPeriodDays', Number(e.target.value) || 7)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Major Cities Express Title
                </label>
                <input
                  type="text"
                  value={content.deliveryHubsTitle || ''}
                  onChange={(e) => handleFieldChange('deliveryHubsTitle', e.target.value)}
                  placeholder="Major Hubs Express Dispatch"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 mb-2"
                />
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Major Cities Delivery Timeline Details
                </label>
                <textarea
                  rows={2}
                  value={content.deliveryLagosInfo || ''}
                  onChange={(e) => handleFieldChange('deliveryLagosInfo', e.target.value)}
                  placeholder="1 to 2 business days doorstep delivery to major cities & commercial hubs nationwide."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nationwide States Title
                </label>
                <input
                  type="text"
                  value={content.deliveryNationwideTitle || ''}
                  onChange={(e) => handleFieldChange('deliveryNationwideTitle', e.target.value)}
                  placeholder="Nationwide (All 36 States & FCT)"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 mb-2"
                />
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nationwide Delivery Timeline (All 36 States + FCT)
                </label>
                <textarea
                  rows={2}
                  value={content.deliveryNationwideInfo || ''}
                  onChange={(e) => handleFieldChange('deliveryNationwideInfo', e.target.value)}
                  placeholder="2 to 4 business days doorstep delivery across Abuja, Port Harcourt, Ibadan, Kano, Enugu, Lagos, and all 36 Nigerian states."
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Cash on Delivery Doorstep Inspection Guarantee
              </label>
              <textarea
                rows={2}
                value={content.deliveryCodGuarantee || ''}
                onChange={(e) => handleFieldChange('deliveryCodGuarantee', e.target.value)}
                placeholder="Pay cash or via instant POS transfer only when you inspect and receive your order at your doorstep."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Replacement / Returns Policy
              </label>
              <textarea
                rows={3}
                value={content.returnsPolicyText || ''}
                onChange={(e) => handleFieldChange('returnsPolicyText', e.target.value)}
                placeholder="If a product arrives with any factory defect, notify us within 7 days for a 100% free swap."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Product Warranty &amp; Brand Guarantee Text
              </label>
              <textarea
                rows={2}
                value={content.warrantyText || content.warrantyPolicyText || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setContent((prev) => ({
                    ...prev,
                    warrantyText: val,
                    warrantyPolicyText: val,
                  }));
                }}
                placeholder="All Boricart solutions include our standard 7-Day Replacement Guarantee..."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 5: LEGAL (TERMS & PRIVACY) ================= */}
      {activeSubTab === 'legal' && (
        <div className="bg-white rounded-3xl border border-gray-100 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="pb-4 border-b border-gray-100">
            <h4 className="font-extrabold text-base text-[#333333]">Terms of Service &amp; Privacy Policy</h4>
            <p className="text-xs text-gray-500">
              Manage customer legal agreements, data protection disclosures, and store policies shown on /terms and /privacy.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Terms Page Headline</label>
                <input
                  type="text"
                  value={content.termsHeadline || ''}
                  onChange={(e) => handleFieldChange('termsHeadline', e.target.value)}
                  placeholder="Terms and Conditions of Service"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Privacy Page Headline</label>
                <input
                  type="text"
                  value={content.privacyHeadline || ''}
                  onChange={(e) => handleFieldChange('privacyHeadline', e.target.value)}
                  placeholder="Boricart Privacy Policy"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Policy Date / Subtitle</label>
                <input
                  type="text"
                  value={content.policyLastUpdated || ''}
                  onChange={(e) => handleFieldChange('policyLastUpdated', e.target.value)}
                  placeholder="Last revised: December 2026"
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Terms and Conditions</label>
              <textarea
                rows={6}
                value={content.termsConditionsText || content.termsContent || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setContent((prev) => ({
                    ...prev,
                    termsConditionsText: val,
                    termsContent: val,
                  }));
                }}
                placeholder="Boricart operates as a direct-to-consumer store..."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Privacy Policy</label>
              <textarea
                rows={6}
                value={content.privacyPolicyText || content.privacyContent || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setContent((prev) => ({
                    ...prev,
                    privacyPolicyText: val,
                    privacyContent: val,
                  }));
                }}
                placeholder="Boricart respects your privacy..."
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom Save Action */}
      <div className="pt-2 flex items-center justify-end">
        <button
          type="button"
          onClick={() => handleSaveAllPages()}
          disabled={isSaving}
          className="bg-[#F5A623] hover:bg-[#D98200] text-white font-black py-3.5 px-8 rounded-2xl text-xs sm:text-sm shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Saving All Changes...' : 'Save All Page & Contact Changes'}</span>
        </button>
      </div>
    </div>
  );
};
