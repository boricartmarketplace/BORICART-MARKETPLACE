/**
 * Boricart Multi-Platform Pixel Tracking Service
 * Supports: Meta (Facebook) Pixel, Google Tag (GA4/Ads), TikTok Pixel, and Pinterest Tag
 */

import { PixelSettings, PagePixelOverride, StorePagePixelKey, Product, Order } from '../types';

declare global {
  interface Window {
    fbq?: any;
    _fbq?: any;
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    ttq?: any;
    pintrk?: any;
  }
}

export type PixelScope = 'global' | 'all_products' | 'page' | 'product';

export interface FiredPixelEvent {
  id: string;
  timestamp: string;
  platform: 'facebook' | 'google' | 'tiktok' | 'pinterest';
  eventName: string;
  pixelId?: string;
  scope?: PixelScope;
  pageName?: string;
  pagePath?: string;
  data?: Record<string, any>;
}

export interface StorePagePixelDefinition {
  key: StorePagePixelKey;
  label: string;
  path: string;
  description: string;
}

export const STORE_PAGE_PIXEL_DEFINITIONS: StorePagePixelDefinition[] = [
  { key: 'home', label: 'Homepage', path: '/', description: 'Main storefront landing page & hero banners' },
  { key: 'shop', label: 'Shop All Products', path: '/shop', description: 'Full catalog browsing & search page' },
  { key: 'category', label: 'Category Pages', path: '/category/*', description: 'All category collection pages' },
  { key: 'cart', label: 'Shopping Cart', path: '/cart', description: 'Cart review page before checkout' },
  { key: 'checkout', label: 'Checkout Page', path: '/checkout', description: 'Storefront Cash on Delivery checkout form' },
  { key: 'order-confirmation', label: 'Order Thank You Page', path: '/order-confirmation', description: 'Post-purchase order confirmation page' },
  { key: 'about', label: 'About Boricart', path: '/about', description: 'Brand story & trust page' },
  { key: 'contact', label: 'Contact & Support', path: '/contact', description: 'Customer support & WhatsApp inquiry page' },
  { key: 'delivery-policy', label: 'Delivery & Returns Policy', path: '/delivery-policy', description: 'Nationwide delivery rates & inspection policy' },
  { key: 'terms', label: 'Terms & Conditions', path: '/terms', description: 'Store terms of service' },
  { key: 'privacy', label: 'Privacy Policy', path: '/privacy', description: 'Customer data & privacy policy' },
];

export interface PixelPageContext {
  pageKey?: string;
  pageName?: string;
  path?: string;
  product?: Product | null;
}

export interface ScopedPixelTarget {
  id: string;
  scope: PixelScope;
}

export interface ResolvedPagePixels {
  facebook: ScopedPixelTarget[];
  google: ScopedPixelTarget[];
  tiktok: ScopedPixelTarget[];
  pinterest: ScopedPixelTarget[];
  customEvents: Array<{ name: string; scope: PixelScope }>;
}

export interface AdAttribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  ttclid?: string;
  gclid?: string;
  landingUrl?: string;
  referrer?: string;
  capturedAt?: string;
}

const STORAGE_KEY_ATTRIBUTION = 'boricart_ad_attribution';

/**
 * Detects whether the current visitor arrived from an advert or social ad platform
 * (Facebook, Instagram, TikTok, Google, Pinterest, Snapchat, or explicit ad/offer links).
 * Works across query parameters, mobile in-app WebView user agents (FB/IG/TikTok apps),
 * document.referrer, and direct #checkout / #order hashes.
 */
export function detectAdTrafficSource(): { isFromAd: boolean; platform: string | null } {
  if (typeof window === 'undefined') return { isFromAd: false, platform: null };

  try {
    const search = window.location.search.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.toLowerCase();
    const referrer = (document.referrer || '').toLowerCase();
    const ua = (navigator.userAgent || '').toLowerCase();

    // 1. Direct order/checkout hash anchors
    if (
      hash === '#checkout' ||
      hash === '#order' ||
      hash === '#order-form' ||
      hash === '#offer'
    ) {
      return { isFromAd: true, platform: params.get('utm_source') || 'direct_offer' };
    }

    // 2. Explicit ad click IDs & UTM parameters
    const utmSource = (params.get('utm_source') || '').toLowerCase();
    const utmMedium = (params.get('utm_medium') || '').toLowerCase();
    const utmCampaign = params.get('utm_campaign');

    if (params.has('fbclid')) {
      const isIg = utmSource.includes('ig') || utmSource.includes('insta') || referrer.includes('instagram') || ua.includes('instagram');
      return { isFromAd: true, platform: isIg ? 'instagram' : 'facebook' };
    }
    if (params.has('ttclid')) {
      return { isFromAd: true, platform: 'tiktok' };
    }
    if (params.has('igsh') || params.has('igshid') || params.has('ig_rid')) {
      return { isFromAd: true, platform: 'instagram' };
    }
    if (params.has('gclid') || params.has('wbraid') || params.has('gbraid')) {
      return { isFromAd: true, platform: 'google' };
    }
    if (
      utmSource ||
      utmMedium ||
      utmCampaign ||
      params.has('ad_id') ||
      params.has('adset_id') ||
      params.has('campaign_id') ||
      params.has('sclid') ||
      params.has('msclkid') ||
      params.has('epik') ||
      search.includes('checkout') ||
      search.includes('offer') ||
      search.includes('order') ||
      search.includes('ad=1')
    ) {
      return { isFromAd: true, platform: utmSource || 'paid_ad' };
    }

    // 3. Mobile In-App Browsers (Facebook App, Instagram App, TikTok App WebViews)
    // Crucial when iOS/Android privacy strips URL click IDs or an ad uses a clean product URL
    if (ua.includes('instagram')) {
      return { isFromAd: true, platform: 'instagram' };
    }
    if (
      ua.includes('fban') ||
      ua.includes('fbav') ||
      ua.includes('fb_iab') ||
      ua.includes('fbios') ||
      ua.includes('fb4a')
    ) {
      return { isFromAd: true, platform: 'facebook' };
    }
    if (
      ua.includes('tiktok') ||
      ua.includes('bytedancewebview') ||
      ua.includes('musical_ly') ||
      ua.includes('aweme') ||
      ua.includes('bytelocale')
    ) {
      return { isFromAd: true, platform: 'tiktok' };
    }

    // 4. External Ad / Social Referrers
    if (referrer.includes('instagram.com') || referrer.includes('l.instagram.com')) {
      return { isFromAd: true, platform: 'instagram' };
    }
    if (
      referrer.includes('facebook.com') ||
      referrer.includes('fb.com') ||
      referrer.includes('fb.me') ||
      referrer.includes('l.facebook.com') ||
      referrer.includes('m.facebook.com') ||
      referrer.includes('lm.facebook.com')
    ) {
      return { isFromAd: true, platform: 'facebook' };
    }
    if (referrer.includes('tiktok.com') || referrer.includes('vm.tiktok.com')) {
      return { isFromAd: true, platform: 'tiktok' };
    }
    if (
      referrer.includes('googleadservices.com') ||
      referrer.includes('doubleclick.net') ||
      referrer.includes('snapchat.com') ||
      referrer.includes('pinterest.com') ||
      referrer.includes('t.co')
    ) {
      return { isFromAd: true, platform: 'ad_referrer' };
    }

    return { isFromAd: false, platform: null };
  } catch {
    return { isFromAd: false, platform: null };
  }
}

/**
 * Capture UTM and ad click tracking parameters from URL, referrer, or social in-app browser on entry
 */
export function captureAdAttribution(): AdAttribution | null {
  if (typeof window === 'undefined') return null;

  try {
    const params = new URLSearchParams(window.location.search);
    const detected = detectAdTrafficSource();
    const utmSource =
      params.get('utm_source') ||
      (detected.isFromAd &&
      detected.platform &&
      !['direct_offer', 'paid_ad', 'ad_referrer'].includes(detected.platform)
        ? detected.platform
        : null);
    const utmMedium = params.get('utm_medium');
    const utmCampaign = params.get('utm_campaign');
    const utmContent = params.get('utm_content');
    const utmTerm = params.get('utm_term');
    const fbclid = params.get('fbclid');
    const ttclid = params.get('ttclid');
    const gclid = params.get('gclid');

    // Update attribution if any ad parameter, click ID, or social ad platform is detected
    if (utmSource || utmCampaign || fbclid || ttclid || gclid) {
      const attribution: AdAttribution = {
        utmSource: utmSource || undefined,
        utmMedium: utmMedium || (detected.isFromAd ? 'paid_social' : undefined),
        utmCampaign: utmCampaign || undefined,
        utmContent: utmContent || undefined,
        utmTerm: utmTerm || undefined,
        fbclid: fbclid || undefined,
        ttclid: ttclid || undefined,
        gclid: gclid || undefined,
        landingUrl: window.location.href,
        referrer: document.referrer || undefined,
        capturedAt: new Date().toISOString(),
      };

      sessionStorage.setItem(STORAGE_KEY_ATTRIBUTION, JSON.stringify(attribution));
      localStorage.setItem(STORAGE_KEY_ATTRIBUTION, JSON.stringify(attribution));
      return attribution;
    }

    return getAdAttribution();
  } catch (e) {
    return null;
  }
}

/**
 * Retrieve current visitor ad attribution for order records and pixel matching
 */
export function getAdAttribution(): AdAttribution | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY_ATTRIBUTION) || localStorage.getItem(STORAGE_KEY_ATTRIBUTION);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Helper to build trackable ads campaign links pointing to the custom domain
 * (e.g. https://www.boricart.com.ng/product/mold-remover-gel?utm_source=facebook&utm_campaign=black_friday#checkout)
 */
export function generateShareUrl(
  path: string,
  options?: {
    customDomain?: string;
    campaignPlatform?: 'facebook' | 'instagram' | 'tiktok' | 'google' | 'pinterest' | 'whatsapp' | 'clean';
    campaignName?: string;
    adContent?: string;
  }
): string {
  const baseDomain = options?.customDomain?.replace(/\/$/, '') || 'https://www.boricart.com.ng';
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  try {
    const fullUrl = new URL(`${baseDomain}${cleanPath}`);

    if (options?.campaignPlatform && options.campaignPlatform !== 'clean') {
      const platform = options.campaignPlatform;
      fullUrl.searchParams.set('utm_source', platform);
      fullUrl.searchParams.set(
        'utm_medium',
        platform === 'google' ? 'cpc' : platform === 'whatsapp' ? 'direct_chat' : 'paid_social'
      );
      if (options.campaignName) {
        fullUrl.searchParams.set('utm_campaign', options.campaignName);
      } else {
        fullUrl.searchParams.set('utm_campaign', 'sales_conversion');
      }
      if (options.adContent) {
        fullUrl.searchParams.set('utm_content', options.adContent);
      }
    }

    return fullUrl.toString();
  } catch {
    return `${baseDomain}${cleanPath}`;
  }
}

// In-memory event log for Admin verification & test console
const firedEventsLog: FiredPixelEvent[] = [];
type EventListener = (event: FiredPixelEvent) => void;
const eventListeners: EventListener[] = [];

export function subscribeToPixelEvents(listener: EventListener): () => void {
  eventListeners.push(listener);
  return () => {
    const idx = eventListeners.indexOf(listener);
    if (idx !== -1) eventListeners.splice(idx, 1);
  };
}

export function getRecentPixelEvents(): FiredPixelEvent[] {
  return [...firedEventsLog].reverse().slice(0, 30);
}

function recordEvent(
  platform: FiredPixelEvent['platform'],
  eventName: string,
  data?: Record<string, any>,
  meta?: { pixelId?: string; scope?: PixelScope; pageName?: string; pagePath?: string }
) {
  const event: FiredPixelEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleTimeString('en-GB'),
    platform,
    eventName,
    pixelId: meta?.pixelId,
    scope: meta?.scope,
    pageName: meta?.pageName || currentPageContext.pageName,
    pagePath: meta?.pagePath || currentPageContext.path,
    data,
  };
  firedEventsLog.push(event);
  if (firedEventsLog.length > 80) firedEventsLog.shift();
  eventListeners.forEach((fn) => {
    try {
      fn(event);
    } catch (e) {
      console.warn('Error in pixel event listener:', e);
    }
  });

  if (activeConfig.testMode) {
    console.log(
      `%c[Boricart Pixel: ${platform.toUpperCase()}${meta?.pixelId ? ` #${meta.pixelId}` : ''}] %c${eventName}`,
      'color: #F5A623; font-weight: bold;',
      'color: #333;',
      data || ''
    );
  }
}

let currentPageContext: PixelPageContext = {
  pageKey: 'home',
  pageName: 'Homepage',
  path: '/',
  product: null,
};

export function setCurrentPixelContext(context: PixelPageContext) {
  currentPageContext = {
    ...currentPageContext,
    ...context,
  };
}

let isInitialized = false;
const initializedMetaIds = new Set<string>();
const initializedGoogleIds = new Set<string>();
const initializedTikTokIds = new Set<string>();
const initializedPinterestIds = new Set<string>();

let activeConfig: PixelSettings = {
  facebookPixelEnabled: true,
  googleTagEnabled: true,
  tiktokPixelEnabled: true,
  pinterestTagEnabled: true,
  testMode: false,
};

export interface ParsedPixelInput {
  extractedId: string;
  foundId: boolean;
  wasExtractedFromCode: boolean;
}

/**
 * Parses either a raw Pixel ID or a full multi-line HTML <script> embed snippet.
 * Never returns an empty string for non-empty input unless the input is whitespace.
 */
export function parsePixelInput(
  platform: 'facebook' | 'google' | 'tiktok' | 'pinterest',
  rawInput: string
): ParsedPixelInput {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { extractedId: '', foundId: false, wasExtractedFromCode: false };
  }

  const looksLikeCode =
    trimmed.includes('<script') ||
    trimmed.includes('</script') ||
    trimmed.includes('<noscript') ||
    trimmed.includes('<!--') ||
    trimmed.includes('fbq(') ||
    trimmed.includes('gtag(') ||
    trimmed.includes('googletagmanager') ||
    trimmed.includes('ttq.') ||
    trimmed.includes('pintrk(') ||
    trimmed.includes('\n');

  if (platform === 'facebook') {
    const fbqMatch = trimmed.match(/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{6,22})['"]?/i);
    if (fbqMatch) {
      return { extractedId: fbqMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    const idParamMatch = trimmed.match(/[?&]id=(\d{6,22})/i);
    if (idParamMatch) {
      return { extractedId: idParamMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    const propMatch = trimmed.match(/pixel[_-]?id['"]?\s*[:=]\s*['"]?(\d{6,22})['"]?/i);
    if (propMatch) {
      return { extractedId: propMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    if (/^\d{6,22}$/.test(trimmed)) {
      return { extractedId: trimmed, foundId: true, wasExtractedFromCode: false };
    }
    const anyDigits = trimmed.match(/\b(\d{10,22})\b/);
    if (anyDigits) {
      return { extractedId: anyDigits[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    return { extractedId: trimmed, foundId: false, wasExtractedFromCode: false };
  }

  if (platform === 'google') {
    const gtagMatch = trimmed.match(/\b((?:GTM|G|AW|GT|DC|UA)-[A-Z0-9_-]{4,32})\b/i);
    if (gtagMatch) {
      const id = gtagMatch[1].toUpperCase();
      return {
        extractedId: id,
        foundId: true,
        wasExtractedFromCode: looksLikeCode || id !== trimmed.toUpperCase(),
      };
    }
    return { extractedId: trimmed, foundId: false, wasExtractedFromCode: false };
  }

  if (platform === 'tiktok') {
    const ttqMatch = trimmed.match(/ttq\.(?:load|instance)\(\s*['"]([A-Za-z0-9_-]{6,48})['"]/i);
    if (ttqMatch) {
      return { extractedId: ttqMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    const sdkMatch = trimmed.match(/[?&]sdkid=([A-Za-z0-9_-]{6,48})/i);
    if (sdkMatch) {
      return { extractedId: sdkMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    if (!looksLikeCode && /^[A-Za-z0-9_-]{6,48}$/.test(trimmed)) {
      return { extractedId: trimmed, foundId: true, wasExtractedFromCode: false };
    }
    return { extractedId: trimmed, foundId: false, wasExtractedFromCode: false };
  }

  if (platform === 'pinterest') {
    const pinMatch = trimmed.match(/pintrk\(\s*['"]load['"]\s*,\s*['"]?(\d{6,22})['"]?/i);
    if (pinMatch) {
      return { extractedId: pinMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    const tidMatch = trimmed.match(/[?&]tid=(\d{6,22})/i);
    if (tidMatch) {
      return { extractedId: tidMatch[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    if (/^\d{6,22}$/.test(trimmed)) {
      return { extractedId: trimmed, foundId: true, wasExtractedFromCode: false };
    }
    const anyDigits = trimmed.match(/\b(\d{10,22})\b/);
    if (anyDigits) {
      return { extractedId: anyDigits[1], foundId: true, wasExtractedFromCode: looksLikeCode };
    }
    return { extractedId: trimmed, foundId: false, wasExtractedFromCode: false };
  }

  return { extractedId: trimmed, foundId: false, wasExtractedFromCode: false };
}

/**
 * Extracts a clean Pixel / Tag ID even if the user pastes a full HTML <script> embed snippet.
 */
export function extractPixelId(
  platform: 'facebook' | 'google' | 'tiktok' | 'pinterest',
  rawInput: string
): string {
  return parsePixelInput(platform, rawInput).extractedId;
}

/**
 * Resolves a clean human-readable traffic source for site & per-link analytics
 * (Facebook, Instagram, TikTok, Google, WhatsApp, YouTube, Twitter/X, Pinterest, Direct, Referral).
 */
export function resolveTrafficSourceInfo(): {
  source: string;
  medium: string;
  campaign?: string;
  referrer?: string;
} {
  if (typeof window === 'undefined') {
    return { source: 'Direct', medium: 'direct' };
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const referrer = (document.referrer || '').trim();
    const refLower = referrer.toLowerCase();
    const ua = (navigator.userAgent || '').toLowerCase();
    const utmSource = (params.get('utm_source') || '').trim().toLowerCase();
    const utmMedium = (params.get('utm_medium') || '').trim();
    const utmCampaign = (params.get('utm_campaign') || '').trim() || undefined;

    const normalizeSourceName = (raw: string): string => {
      const val = raw.toLowerCase();
      if (val.includes('insta') || val === 'ig' || val === 'ig_ads') return 'Instagram';
      if (val.includes('facebook') || val === 'fb' || val === 'meta' || val.includes('fb_')) return 'Facebook';
      if (val.includes('tiktok') || val === 'tt') return 'TikTok';
      if (val.includes('google') || val === 'gads' || val === 'adwords') return 'Google';
      if (val.includes('whatsapp') || val === 'wa') return 'WhatsApp';
      if (val.includes('youtube') || val === 'yt') return 'YouTube';
      if (val.includes('twitter') || val === 'x' || val === 't.co') return 'Twitter/X';
      if (val.includes('pinterest') || val === 'pin') return 'Pinterest';
      if (val.includes('snapchat') || val === 'snap') return 'Snapchat';
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    };

    // 1. Explicit UTM source
    if (utmSource) {
      return {
        source: normalizeSourceName(utmSource),
        medium: utmMedium || 'campaign',
        campaign: utmCampaign,
        referrer: referrer || undefined,
      };
    }

    // 2. Platform click IDs
    if (params.has('fbclid')) {
      const isIg = refLower.includes('instagram') || ua.includes('instagram');
      return {
        source: isIg ? 'Instagram' : 'Facebook',
        medium: 'paid_social',
        campaign: utmCampaign,
        referrer: referrer || undefined,
      };
    }
    if (params.has('ttclid')) {
      return {
        source: 'TikTok',
        medium: 'paid_social',
        campaign: utmCampaign,
        referrer: referrer || undefined,
      };
    }
    if (params.has('igsh') || params.has('igshid') || params.has('ig_rid')) {
      return {
        source: 'Instagram',
        medium: 'social',
        campaign: utmCampaign,
        referrer: referrer || undefined,
      };
    }
    if (params.has('gclid') || params.has('wbraid') || params.has('gbraid')) {
      return {
        source: 'Google',
        medium: 'cpc',
        campaign: utmCampaign,
        referrer: referrer || undefined,
      };
    }

    // 3. In-app mobile WebViews (Facebook, Instagram, TikTok, WhatsApp)
    if (ua.includes('instagram')) {
      return { source: 'Instagram', medium: 'social', campaign: utmCampaign, referrer: referrer || undefined };
    }
    if (ua.includes('fban') || ua.includes('fbav') || ua.includes('fb_iab') || ua.includes('fbios') || ua.includes('fb4a')) {
      return { source: 'Facebook', medium: 'social', campaign: utmCampaign, referrer: referrer || undefined };
    }
    if (ua.includes('tiktok') || ua.includes('bytedancewebview') || ua.includes('musical_ly') || ua.includes('aweme')) {
      return { source: 'TikTok', medium: 'social', campaign: utmCampaign, referrer: referrer || undefined };
    }

    // 4. External HTTP Referrer (ignore internal self-referrals)
    if (referrer) {
      let refHost = '';
      try {
        refHost = new URL(referrer).hostname.replace(/^www\./i, '').toLowerCase();
      } catch {
        refHost = refLower;
      }
      const currentHost = window.location.hostname.replace(/^www\./i, '').toLowerCase();
      if (refHost && refHost !== currentHost) {
        if (refHost.includes('instagram.com')) return { source: 'Instagram', medium: 'social', referrer };
        if (refHost.includes('facebook.com') || refHost.includes('fb.com') || refHost.includes('fb.me')) {
          return { source: 'Facebook', medium: 'social', referrer };
        }
        if (refHost.includes('tiktok.com')) return { source: 'TikTok', medium: 'social', referrer };
        if (refHost.includes('google.') || refHost.includes('googleadservices.com') || refHost.includes('doubleclick.net')) {
          return { source: 'Google', medium: refHost.includes('adservices') ? 'cpc' : 'organic', referrer };
        }
        if (refHost.includes('whatsapp.com') || refHost.includes('wa.me')) {
          return { source: 'WhatsApp', medium: 'messaging', referrer };
        }
        if (refHost.includes('youtube.com') || refHost.includes('youtu.be')) {
          return { source: 'YouTube', medium: 'video', referrer };
        }
        if (refHost.includes('twitter.com') || refHost === 't.co' || refHost === 'x.com') {
          return { source: 'Twitter/X', medium: 'social', referrer };
        }
        if (refHost.includes('pinterest.')) {
          return { source: 'Pinterest', medium: 'social', referrer };
        }
        return { source: `Referral (${refHost})`, medium: 'referral', referrer };
      }
    }

    // 5. Fallback to session-captured attribution (e.g., visitor arrived from Facebook Ad on page 1, then navigated to page 2)
    const saved = getAdAttribution();
    if (saved?.utmSource) {
      return {
        source: normalizeSourceName(saved.utmSource),
        medium: saved.utmMedium || 'campaign',
        campaign: saved.utmCampaign,
        referrer: saved.referrer,
      };
    }

    return { source: 'Direct', medium: 'direct' };
  } catch {
    return { source: 'Direct', medium: 'direct' };
  }
}

/**
 * Sanitizes a PagePixelOverride object (extracting IDs from pasted scripts and trimming custom event names).
 */
export function sanitizePagePixelOverride(raw?: PagePixelOverride | null): PagePixelOverride | undefined {
  if (!raw) return undefined;
  const facebookPixelId = extractPixelId('facebook', raw.facebookPixelId || '');
  const googleTagId = extractPixelId('google', raw.googleTagId || '');
  const tiktokPixelId = extractPixelId('tiktok', raw.tiktokPixelId || '');
  const pinterestTagId = extractPixelId('pinterest', raw.pinterestTagId || '');
  const customEventName = (raw.customEventName || '')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .slice(0, 64);
  const enabled = raw.enabled !== false;

  if (!facebookPixelId && !googleTagId && !tiktokPixelId && !pinterestTagId && !customEventName) {
    return undefined;
  }

  return {
    facebookPixelId: facebookPixelId || undefined,
    googleTagId: googleTagId || undefined,
    tiktokPixelId: tiktokPixelId || undefined,
    pinterestTagId: pinterestTagId || undefined,
    customEventName: customEventName || undefined,
    enabled,
  };
}

/**
 * Low-level pixel SDK injectors (idempotent per pixel ID).
 */
function ensureMetaPixelLoaded(fbId: string, scope: PixelScope = 'global') {
  if (!fbId || typeof window === 'undefined') return;
  try {
    if (!window.fbq) {
      (function (f: any, b: any, e: any, v: any, n?: any, t?: any, s?: any) {
        if (f.fbq) return;
        n = f.fbq = function () {
          n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
        };
        if (!f._fbq) f._fbq = n;
        n.push = n;
        n.loaded = true;
        n.version = '2.0';
        n.queue = [];
        t = b.createElement(e);
        t.async = true;
        t.src = v;
        s = b.getElementsByTagName(e)[0];
        if (s && s.parentNode) {
          s.parentNode.insertBefore(t, s);
        } else {
          b.head.appendChild(t);
        }
      })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    }

    if (!initializedMetaIds.has(fbId)) {
      window.fbq('init', fbId);
      initializedMetaIds.add(fbId);
      recordEvent('facebook', 'init', { pixelId: fbId }, { pixelId: fbId, scope });
    }
  } catch (err) {
    console.warn('Meta Pixel initialization warning:', err);
  }
}

function ensureGoogleTagLoaded(gTagId: string, scope: PixelScope = 'global') {
  if (!gTagId || typeof window === 'undefined') return;
  try {
    if (!window.gtag) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () {
        window.dataLayer?.push(arguments);
      };
      window.gtag('js', new Date());
    }

    if (!initializedGoogleIds.has(gTagId)) {
      const isGtm = gTagId.toUpperCase().startsWith('GTM-');
      if (isGtm) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
        const existingGtm = document.querySelector(
          `script[src*="googletagmanager.com/gtm.js?id=${encodeURIComponent(gTagId)}"]`
        );
        if (!existingGtm) {
          const script = document.createElement('script');
          script.async = true;
          script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gTagId)}`;
          document.head.appendChild(script);
        }
      } else {
        window.gtag('config', gTagId, {
          send_page_view: false, // We trigger SPA page_views explicitly per page
        });

        const existingScript = document.querySelector(
          `script[src*="googletagmanager.com/gtag/js?id=${encodeURIComponent(gTagId)}"]`
        );
        if (!existingScript) {
          const script = document.createElement('script');
          script.async = true;
          script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gTagId)}`;
          document.head.appendChild(script);
        }
      }

      initializedGoogleIds.add(gTagId);
      recordEvent('google', 'init', { tagId: gTagId }, { pixelId: gTagId, scope });
    }
  } catch (err) {
    console.warn('Google Tag initialization warning:', err);
  }
}

function ensureTikTokPixelLoaded(ttId: string, scope: PixelScope = 'global') {
  if (!ttId || typeof window === 'undefined') return;
  try {
    if (!window.ttq) {
      (function (w: any, d: any, t: any) {
        w.TiktokAnalyticsObject = t;
        const ttq = (w[t] = w[t] || []);
        ttq.methods = [
          'page',
          'track',
          'identify',
          'instances',
          'debug',
          'on',
          'off',
          'once',
          'ready',
          'alias',
          'group',
          'enableCookie',
          'disableCookie',
        ];
        ttq.setAndDefer = function (t: any, e: any) {
          t[e] = function () {
            t.push([e].concat(Array.prototype.slice.call(arguments, 0)));
          };
        };
        for (let i = 0; i < ttq.methods.length; i++) {
          ttq.setAndDefer(ttq, ttq.methods[i]);
        }
        ttq.load = function (e: any, n?: any) {
          const r = 'https://analytics.tiktok.com/i18n/pixel/events.js';
          ttq._i = ttq._i || {};
          ttq._i[e] = [];
          ttq._i[e]._u = r;
          ttq._t = ttq._t || {};
          ttq._t[e] = +new Date();
          ttq._o = ttq._o || {};
          ttq._o[e] = n || {};
          const s = d.createElement('script');
          s.type = 'text/javascript';
          s.async = true;
          s.src = r + '?sdkid=' + encodeURIComponent(e) + '&lib=' + t;
          const a = d.getElementsByTagName('script')[0];
          if (a && a.parentNode) {
            a.parentNode.insertBefore(s, a);
          } else {
            d.head.appendChild(s);
          }
        };
      })(window, document, 'ttq');
    }

    if (!initializedTikTokIds.has(ttId) && window.ttq && typeof window.ttq.load === 'function') {
      window.ttq.load(ttId);
      initializedTikTokIds.add(ttId);
      recordEvent('tiktok', 'init', { pixelId: ttId }, { pixelId: ttId, scope });
    }
  } catch (err) {
    console.warn('TikTok Pixel initialization warning:', err);
  }
}

function ensurePinterestTagLoaded(pinId: string, scope: PixelScope = 'global') {
  if (!pinId || typeof window === 'undefined') return;
  try {
    if (!window.pintrk) {
      (function (e: any) {
        if (!window.pintrk) {
          window.pintrk = function () {
            window.pintrk.queue.push(Array.prototype.slice.call(arguments));
          };
          const n: any = window.pintrk;
          n.queue = [];
          n.version = '3.0';
          const t = document.createElement('script');
          t.async = true;
          t.src = e;
          const r = document.getElementsByTagName('script')[0];
          if (r && r.parentNode) {
            r.parentNode.insertBefore(t, r);
          } else {
            document.head.appendChild(t);
          }
        }
      })('https://s.pinimg.com/ct/core.js');
    }

    if (!initializedPinterestIds.has(pinId) && window.pintrk) {
      window.pintrk('load', pinId);
      initializedPinterestIds.add(pinId);
      recordEvent('pinterest', 'init', { tagId: pinId }, { pixelId: pinId, scope });
    }
  } catch (err) {
    console.warn('Pinterest Tag initialization warning:', err);
  }
}

/**
 * Resolves the exact deduplicated set of pixels that should fire for the given page & optional product:
 * 1. Global (All Pages) pixels
 * 2. Specific Store Page pixels (e.g. Homepage, Shop, Cart, Checkout, Order Confirmation, etc.)
 * 3. All Product Pages pixels (when viewing any product sales page)
 * 4. Individual Product Page pixels (when viewing a specific product)
 */
export function resolveActivePixelsForContext(
  context?: PixelPageContext,
  overrideConfig?: PixelSettings
): ResolvedPagePixels {
  const cfg = overrideConfig || activeConfig;
  const ctx = context || currentPageContext;

  const facebookMap = new Map<string, PixelScope>();
  const googleMap = new Map<string, PixelScope>();
  const tiktokMap = new Map<string, PixelScope>();
  const pinterestMap = new Map<string, PixelScope>();
  const customEvents: Array<{ name: string; scope: PixelScope }> = [];

  const addLayer = (layer: PagePixelOverride | undefined, scope: PixelScope) => {
    if (!layer || layer.enabled === false) return;
    const fb = extractPixelId('facebook', layer.facebookPixelId || '');
    const g = extractPixelId('google', layer.googleTagId || '');
    const tt = extractPixelId('tiktok', layer.tiktokPixelId || '');
    const pin = extractPixelId('pinterest', layer.pinterestTagId || '');
    if (fb && !facebookMap.has(fb)) facebookMap.set(fb, scope);
    if (g && !googleMap.has(g)) googleMap.set(g, scope);
    if (tt && !tiktokMap.has(tt)) tiktokMap.set(tt, scope);
    if (pin && !pinterestMap.has(pin)) pinterestMap.set(pin, scope);
    if (layer.customEventName?.trim()) {
      customEvents.push({ name: layer.customEventName.trim(), scope });
    }
  };

  // Layer 1: Global (All Pages)
  if (cfg.facebookPixelEnabled !== false) {
    const fbGlobal = extractPixelId('facebook', cfg.facebookPixelId || '');
    if (fbGlobal) facebookMap.set(fbGlobal, 'global');
  }
  if (cfg.googleTagEnabled !== false) {
    const gGlobal = extractPixelId('google', cfg.googleTagId || '');
    if (gGlobal) googleMap.set(gGlobal, 'global');
  }
  if (cfg.tiktokPixelEnabled !== false) {
    const ttGlobal = extractPixelId('tiktok', cfg.tiktokPixelId || '');
    if (ttGlobal) tiktokMap.set(ttGlobal, 'global');
  }
  if (cfg.pinterestTagEnabled !== false) {
    const pinGlobal = extractPixelId('pinterest', cfg.pinterestTagId || '');
    if (pinGlobal) pinterestMap.set(pinGlobal, 'global');
  }

  // Layer 2: Specific Store Page override
  const pageKey = ctx.pageKey as StorePagePixelKey | undefined;
  if (pageKey && cfg.pagePixels && cfg.pagePixels[pageKey]) {
    addLayer(cfg.pagePixels[pageKey], 'page');
  }

  // Layer 3: All Product Pages master pixel (fires on every /product/:slug page)
  if (ctx.pageKey === 'product' || Boolean(ctx.product)) {
    addLayer(cfg.allProductPagesPixels, 'all_products');
  }

  // Layer 4: Individual Product Page pixel (fires ONLY on this product's sales page / checkout)
  if (ctx.product?.productPixels) {
    addLayer(ctx.product.productPixels, 'product');
  }

  return {
    facebook: Array.from(facebookMap.entries()).map(([id, scope]) => ({ id, scope })),
    google: Array.from(googleMap.entries()).map(([id, scope]) => ({ id, scope })),
    tiktok: Array.from(tiktokMap.entries()).map(([id, scope]) => ({ id, scope })),
    pinterest: Array.from(pinterestMap.entries()).map(([id, scope]) => ({ id, scope })),
    customEvents,
  };
}

export function isPixelDispatchSuppressed(): boolean {
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) {
      return true;
    }
    if (
      typeof import.meta !== 'undefined' &&
      (import.meta as any).env?.MODE &&
      (import.meta as any).env.MODE !== 'production'
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV !== 'production') {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && window.location) {
      const host = String(window.location.hostname || '').toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.local') ||
        host.startsWith('ais-dev-') ||
        host.startsWith('ais-pre-')
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

function ensureResolvedPixelsInitialized(resolved: ResolvedPagePixels) {
  if (isPixelDispatchSuppressed()) return;
  resolved.facebook.forEach((p) => ensureMetaPixelLoaded(p.id, p.scope));
  resolved.google.forEach((p) => ensureGoogleTagLoaded(p.id, p.scope));
  resolved.tiktok.forEach((p) => ensureTikTokPixelLoaded(p.id, p.scope));
  resolved.pinterest.forEach((p) => ensurePinterestTagLoaded(p.id, p.scope));
}

function fireScopedMetaEvent(
  targets: ScopedPixelTarget[],
  eventName: string,
  payload?: Record<string, any>,
  isCustom = false,
  meta?: { pageName?: string; pagePath?: string; eventID?: string }
) {
  const suppressed = isPixelDispatchSuppressed();
  targets.forEach(({ id, scope }) => {
    if (!suppressed && typeof window !== 'undefined' && window.fbq) {
      try {
        const cmd = isCustom ? 'trackSingleCustom' : 'trackSingle';
        const hasPayload = Boolean(payload && Object.keys(payload).length > 0);
        if (meta?.eventID) {
          window.fbq(cmd, id, eventName, hasPayload ? payload : {}, { eventID: meta.eventID });
        } else if (hasPayload) {
          window.fbq(cmd, id, eventName, payload);
        } else {
          window.fbq(cmd, id, eventName);
        }
      } catch (err) {
        console.warn('Meta trackSingle warning:', err);
      }
    }
    recordEvent('facebook', eventName, payload, {
      pixelId: id,
      scope,
      pageName: meta?.pageName,
      pagePath: meta?.pagePath,
    });
  });
}

function fireScopedGoogleEvent(
  targets: ScopedPixelTarget[],
  eventName: string,
  payload?: Record<string, any>,
  meta?: { pageName?: string; pagePath?: string }
) {
  const suppressed = isPixelDispatchSuppressed();
  targets.forEach(({ id, scope }) => {
    if (!suppressed && typeof window !== 'undefined' && window.gtag) {
      try {
        window.gtag('event', eventName, {
          ...(payload || {}),
          send_to: id,
        });
      } catch (err) {
        console.warn('Google gtag event warning:', err);
      }
    }
    recordEvent('google', eventName, payload, {
      pixelId: id,
      scope,
      pageName: meta?.pageName,
      pagePath: meta?.pagePath,
    });
  });
}

function fireScopedTikTokEvent(
  targets: ScopedPixelTarget[],
  eventName: string | 'page',
  payload?: Record<string, any>,
  meta?: { pageName?: string; pagePath?: string }
) {
  const suppressed = isPixelDispatchSuppressed();
  targets.forEach(({ id, scope }) => {
    if (!suppressed && typeof window !== 'undefined' && window.ttq) {
      try {
        const instance =
          typeof window.ttq.instance === 'function' ? window.ttq.instance(id) : window.ttq;
        if (eventName === 'page') {
          if (instance && typeof instance.page === 'function') {
            instance.page();
          } else if (typeof window.ttq.page === 'function') {
            window.ttq.page();
          }
        } else if (instance && typeof instance.track === 'function') {
          payload ? instance.track(eventName, payload) : instance.track(eventName);
        } else if (typeof window.ttq.track === 'function') {
          payload ? window.ttq.track(eventName, payload) : window.ttq.track(eventName);
        }
      } catch (err) {
        console.warn('TikTok pixel track warning:', err);
      }
    }
    recordEvent('tiktok', eventName, payload, {
      pixelId: id,
      scope,
      pageName: meta?.pageName,
      pagePath: meta?.pagePath,
    });
  });
}

function fireScopedPinterestEvent(
  targets: ScopedPixelTarget[],
  eventName: string | 'page',
  payload?: Record<string, any>,
  meta?: { pageName?: string; pagePath?: string }
) {
  if (targets.length === 0) return;
  if (!isPixelDispatchSuppressed() && typeof window !== 'undefined' && window.pintrk) {
    try {
      if (eventName === 'page') {
        window.pintrk('page');
      } else {
        window.pintrk('track', eventName, payload || {});
      }
    } catch (err) {
      console.warn('Pinterest track warning:', err);
    }
  }
  targets.forEach(({ id, scope }) => {
    recordEvent('pinterest', eventName, payload, {
      pixelId: id,
      scope,
      pageName: meta?.pageName,
      pagePath: meta?.pagePath,
    });
  });
}

/**
 * Initializes global pixels into document head and stores full PixelSettings (including per-page & all-product pixels).
 */
export function initPixels(config?: PixelSettings) {
  if (config) {
    activeConfig = {
      ...activeConfig,
      ...config,
    };
  }

  if (typeof window === 'undefined') return;

  const fbId = extractPixelId('facebook', activeConfig.facebookPixelId || '');
  if (fbId && activeConfig.facebookPixelEnabled !== false) {
    ensureMetaPixelLoaded(fbId, 'global');
  }

  const gTagId = extractPixelId('google', activeConfig.googleTagId || '');
  if (gTagId && activeConfig.googleTagEnabled !== false) {
    ensureGoogleTagLoaded(gTagId, 'global');
  }

  const ttId = extractPixelId('tiktok', activeConfig.tiktokPixelId || '');
  if (ttId && activeConfig.tiktokPixelEnabled !== false) {
    ensureTikTokPixelLoaded(ttId, 'global');
  }

  const pinId = extractPixelId('pinterest', activeConfig.pinterestTagId || '');
  if (pinId && activeConfig.pinterestTagEnabled !== false) {
    ensurePinterestTagLoaded(pinId, 'global');
  }

  isInitialized = true;
}

/**
 * Track PageView across Global, Page-Specific, All-Product-Pages, and Individual Product pixels.
 */
export function trackPageView(
  pageName: string,
  path = typeof window !== 'undefined' ? window.location.pathname : '/',
  context?: PixelPageContext
) {
  const mergedContext: PixelPageContext = {
    pageKey: context?.pageKey,
    pageName,
    path,
    product: context?.product ?? null,
  };
  setCurrentPixelContext(mergedContext);

  const resolved = resolveActivePixelsForContext(mergedContext);
  ensureResolvedPixelsInitialized(resolved);

  const meta = { pageName, pagePath: path };

  fireScopedMetaEvent(resolved.facebook, 'PageView', undefined, false, meta);
  fireScopedGoogleEvent(
    resolved.google,
    'page_view',
    {
      page_title: `Boricart - ${pageName}`,
      page_path: path,
    },
    meta
  );
  fireScopedTikTokEvent(resolved.tiktok, 'page', { pageName, path }, meta);
  fireScopedPinterestEvent(resolved.pinterest, 'page', { pageName, path }, meta);

  // Fire optional custom page monitoring events (e.g., "ViewedMoldRemoverPage")
  resolved.customEvents.forEach(({ name, scope }) => {
    const matchingFb = resolved.facebook.filter((t) => t.scope === scope || t.scope === 'global');
    const matchingGoogle = resolved.google.filter((t) => t.scope === scope || t.scope === 'global');
    const matchingTikTok = resolved.tiktok.filter((t) => t.scope === scope || t.scope === 'global');

    fireScopedMetaEvent(matchingFb, name, { page_name: pageName, page_path: path }, true, meta);
    fireScopedGoogleEvent(matchingGoogle, name, { page_name: pageName, page_path: path }, meta);
    fireScopedTikTokEvent(matchingTikTok, name, { page_name: pageName, page_path: path }, meta);
  });
}

/**
 * Track ViewContent when customer opens a product sales page (targets Global + All-Product-Pages + Product-Specific pixels).
 */
export function trackViewContent(product: Product) {
  const price = product.promotionalPrice || product.regularPrice;
  const ctx: PixelPageContext = {
    pageKey: 'product',
    pageName: product.name,
    path: `/product/${product.slug}`,
    product,
  };
  setCurrentPixelContext(ctx);

  const resolved = resolveActivePixelsForContext(ctx);
  ensureResolvedPixelsInitialized(resolved);
  const meta = { pageName: product.name, pagePath: `/product/${product.slug}` };

  fireScopedMetaEvent(
    resolved.facebook,
    'ViewContent',
    {
      content_name: product.name,
      content_category: product.categoryName,
      content_ids: [product.id, product.sku],
      content_type: 'product',
      value: price,
      currency: 'NGN',
    },
    false,
    meta
  );

  fireScopedGoogleEvent(
    resolved.google,
    'view_item',
    {
      currency: 'NGN',
      value: price,
      items: [
        {
          item_id: product.id,
          item_name: product.name,
          item_category: product.categoryName,
          price,
        },
      ],
    },
    meta
  );

  fireScopedTikTokEvent(
    resolved.tiktok,
    'ViewContent',
    {
      content_id: product.id,
      content_type: 'product',
      content_name: product.name,
      value: price,
      currency: 'NGN',
    },
    meta
  );

  fireScopedPinterestEvent(
    resolved.pinterest,
    'pagevisit',
    {
      product_id: product.id,
      product_name: product.name,
      product_category: product.categoryName,
      value: price,
      currency: 'NGN',
    },
    meta
  );
}

/**
 * Track AddToCart event (includes active product's dedicated pixels).
 */
export function trackAddToCart(product: Product, quantity = 1) {
  const price = product.promotionalPrice || product.regularPrice;
  const value = price * quantity;
  const resolved = resolveActivePixelsForContext({
    ...currentPageContext,
    product,
  });
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(resolved.facebook, 'AddToCart', {
    content_name: product.name,
    content_category: product.categoryName,
    content_ids: [product.id, product.sku],
    content_type: 'product',
    value,
    currency: 'NGN',
  });

  fireScopedGoogleEvent(resolved.google, 'add_to_cart', {
    currency: 'NGN',
    value,
    items: [
      {
        item_id: product.id,
        item_name: product.name,
        item_category: product.categoryName,
        price,
        quantity,
      },
    ],
  });

  fireScopedTikTokEvent(resolved.tiktok, 'AddToCart', {
    content_id: product.id,
    content_type: 'product',
    content_name: product.name,
    quantity,
    value,
    currency: 'NGN',
  });

  fireScopedPinterestEvent(resolved.pinterest, 'addtocart', {
    product_id: product.id,
    product_name: product.name,
    product_quantity: quantity,
    value,
    currency: 'NGN',
  });
}

/**
 * Track InitiateCheckout event
 */
export function trackInitiateCheckout(itemsCount: number, totalAmount: number, product?: Product | null) {
  const resolved = resolveActivePixelsForContext({
    ...currentPageContext,
    pageKey: product ? 'product' : currentPageContext.pageKey || 'checkout',
    product: product || currentPageContext.product,
  });
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(resolved.facebook, 'InitiateCheckout', {
    num_items: itemsCount,
    value: totalAmount,
    currency: 'NGN',
  });

  fireScopedGoogleEvent(resolved.google, 'begin_checkout', {
    currency: 'NGN',
    value: totalAmount,
  });

  fireScopedTikTokEvent(resolved.tiktok, 'InitiateCheckout', {
    num_items: itemsCount,
    value: totalAmount,
    currency: 'NGN',
  });

  fireScopedPinterestEvent(resolved.pinterest, 'checkout', {
    value: totalAmount,
    currency: 'NGN',
    order_quantity: itemsCount,
  });
}

const FIRED_PURCHASES_SESSION_KEY = 'boricart_fired_purchases';
const FIRED_LEADS_SESSION_KEY = 'boricart_fired_leads';
const firedPurchaseOrderKeys = new Set<string>();
const firedLeadOrderKeys = new Set<string>();

function readStoredKeyList(storageKey: string): string[] {
  const keys = new Set<string>();
  try {
    if (typeof window !== 'undefined') {
      for (const store of [window.sessionStorage, window.localStorage]) {
        if (!store) continue;
        const raw = store.getItem(storageKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((k) => {
            if (typeof k === 'string' && k) keys.add(k);
          });
        }
      }
    }
  } catch {
    // Ignore storage access errors in restricted WebViews
  }
  return Array.from(keys);
}

function writeStoredKey(storageKey: string, orderKey: string): void {
  try {
    if (typeof window !== 'undefined') {
      const merged = readStoredKeyList(storageKey);
      if (!merged.includes(orderKey)) {
        merged.push(orderKey);
      }
      const serialized = JSON.stringify(merged.slice(-100));
      if (window.sessionStorage) window.sessionStorage.setItem(storageKey, serialized);
      if (window.localStorage) window.localStorage.setItem(storageKey, serialized);
    }
  } catch {
    // Ignore storage access errors in restricted WebViews
  }
}

export function buildStableLeadEventId(orderKey: string): string {
  const clean = String(orderKey || '').trim().toUpperCase();
  return clean ? `lead_${clean}` : '';
}

export function buildStablePurchaseEventId(orderKey: string): string {
  const clean = String(orderKey || '').trim().toUpperCase();
  return clean ? `purchase_${clean}` : '';
}

export function isOrderEligibleForPurchaseEvent(order: Partial<Order> | null | undefined): boolean {
  if (!order) return false;
  // STRICT: Delivery alone with unpaid status is NOT enough — payment must be verified 'paid'
  return order.paymentStatus === 'paid';
}

function hasKeyAlreadyFired(memSet: Set<string>, storageKey: string, orderKey: string): boolean {
  if (!orderKey) return false;
  if (memSet.has(orderKey)) return true;
  const stored = readStoredKeyList(storageKey);
  if (stored.includes(orderKey)) {
    memSet.add(orderKey);
    return true;
  }
  return false;
}

function markKeyAsFired(memSet: Set<string>, storageKey: string, orderKey: string): void {
  if (!orderKey) return;
  memSet.add(orderKey);
  writeStoredKey(storageKey, orderKey);
}

function mergeResolvedPixelTargets(a: ResolvedPagePixels, b: ResolvedPagePixels): ResolvedPagePixels {
  const dedupe = (list: ScopedPixelTarget[]) => {
    const map = new Map<string, PixelScope>();
    list.forEach((item) => {
      if (item.id && !map.has(item.id)) map.set(item.id, item.scope);
    });
    return Array.from(map.entries()).map(([id, scope]) => ({ id, scope }));
  };

  return {
    facebook: dedupe([...a.facebook, ...b.facebook]),
    google: dedupe([...a.google, ...b.google]),
    tiktok: dedupe([...a.tiktok, ...b.tiktok]),
    pinterest: dedupe([...a.pinterest, ...b.pinterest]),
    customEvents: [...a.customEvents, ...b.customEvents],
  };
}

/**
 * Pure deduplication helper ensuring Lead tracking fires exactly once per qualified COD order.
 */
export function shouldTrackLeadOnce(
  orderKey: string,
  options?: { isDuplicate?: boolean }
): boolean {
  if (options?.isDuplicate) return false;
  const eventId = buildStableLeadEventId(orderKey);
  if (!eventId) return false;
  if (hasKeyAlreadyFired(firedLeadOrderKeys, FIRED_LEADS_SESSION_KEY, eventId)) return false;
  markKeyAsFired(firedLeadOrderKeys, FIRED_LEADS_SESSION_KEY, eventId);
  return true;
}

/**
 * Pure deduplication helper ensuring Purchase conversion tracking fires exactly once per paid/delivered order.
 */
export function shouldTrackPurchaseOnce(
  orderKey: string,
  options?: { isDuplicate?: boolean }
): boolean {
  if (options?.isDuplicate) return false;
  const eventId = buildStablePurchaseEventId(orderKey);
  if (!eventId) return false;
  if (hasKeyAlreadyFired(firedPurchaseOrderKeys, FIRED_PURCHASES_SESSION_KEY, eventId)) return false;
  markKeyAsFired(firedPurchaseOrderKeys, FIRED_PURCHASES_SESSION_KEY, eventId);
  return true;
}

/**
 * Track Lead event ONCE per qualified submitted COD order (after successful server persistence).
 * Pending/unpaid COD submissions MUST fire Lead, NOT Purchase.
 */
export function trackLead(
  order: Order,
  product?: Product | null,
  options?: { isDuplicate?: boolean }
): { fired: boolean; eventID?: string } {
  const dedupeKey = String(order.orderNumber || order.id || '').trim();
  const eventID = order.trackingLeadEventId || buildStableLeadEventId(dedupeKey);
  if (options?.isDuplicate) {
    return { fired: false, eventID };
  }
  if (!dedupeKey || !shouldTrackLeadOnce(dedupeKey, options)) {
    return { fired: false, eventID };
  }

  const resolvedProductCtx = resolveActivePixelsForContext({
    ...currentPageContext,
    pageKey: product ? 'product' : currentPageContext.pageKey || 'checkout',
    product: product || currentPageContext.product,
  });
  const resolvedConfirmationCtx = resolveActivePixelsForContext({
    ...currentPageContext,
    pageKey: 'order-confirmation',
    product: product || currentPageContext.product,
  });
  const resolved = mergeResolvedPixelTargets(resolvedProductCtx, resolvedConfirmationCtx);
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(
    resolved.facebook,
    'Lead',
    {
      value: order.totalAmount,
      currency: 'NGN',
      content_type: 'product',
      content_ids: (order.items || []).map((i) => i.productId),
      num_items: (order.items || []).length,
      order_id: order.orderNumber,
      source_domain: order.sourceDomain || 'boricart.com.ng',
    },
    false,
    { eventID }
  );

  fireScopedGoogleEvent(resolved.google, 'generate_lead', {
    transaction_id: order.orderNumber,
    value: order.totalAmount,
    currency: 'NGN',
    event_id: eventID,
  });

  fireScopedTikTokEvent(resolved.tiktok, 'SubmitForm', {
    content_type: 'product',
    value: order.totalAmount,
    currency: 'NGN',
    order_id: order.orderNumber,
    event_id: eventID,
  });

  fireScopedPinterestEvent(resolved.pinterest, 'lead', {
    lead_type: 'COD_Order',
    value: order.totalAmount,
    currency: 'NGN',
    order_id: order.orderNumber,
  });

  return { fired: true, eventID };
}

/**
 * Track Purchase event ONCE per unique order ONLY when verified PAID (paymentStatus === 'paid').
 * Delivery alone while unpaid and pending/unpaid COD orders are strictly rejected.
 */
export function trackPurchase(
  order: Order,
  product?: Product | null,
  options?: { isDuplicate?: boolean; allowConfirmedOverride?: boolean }
): { fired: boolean; eventID?: string } {
  const dedupeKey = String(order.orderNumber || order.id || '').trim();
  const eventID = order.trackingPurchaseEventId || buildStablePurchaseEventId(dedupeKey);
  if (options?.isDuplicate) {
    return { fired: false, eventID };
  }
  if (!options?.allowConfirmedOverride && !isOrderEligibleForPurchaseEvent(order)) {
    return { fired: false, eventID };
  }
  if (!dedupeKey || !shouldTrackPurchaseOnce(dedupeKey, options)) {
    return { fired: false, eventID };
  }

  const resolvedProductCtx = resolveActivePixelsForContext({
    ...currentPageContext,
    pageKey: product ? 'product' : currentPageContext.pageKey || 'checkout',
    product: product || currentPageContext.product,
  });
  const resolvedConfirmationCtx = resolveActivePixelsForContext({
    ...currentPageContext,
    pageKey: 'order-confirmation',
    product: product || currentPageContext.product,
  });
  const resolved = mergeResolvedPixelTargets(resolvedProductCtx, resolvedConfirmationCtx);
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(
    resolved.facebook,
    'Purchase',
    {
      value: order.totalAmount,
      currency: 'NGN',
      content_type: 'product',
      content_ids: (order.items || []).map((i) => i.productId),
      num_items: (order.items || []).length,
      order_id: order.orderNumber,
      source_domain: order.sourceDomain || 'boricart.com.ng',
    },
    false,
    { eventID }
  );

  fireScopedGoogleEvent(resolved.google, 'purchase', {
    transaction_id: order.orderNumber,
    value: order.totalAmount,
    currency: 'NGN',
    shipping: order.deliveryFee,
    items: (order.items || []).map((i) => ({
      item_id: i.productId,
      item_name: i.productName,
      price: i.price,
      quantity: i.quantity,
    })),
  });

  fireScopedTikTokEvent(resolved.tiktok, 'CompletePayment', {
    content_type: 'product',
    value: order.totalAmount,
    currency: 'NGN',
    order_id: order.orderNumber,
  });

  fireScopedPinterestEvent(resolved.pinterest, 'checkout', {
    value: order.totalAmount,
    order_quantity: (order.items || []).length,
    currency: 'NGN',
    order_id: order.orderNumber,
  });

  return { fired: true, eventID };
}

/**
 * Track Search query
 */
export function trackSearch(query: string) {
  if (!query || query.length < 2) return;
  const resolved = resolveActivePixelsForContext(currentPageContext);
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(resolved.facebook, 'Search', { search_string: query });
  fireScopedGoogleEvent(resolved.google, 'search', { search_term: query });
  fireScopedTikTokEvent(resolved.tiktok, 'Search', { query });
  fireScopedPinterestEvent(resolved.pinterest, 'search', { search_query: query });
}

/**
 * Track Customer Contact (WhatsApp click or Email)
 */
export function trackContact(method: 'WhatsApp' | 'Email' | 'Phone') {
  const resolved = resolveActivePixelsForContext(currentPageContext);
  ensureResolvedPixelsInitialized(resolved);

  fireScopedMetaEvent(resolved.facebook, 'Contact', { method });
  fireScopedGoogleEvent(resolved.google, 'contact', { method });
  fireScopedTikTokEvent(resolved.tiktok, 'Contact', { method });
  fireScopedPinterestEvent(resolved.pinterest, 'lead', { lead_type: method });
}
