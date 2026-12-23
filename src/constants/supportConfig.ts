/**
 * Shared Boricart Customer Support & WhatsApp Contact Configuration
 *
 * Single source of truth for official phone numbers, tel: links, and wa.me links
 * across the storefront, header/footer, checkout, policy pages, and admin defaults.
 */

export const SUPPORT_PHONE_LOCAL = '07073917746';
export const SUPPORT_PHONE_DISPLAY = '07073917746';
export const SUPPORT_PHONE_E164 = '+2347073917746';
export const SUPPORT_WHATSAPP_NUMBER = '+2347073917746';
export const SUPPORT_WHATSAPP_DIGITS = '2347073917746';
export const SUPPORT_WA_ME_URL = `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}`;
export const SUPPORT_TEL_HREF = `tel:${SUPPORT_PHONE_E164}`;
export const SUPPORT_EMAIL = 'support@boricart.com.ng';

const LEGACY_PLACEHOLDER_DIGITS = new Set([
  '2348000000000',
  '08000000000',
  '8000000000',
  '2348140008921',
  '08140008921',
  '8140008921',
]);

/**
 * Normalizes any Nigerian phone input (local 0707..., 234..., +234...) into international digits
 * suitable for `https://wa.me/<digits>`. Falls back to the official Boricart WhatsApp digits
 * if empty or matching a deprecated placeholder number.
 */
export function normalizeSupportWhatsAppDigits(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits || LEGACY_PLACEHOLDER_DIGITS.has(digits)) {
    return SUPPORT_WHATSAPP_DIGITS;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `234${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Resolves a display-safe support phone string, upgrading deprecated placeholders to official 07073917746.
 */
export function resolveSupportPhoneDisplay(phone?: string): string {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!raw || LEGACY_PLACEHOLDER_DIGITS.has(digits)) {
    return SUPPORT_PHONE_DISPLAY;
  }
  return raw;
}

/**
 * Resolves a normalized WhatsApp number (+234...), upgrading deprecated placeholders to +2347073917746.
 */
export function resolveSupportWhatsAppNumber(phone?: string): string {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!raw || LEGACY_PLACEHOLDER_DIGITS.has(digits)) {
    return SUPPORT_WHATSAPP_NUMBER;
  }
  return raw;
}

export function buildSupportWhatsAppUrl(phone?: string, message?: string): string {
  const digits = normalizeSupportWhatsAppDigits(phone);
  if (message && message.trim()) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/${digits}`;
}

export function buildSupportTelHref(phone?: string): string {
  const digits = normalizeSupportWhatsAppDigits(phone);
  return `tel:+${digits}`;
}
