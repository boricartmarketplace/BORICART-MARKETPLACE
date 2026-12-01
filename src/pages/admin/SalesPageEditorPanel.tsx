import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { SalesPageConfig, SalesPageHowItWorksStep } from '../../types';

interface SalesPageEditorPanelProps {
  config: SalesPageConfig;
  productName: string;
  onChange: (next: SalesPageConfig) => void;
}

const DEFAULT_STEPS: SalesPageHowItWorksStep[] = [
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

type GroupKey =
  | 'header_hero'
  | 'banner_seals'
  | 'video_gallery_deal'
  | 'story_sections'
  | 'how_it_works'
  | 'reviews_guarantee_faq'
  | 'checkout_footer';

export const SalesPageEditorPanel: React.FC<SalesPageEditorPanelProps> = ({
  config,
  productName,
  onChange,
}) => {
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({
    header_hero: true,
    banner_seals: false,
    video_gallery_deal: false,
    story_sections: false,
    how_it_works: false,
    reviews_guarantee_faq: false,
    checkout_footer: false,
  });

  const toggleGroup = (key: GroupKey) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAll = (open: boolean) => {
    setOpenGroups({
      header_hero: open,
      banner_seals: open,
      video_gallery_deal: open,
      story_sections: open,
      how_it_works: open,
      reviews_guarantee_faq: open,
      checkout_footer: open,
    });
  };

  const updateField = <K extends keyof SalesPageConfig>(
    field: K,
    value: SalesPageConfig[K]
  ) => {
    onChange({
      ...config,
      [field]: value,
    });
  };

  const steps: SalesPageHowItWorksStep[] =
    config.howItWorksSteps && config.howItWorksSteps.length === 3
      ? config.howItWorksSteps
      : DEFAULT_STEPS;

  const updateStep = (
    index: number,
    field: 'title' | 'description',
    value: string
  ) => {
    const nextSteps = steps.map((st, idx) =>
      idx === index ? { ...st, [field]: value } : st
    );
    updateField('howItWorksSteps', nextSteps);
  };

  const safeProductName = productName.trim() || 'This Product';

  const renderToggle = (
    label: string,
    checked: boolean,
    onToggle: (val: boolean) => void
  ) => (
    <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer hover:bg-gray-100/70 transition-colors">
      <span className="flex items-center gap-2 text-xs font-bold text-gray-800">
        {checked ? (
          <Eye className="w-4 h-4 text-emerald-600 shrink-0" />
        ) : (
          <EyeOff className="w-4 h-4 text-gray-400 shrink-0" />
        )}
        <span>{label}</span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onToggle(e.target.checked)}
        className="w-4 h-4 text-[#F5A623] rounded focus:ring-[#F5A623] cursor-pointer"
      />
    </label>
  );

  const renderGroupHeader = (
    key: GroupKey,
    title: string,
    subtitle: string
  ) => {
    const isOpen = openGroups[key];
    return (
      <button
        type="button"
        onClick={() => toggleGroup(key)}
        className="w-full px-4 py-3.5 bg-gray-50 hover:bg-gray-100/80 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
      >
        <div>
          <span className="text-xs sm:text-sm font-black text-gray-900 block">
            {title}
          </span>
          <span className="text-[11px] text-gray-500 block mt-0.5">
            {subtitle}
          </span>
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-gray-500 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
        )}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="p-4 bg-white rounded-2xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gray-900 text-[#F5A623] flex items-center justify-center shrink-0">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-gray-900">
              Full Sales Page Text & Visibility Controls
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Edit every headline, label, button, trust seal, step, checkout notice, and footer line shown on this product&apos;s sales page. Leave any field empty to use its default wording.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => expandAll(true)}
            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => expandAll(false)}
            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            Collapse All
          </button>
          <button
            type="button"
            onClick={() => onChange({})}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            title="Clear custom overrides and restore default sales page text"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* 1. HEADER & HERO SECTION */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'header_hero',
          '1. Top Strip, Header & Hero Headline Bar',
          'Store header labels, top CTA button, eyebrow badge, rating bar, stock status & hero caption'
        )}
        {openGroups.header_hero && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            {renderToggle(
              'Show Top Red Urgency Announcement Strip',
              config.showUrgencyStrip !== false,
              (val) => updateField('showUrgencyStrip', val)
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Header Top Label
                </label>
                <input
                  type="text"
                  placeholder="Official Direct Store"
                  value={config.headerStoreLabel || ''}
                  onChange={(e) => updateField('headerStoreLabel', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Header Subtitle
                </label>
                <input
                  type="text"
                  placeholder="Nationwide Cash on Delivery"
                  value={config.headerSubLabel || ''}
                  onChange={(e) => updateField('headerSubLabel', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Header CTA Button Text
                </label>
                <input
                  type="text"
                  placeholder="Order Now"
                  value={config.headerButtonText || ''}
                  onChange={(e) => updateField('headerButtonText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Hero Eyebrow Tag (Above Main Headline)
                </label>
                <input
                  type="text"
                  placeholder="Problem-Solving Everyday Innovation"
                  value={config.heroEyebrow || ''}
                  onChange={(e) => updateField('heroEyebrow', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Hero Image Bottom Caption
                </label>
                <input
                  type="text"
                  placeholder="Pay on Delivery Available Nationwide • Zero Upfront Risk"
                  value={config.heroImageCaption || ''}
                  onChange={(e) => updateField('heroImageCaption', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Rating Score Text
                </label>
                <input
                  type="text"
                  placeholder="4.9 / 5.0"
                  value={config.ratingText || ''}
                  onChange={(e) => updateField('ratingText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Verified Buyers Count Text
                </label>
                <input
                  type="text"
                  placeholder="(Over 350+ Verified Nigerian Buyers)"
                  value={config.buyerCountText || ''}
                  onChange={(e) => updateField('buyerCountText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Stock Availability Label
                </label>
                <input
                  type="text"
                  placeholder="In Stock & Ready to Dispatch"
                  value={config.stockBadgeText || ''}
                  onChange={(e) => updateField('stockBadgeText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. QUICK PROMO BANNER & TRUST SEALS */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'banner_seals',
          '2. Quick Promo Banner & 3 Trust Seals',
          'Top price jump banner wording & the 3 guarantee icons under the hero photo'
        )}
        {openGroups.banner_seals && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            {renderToggle(
              'Show Quick Jump Promotional Sale Banner',
              config.showQuickBanner !== false,
              (val) => updateField('showQuickBanner', val)
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Promo Banner Top Heading
                </label>
                <input
                  type="text"
                  placeholder="TODAY'S DIRECT PROMOTIONAL SALE • 100% PAY ON DELIVERY"
                  value={config.quickBannerTitle || ''}
                  onChange={(e) => updateField('quickBannerTitle', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Promo Banner Button Text
                </label>
                <input
                  type="text"
                  placeholder="Go Directly to Package Deals & Order Form"
                  value={config.quickBannerButtonText || ''}
                  onChange={(e) =>
                    updateField('quickBannerButtonText', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Promo Banner Description
                </label>
                <textarea
                  rows={2}
                  placeholder="Ready to claim your discount package? Skip the long text and fill the 60-second delivery form below with ₦0 upfront payment."
                  value={config.quickBannerText || ''}
                  onChange={(e) => updateField('quickBannerText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 space-y-3">
              {renderToggle(
                'Show 3 Trust Seals Below Main Photo',
                config.showTrustSeals !== false,
                (val) => updateField('showTrustSeals', val)
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Trust Seal 1
                  </label>
                  <input
                    type="text"
                    placeholder="Inspect Before Paying"
                    value={config.trustSeal1 || ''}
                    onChange={(e) => updateField('trustSeal1', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Trust Seal 2
                  </label>
                  <input
                    type="text"
                    placeholder="Speedy Dispatch"
                    value={config.trustSeal2 || ''}
                    onChange={(e) => updateField('trustSeal2', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Trust Seal 3
                  </label>
                  <input
                    type="text"
                    placeholder="7-Day Replacement"
                    value={config.trustSeal3 || ''}
                    onChange={(e) => updateField('trustSeal3', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. VIDEO, GALLERY, TIMER & DEAL BOX */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'video_gallery_deal',
          '3. Video Section, Photo Gallery, Timer & Price Deal Box',
          'Customize video & gallery titles, stock scarcity warning & main orange CTA button'
        )}
        {openGroups.video_gallery_deal && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Video Section Eyebrow
                </label>
                <input
                  type="text"
                  placeholder="Product Video Demonstration"
                  value={config.videoEyebrow || ''}
                  onChange={(e) => updateField('videoEyebrow', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Video Section Heading
                </label>
                <input
                  type="text"
                  placeholder={`Watch ${safeProductName} In Action`}
                  value={config.videoHeading || ''}
                  onChange={(e) => updateField('videoHeading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Video Section Subtitle
                </label>
                <input
                  type="text"
                  placeholder="See the real quality and performance before placing your Pay-on-Delivery order."
                  value={config.videoSubheading || ''}
                  onChange={(e) => updateField('videoSubheading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Video Section CTA Button
                </label>
                <input
                  type="text"
                  placeholder="Order Now — Pay on Delivery"
                  value={config.videoButtonText || ''}
                  onChange={(e) => updateField('videoButtonText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 space-y-3">
              {renderToggle(
                'Show 4-Photo Visual Gallery Section',
                config.showGallery !== false,
                (val) => updateField('showGallery', val)
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Gallery Section Heading
                  </label>
                  <input
                    type="text"
                    placeholder="Closer Look: Product Gallery"
                    value={config.galleryHeading || ''}
                    onChange={(e) => updateField('galleryHeading', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Gallery Section Subtitle
                  </label>
                  <input
                    type="text"
                    placeholder="Tap any photo to inspect every angle and detail up close."
                    value={config.gallerySubheading || ''}
                    onChange={(e) => updateField('gallerySubheading', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Countdown Scarcity Warning Line
                </label>
                <input
                  type="text"
                  placeholder="Warning: Only few units remaining in warehouse at this promotional rate. Once sold out, price reverts to regular retail price."
                  value={config.timerScarcityText || ''}
                  onChange={(e) => updateField('timerScarcityText', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Price Box Eyebrow
                  </label>
                  <input
                    type="text"
                    placeholder="Special Direct-To-Consumer Deal"
                    value={config.dealEyebrow || ''}
                    onChange={(e) => updateField('dealEyebrow', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Main Price Box CTA Button
                  </label>
                  <input
                    type="text"
                    placeholder="CLICK HERE TO ORDER NOW — PAY ON DELIVERY"
                    value={config.dealButtonText || ''}
                    onChange={(e) => updateField('dealButtonText', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Price Box Security Note
                  </label>
                  <input
                    type="text"
                    placeholder="Guaranteed Safe Delivery • No Online Card Needed"
                    value={config.dealSecurityNote || ''}
                    onChange={(e) => updateField('dealSecurityNote', e.target.value)}
                    className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. STORY, PROBLEM/SOLUTION, BENEFITS & DESCRIPTION HEADINGS */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'story_sections',
          '4. Story, Problem/Solution, Benefits & Description Headings',
          'Customize all section titles across the middle of the sales letter'
        )}
        {openGroups.story_sections && (
          <div className="p-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Story Eyebrow Label
              </label>
              <input
                type="text"
                placeholder="The Relatable Story Behind This Innovation"
                value={config.storyEyebrow || ''}
                onChange={(e) => updateField('storyEyebrow', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Story Action Link Text
              </label>
              <input
                type="text"
                placeholder="Claim This Solution Today →"
                value={config.storyCtaText || ''}
                onChange={(e) => updateField('storyCtaText', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Problem Card Title
              </label>
              <input
                type="text"
                placeholder="The Problem You Face"
                value={config.problemHeading || ''}
                onChange={(e) => updateField('problemHeading', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Solution Card Title
              </label>
              <input
                type="text"
                placeholder="The Boricart Solution"
                value={config.solutionHeading || ''}
                onChange={(e) => updateField('solutionHeading', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Benefits Section Heading
              </label>
              <input
                type="text"
                placeholder={`Why You Need ${safeProductName} In Your Home`}
                value={config.benefitsHeading || ''}
                onChange={(e) => updateField('benefitsHeading', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Description Section Heading
              </label>
              <input
                type="text"
                placeholder="Detailed Product Description & Features"
                value={config.descriptionHeading || ''}
                onChange={(e) => updateField('descriptionHeading', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Specifications Box Heading
              </label>
              <input
                type="text"
                placeholder="Specifications & Box Contents"
                value={config.specificationsHeading || ''}
                onChange={(e) =>
                  updateField('specificationsHeading', e.target.value)
                }
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>
          </div>
        )}
      </div>

      {/* 5. HOW IT WORKS (3 STEPS) */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'how_it_works',
          '5. "How It Works" 3-Step Section',
          'Edit the section title and all 3 delivery/ordering step cards (or hide the section)'
        )}
        {openGroups.how_it_works && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            {renderToggle(
              'Show "How It Works" 3-Step Section',
              config.showHowItWorks !== false,
              (val) => updateField('showHowItWorks', val)
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Section Heading
              </label>
              <input
                type="text"
                placeholder="How It Works in 3 Easy Steps"
                value={config.howItWorksHeading || ''}
                onChange={(e) => updateField('howItWorksHeading', e.target.value)}
                className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2"
                >
                  <span className="text-[11px] font-black text-gray-600 uppercase">
                    Step {idx + 1}
                  </span>
                  <input
                    type="text"
                    placeholder={DEFAULT_STEPS[idx].title}
                    value={step.title}
                    onChange={(e) => updateStep(idx, 'title', e.target.value)}
                    className="w-full text-xs font-bold bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[#F5A623]"
                  />
                  <textarea
                    rows={3}
                    placeholder={DEFAULT_STEPS[idx].description}
                    value={step.description}
                    onChange={(e) =>
                      updateStep(idx, 'description', e.target.value)
                    }
                    className="w-full text-xs bg-white border border-gray-200 rounded-lg p-2 focus:outline-none focus:border-[#F5A623]"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 6. REVIEWS, GUARANTEE & FAQS */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'reviews_guarantee_faq',
          '6. Reviews, Guarantee & FAQs Headings + Show/Hide',
          'Control visibility and section titles for Testimonials, Guarantee Seal, and FAQs'
        )}
        {openGroups.reviews_guarantee_faq && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {renderToggle(
                'Show Customer Reviews',
                config.showReviews !== false,
                (val) => updateField('showReviews', val)
              )}
              {renderToggle(
                'Show Guarantee Box',
                config.showGuarantee !== false,
                (val) => updateField('showGuarantee', val)
              )}
              {renderToggle(
                'Show FAQs Accordion',
                config.showFaqs !== false,
                (val) => updateField('showFaqs', val)
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Reviews Eyebrow Label
                </label>
                <input
                  type="text"
                  placeholder="Real Testimonials"
                  value={config.reviewsEyebrow || ''}
                  onChange={(e) => updateField('reviewsEyebrow', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Reviews Section Heading
                </label>
                <input
                  type="text"
                  placeholder="What Customers Across Nigeria Are Saying"
                  value={config.reviewsHeading || ''}
                  onChange={(e) => updateField('reviewsHeading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Guarantee Box Heading
                </label>
                <input
                  type="text"
                  placeholder="Our 100% Iron-Clad Cash on Delivery Guarantee"
                  value={config.guaranteeHeading || ''}
                  onChange={(e) => updateField('guaranteeHeading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  FAQs Section Heading
                </label>
                <input
                  type="text"
                  placeholder="Frequently Asked Questions"
                  value={config.faqsHeading || ''}
                  onChange={(e) => updateField('faqsHeading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 7. CHECKOUT FORM, STICKY BAR & FOOTER */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        {renderGroupHeader(
          'checkout_footer',
          '7. Order Form (#checkout), Delivery Notice, Sticky Bar & Footer',
          'Edit checkout headings, delivery warning notice, submit button, sticky bottom CTA & footer copy'
        )}
        {openGroups.checkout_footer && (
          <div className="p-4 border-t border-gray-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Order Form Top Tag
                </label>
                <input
                  type="text"
                  placeholder="Zero Upfront Payment • Pay on Arrival"
                  value={config.checkoutBadge || ''}
                  onChange={(e) => updateField('checkoutBadge', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Order Form Main Heading
                </label>
                <input
                  type="text"
                  placeholder="Claim Your Order Now"
                  value={config.checkoutHeading || ''}
                  onChange={(e) => updateField('checkoutHeading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Order Form Subheading
                </label>
                <textarea
                  rows={2}
                  placeholder="Please fill the 60-second delivery form below accurately. A customer service agent will contact you to dispatch your package."
                  value={config.checkoutSubheading || ''}
                  onChange={(e) =>
                    updateField('checkoutSubheading', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 space-y-3">
              {renderToggle(
                'Show Important Delivery Instructions Warning Box',
                config.showImportantNotice !== false,
                (val) => updateField('showImportantNotice', val)
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Delivery Notice Title
                </label>
                <input
                  type="text"
                  placeholder="Important Delivery Instructions:"
                  value={config.importantNoticeTitle || ''}
                  onChange={(e) =>
                    updateField('importantNoticeTitle', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Delivery Notice Instructions (Line breaks preserved)
                </label>
                <textarea
                  rows={3}
                  placeholder={
                    '1. Please ONLY place this order if you are ready to receive your parcel within 1 to 4 business days.\n2. Ensure you have the cash or bank transfer ready upon delivery.\n3. If you will be traveling or unavailable, please do not order now.'
                  }
                  value={config.importantNoticeBody || ''}
                  onChange={(e) =>
                    updateField('importantNoticeBody', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Step 1 Heading (Package Selection)
                </label>
                <input
                  type="text"
                  placeholder="Step 1: Choose Your Preferred Package Deal *"
                  value={config.step1Heading || ''}
                  onChange={(e) => updateField('step1Heading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Step 2 Heading (Delivery Details)
                </label>
                <input
                  type="text"
                  placeholder="Step 2: Enter Your Delivery Details *"
                  value={config.step2Heading || ''}
                  onChange={(e) => updateField('step2Heading', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Submit Order Button Text
                </label>
                <input
                  type="text"
                  placeholder="CONFIRM MY ORDER — PAY ON DELIVERY"
                  value={config.checkoutButtonText || ''}
                  onChange={(e) =>
                    updateField('checkoutButtonText', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Sticky Bottom Bar Button Text
                </label>
                <input
                  type="text"
                  placeholder="Order Now • Pay on Arrival"
                  value={config.stickyButtonText || ''}
                  onChange={(e) =>
                    updateField('stickyButtonText', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-gray-100 space-y-3">
              {renderToggle(
                'Show Recent Buyer Corner Notification Popup',
                config.showRecentBuyerPopup !== false,
                (val) => updateField('showRecentBuyerPopup', val)
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Footer Disclaimer & Copyright Text
                </label>
                <textarea
                  rows={2}
                  placeholder="© 2026 Boricart. All Rights Reserved. Nationwide Delivery Across Nigeria. Disclaimer: This site is not a part of Facebook or Meta Inc."
                  value={config.footerDisclaimer || ''}
                  onChange={(e) => updateField('footerDisclaimer', e.target.value)}
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl p-3 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Footer WhatsApp Help Link Text
                </label>
                <input
                  type="text"
                  placeholder="Need Help Before Ordering? Chat With Us on WhatsApp"
                  value={config.footerWhatsappText || ''}
                  onChange={(e) =>
                    updateField('footerWhatsappText', e.target.value)
                  }
                  className="w-full text-xs bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:bg-white focus:outline-none focus:border-[#F5A623]"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
