import type { Product, ProductReview } from '../types';

const SHORT_CATEGORY_ALLOWLIST = new Set(['tv', 'ac', 'pc', 'diy']);

const PLACEHOLDER_CATEGORY_WORDS = new Set([
  'test',
  'testing',
  'demo',
  'sample',
  'temp',
  'tmp',
  'draft',
  'placeholder',
  'asdf',
  'asdfg',
  'qwerty',
  'qwer',
  'zxcv',
  'foo',
  'bar',
  'baz',
  'none',
  'null',
  'undefined',
  'na',
  'n/a',
  'tbd',
  'todo',
  'xxx',
  'abc',
  'xyz',
  'junk',
  'untitled',
  'new',
]);

const SYNTHETIC_REVIEW_ID_PREFIXES = [
  'rev-',
  'def-',
  'ai-',
  'mock-',
  'seed-',
  'fake-',
  'sample-',
  'demo-',
  'test-',
];

const PLACEHOLDER_AUTHOR_WORDS = new Set([
  'test',
  'demo',
  'admin',
  'sample',
  'placeholder',
  'anonymous',
  'customer',
  'buyer',
]);

/**
 * Sentences or phrases asserting unverified certifications or guaranteed medical/dental cures.
 */
const BANNED_CLAIM_PATTERNS: RegExp[] = [
  /\bnafdac[\s-]*(approved|certified|registered|verified|licensed)?\b/i,
  /\bfda[\s-]*(approved|certified|registered|cleared)?\b/i,
  /\bwho[\s-]*(approved|certified|recommended)?\b/i,
  /\biso[\s-]*\d{3,5}[\s-]*(certified)?\b/i,
  /\bclinically\s+proven\b/i,
  /\bmedically\s+proven\b/i,
  /\bdentist[\s-]*(approved|certified|recommended)\b/i,
  /\b100%\s*(guaranteed|cure|relief|repair|removal|effective)\b/i,
  /\bguaranteed\s+(relief|cure|repair|results|whitening|healing)\b/i,
  /\bpermanent(ly)?\s+(relief|cure|repair|whiten|removes?|eliminates?)\b/i,
  /\b(cures?|heals?|repairs?|regrows?|rebuilds?)\s+(cavities|enamel|gums?|tooth\s+decay|gingivitis|infections?|disease)\b/i,
  /\bmiracle\s+(cure|formula|solution|toothpaste)\b/i,
  /\binstant(ly)?\s+(whitening|whitens?|relief|cure|repair)\b/i,
];

/**
 * Detects invented or AI-generated customer stories / testimonials embedded in product story fields.
 */
const ANECDOTE_NAME_PATTERN =
  /\b(chidi|chidinma|emeka|tunde|ngozi|adaeze|funke|musa|kemi|aisha|sani|babatunde|oluwaseun|blessing|yusuf|ibrahim|ifeoma|amaka|kola|biodun|femi|uche|nkechi|segun|adebayo|taiwo|kehinde|zainab|halima|garba|chinedu)\b/i;

const ANECDOTE_FRAMING_PATTERN =
  /(\b(met a customer|one of our buyers|a customer (in|from)|real customer|true story|testimonial|she told us|he told us|my friend|my cousin|my neighbour|my neighbor|my dentist was shocked|couldn't stop smiling|ever since (he|she|i) started using)\b|["“][^"”]{24,}["”]\s*[—–-]\s*[A-Z][a-z]+)/i;

/**
 * Returns a human-readable admin cleanup reason if a category looks like a placeholder/test entry,
 * or null if the category is valid for public navigation.
 */
export function getCategoryCleanupReason(
  cat: { name?: string | null; slug?: string | null } | null | undefined
): string | null {
  if (!cat) return 'Missing category data';
  const rawName = String(cat.name || '').trim();
  const rawSlug = String(cat.slug || '').trim().toLowerCase();

  if (!rawName) return 'Empty category name — hidden from public navigation';

  const normalizedName = rawName.toLowerCase();
  const alphaOnly = normalizedName.replace(/[^a-z0-9]/g, '');

  if (!alphaOnly) return `Invalid characters ("${rawName}") — hidden from public navigation`;

  if (/^\d+$/.test(alphaOnly)) {
    return `Numeric-only placeholder ("${rawName}") — hidden from public navigation`;
  }

  if (PLACEHOLDER_CATEGORY_WORDS.has(normalizedName) || PLACEHOLDER_CATEGORY_WORDS.has(rawSlug)) {
    return `Placeholder/test label ("${rawName}") — hidden from public navigation`;
  }

  if (/^([a-z0-9])\1+$/i.test(alphaOnly)) {
    return `Repeated-character placeholder ("${rawName}") — hidden from public navigation`;
  }

  if (alphaOnly.length < 3 && !SHORT_CATEGORY_ALLOWLIST.has(alphaOnly)) {
    return `Too short / placeholder ("${rawName}") — hidden from public navigation`;
  }

  if (/^[^aeiouy0-9\s&-]{2,4}$/i.test(normalizedName) && !SHORT_CATEGORY_ALLOWLIST.has(alphaOnly)) {
    return `Unreadable placeholder ("${rawName}") — hidden from public navigation`;
  }

  if (/^(test|demo|sample|temp)[-_0-9\s]/i.test(rawName) || /^(test|demo|sample|temp)[-_0-9]/i.test(rawSlug)) {
    return `Test prefix ("${rawName}") — hidden from public navigation`;
  }

  return null;
}

export function isPublicValidCategory(
  cat: { name?: string | null; slug?: string | null } | null | undefined
): boolean {
  return getCategoryCleanupReason(cat) === null;
}

export function filterPublicCategories<T extends { name?: string | null; slug?: string | null }>(
  categories: T[]
): T[] {
  if (!Array.isArray(categories)) return [];
  return categories.filter((c) => isPublicValidCategory(c));
}

export function getPublicCategoryLabel(
  categoryName?: string | null,
  fallback = 'Everyday Essentials'
): string {
  const clean = String(categoryName || '').trim();
  if (!clean || !isPublicValidCategory({ name: clean })) {
    return fallback;
  }
  return clean;
}

/**
 * Only allow strike-through reference prices & "SAVE ₦X / X%" badges when explicitly verified.
 * Protects against unverified compare-at prices (e.g., crossed-out ₦10,000 / SAVE ₦5,000).
 */
export function hasVerifiedCompareAtPrice(product: Product | null | undefined): boolean {
  if (!product) return false;
  const promo = Number(product.promotionalPrice || 0);
  const regular = Number(product.regularPrice || 0);
  if (!(promo > 0 && regular > promo)) return false;

  const isExplicitlyVerified =
    product.salesPageConfig?.verifiedCompareAtPrice === true ||
    (product as unknown as Record<string, unknown>).compareAtVerified === true;

  return isExplicitlyVerified;
}

export function hasBannedClaimText(text?: string | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return BANNED_CLAIM_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Strictly filters customer reviews to genuine documented verified buyer entries only.
 * Rejects synthetic IDs, unverified flags, placeholder names, and exaggerated medical claims.
 */
export function getVerifiedPublicReviews(
  reviews?: ProductReview[] | null
): ProductReview[] {
  if (!Array.isArray(reviews)) return [];
  return reviews.filter((rev) => {
    if (!rev) return false;
    if (rev.verifiedBuyer !== true) return false;

    const id = String(rev.id || '').trim().toLowerCase();
    if (!id || SYNTHETIC_REVIEW_ID_PREFIXES.some((prefix) => id.startsWith(prefix))) {
      return false;
    }

    const author = String(rev.author || '').trim();
    if (author.length < 2 || PLACEHOLDER_AUTHOR_WORDS.has(author.toLowerCase())) {
      return false;
    }

    const comment = String(rev.comment || '').trim();
    if (comment.length < 4) return false;

    if (hasBannedClaimText(comment)) return false;

    const rating = Number(rev.rating);
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return false;
    }

    return true;
  });
}

export function computeVerifiedAverageRating(
  verifiedReviews: ProductReview[]
): { rating: number; count: number } | null {
  if (!Array.isArray(verifiedReviews) || verifiedReviews.length === 0) return null;
  const sum = verifiedReviews.reduce((acc, r) => acc + Math.min(5, Math.max(1, Number(r.rating) || 0)), 0);
  const avg = Math.round((sum / verifiedReviews.length) * 10) / 10;
  return { rating: avg, count: verifiedReviews.length };
}

/**
 * Moderates unverified medical/cure claims and invented certifications from public copy
 * by removing sentences that contain prohibited absolute claims.
 */
export function sanitizePublicClaimsText(text?: string | null): string {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed) return '';

  const lines = trimmed.split(/\n+/);
  const keptLines: string[] = [];

  for (const line of lines) {
    const sentences = line.split(/(?<=[.!?])\s+/);
    const cleanSentences = sentences.filter((s) => {
      const candidate = s.trim();
      if (!candidate) return false;
      return !hasBannedClaimText(candidate);
    });
    if (cleanSentences.length > 0) {
      keptLines.push(cleanSentences.join(' '));
    }
  }

  return keptLines.join('\n\n').trim();
}

export function isInventedCustomerAnecdote(
  storyText?: string | null,
  storyHeadline?: string | null
): boolean {
  const combined = `${storyHeadline || ''} ${storyText || ''}`.trim();
  if (!combined) return false;
  return ANECDOTE_NAME_PATTERN.test(combined) || ANECDOTE_FRAMING_PATTERN.test(combined);
}

/**
 * Returns a neutral, non-testimonial "Typical Everyday Use" example grounded strictly
 * in the product's name and category (zero invented customer names, quotes, or medical claims).
 */
export function getNeutralUsageSummary(product: Product): {
  eyebrow: string;
  heading: string;
  body: string;
} {
  const haystack = `${product.name || ''} ${product.categoryName || ''} ${product.slug || ''}`.toLowerCase();

  if (/toothpaste|sp-?6|oral|dental|mouth|brush/.test(haystack)) {
    return {
      eyebrow: 'Everyday Usage Example',
      heading: 'How to include this in a daily oral-care routine',
      body: 'Example routine: brush morning and night with a pea-sized amount, rinse thoroughly with clean water, and keep the tube capped in a cool, dry place. Results vary by individual. This product is intended for routine oral hygiene and does not replace regular check-ups with a qualified dentist.',
    };
  }

  if (/clean|mold|drain|wipe|mop|scrubber|wash/.test(haystack)) {
    return {
      eyebrow: 'Everyday Usage Example',
      heading: 'Practical household use example',
      body: 'Example use: apply to the intended surface following the care instructions on the packaging, test on a small inconspicuous spot first for delicate finishes, and store securely out of reach of children.',
    };
  }

  if (/light|lamp|sensor|powerbank|power bank|charger|gadget|electronic|led/.test(haystack)) {
    return {
      eyebrow: 'Everyday Usage Example',
      heading: 'Where households commonly place this item',
      body: 'Example placement: use in indoor entryways, hallways, study desks, or travel bags according to the rated charging and usage notes included on the packaging.',
    };
  }

  if (/cream|eye|roller|massager|skin|beauty|personal/.test(haystack)) {
    return {
      eyebrow: 'Everyday Usage Example',
      heading: 'Routine personal-care usage note',
      body: 'Example routine: follow the usage instructions on the outer label, perform a patch test before regular use, and discontinue use if irritation occurs. Consult a qualified professional for persistent concerns.',
    };
  }

  return {
    eyebrow: 'Everyday Usage Example',
    heading: `Everyday use for ${product.name}`,
    body: 'Designed for practical day-to-day convenience at home, work, or travel. Review the included label notes before first use and reach Boricart support if you have questions about suitability or care.',
  };
}
