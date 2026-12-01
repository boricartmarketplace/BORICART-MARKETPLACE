/**
 * Boricart Multi-Platform Pixel Tracking Service
 * Supports: Meta (Facebook) Pixel, Google Tag (GA4/Ads), TikTok Pixel, and Pinterest Tag
 */

import { PixelSettings, Product, Order } from '../types';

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

export interface FiredPixelEvent {
  id: string;
  timestamp: string;
  platform: 'facebook' | 'google' | 'tiktok' | 'pinterest';
  eventName: string;
  data?: Record<string, any>;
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

function recordEvent(platform: FiredPixelEvent['platform'], eventName: string, data?: Record<string, any>) {
  const event: FiredPixelEvent = {
    id: `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    timestamp: new Date().toLocaleTimeString('en-GB'),
    platform,
    eventName,
    data,
  };
  firedEventsLog.push(event);
  if (firedEventsLog.length > 50) firedEventsLog.shift();
  eventListeners.forEach((fn) => {
    try {
      fn(event);
    } catch (e) {
      console.warn('Error in pixel event listener:', e);
    }
  });

  if (activeConfig.testMode) {
    console.log(`%c[Boricart Pixel: ${platform.toUpperCase()}] %c${eventName}`, 'color: #F5A623; font-weight: bold;', 'color: #333;', data || '');
  }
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

/**
 * Extracts a clean Pixel / Tag ID even if the user pastes a full HTML <script> embed snippet.
 */
export function extractPixelId(
  platform: 'facebook' | 'google' | 'tiktok' | 'pinterest',
  rawInput: string
): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';

  if (platform === 'facebook') {
    const fbqMatch = trimmed.match(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/i);
    if (fbqMatch) return fbqMatch[1];
    const idParamMatch = trimmed.match(/[?&]id=(\d{8,20})/i);
    if (idParamMatch) return idParamMatch[1];
    if (/^\d{8,20}$/.test(trimmed)) return trimmed;
    const anyDigits = trimmed.match(/\b(\d{10,20})\b/);
    return anyDigits ? anyDigits[1] : trimmed;
  }

  if (platform === 'google') {
    const gtagMatch = trimmed.match(/\b((?:G|AW|GT|DC|UA)-[A-Z0-9-]+)\b/i);
    return gtagMatch ? gtagMatch[1].toUpperCase() : trimmed;
  }

  if (platform === 'tiktok') {
    const ttqMatch = trimmed.match(/ttq\.load\(\s*['"]([A-Z0-9]{10,32})['"]/i);
    if (ttqMatch) return ttqMatch[1];
    const sdkMatch = trimmed.match(/sdkid=([A-Z0-9]{10,32})/i);
    if (sdkMatch) return sdkMatch[1];
    return trimmed;
  }

  if (platform === 'pinterest') {
    const pinMatch = trimmed.match(/pintrk\(\s*['"]load['"]\s*,\s*['"](\d{8,20})['"]/i);
    if (pinMatch) return pinMatch[1];
    const tidMatch = trimmed.match(/tid=(\d{8,20})/i);
    if (tidMatch) return tidMatch[1];
    return trimmed;
  }

  return trimmed;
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
 * Initializes and injects all active pixels into document head
 */
export function initPixels(config?: PixelSettings) {
  if (config) {
    activeConfig = {
      ...activeConfig,
      ...config,
    };
  }

  if (typeof window === 'undefined') return;

  // 1. FACEBOOK / META PIXEL
  const fbId = extractPixelId('facebook', activeConfig.facebookPixelId || '');
  if (fbId && activeConfig.facebookPixelEnabled) {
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
          s.parentNode.insertBefore(t, s);
        })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      }

      if (!initializedMetaIds.has(fbId)) {
        window.fbq('init', fbId);
        initializedMetaIds.add(fbId);
        recordEvent('facebook', 'init', { pixelId: fbId });
      }
    } catch (err) {
      console.warn('Meta Pixel initialization warning:', err);
    }
  }

  // 2. GOOGLE TAG (GA4 / Google Ads)
  const gTagId = extractPixelId('google', activeConfig.googleTagId || '');
  if (gTagId && activeConfig.googleTagEnabled) {
    try {
      if (!window.gtag) {
        window.dataLayer = window.dataLayer || [];
        window.gtag = function () {
          window.dataLayer?.push(arguments);
        };
        window.gtag('js', new Date());
      }

      if (!initializedGoogleIds.has(gTagId)) {
        window.gtag('config', gTagId, {
          send_page_view: false, // We trigger SPA page_views manually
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

        initializedGoogleIds.add(gTagId);
        recordEvent('google', 'init', { tagId: gTagId });
      }
    } catch (err) {
      console.warn('Google Tag initialization warning:', err);
    }
  }

  // 3. TIKTOK PIXEL
  const ttId = extractPixelId('tiktok', activeConfig.tiktokPixelId || '');
  if (ttId && activeConfig.tiktokPixelEnabled) {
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
            s.src = r + '?sdkid=' + e + '&lib=' + t;
            const a = d.getElementsByTagName('script')[0];
            a.parentNode.insertBefore(s, a);
          };
        })(window, document, 'ttq');
      }

      if (!initializedTikTokIds.has(ttId) && window.ttq && typeof window.ttq.load === 'function') {
        window.ttq.load(ttId);
        initializedTikTokIds.add(ttId);
        recordEvent('tiktok', 'init', { pixelId: ttId });
      }
    } catch (err) {
      console.warn('TikTok Pixel initialization warning:', err);
    }
  }

  // 4. PINTEREST TAG
  const pinId = extractPixelId('pinterest', activeConfig.pinterestTagId || '');
  if (pinId && activeConfig.pinterestTagEnabled) {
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
        recordEvent('pinterest', 'init', { tagId: pinId });
      }
    } catch (err) {
      console.warn('Pinterest Tag initialization warning:', err);
    }
  }

  isInitialized = true;
}

/**
 * Track PageView across all configured pixels
 */
export function trackPageView(pageName: string, path = window.location.pathname) {
  // Meta
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) {
      window.fbq('track', 'PageView');
    }
    recordEvent('facebook', 'PageView', { pageName, path });
  }

  // Google
  if (activeConfig.googleTagEnabled) {
    if (window.gtag) {
      window.gtag('event', 'page_view', {
        page_title: `Boricart - ${pageName}`,
        page_path: path,
      });
    }
    recordEvent('google', 'page_view', { page_title: pageName, page_path: path });
  }

  // TikTok
  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq && typeof window.ttq.page === 'function') {
      window.ttq.page();
    }
    recordEvent('tiktok', 'page', { pageName, path });
  }

  // Pinterest
  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) {
      window.pintrk('page');
    }
    recordEvent('pinterest', 'page', { pageName, path });
  }
}

/**
 * Track ViewContent when customer opens a product page
 */
export function trackViewContent(product: Product) {
  const price = product.promotionalPrice || product.regularPrice;

  // Meta ViewContent
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) {
      window.fbq('track', 'ViewContent', {
        content_name: product.name,
        content_category: product.categoryName,
        content_ids: [product.id, product.sku],
        content_type: 'product',
        value: price,
        currency: 'NGN',
      });
    }
    recordEvent('facebook', 'ViewContent', { product: product.name, value: price, currency: 'NGN' });
  }

  // Google view_item
  if (activeConfig.googleTagEnabled) {
    if (window.gtag) {
      window.gtag('event', 'view_item', {
        currency: 'NGN',
        value: price,
        items: [
          {
            item_id: product.id,
            item_name: product.name,
            item_category: product.categoryName,
            price: price,
          },
        ],
      });
    }
    recordEvent('google', 'view_item', { product: product.name, value: price });
  }

  // TikTok ViewContent
  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) {
      window.ttq.track('ViewContent', {
        content_id: product.id,
        content_type: 'product',
        content_name: product.name,
        value: price,
        currency: 'NGN',
      });
    }
    recordEvent('tiktok', 'ViewContent', { product: product.name, value: price });
  }

  // Pinterest PageVisit
  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) {
      window.pintrk('track', 'pagevisit', {
        product_id: product.id,
        product_name: product.name,
        product_category: product.categoryName,
        value: price,
        currency: 'NGN',
      });
    }
    recordEvent('pinterest', 'pagevisit', { product: product.name, value: price });
  }
}

/**
 * Track AddToCart event
 */
export function trackAddToCart(product: Product, quantity = 1) {
  const price = product.promotionalPrice || product.regularPrice;
  const value = price * quantity;

  // Meta AddToCart
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) {
      window.fbq('track', 'AddToCart', {
        content_name: product.name,
        content_category: product.categoryName,
        content_ids: [product.id, product.sku],
        content_type: 'product',
        value: value,
        currency: 'NGN',
      });
    }
    recordEvent('facebook', 'AddToCart', { product: product.name, quantity, value, currency: 'NGN' });
  }

  // Google add_to_cart
  if (activeConfig.googleTagEnabled) {
    if (window.gtag) {
      window.gtag('event', 'add_to_cart', {
        currency: 'NGN',
        value: value,
        items: [
          {
            item_id: product.id,
            item_name: product.name,
            item_category: product.categoryName,
            price: price,
            quantity: quantity,
          },
        ],
      });
    }
    recordEvent('google', 'add_to_cart', { product: product.name, quantity, value });
  }

  // TikTok AddToCart
  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) {
      window.ttq.track('AddToCart', {
        content_id: product.id,
        content_type: 'product',
        content_name: product.name,
        quantity: quantity,
        value: value,
        currency: 'NGN',
      });
    }
    recordEvent('tiktok', 'AddToCart', { product: product.name, quantity, value });
  }

  // Pinterest AddToCart
  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) {
      window.pintrk('track', 'addtocart', {
        product_id: product.id,
        product_name: product.name,
        product_quantity: quantity,
        value: value,
        currency: 'NGN',
      });
    }
    recordEvent('pinterest', 'addtocart', { product: product.name, quantity, value });
  }
}

/**
 * Track InitiateCheckout event
 */
export function trackInitiateCheckout(itemsCount: number, totalAmount: number) {
  // Meta InitiateCheckout
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) {
      window.fbq('track', 'InitiateCheckout', {
        num_items: itemsCount,
        value: totalAmount,
        currency: 'NGN',
      });
    }
    recordEvent('facebook', 'InitiateCheckout', { itemsCount, totalAmount, currency: 'NGN' });
  }

  // Google begin_checkout
  if (activeConfig.googleTagEnabled) {
    if (window.gtag) {
      window.gtag('event', 'begin_checkout', {
        currency: 'NGN',
        value: totalAmount,
      });
    }
    recordEvent('google', 'begin_checkout', { itemsCount, value: totalAmount });
  }

  // TikTok InitiateCheckout
  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) {
      window.ttq.track('InitiateCheckout', {
        num_items: itemsCount,
        value: totalAmount,
        currency: 'NGN',
      });
    }
    recordEvent('tiktok', 'InitiateCheckout', { itemsCount, value: totalAmount });
  }

  // Pinterest InitiateCheckout
  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) {
      window.pintrk('track', 'checkout', {
        value: totalAmount,
        currency: 'NGN',
        order_quantity: itemsCount,
      });
    }
    recordEvent('pinterest', 'checkout_initiate', { itemsCount, value: totalAmount });
  }
}

/**
 * Track Purchase event on order completion
 */
export function trackPurchase(order: Order) {
  // Meta Purchase
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) {
      window.fbq('track', 'Purchase', {
        value: order.totalAmount,
        currency: 'NGN',
        content_type: 'product',
        content_ids: order.items.map((i) => i.productId),
        num_items: order.items.length,
        order_id: order.orderNumber,
      });
    }
    recordEvent('facebook', 'Purchase', {
      orderNumber: order.orderNumber,
      value: order.totalAmount,
      paymentMethod: order.paymentMethod,
    });
  }

  // Google purchase
  if (activeConfig.googleTagEnabled) {
    if (window.gtag) {
      window.gtag('event', 'purchase', {
        transaction_id: order.orderNumber,
        value: order.totalAmount,
        currency: 'NGN',
        shipping: order.deliveryFee,
        items: order.items.map((i) => ({
          item_id: i.productId,
          item_name: i.productName,
          price: i.price,
          quantity: i.quantity,
        })),
      });
    }
    recordEvent('google', 'purchase', {
      transaction_id: order.orderNumber,
      value: order.totalAmount,
    });
  }

  // TikTok CompletePayment
  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) {
      window.ttq.track('CompletePayment', {
        content_type: 'product',
        value: order.totalAmount,
        currency: 'NGN',
        order_id: order.orderNumber,
      });
    }
    recordEvent('tiktok', 'CompletePayment', {
      order_id: order.orderNumber,
      value: order.totalAmount,
    });
  }

  // Pinterest checkout
  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) {
      window.pintrk('track', 'checkout', {
        value: order.totalAmount,
        order_quantity: order.items.length,
        currency: 'NGN',
        order_id: order.orderNumber,
      });
    }
    recordEvent('pinterest', 'checkout', {
      order_id: order.orderNumber,
      value: order.totalAmount,
    });
  }
}

/**
 * Track Search query
 */
export function trackSearch(query: string) {
  if (!query || query.length < 2) return;

  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) window.fbq('track', 'Search', { search_string: query });
    recordEvent('facebook', 'Search', { query });
  }

  if (activeConfig.googleTagEnabled) {
    if (window.gtag) window.gtag('event', 'search', { search_term: query });
    recordEvent('google', 'search', { search_term: query });
  }

  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) window.ttq.track('Search', { query });
    recordEvent('tiktok', 'Search', { query });
  }

  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) window.pintrk('track', 'search', { search_query: query });
    recordEvent('pinterest', 'search', { search_query: query });
  }
}

/**
 * Track Customer Contact (WhatsApp click or Email)
 */
export function trackContact(method: 'WhatsApp' | 'Email' | 'Phone') {
  if (activeConfig.facebookPixelEnabled) {
    if (window.fbq) window.fbq('track', 'Contact');
    recordEvent('facebook', 'Contact', { method });
  }

  if (activeConfig.googleTagEnabled) {
    if (window.gtag) window.gtag('event', 'contact', { method });
    recordEvent('google', 'contact', { method });
  }

  if (activeConfig.tiktokPixelEnabled) {
    if (window.ttq) window.ttq.track('Contact');
    recordEvent('tiktok', 'Contact', { method });
  }

  if (activeConfig.pinterestTagEnabled) {
    if (window.pintrk) window.pintrk('track', 'lead', { lead_type: method });
    recordEvent('pinterest', 'lead', { method });
  }
}
