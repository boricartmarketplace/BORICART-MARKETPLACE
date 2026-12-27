import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { INITIAL_PRODUCTS } from '../src/data/initialCatalog';
import type {
  AbandonedLeadStatus,
  FulfillmentStage,
  OrderSourceDomain,
  Product,
  RemittanceStatus,
  StoreSettings,
} from '../src/types';
import { createAuthMiddleware, filterOrderForRole, type AuthDeps } from './auth';
import {
  AmbiguousInventorySchemaError,
  ConflictError,
  type DeliveryAttemptRecord,
  OrderStore,
  type OrderStoreOptions,
  RateLimiter,
  StorageNotConfiguredError,
  StorageUnavailableError,
  buildStableLeadEventId,
  buildStablePurchaseEventId,
  generateLookupToken,
  generateOrderNumber,
  getClientIp,
  hashLookupToken,
  hashSensitiveValue,
  sanitizeOrderLookupResponse,
  sanitizePublicOrderResponse,
  stripInternalLeadFields,
  verifyLookupToken,
} from './orderStore';
import {
  evaluateServerCartDeliveryPolicy,
  isValidNigerianState,
  priceOfflinePosOrder,
  pricePublicOrder,
  resolveUnitCost,
  sanitizePublicProduct,
} from './pricing';
import {
  DEFAULT_SOURCE_MAPPINGS,
  type ProductSourceMappingRule,
  resolveMarketplaceOfferType,
  resolveSourceMapping,
} from './productMapping';
import { verifySignedIntakeRequest } from './signedIntake';
import { applyCors, applySecurityHeaders } from './securityHeaders';
import { resolveQuickWipePaymentTerm } from './quickwipePilot';
import {
  buildIsolatedBundleCatalogProduct,
  isNativeBundlesEnabledServer,
  isNativeBundlesStagingVerifiedServer,
  isNativeBundlesTestMode,
  resolveNativeBundlePaymentTerms,
  resolveNativeBundleSpec,
} from './nativeBundles';

export interface BoricartAppOptions {
  dataDir?: string;
  legacyOrdersPath?: string;
  orderStoreOptions?: OrderStoreOptions;
  uploadsDir?: string;
  customProductsPath?: string;
  /** Optional isolated extra products (e.g. QuickWipe pilot fixture) without mutating custom_products_cache.json */
  extraProducts?: Product[];
  authDeps?: AuthDeps;
  settingsProvider?: () => Partial<StoreSettings> | null;
  disableAiCalls?: boolean;
  intakeSecret?: string;
  sourceMappings?: ProductSourceMappingRule[];
  abandonedLeadRetentionDays?: number;
  /** Explicitly opt in/out of DEV-only QuickWipe diagnostic routes (never mounted when NODE_ENV === 'production') */
  enableDevPilotDiagnostics?: boolean;
  /** Optional runner callback invoked by DEV-only diagnostic route to avoid circular imports */
  devPilotRunner?: () => Promise<Record<string, any>>;
}

const ALLOWED_MEDIA_TYPES: Record<
  string,
  { ext: string; kind: 'image' | 'video'; maxBytes: number }
> = {
  'image/jpeg': { ext: '.jpg', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/jpg': { ext: '.jpg', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/png': { ext: '.png', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/webp': { ext: '.webp', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'image/gif': { ext: '.gif', kind: 'image', maxBytes: 10 * 1024 * 1024 },
  'video/mp4': { ext: '.mp4', kind: 'video', maxBytes: 50 * 1024 * 1024 },
  'video/webm': { ext: '.webm', kind: 'video', maxBytes: 50 * 1024 * 1024 },
  'video/quicktime': { ext: '.mov', kind: 'video', maxBytes: 50 * 1024 * 1024 },
  'video/x-m4v': { ext: '.m4v', kind: 'video', maxBytes: 50 * 1024 * 1024 },
};

function matchesMediaSignature(buf: Buffer, mime: string): boolean {
  if (!buf || buf.length < 12) return false;
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'video/mp4' || mime === 'video/quicktime' || mime === 'video/x-m4v') {
    const boxType = buf.subarray(4, 8).toString('ascii');
    return ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(boxType);
  }
  if (mime === 'video/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

const VALID_ORDER_STATUSES = new Set([
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'failed_delivery',
]);
const DISPATCHER_ALLOWED_STATUSES = new Set([
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'failed_delivery',
]);
const VALID_PAYMENT_STATUSES = new Set(['unpaid', 'paid']);
const VALID_OFFLINE_PAYMENT_METHODS = new Set(['cash', 'pos_terminal', 'bank_transfer', 'split']);
const VALID_OFFLINE_SALES_CHANNELS = new Set([
  'walk_in',
  'offline_pos',
  'direct_whatsapp',
  'exhibition',
]);

function isValidSafeId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.trim().length > 0 &&
    id.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(id)
  );
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function normalizePhone(raw: unknown): string {
  const cleaned = cleanText(raw, 40).replace(/[^\d+\-\s()]/g, '').trim();
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 15) return '';
  return cleaned;
}

function cleanOptionalEmail(raw: unknown): string {
  const email = cleanText(raw, 180).toLowerCase();
  if (!email) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

function sanitizeIdempotencyKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const key = raw.trim();
  if (key.length < 8 || key.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(key)) {
    return '';
  }
  return key;
}

/**
 * Builds the hardened Boricart Express app with real Firebase token verification,
 * least-privilege role enforcement, authoritative server-side pricing, rate limiting,
 * idempotent public checkout, hashed order lookup proofs, and durable private storage.
 */
export function createBoricartApp(options: BoricartAppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const UPLOADS_DIR = path.resolve(options.uploadsDir || 'uploads');
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });

  const CUSTOM_PRODUCTS_PATH = path.resolve(
    options.customProductsPath || 'custom_products_cache.json'
  );

  const orderStore = new OrderStore({
    legacyStorePath: options.legacyOrdersPath,
    ...(options.orderStoreOptions || {}),
  });
  const rateLimiter = new RateLimiter();
  const { requireStaffRole, requireOverallAdmin } = createAuthMiddleware(options.authDeps);
  const retentionDays = Math.min(
    30,
    Math.max(
      1,
      Number(options.abandonedLeadRetentionDays || process.env.ABANDONED_LEAD_RETENTION_DAYS || 7)
    )
  );
  const VALID_FULFILLMENT_STAGES = new Set<FulfillmentStage>([
    'new',
    'awaiting_confirmation',
    'confirmed',
    'dispatched',
    'in_transit',
    'delivered',
    'returned',
    'cancelled',
  ]);
  const VALID_REMITTANCE_STATUSES = new Set<RemittanceStatus>([
    'not_applicable',
    'pending_collection',
    'collected_by_agent',
    'remitted',
    'disputed',
  ]);
  const VALID_ABANDONED_STATUSES = new Set<AbandonedLeadStatus>([
    'pending_followup',
    'contacted',
    'recovered',
    'opted_out',
    'expired',
    'suppressed_converted',
  ]);

  function handleStoreError(res: express.Response, err: unknown, fallbackMessage: string): void {
    if (err instanceof StorageNotConfiguredError || err instanceof StorageUnavailableError) {
      res.status(503).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof AmbiguousInventorySchemaError) {
      res.status(400).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof ConflictError) {
      res.status(409).json({
        error: err.message,
        code: err.code,
        ...(err.details || {}),
      });
      return;
    }
    console.error(fallbackMessage, err);
    res.status(500).json({ error: fallbackMessage });
  }

  app.use(applySecurityHeaders);
  app.use(applyCors);

  // Scoped JSON limits: keep public/general endpoints tight; capture rawBody for signed HMAC intake
  const defaultJson = express.json({
    limit: '1mb',
    verify: (req: any, _res, buf) => {
      if (req.path === '/api/integrations/shopatboricart/orders') {
        req.rawBody = buf.toString('utf8');
      }
    },
  });
  const largeMetaJson = express.json({ limit: '10mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/sync-product-meta') {
      largeMetaJson(req, res, next);
      return;
    }
    if (req.path === '/api/upload-media') {
      next();
      return;
    }
    defaultJson(req, res, next);
  });

  // Serve uploaded photos & videos with strict nosniff header and dotfiles denied
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      next();
    },
    express.static(UPLOADS_DIR, { maxAge: '7d', dotfiles: 'deny' })
  );

  // =================== CATALOG CACHE (FULL PRIVATE + SANITIZED PUBLIC) ===================
  const productsCatalogMap = new Map<string, Product>();

  for (const p of INITIAL_PRODUCTS) {
    if (p.slug) productsCatalogMap.set(p.slug.toLowerCase(), p);
    if (p.id) productsCatalogMap.set(p.id.toLowerCase(), p);
  }

  try {
    if (fs.existsSync(CUSTOM_PRODUCTS_PATH)) {
      const raw = fs.readFileSync(CUSTOM_PRODUCTS_PATH, 'utf-8');
      const customList = JSON.parse(raw);
      if (Array.isArray(customList)) {
        for (const p of customList) {
          if (p && typeof p === 'object') {
            if (p.slug) productsCatalogMap.set(String(p.slug).toLowerCase(), p);
            if (p.id) productsCatalogMap.set(String(p.id).toLowerCase(), p);
          }
        }
      }
    }
  } catch (e) {
    console.warn('Could not read custom_products_cache.json:', e);
  }

  // Optional isolated test/pilot fixtures (never persisted to custom_products_cache.json)
  if (Array.isArray(options.extraProducts)) {
    for (const p of options.extraProducts) {
      if (p && typeof p === 'object') {
        if (p.slug) productsCatalogMap.set(String(p.slug).toLowerCase(), p);
        if (p.id) productsCatalogMap.set(String(p.id).toLowerCase(), p);
      }
    }
  }

  function findProductBySlugOrId(identifier: string): Product | null {
    const clean = (identifier || '').toLowerCase().trim();
    if (!clean) return null;
    if (productsCatalogMap.has(clean)) {
      return productsCatalogMap.get(clean) || null;
    }
    for (const p of productsCatalogMap.values()) {
      if (p.slug && p.slug.toLowerCase() === clean) return p;
      if (p.id && p.id.toLowerCase() === clean) return p;
      if (p.name && p.name.toLowerCase().replace(/\s+/g, '-') === clean) return p;
    }
    return null;
  }

  function getUniqueProducts(): Product[] {
    const byId = new Map<string, Product>();
    for (const p of productsCatalogMap.values()) {
      if (p?.id && !byId.has(p.id)) byId.set(p.id, p);
    }
    return Array.from(byId.values());
  }

  // =================== AUTH VERIFICATION ENDPOINT ===================
  app.get(
    '/api/auth/me',
    requireStaffRole(['overall_admin', 'store_keeper', 'order_dispatcher']),
    (req, res) => {
      const staff = req.staffUser!;
      res.json({
        uid: staff.uid,
        email: staff.email,
        emailVerified: staff.emailVerified,
        name: staff.name || staff.email,
        role: staff.role,
        status: staff.status,
      });
    }
  );

  // =================== PUBLIC SANITIZED CATALOG ENDPOINT ===================
  app.get('/api/catalog/public', (_req, res) => {
    const publicProducts = getUniqueProducts()
      .filter((p) => p.status !== 'draft')
      .map((p) => sanitizePublicProduct(p));
    res.json({ products: publicProducts });
  });

  // =================== MEDIA UPLOAD (STAFF ONLY: overall_admin / store_keeper) ===================
  app.post(
    '/api/upload-media',
    requireStaffRole(['overall_admin', 'store_keeper']),
    express.raw({
      type: [
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/webp',
        'image/gif',
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'video/x-m4v',
      ],
      limit: '52mb',
    }),
    async (req, res) => {
      const staff = req.staffUser!;
      const limitResult = rateLimiter.check(`upload:${staff.uid}`, 40, 10 * 60 * 1000);
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many uploads. Please wait a few minutes.' });
        return;
      }

      try {
        const rawContentType = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const spec = ALLOWED_MEDIA_TYPES[rawContentType];
        if (!spec) {
          res.status(415).json({
            error:
              'Unsupported file format. Allowed: JPG, PNG, WebP, GIF images and MP4, WebM, MOV videos.',
          });
          return;
        }

        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: 'Empty upload payload.' });
          return;
        }

        if (buffer.length > spec.maxBytes) {
          const maxMb = Math.round(spec.maxBytes / (1024 * 1024));
          res.status(413).json({
            error: `File is too large. Maximum size for ${spec.kind}s is ${maxMb}MB.`,
          });
          return;
        }

        if (!matchesMediaSignature(buffer, rawContentType)) {
          res.status(400).json({
            error: 'File content does not match the declared media type.',
          });
          return;
        }

        const prefix = spec.kind === 'video' ? 'vid' : 'img';
        const safeName = `${prefix}-${Date.now()}-${crypto.randomUUID().slice(0, 12)}${spec.ext}`;
        const targetPath = path.resolve(UPLOADS_DIR, safeName);

        if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }

        fs.writeFileSync(targetPath, buffer);
        await orderStore.appendAudit({
          at: new Date().toISOString(),
          action: 'media.upload',
          actorUid: staff.uid,
          actorEmail: staff.email,
          actorRole: staff.role,
          targetId: safeName,
          ip: getClientIp(req),
          outcome: 'ok',
          detail: `${rawContentType} (${buffer.length} bytes)`,
        }).catch((err) => console.warn('Audit log write skipped for media.upload:', err));
        res.status(201).json({
          url: `/uploads/${safeName}`,
          kind: spec.kind,
          mimeType: rawContentType,
          size: buffer.length,
        });
      } catch (err) {
        console.error('Media upload error:', err);
        res.status(500).json({ error: 'Failed to store uploaded media file.' });
      }
    }
  );

  // =================== AI SALES COPY GENERATOR (STAFF ONLY) ===================
  const ai =
    !options.disableAiCalls && process.env.GEMINI_API_KEY
      ? new GoogleGenAI({
          apiKey: process.env.GEMINI_API_KEY,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        })
      : null;

  app.post(
    '/api/gemini/generate-sales-page',
    requireStaffRole(['overall_admin', 'store_keeper']),
    async (req, res) => {
      const staff = req.staffUser!;
      const limitResult = rateLimiter.check(`ai:${staff.uid}`, 20, 10 * 60 * 1000);
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'AI generation rate limit reached. Try again shortly.' });
        return;
      }

      const {
        productName,
        categoryName,
        existingDescription,
        specifications,
        offerMode,
        bundleItemsSummary,
        price,
        tags,
      } = req.body || {};

      if (!productName || typeof productName !== 'string' || !productName.trim()) {
        res.status(400).json({ error: 'Product name is required.' });
        return;
      }

      const cleanName = cleanText(productName, 180);
      const cleanCat = cleanText(categoryName || 'Everyday Products', 100);
      const normalizedOfferMode: 'single' | 'bundle' | 'tiered' =
        offerMode === 'bundle' ? 'bundle' : offerMode === 'tiered' ? 'tiered' : 'single';
      const cleanPrice =
        Number(price) > 0 ? `₦${Number(price).toLocaleString('en-NG')}` : 'Not specified';
      const cleanTags =
        Array.isArray(tags) && tags.length > 0
          ? tags.slice(0, 12).map((t) => cleanText(t, 40)).filter(Boolean).join(', ')
          : 'None';

      if (!ai || !process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI sales copy generator is not configured on the server (GEMINI_API_KEY missing).',
        });
        return;
      }

      try {
        const bundleContext =
          normalizedOfferMode === 'bundle' && bundleItemsSummary
            ? `Offer Type: MULTI-PRODUCT BUNDLE PACK combining: ${cleanText(bundleItemsSummary, 600)}`
            : `Offer Type: SINGLE PRODUCT (${
                normalizedOfferMode === 'tiered'
                  ? 'with multi-unit pack options'
                  : 'single item order'
              })`;

        const prompt = `Write complete sales page copy for THIS EXACT product in SIMPLE, NATURAL, CLEAR ENGLISH that everyday Nigerians easily understand.

Product Name: "${cleanName}"
Category: "${cleanCat}"
Selling Price: ${cleanPrice}
Product Tags: ${cleanTags}
${bundleContext}
Existing Product Notes: "${cleanText(existingDescription, 2000) || 'None provided — infer accurately from Product Name & Category'}"
Specifications Hint: "${cleanText(specifications, 1000) || 'None provided — write realistic specs strictly matching this exact product type'}"
Store Policy: We operate 100% online and deliver straight to customers' doorsteps across all 36 states in Nigeria and FCT Abuja. Orders of ₦25,000 or above and approved Bundle Offers get FREE Nationwide Doorstep Delivery; Single Offer orders below ₦25,000 pay a flat ₦5,000 nationwide delivery fee. Customers inspect their order at their gate/doorstep and pay on delivery (where eligible), with a 7-day free swap guarantee for faults.

CRITICAL SPECIFICITY & ANTI-GENERIC RULES (MUST FOLLOW):
1. EVERY SINGLE FIELD (headline, shortDescription, description, storyHeadline, storyText, problem, solution, benefits, specifications, usageInstructions, reviewsList, faqsList) MUST be written 100% specifically around "${cleanName}" (${cleanCat}) and what this exact item actually does in real life!
2. NEVER write reusable one-size-fits-all template copy! BANNED phrases include: "Many cheap products in the market spoil too fast", "Built for Nigerian Homes", "Experience the Ultimate Ease", "Blessing in Ikeja", "Blessing in Abuja", "Universal Nigerian Home Standards", "Commercial-grade ABS & Stainless Steel" (unless this product is actually steel/ABS hardware), or generic "check all parts / follow the diagram in the box" filler.
3. STAY STRICTLY IN TOPIC FOR "${cleanName}":
   - If it is skincare, cream, soap, beauty, eye roller, or personal care: talk accurately about skin/face/eye/body care, how it feels on the skin, spot fading / soothing / gentle ingredients, and actual beauty/personal-care usage steps. Never talk about plumbing, kitchens, steel, or electronics!
   - If it is electronics/lighting/power: talk accurately about charging, brightness, NEPA blackouts, battery time, voltage/ports.
   - If it is cleaning/home repair: talk accurately about the exact dirt, tiles, sink, walls, or surface it fixes.
   - If it is a bundle pack (${normalizedOfferMode === 'bundle' ? 'YES' : 'NO'}): mention each included item clearly and explain how getting all of them together saves money.
4. NATURAL EVERYDAY NIGERIAN ENGLISH:
   - Write warmly and clearly like a real, helpful Nigerian seller explaining a good product to a neighbour.
   - ZERO complex dictionary words or stiff AI buzzwords (never use "ergonomics", "craftsmanship", "unparalleled", "transformative", "pristine", "curated", "meticulously", "cutting-edge", "synergy", "revolutionary", "unsightly", "abrasive", "corrode", "caustic", "shear strength", "substrates", "omnidirectional").

Generate JSON matching these fields:
1. headline: Short, clear, catchy title showing the main real benefit of "${cleanName}" in plain English.
2. shortDescription: 1-2 short, plain sentences explaining exactly what "${cleanName}" does and who it helps.
3. description: 2 rich paragraphs in simple everyday English explaining how "${cleanName}" works, what comes with it / what it targets, and why buyers love it.
4. storyHeadline: Specific real-life story title about "${cleanName}".
5. storyText: 2-3 short, believable paragraphs about an everyday Nigerian buyer across cities like Abuja, Port Harcourt, Ibadan, Kano, Enugu, or Lagos solving the exact real problem that "${cleanName}" solves. Simple words only!
6. problem: Plain 1-2 sentences describing the exact everyday trouble people face before using "${cleanName}".
7. solution: Plain 1-2 sentences explaining how "${cleanName}" solves that exact trouble cleanly.
8. benefits: Array of 5 clear bullet points specific to "${cleanName}", each starting with a short bold-friendly phrase and plain explanation.
9. urgencyNotice: Friendly promo alert mentioning "${cleanName}", pay on delivery, and FREE Nationwide Doorstep Delivery on orders from ₦25,000.
10. timerHeadline: Simple countdown heading (e.g., "🔥 TODAY'S OFFER ENDS IN:").
11. timerHours: Number (24).
12. guaranteeText: Clear promise about checking "${cleanName}" at the doorstep before paying, 7-day free swap for faults, and nationwide doorstep delivery.
13. reviewsList: Array of 4 realistic Nigerian buyer reviews from different cities/states commenting specifically on using "${cleanName}" in simple everyday English.
14. faqsList: Array of 4 helpful FAQs — 2 specific to using/buying "${cleanName}" itself (size, safety, how it works) plus 2 covering Cash on Delivery inspection and nationwide doorstep delivery (free from ₦25,000).
15. specifications: Clear Key: Value | Key: Value string strictly accurate for "${cleanName}".
16. usageInstructions: 3-4 short numbered steps (1., 2., 3.) specifically explaining how to use "${cleanName}".`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'You write product sales pages for everyday Nigerians using clear, natural, simple everyday English tailored 100% to each specific product. Never output generic filler templates or cross-category mistakes. Return only structured JSON matching the requested schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                shortDescription: { type: Type.STRING },
                description: { type: Type.STRING },
                storyHeadline: { type: Type.STRING },
                storyText: { type: Type.STRING },
                problem: { type: Type.STRING },
                solution: { type: Type.STRING },
                benefits: { type: Type.ARRAY, items: { type: Type.STRING } },
                urgencyNotice: { type: Type.STRING },
                timerHeadline: { type: Type.STRING },
                timerHours: { type: Type.NUMBER },
                guaranteeText: { type: Type.STRING },
                reviewsList: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      author: { type: Type.STRING },
                      location: { type: Type.STRING },
                      rating: { type: Type.NUMBER },
                      comment: { type: Type.STRING },
                      date: { type: Type.STRING },
                    },
                    required: ['author', 'location', 'rating', 'comment', 'date'],
                  },
                },
                faqsList: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      answer: { type: Type.STRING },
                    },
                    required: ['question', 'answer'],
                  },
                },
                specifications: { type: Type.STRING },
                usageInstructions: { type: Type.STRING },
              },
              required: [
                'headline',
                'shortDescription',
                'description',
                'storyHeadline',
                'storyText',
                'problem',
                'solution',
                'benefits',
                'urgencyNotice',
                'timerHeadline',
                'reviewsList',
                'faqsList',
                'specifications',
                'usageInstructions',
              ],
            },
          },
        });

        const text = response.text;
        if (!text) {
          res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
          return;
        }

        const parsed = JSON.parse(text);
        if (Array.isArray(parsed.reviewsList)) {
          parsed.reviewsList = parsed.reviewsList.map((rev: any, idx: number) => ({
            ...rev,
            id: rev.id || `ai-rev-${Date.now()}-${idx}`,
            verifiedBuyer: true,
          }));
        }
        if (Array.isArray(parsed.faqsList)) {
          parsed.faqsList = parsed.faqsList.map((faq: any, idx: number) => ({
            ...faq,
            id: faq.id || `ai-faq-${Date.now()}-${idx}`,
          }));
        }

        await orderStore.appendAudit({
          at: new Date().toISOString(),
          action: 'ai.generate_sales_page',
          actorUid: staff.uid,
          actorEmail: staff.email,
          actorRole: staff.role,
          targetId: cleanName.slice(0, 60),
          ip: getClientIp(req),
          outcome: 'ok',
        }).catch((err) => console.warn('Audit log write skipped for ai.generate_sales_page:', err));

        res.json(parsed);
      } catch (error: any) {
        console.error('AI sales page generation error:', error);
        res.status(502).json({
          error: error?.message || 'Failed to generate product-specific sales copy.',
        });
      }
    }
  );

  // =================== PRODUCT META SYNC (ROLE-ENFORCED) ===================
  app.post(
    '/api/sync-product-meta',
    requireStaffRole(['overall_admin', 'store_keeper']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const product = req.body;
        if (!product || typeof product !== 'object' || (!product.slug && !product.id)) {
          res.status(400).json({ error: 'Product data required.' });
          return;
        }

        const cleanId = cleanText(product.id || product.slug, 128).toLowerCase();
        const cleanSlug = cleanText(product.slug || product.id, 180).toLowerCase();
        const existing =
          productsCatalogMap.get(cleanId) || productsCatalogMap.get(cleanSlug) || null;

        // Server-side enforcement: store_keeper may ADD new products only, NEVER update existing ones!
        if (staff.role === 'store_keeper' && existing) {
          await orderStore.appendAudit({
            at: new Date().toISOString(),
            action: 'product.sync_meta',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: existing.id || cleanId,
            ip: getClientIp(req),
            outcome: 'denied',
            detail: 'store_keeper attempted to update existing product',
          }).catch(() => {});
          res.status(403).json({
            error: 'Shopkeepers can add new products only and cannot modify existing products.',
          });
          return;
        }

        const sanitizedForPublicMeta = sanitizePublicProduct(product);
        const mergedForPricing: Product = {
          ...(existing || {}),
          ...product,
          id: product.id || existing?.id || cleanId,
          slug: product.slug || existing?.slug || cleanSlug,
        };
        if (mergedForPricing.slug) {
          productsCatalogMap.set(mergedForPricing.slug.toLowerCase(), mergedForPricing);
        }
        if (mergedForPricing.id) {
          productsCatalogMap.set(mergedForPricing.id.toLowerCase(), mergedForPricing);
        }

        // Write sanitized public metadata list to cache (never leaking cost/margin fields to public cache)
        const allPublic = getUniqueProducts().map((p) => sanitizePublicProduct(p));
        const tmpPath = `${CUSTOM_PRODUCTS_PATH}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(allPublic, null, 2), 'utf-8');
        fs.renameSync(tmpPath, CUSTOM_PRODUCTS_PATH);

        await orderStore.appendAudit({
          at: new Date().toISOString(),
          action: 'product.sync_meta',
          actorUid: staff.uid,
          actorEmail: staff.email,
          actorRole: staff.role,
          targetId: mergedForPricing.id,
          ip: getClientIp(req),
          outcome: 'ok',
        }).catch(() => {});

        res.json({
          success: true,
          count: getUniqueProducts().length,
          product: sanitizedForPublicMeta,
        });
      } catch (err) {
        console.error('Error syncing product meta:', err);
        res.status(500).json({ error: 'Failed to sync product metadata.' });
      }
    }
  );

  // =================== PUBLIC CHECKOUT (VALIDATED, SERVER-PRICED, IDEMPOTENT) ===================
  app.post('/api/orders/public', async (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = rateLimiter.check(`checkout:ip:${ip}`, 15, 10 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many order attempts from this connection. Please wait a few minutes and try again.',
      });
      return;
    }

    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid order payload.' });
        return;
      }

      // Check idempotency key first (header or body, scoped to boricart.com.ng)
      const idempotencyKey = sanitizeIdempotencyKey(
        req.headers['idempotency-key'] || body.idempotencyKey || body.clientRequestId
      );
      if (idempotencyKey) {
        const existingOrder = await orderStore.getByIdempotencyKey(idempotencyKey, 'boricart.com.ng');
        if (existingOrder) {
          res.status(200).json({
            success: true,
            duplicate: true,
            order: sanitizePublicOrderResponse(existingOrder),
          });
          return;
        }
      }

      const customerName = cleanText(body.customerName, 150);
      const phone = normalizePhone(body.phone);
      const whatsappNumber = body.whatsappNumber ? normalizePhone(body.whatsappNumber) : undefined;
      const email = cleanOptionalEmail(body.email);
      const state = cleanText(body.state, 80);
      const city = cleanText(body.city, 120);
      const deliveryAddress = cleanText(body.deliveryAddress, 500);
      const notes = cleanText(body.notes, 800);

      if (customerName.length < 3) {
        res.status(400).json({ error: 'Please enter your full name (at least 3 characters).' });
        return;
      }
      if (!phone) {
        res.status(400).json({ error: 'Please provide a valid phone number.' });
        return;
      }
      if (!isValidNigerianState(state)) {
        res.status(400).json({ error: 'Please select a valid Nigerian delivery state.' });
        return;
      }
      if (city.length < 2) {
        res.status(400).json({ error: 'Please enter your city, town, or LGA.' });
        return;
      }
      if (deliveryAddress.length < 8) {
        res.status(400).json({ error: 'Please enter your complete street delivery address.' });
        return;
      }

      // Secondary phone-hash rate limit to prevent spam flooding
      const phoneHash = hashSensitiveValue(phone);
      const phoneLimit = rateLimiter.check(`checkout:phone:${phoneHash.slice(0, 16)}`, 6, 15 * 60 * 1000);
      if (!phoneLimit.allowed) {
        res.setHeader('Retry-After', String(phoneLimit.retryAfterSeconds));
        res.status(429).json({
          error: 'Multiple recent orders detected for this phone number. Please wait before submitting again.',
        });
        return;
      }

      // Authoritative server-side pricing & delivery calculation
      const currentSettings = options.settingsProvider ? options.settingsProvider() : null;
      const priced = pricePublicOrder(body.items, findProductBySlugOrId, state, currentSettings);
      if (!priced.ok) {
        res.status(400).json({ error: priced.error });
        return;
      }

      // Classify marketplace single vs marketplace_bundle explicitly
      const firstItem = priced.data.items[0];
      const firstProduct = firstItem ? findProductBySlugOrId(firstItem.productId) : null;
      const hasBundleItem = priced.data.items.some((i) =>
        String(i.packageTitle || '').toLowerCase().includes('bundle')
      );
      const offerType = firstProduct
        ? resolveMarketplaceOfferType(firstProduct, hasBundleItem)
        : hasBundleItem
        ? 'marketplace_bundle'
        : 'single';

      const now = new Date().toISOString();
      const id = `order-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const orderNumber = generateOrderNumber('online');
      const lookupToken = generateLookupToken();

      // Strictly ignore any client-supplied status, paymentStatus, costAmount, adSpendAmount, netProfit, roles, or prices!
      // Order, source-scoped idempotency lock, order-number index, abandoned-lead suppression, and audit commit atomically.
      const { order: record, duplicate } = await orderStore.createAtomic(
        {
          id,
          orderNumber,
          customerName,
          phone,
          ...(whatsappNumber ? { whatsappNumber } : {}),
          ...(email ? { email } : {}),
          state,
          city,
          deliveryAddress,
          items: priced.data.items,
          subtotal: priced.data.subtotal,
          deliveryFee: priced.data.deliveryFee,
          deliveryMode: priced.data.deliveryMode,
          totalAmount: priced.data.totalAmount,
          costAmount: priced.data.costAmount,
          adSpendAmount: priced.data.adSpendAmount,
          netProfit: priced.data.netProfit,
          paymentMethod: 'cash_on_delivery',
          paymentStatus: 'unpaid',
          status: 'pending',
          channel: 'online',
          salesChannel: 'online_store',
          sourceDomain: 'boricart.com.ng',
          offerType,
          fulfillmentStage: 'new',
          remittanceStatus: 'pending_collection',
          collectedAmount: 0,
          remittedAmount: 0,
          agentBalanceDue: 0,
          trackingLeadEventId: buildStableLeadEventId(orderNumber),
          trackingLeadFiredAt: now,
          notes: [`Delivery: ${priced.data.deliveryShortLabel}`, notes]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 1000),
          utmSource: cleanText(body.utmSource, 150) || undefined,
          utmMedium: cleanText(body.utmMedium, 150) || undefined,
          utmCampaign: cleanText(body.utmCampaign, 150) || undefined,
          utmContent: cleanText(body.utmContent, 150) || undefined,
          utmTerm: cleanText(body.utmTerm, 150) || undefined,
          fbclid: cleanText(body.fbclid, 250) || undefined,
          ttclid: cleanText(body.ttclid, 250) || undefined,
          gclid: cleanText(body.gclid, 250) || undefined,
          ...(idempotencyKey ? { idempotencyKey } : {}),
          phoneHash,
          lookupTokenHash: hashLookupToken(lookupToken),
          createdAt: now,
          updatedAt: now,
        },
        {
          suppressAbandoned: true,
          audit: {
            at: now,
            action: 'order.public_create',
            targetId: id,
            sourceDomain: 'boricart.com.ng',
            ip,
            outcome: 'ok',
          },
        }
      );

      if (duplicate) {
        res.status(200).json({
          success: true,
          duplicate: true,
          order: sanitizePublicOrderResponse(record),
        });
        return;
      }

      res.status(201).json({
        success: true,
        duplicate: false,
        lookupToken,
        order: sanitizePublicOrderResponse(record),
      });
    } catch (err) {
      handleStoreError(res, err, 'Unable to save your order right now. Please try again.');
    }
  });

  // =================== SECURE ORDER LOOKUP (REQUIRES UNGUESSABLE PROOF) ===================
  app.get('/api/orders/lookup', async (req, res) => {
    const ip = getClientIp(req);
    const limitResult = rateLimiter.check(`lookup:${ip}`, 30, 10 * 60 * 1000);
    if (!limitResult.allowed) {
      res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
      res.status(429).json({ error: 'Too many lookup requests. Please wait a few minutes.' });
      return;
    }

    const orderNumber = cleanText(req.query.orderNumber, 60);
    const token = cleanText(req.query.token, 128);
    if (!orderNumber || !token || token.length < 20) {
      res.status(400).json({ error: 'Order number and valid tracking token are required.' });
      return;
    }

    try {
      const order = await orderStore.getByOrderNumber(orderNumber);
      if (!order || !verifyLookupToken(token, order.lookupTokenHash)) {
        res.status(404).json({ error: 'Order not found or invalid tracking token.' });
        return;
      }

      res.json({ order: sanitizeOrderLookupResponse(order) });
    } catch (err) {
      handleStoreError(res, err, 'Unable to look up order right now.');
    }
  });

  // =================== ADMIN / STAFF ORDER ROUTES ===================
  app.get(
    '/api/orders',
    requireStaffRole(['overall_admin', 'order_dispatcher', 'store_keeper']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const allOrders = await orderStore.getAll();
        const filtered = allOrders
          .map((o) => filterOrderForRole(o, staff.role, staff.uid))
          .filter((o): o is Record<string, any> => o !== null);
        res.json({ orders: filtered });
      } catch (err) {
        handleStoreError(res, err, 'Failed to load orders.');
      }
    }
  );

  // Authenticated offline POS order creation (overall_admin or store_keeper ONLY)
  app.post('/api/orders', requireStaffRole(['overall_admin', 'store_keeper']), async (req, res) => {
    try {
      const staff = req.staffUser!;
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid order payload.' });
        return;
      }

      // Public online checkout MUST use /api/orders/public
      if (body.channel && body.channel !== 'offline') {
        res.status(400).json({
          error: 'Use POST /api/orders/public for online customer checkout orders.',
        });
        return;
      }

      const idempotencyKey = sanitizeIdempotencyKey(
        req.headers['idempotency-key'] || body.idempotencyKey || body.clientRequestId
      );
      if (idempotencyKey) {
        const existingOrder = await orderStore.getByIdempotencyKey(idempotencyKey, 'in_store_pos');
        if (existingOrder) {
          res.status(200).json({
            success: true,
            duplicate: true,
            order: filterOrderForRole(existingOrder, staff.role, staff.uid),
          });
          return;
        }
      }

      const priced = priceOfflinePosOrder(body.items, findProductBySlugOrId);
      if (!priced.ok) {
        res.status(400).json({ error: priced.error });
        return;
      }

      const customerName = cleanText(body.customerName, 150) || 'Walk-in Customer';
      const phone = cleanText(body.phone, 40) || '+234-Walk-In';
      const salesChannel = VALID_OFFLINE_SALES_CHANNELS.has(body.salesChannel)
        ? body.salesChannel
        : 'walk_in';
      const paymentMethod = VALID_OFFLINE_PAYMENT_METHODS.has(body.paymentMethod)
        ? body.paymentMethod
        : 'cash';
      const notes = cleanText(body.notes, 800) || 'Direct In-store Walk-in Sale';

      const now = new Date().toISOString();
      const id = `order-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const orderNumber = generateOrderNumber('offline');

      // Record verified cashier identity from server-verified Firebase ID token (never client body!)
      const { order: record, duplicate } = await orderStore.createAtomic(
        {
          id,
          orderNumber,
          customerName,
          phone,
          state: cleanText(body.state, 80) || 'In-Store',
          city: cleanText(body.city, 120) || 'Store Counter',
          deliveryAddress: 'Walk-in Store Pickup / Direct Sale',
          items: priced.data.items,
          subtotal: priced.data.subtotal,
          deliveryFee: 0,
          deliveryMode: 'self_arranged',
          totalAmount: priced.data.totalAmount,
          costAmount: priced.data.costAmount,
          adSpendAmount: priced.data.adSpendAmount,
          netProfit: priced.data.netProfit,
          paymentMethod,
          paymentStatus: 'paid',
          status: 'delivered',
          channel: 'offline',
          salesChannel,
          sourceDomain: 'in_store_pos',
          offerType: 'pos_sale',
          cashierName: staff.name || staff.email,
          cashierUid: staff.uid,
          cashierEmail: staff.email,
          notes,
          ...(idempotencyKey ? { idempotencyKey } : {}),
          createdAt: now,
          updatedAt: now,
        },
        {
          audit: {
            at: now,
            action: 'order.offline_create',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            sourceDomain: 'in_store_pos',
            ip: getClientIp(req),
            outcome: 'ok',
          },
        }
      );

      res.status(duplicate ? 200 : 201).json({
        success: true,
        duplicate,
        order: filterOrderForRole(record, staff.role, staff.uid),
      });
    } catch (err) {
      handleStoreError(res, err, 'Failed to save offline sale.');
    }
  });

  // Update order fulfillment status / payment status (overall_admin or order_dispatcher ONLY)
  app.patch(
    '/api/orders/:id',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }

        const { status, paymentStatus, notes } = req.body || {};
        const patch: Record<string, any> = {};

        if (status !== undefined) {
          if (!VALID_ORDER_STATUSES.has(status)) {
            res.status(400).json({ error: 'Invalid order status.' });
            return;
          }
          if (staff.role === 'order_dispatcher' && !DISPATCHER_ALLOWED_STATUSES.has(status)) {
            res.status(403).json({ error: 'Order dispatcher cannot set this status.' });
            return;
          }
          patch.status = status;
        }

        if (paymentStatus !== undefined) {
          if (!VALID_PAYMENT_STATUSES.has(paymentStatus)) {
            res.status(400).json({ error: 'Invalid payment status.' });
            return;
          }
          patch.paymentStatus = paymentStatus;
        }

        if (notes !== undefined) {
          patch.notes = cleanText(notes, 1000);
        }

        if (Object.keys(patch).length === 0) {
          res.status(400).json({ error: 'No updatable fields provided.' });
          return;
        }

        const updated = await orderStore.updateTransactional(id, () => patch, {
          audit: () => ({
            at: new Date().toISOString(),
            action: 'order.update',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            ip: getClientIp(req),
            outcome: 'ok',
            detail: JSON.stringify(patch),
          }),
        });

        if (!updated) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }

        res.json({
          success: true,
          order: filterOrderForRole(updated, staff.role, staff.uid),
        });
      } catch (err) {
        handleStoreError(res, err, 'Failed to update order.');
      }
    }
  );

  // Delete order (overall_admin ONLY)
  app.delete('/api/orders/:id', requireOverallAdmin, async (req, res) => {
    try {
      const staff = req.staffUser!;
      const id = req.params.id;
      if (!isValidSafeId(id)) {
        res.status(400).json({ error: 'Invalid order ID.' });
        return;
      }

      const deleted = await orderStore.deleteAtomic(id, {
        audit: (wasDeleted) => ({
          at: new Date().toISOString(),
          action: 'order.delete',
          actorUid: staff.uid,
          actorEmail: staff.email,
          actorRole: staff.role,
          targetId: id,
          ip: getClientIp(req),
          outcome: wasDeleted ? 'ok' : 'error',
        }),
      });

      res.json({ success: true, deleted });
    } catch (err) {
      handleStoreError(res, err, 'Failed to delete order.');
    }
  });

  // =================== CONSENT-BASED ABANDONED ORDER RECOVERY ===================
  app.post('/api/abandoned-leads', async (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = rateLimiter.check(`abandoned:ip:${ip}`, 20, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many requests. Please wait before trying again.' });
      return;
    }

    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }

      // EXPLICIT VOLUNTARY CONSENT GATE
      if (body.consentGiven !== true) {
        res.status(400).json({
          error: 'Explicit permission to contact you about this unfinished checkout is required.',
        });
        return;
      }

      const phone = normalizePhone(body.phone || body.whatsappNumber);
      if (!phone) {
        res.status(400).json({ error: 'Please provide a valid phone or WhatsApp number.' });
        return;
      }

      const phoneHash = hashSensitiveValue(phone);
      const phoneLimit = rateLimiter.check(`abandoned:phone:${phoneHash.slice(0, 16)}`, 6, 30 * 60 * 1000);
      if (!phoneLimit.allowed) {
        res.setHeader('Retry-After', String(phoneLimit.retryAfterSeconds));
        res.status(429).json({ error: 'Recent follow-up request already saved.' });
        return;
      }

      const rawSource = cleanText(body.sourceDomain, 60).toLowerCase();
      const sourceDomain: OrderSourceDomain =
        rawSource === 'shopatboricart.com.ng' ? 'shopatboricart.com.ng' : 'boricart.com.ng';
      const formType = body.formType === 'premium_sales' ? 'premium_sales' : 'general_store';
      const consentVersion = cleanText(body.consentVersion, 32) || 'v1-2026-12';
      const consentText =
        cleanText(body.consentText, 400) ||
        'Yes, Boricart may contact me once manually on WhatsApp/phone about this unfinished checkout. I can opt out anytime.';
      const consentTimestamp = new Date().toISOString();
      const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

      const customerName = cleanText(body.customerName || body.customerFirstName, 120);
      const customerFirstName = customerName.split(/\s+/)[0] || 'Customer';

      const productId = cleanText(body.productId, 128) || undefined;
      const product = productId ? findProductBySlugOrId(productId) : null;
      const requestedOfferSlug = cleanText(body.offerSlug || body.productSlug, 60).toLowerCase();
      const matchedNativeSpec = resolveNativeBundleSpec(requestedOfferSlug);
      const isNativeOfferLead =
        Boolean(matchedNativeSpec) &&
        (!productId || productId === matchedNativeSpec?.productId);
      const resolvedOfferSlug =
        cleanText(body.offerSlug, 60).toLowerCase() ||
        (isNativeOfferLead ? matchedNativeSpec?.slug : undefined);
      const resolvedCrmSourceTag =
        cleanText(body.crmSourceTag, 80) ||
        (isNativeOfferLead ? matchedNativeSpec?.crmSourceTag : undefined);
      const estimatedValue =
        typeof body.estimatedValue === 'number' && Number.isFinite(body.estimatedValue) && body.estimatedValue >= 0
          ? Math.round(Math.min(body.estimatedValue, 50_000_000))
          : undefined;

      const { lead, optOutToken, deduplicated } = await orderStore.upsertAbandonedLead(
        {
          sourceDomain,
          formType,
          customerFirstName,
          customerName: customerName || undefined,
          phone,
          whatsappNumber: body.whatsappNumber ? normalizePhone(body.whatsappNumber) || undefined : undefined,
          phoneHash,
          state: isValidNigerianState(cleanText(body.state, 60)) ? cleanText(body.state, 60) : undefined,
          productId: product?.id || productId,
          productSlug: product?.slug || cleanText(body.productSlug, 160) || undefined,
          productName: product?.name || cleanText(body.productName, 180) || undefined,
          offerSlug: resolvedOfferSlug || undefined,
          crmSourceTag: resolvedCrmSourceTag || undefined,
          packageId: cleanText(body.packageId, 80) || undefined,
          packageTitle: cleanText(body.packageTitle, 140) || undefined,
          estimatedValue,
          consentGiven: true,
          consentVersion,
          consentTimestamp,
          consentTextHash: hashSensitiveValue(consentText),
          status: 'pending_followup',
          expiresAt,
          utmSource: cleanText(body.utmSource, 120) || undefined,
          utmMedium: cleanText(body.utmMedium, 120) || undefined,
          utmCampaign: cleanText(body.utmCampaign, 120) || undefined,
          utmContent: cleanText(body.utmContent, 120) || undefined,
          fbclid: cleanText(body.fbclid, 200) || undefined,
          ttclid: cleanText(body.ttclid, 200) || undefined,
          gclid: cleanText(body.gclid, 200) || undefined,
        },
        {
          audit: {
            at: consentTimestamp,
            action: 'abandoned_lead.capture',
            sourceDomain,
            ip,
            outcome: 'ok',
          },
        }
      );

      res.status(deduplicated ? 200 : 201).json({
        success: true,
        deduplicated,
        leadId: lead.id,
        optOutToken,
        expiresAt: lead.expiresAt,
        attemptCount: lead.attemptCount,
      });
    } catch (err) {
      handleStoreError(res, err, 'Could not save abandoned checkout preference.');
    }
  });

  app.post('/api/abandoned-leads/opt-out', async (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = rateLimiter.check(`abandoned:optout:${ip}`, 30, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many requests.' });
      return;
    }
    try {
      const leadId = cleanText(req.body?.leadId, 128);
      const token = cleanText(req.body?.optOutToken, 128);
      if (!leadId || !token || token.length < 20) {
        res.status(400).json({ error: 'Valid leadId and optOutToken are required.' });
        return;
      }
      const ok = await orderStore.optOutAbandonedLeadByToken(leadId, token, {
        audit: {
          at: new Date().toISOString(),
          action: 'abandoned_lead.opt_out',
          targetId: leadId,
          ip,
          outcome: 'ok',
        },
      });
      if (!ok) {
        res.status(404).json({ error: 'Preference record not found or invalid token.' });
        return;
      }
      res.json({ success: true, optedOut: true });
    } catch (err) {
      handleStoreError(res, err, 'Failed to process opt-out request.');
    }
  });

  app.get(
    '/api/abandoned-leads',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const statusParam = cleanText(req.query.status, 40) as AbandonedLeadStatus;
        const sourceParam = cleanText(req.query.sourceDomain, 60) as OrderSourceDomain;
        const includeSuppressed = req.query.includeSuppressed === 'true';

        const list = await orderStore.listAbandonedLeads({
          status: VALID_ABANDONED_STATUSES.has(statusParam) ? statusParam : undefined,
          sourceDomain:
            sourceParam === 'boricart.com.ng' || sourceParam === 'shopatboricart.com.ng'
              ? sourceParam
              : undefined,
          includeSuppressed,
        });

        res.json({ leads: list.map(stripInternalLeadFields) });
      } catch (err) {
        handleStoreError(res, err, 'Failed to load abandoned checkout leads.');
      }
    }
  );

  app.patch(
    '/api/abandoned-leads/:id',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid lead ID.' });
          return;
        }
        const existing = await orderStore.getAbandonedLeadById(id);
        if (!existing) {
          res.status(404).json({ error: 'Abandoned lead not found.' });
          return;
        }
        if (existing.status === 'opted_out' || existing.status === 'expired') {
          res.status(409).json({
            error: 'Cannot follow up on an opted-out or expired abandoned lead.',
          });
          return;
        }

        const { status, notes, markContacted } = req.body || {};
        const patch: Record<string, any> = {};

        if (notes !== undefined) {
          patch.notes = cleanText(notes, 600);
        }
        if (status !== undefined) {
          if (!['pending_followup', 'contacted', 'recovered', 'opted_out'].includes(status)) {
            res.status(400).json({ error: 'Invalid abandoned lead status.' });
            return;
          }
          patch.status = status;
        }
        if (markContacted === true || status === 'contacted') {
          patch.status = 'contacted';
          patch.lastContactedAt = new Date().toISOString();
          patch.lastContactedBy = staff.name || staff.email;
          patch.followupAttempts = (existing.followupAttempts || 0) + 1;
          patch.assignedAgentUid = existing.assignedAgentUid || staff.uid;
          patch.assignedAgentName = existing.assignedAgentName || staff.name || staff.email;
        }

        if (Object.keys(patch).length === 0) {
          res.status(400).json({ error: 'No updatable fields provided.' });
          return;
        }

        const updated = await orderStore.updateAbandonedLead(id, patch, {
          audit: {
            at: new Date().toISOString(),
            action: 'abandoned_lead.manual_update',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            sourceDomain: existing.sourceDomain,
            ip: getClientIp(req),
            outcome: 'ok',
            detail: `status=${patch.status || existing.status}`,
          },
        });

        res.json({ success: true, lead: updated ? stripInternalLeadFields(updated) : null });
      } catch (err) {
        handleStoreError(res, err, 'Failed to update abandoned lead.');
      }
    }
  );

  // =================== SIGNED SERVER-TO-SERVER INTAKE (shopatboricart.com.ng) ===================
  app.post('/api/integrations/shopatboricart/orders', async (req: any, res) => {
    const ip = getClientIp(req);
    const ipLimit = rateLimiter.check(`intake:ip:${ip}`, 60, 5 * 60 * 1000);
    if (!ipLimit.allowed) {
      res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
      res.status(429).json({ error: 'Rate limit exceeded.' });
      return;
    }

    try {
      const rawBody =
        typeof req.rawBody === 'string'
          ? req.rawBody
          : JSON.stringify(req.body || {});

      const verification = await verifySignedIntakeRequest(req, rawBody, {
        secret: options.intakeSecret,
        allowedSource: 'shopatboricart.com.ng',
        reserveNonce: (k, ttlMs, nowMs) => orderStore.reserveNonce(k, ttlMs, nowMs),
      });

      if (!verification.ok) {
        await orderStore.appendAudit({
          at: new Date().toISOString(),
          action: 'intake.shopatboricart.verify_failed',
          sourceDomain: 'shopatboricart.com.ng',
          ip,
          outcome: 'denied',
          detail: verification.error,
        }).catch(() => {});
        res.status(verification.status).json({ error: verification.error });
        return;
      }

      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid JSON payload.' });
        return;
      }

      const externalOrderId = cleanText(body.externalOrderId, 128);
      if (!externalOrderId || !/^[A-Za-z0-9._:-]{4,128}$/.test(externalOrderId)) {
        res.status(400).json({ error: 'Valid externalOrderId is required.' });
        return;
      }

      // Source-scoped idempotency by header or externalOrderId
      const idempotencyKey =
        sanitizeIdempotencyKey(req.headers['idempotency-key'] || body.idempotencyKey) ||
        `ext:${externalOrderId}`;

      const existing =
        (await orderStore.getByExternalOrderId('shopatboricart.com.ng', externalOrderId)) ||
        (await orderStore.getByIdempotencyKey(idempotencyKey, 'shopatboricart.com.ng'));
      if (existing) {
        res.status(200).json({
          success: true,
          duplicate: true,
          leadEligible: false,
          order: sanitizePublicOrderResponse(existing),
        });
        return;
      }

      const customerName = cleanText(body.customerName, 150);
      const phone = normalizePhone(body.phone);
      const whatsappNumber = body.whatsappNumber ? normalizePhone(body.whatsappNumber) : undefined;
      const email = cleanOptionalEmail(body.email);
      const state = cleanText(body.state, 80);
      const city = cleanText(body.city, 120);
      const deliveryAddress = cleanText(body.deliveryAddress, 500);
      const notes = cleanText(body.notes, 800);

      if (customerName.length < 3 || !phone || !isValidNigerianState(state) || city.length < 2 || deliveryAddress.length < 8) {
        res.status(400).json({ error: 'Invalid customer or Nigerian delivery address fields.' });
        return;
      }

      if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
        res.status(400).json({ error: 'Payload must contain between 1 and 20 items.' });
        return;
      }

      if (body.currency !== undefined && String(body.currency).trim().toUpperCase() !== 'NGN') {
        res.status(400).json({
          error: `Unsupported currency "${cleanText(body.currency, 16)}". Only NGN is accepted.`,
          code: 'INVALID_CURRENCY',
        });
        return;
      }

      const mappings = options.sourceMappings || DEFAULT_SOURCE_MAPPINGS;
      const pricedItems: Array<Record<string, any>> = [];
      const reservePackItems: Array<{ productId: string; packageId?: string; packageQty: number }> = [];
      const matchedProducts: Product[] = [];
      let subtotal = 0;
      let costAmount = 0;
      let adSpendAmount = 0;
      let freeDeliveryFromPkg = false;
      let enforceStrictPriceMatch = false;
      let applyQuickWipeTerms = false;

      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem !== 'object') {
          res.status(400).json({ error: 'Invalid item format.' });
          return;
        }
        const externalOfferKey = cleanText(rawItem.externalOfferKey, 128);
        const packageId = cleanText(rawItem.packageId, 80) || undefined;
        const quantity = Number(rawItem.quantity ?? 1);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
          res.status(400).json({ error: 'Item quantity must be a whole number between 1 and 50.' });
          return;
        }

        const mapped = resolveSourceMapping(
          externalOfferKey,
          'shopatboricart.com.ng',
          packageId,
          findProductBySlugOrId,
          mappings
        );
        if (!mapped.ok) {
          res.status(400).json({ error: mapped.error });
          return;
        }

        if (mapped.mapping.rejectClientPriceMismatch) enforceStrictPriceMatch = true;
        if (mapped.mapping.paymentTermPolicy === 'quickwipe_cod_or_deposit') {
          applyQuickWipeTerms = true;
        }
        if (
          mapped.mapping.expectedCurrency &&
          body.currency !== undefined &&
          String(body.currency).trim().toUpperCase() !== mapped.mapping.expectedCurrency
        ) {
          res.status(400).json({
            error: `Invalid currency for "${externalOfferKey}". Expected ${mapped.mapping.expectedCurrency}.`,
            code: 'INVALID_CURRENCY',
          });
          return;
        }

        const product = mapped.product;
        const offers = Array.isArray(product.packageOffers) ? product.packageOffers : [];
        const matchedOffer = packageId
          ? offers.find((o) => String(o.id) === String(packageId))
          : undefined;

        let lineTotal = 0;
        let unitPrice = 0;
        let effectiveQty = quantity;
        let packageTitle: string | undefined;
        let gift: string | undefined;

        if (matchedOffer && Number.isFinite(matchedOffer.price) && matchedOffer.price > 0 && matchedOffer.units > 0) {
          effectiveQty = matchedOffer.units * quantity;
          lineTotal = Math.round(matchedOffer.price * quantity);
          unitPrice = Math.round(lineTotal / effectiveQty);
          packageTitle = matchedOffer.title;
          gift = matchedOffer.gift || undefined;
          if (matchedOffer.isFreeDelivery) freeDeliveryFromPkg = true;

          // Strict anti-tampering validation when enabled on the mapping rule
          if (mapped.mapping.rejectClientPriceMismatch) {
            if (
              rawItem.price !== undefined &&
              Number(rawItem.price) !== Math.round(matchedOffer.price) &&
              Number(rawItem.price) !== unitPrice
            ) {
              res.status(400).json({
                error: `Tampered item price for "${packageId}". Expected package price NGN ${Math.round(matchedOffer.price)}.`,
                code: 'PRICE_MISMATCH',
              });
              return;
            }
            if (
              rawItem.unitPrice !== undefined &&
              Number(rawItem.unitPrice) !== unitPrice &&
              Number(rawItem.unitPrice) !== Math.round(matchedOffer.price)
            ) {
              res.status(400).json({
                error: `Tampered unitPrice for "${packageId}".`,
                code: 'PRICE_MISMATCH',
              });
              return;
            }
            if (rawItem.lineTotal !== undefined && Number(rawItem.lineTotal) !== lineTotal) {
              res.status(400).json({
                error: `Tampered lineTotal for "${packageId}". Expected NGN ${lineTotal}.`,
                code: 'PRICE_MISMATCH',
              });
              return;
            }
          }
        } else {
          unitPrice =
            typeof product.promotionalPrice === 'number' && product.promotionalPrice > 0
              ? Math.round(product.promotionalPrice)
              : Math.round(product.regularPrice || 0);
          lineTotal = unitPrice * quantity;
          packageTitle = mapped.mapping.label;

          if (mapped.mapping.rejectClientPriceMismatch) {
            if (rawItem.price !== undefined && Number(rawItem.price) !== unitPrice) {
              res.status(400).json({
                error: `Tampered item price. Expected NGN ${unitPrice}.`,
                code: 'PRICE_MISMATCH',
              });
              return;
            }
            if (rawItem.lineTotal !== undefined && Number(rawItem.lineTotal) !== lineTotal) {
              res.status(400).json({
                error: `Tampered lineTotal. Expected NGN ${lineTotal}.`,
                code: 'PRICE_MISMATCH',
              });
              return;
            }
          }
        }

        if (mapped.mapping.packInventoryRequired) {
          reservePackItems.push({
            productId: product.id,
            packageId,
            packageQty: quantity,
          });
        }

        subtotal += lineTotal;
        costAmount += resolveUnitCost(product) * effectiveQty;
        adSpendAmount += (Number(product.adSpend) || 0) * effectiveQty;
        matchedProducts.push(product);

        pricedItems.push({
          productId: product.id,
          productName: `${product.name}${packageTitle ? ` (${packageTitle})` : ''}`.slice(0, 220),
          productImage: product.mainImage || '',
          price: unitPrice,
          quantity: effectiveQty,
          sku: product.sku,
          ...(packageTitle ? { packageTitle } : {}),
          ...(gift ? { gift } : {}),
        });
      }

      const currentSettings = options.settingsProvider ? options.settingsProvider() : null;
      let policy = evaluateServerCartDeliveryPolicy(matchedProducts, subtotal, currentSettings, state);
      if (freeDeliveryFromPkg) {
        policy = {
          ...policy,
          deliveryMode: 'free_delivery',
          deliveryFee: 0,
          deliveryDiscountPercent: 100,
          shortLabel: '100% FREE Nationwide Doorstep Delivery',
        };
      }

      const totalAmount = Math.round(subtotal + policy.deliveryFee);

      if (enforceStrictPriceMatch) {
        if (body.subtotal !== undefined && Number(body.subtotal) !== Math.round(subtotal)) {
          res.status(400).json({
            error: `Tampered subtotal. Expected NGN ${Math.round(subtotal)}.`,
            code: 'PRICE_MISMATCH',
          });
          return;
        }
        if (
          body.deliveryFee !== undefined &&
          Number(body.deliveryFee) !== Math.round(policy.deliveryFee)
        ) {
          res.status(400).json({
            error: `Tampered deliveryFee. Expected NGN ${Math.round(policy.deliveryFee)}.`,
            code: 'PRICE_MISMATCH',
          });
          return;
        }
        if (body.totalAmount !== undefined && Number(body.totalAmount) !== totalAmount) {
          res.status(400).json({
            error: `Tampered totalAmount. Expected NGN ${totalAmount}.`,
            code: 'PRICE_MISMATCH',
          });
          return;
        }
      }

      const paymentTerms = applyQuickWipeTerms ? resolveQuickWipePaymentTerm(state, city) : null;
      const netProfit = Math.round(subtotal - costAmount - adSpendAmount);
      const now = new Date().toISOString();
      const orderNumber = generateOrderNumber('online', 'SBA');
      const phoneHash = hashSensitiveValue(phone);
      const lookupToken = generateLookupToken();

      const orderId = `order-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const { order: record, duplicate } = await orderStore.createAtomic(
        {
          id: orderId,
          orderNumber,
          customerName,
          phone,
          ...(whatsappNumber ? { whatsappNumber } : {}),
          ...(email ? { email } : {}),
          state,
          city,
          deliveryAddress,
          items: pricedItems,
          subtotal: Math.round(subtotal),
          deliveryFee: Math.round(policy.deliveryFee),
          deliveryMode: policy.deliveryMode,
          totalAmount,
          currency: 'NGN',
          costAmount: Math.round(costAmount),
          adSpendAmount: Math.round(adSpendAmount),
          netProfit,
          paymentMethod: 'cash_on_delivery',
          paymentStatus: 'unpaid',
          ...(paymentTerms
            ? {
                paymentTerm: paymentTerms.paymentTerm,
                depositRequired: paymentTerms.depositRequired,
                depositStatus: paymentTerms.depositStatus,
                depositAmount: paymentTerms.depositAmount, // ALWAYS null; never invented/auto-charged
              }
            : {}),
          status: 'pending',
          channel: 'online',
          salesChannel: 'online_store',
          sourceDomain: 'shopatboricart.com.ng',
          offerType: 'premium_bundle',
          externalOrderId,
          fulfillmentStage: 'new',
          remittanceStatus: 'pending_collection',
          collectedAmount: 0,
          remittedAmount: 0,
          agentBalanceDue: 0,
          recognizedRevenue: 0,
          deliveryAttempts: [],
          deliveryAttemptCount: 0,
          totalDeliveryTripCost: 0,
          trackingLeadEventId: buildStableLeadEventId(orderNumber),
          trackingLeadFiredAt: now,
          notes: [
            `Source: shopatboricart.com.ng (${externalOrderId})`,
            `Delivery: ${policy.shortLabel}`,
            paymentTerms?.note,
            notes,
          ]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 1000),
          utmSource: cleanText(body.utmSource, 150) || undefined,
          utmMedium: cleanText(body.utmMedium, 150) || undefined,
          utmCampaign: cleanText(body.utmCampaign, 150) || undefined,
          utmContent: cleanText(body.utmContent, 150) || undefined,
          utmTerm: cleanText(body.utmTerm, 150) || undefined,
          fbclid: cleanText(body.fbclid, 250) || undefined,
          ttclid: cleanText(body.ttclid, 250) || undefined,
          gclid: cleanText(body.gclid, 250) || undefined,
          idempotencyKey,
          phoneHash,
          lookupTokenHash: hashLookupToken(lookupToken),
          createdAt: now,
          updatedAt: now,
        },
        {
          suppressAbandoned: true,
          reservePackItems: reservePackItems.length > 0 ? reservePackItems : undefined,
          audit: {
            at: now,
            action: 'intake.shopatboricart.create',
            targetId: orderId,
            sourceDomain: 'shopatboricart.com.ng',
            ip,
            outcome: 'ok',
          },
        }
      );

      if (duplicate) {
        res.status(200).json({
          success: true,
          duplicate: true,
          leadEligible: false,
          order: sanitizePublicOrderResponse(record),
        });
        return;
      }

      res.status(201).json({
        success: true,
        duplicate: false,
        leadEligible: true,
        lookupToken,
        order: sanitizePublicOrderResponse(record),
      });
    } catch (err) {
      handleStoreError(res, err, 'Failed to process signed order intake.');
    }
  });

  // =================== UNIFIED CRM, ASSIGNMENT, REMITTANCE & AUDIT ROUTES ===================
  app.patch(
    '/api/orders/:id/crm',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }

        const {
          assignedAgentUid,
          assignedAgentName,
          expectedAssignedUid,
          expectedVersion,
          forceAssign,
          fulfillmentStage,
          remittanceStatus,
          collectedAmount,
          remittedAmount,
          remittanceRef,
          depositStatus,
          depositAmount,
          depositRef,
          recordDeliveryAttempt,
          rescheduledFor,
          status,
          paymentStatus,
          notes,
        } = req.body || {};

        // Pre-validate static enums before entering transaction
        if (fulfillmentStage !== undefined && !VALID_FULFILLMENT_STAGES.has(fulfillmentStage)) {
          res.status(400).json({ error: 'Invalid fulfillmentStage.' });
          return;
        }
        if (status !== undefined) {
          if (!VALID_ORDER_STATUSES.has(status)) {
            res.status(400).json({ error: 'Invalid order status.' });
            return;
          }
          if (staff.role === 'order_dispatcher' && !DISPATCHER_ALLOWED_STATUSES.has(status)) {
            res.status(403).json({ error: 'Order dispatcher cannot set this status.' });
            return;
          }
        }
        if (paymentStatus !== undefined && !VALID_PAYMENT_STATUSES.has(paymentStatus)) {
          res.status(400).json({ error: 'Invalid payment status.' });
          return;
        }
        if (remittanceStatus !== undefined && !VALID_REMITTANCE_STATUSES.has(remittanceStatus)) {
          res.status(400).json({ error: 'Invalid remittanceStatus.' });
          return;
        }
        if (
          depositStatus !== undefined &&
          !['not_required', 'pending', 'paid'].includes(depositStatus)
        ) {
          res.status(400).json({ error: 'Invalid depositStatus.' });
          return;
        }
        if (recordDeliveryAttempt !== undefined) {
          if (
            !recordDeliveryAttempt ||
            typeof recordDeliveryAttempt !== 'object' ||
            !['failed', 'rescheduled', 'delivered'].includes(recordDeliveryAttempt.outcome)
          ) {
            res.status(400).json({
              error: 'recordDeliveryAttempt requires outcome: failed | rescheduled | delivered.',
            });
            return;
          }
          const tripCost = Number(recordDeliveryAttempt.cost ?? 0);
          if (!Number.isFinite(tripCost) || tripCost < 0 || tripCost > 500_000) {
            res.status(400).json({ error: 'Invalid delivery attempt cost.' });
            return;
          }
        }

        let validationError: string | null = null;
        let changedKeys: string[] = [];

        const updated = await orderStore.updateTransactional(
          id,
          (existing) => {
            // Transactional optimistic concurrency guard for duplicate-safe assignment
            if (
              expectedVersion !== undefined &&
              Number(expectedVersion) !== (existing.crmVersion || 1)
            ) {
              throw new ConflictError(
                'Order was updated by another staff member. Refresh and try again.',
                'VERSION_CONFLICT',
                { currentVersion: existing.crmVersion || 1 }
              );
            }

            if (assignedAgentUid !== undefined) {
              const alreadyAssignedOther =
                existing.assignedAgentUid &&
                existing.assignedAgentUid !== assignedAgentUid;
              if (
                alreadyAssignedOther &&
                !(forceAssign === true && staff.role === 'overall_admin') &&
                (expectedAssignedUid === undefined || expectedAssignedUid !== existing.assignedAgentUid)
              ) {
                throw new ConflictError(
                  `Order is already assigned to ${existing.assignedAgentName || existing.assignedAgentUid}.`,
                  'ASSIGNMENT_CONFLICT',
                  {
                    assignedAgentUid: existing.assignedAgentUid,
                    assignedAgentName: existing.assignedAgentName,
                  }
                );
              }
            }

            const patch: Record<string, any> = {};
            if (assignedAgentUid !== undefined) {
              patch.assignedAgentUid = cleanText(assignedAgentUid, 128) || undefined;
              patch.assignedAgentName = cleanText(assignedAgentName, 120) || staff.name || staff.email;
              patch.assignedAt = new Date().toISOString();
            }
            if (fulfillmentStage !== undefined) patch.fulfillmentStage = fulfillmentStage;
            if (status !== undefined) patch.status = status;
            if (paymentStatus !== undefined) patch.paymentStatus = paymentStatus;
            if (remittanceStatus !== undefined) {
              patch.remittanceStatus = remittanceStatus;
              if (remittanceStatus === 'remitted') {
                patch.remittedAt = new Date().toISOString();
              }
            }
            // Separate deposit tracking — recording a deposit NEVER marks paymentStatus = 'paid'
            if (depositStatus !== undefined) {
              patch.depositStatus = depositStatus;
              if (depositStatus === 'paid') {
                patch.depositRecordedAt = new Date().toISOString();
              }
            }
            if (depositAmount !== undefined) {
              if (depositAmount === null) {
                patch.depositAmount = null;
              } else {
                const depVal = Number(depositAmount);
                if (!Number.isFinite(depVal) || depVal < 0 || depVal > existing.totalAmount) {
                  validationError = 'Invalid depositAmount (cannot exceed order total).';
                  return null;
                }
                patch.depositAmount = Math.round(depVal);
              }
            }
            if (depositRef !== undefined) {
              patch.depositRef = cleanText(depositRef, 120);
            }
            if (rescheduledFor !== undefined) {
              patch.rescheduledFor = cleanText(rescheduledFor, 64) || undefined;
            }
            if (recordDeliveryAttempt !== undefined) {
              const prevAttempts: DeliveryAttemptRecord[] = Array.isArray(existing.deliveryAttempts)
                ? existing.deliveryAttempts
                : [];
              const nextAttempt: DeliveryAttemptRecord = {
                attemptNumber: prevAttempts.length + 1,
                outcome: recordDeliveryAttempt.outcome,
                cost: Math.round(Number(recordDeliveryAttempt.cost ?? 0)),
                ...(recordDeliveryAttempt.reason
                  ? { reason: cleanText(recordDeliveryAttempt.reason, 240) }
                  : {}),
                ...(recordDeliveryAttempt.riderOrHub
                  ? { riderOrHub: cleanText(recordDeliveryAttempt.riderOrHub, 120) }
                  : {}),
                at: new Date().toISOString(),
              };
              patch.deliveryAttempts = [...prevAttempts, nextAttempt];
            }
            if (collectedAmount !== undefined) {
              const val = Number(collectedAmount);
              if (!Number.isFinite(val) || val < 0 || val > existing.totalAmount * 2) {
                validationError = 'Invalid collectedAmount.';
                return null;
              }
              patch.collectedAmount = Math.round(val);
            }
            if (remittedAmount !== undefined) {
              const val = Number(remittedAmount);
              const effectiveCollected =
                patch.collectedAmount !== undefined ? patch.collectedAmount : existing.collectedAmount ?? 0;
              if (!Number.isFinite(val) || val < 0 || (effectiveCollected > 0 && val > effectiveCollected)) {
                validationError = 'remittedAmount cannot exceed collectedAmount.';
                return null;
              }
              patch.remittedAmount = Math.round(val);
              if (
                effectiveCollected > 0 &&
                patch.remittedAmount === effectiveCollected &&
                !patch.remittanceStatus
              ) {
                patch.remittanceStatus = 'remitted';
                patch.remittedAt = new Date().toISOString();
              }
            }
            if (remittanceRef !== undefined) {
              patch.remittanceRef = cleanText(remittanceRef, 120);
            }
            if (notes !== undefined) {
              patch.notes = cleanText(notes, 1000);
            }

            changedKeys = Object.keys(patch);
            if (changedKeys.length === 0) {
              validationError = 'No CRM updates provided.';
              return null;
            }
            return patch;
          },
          {
            audit: (next) => ({
              at: new Date().toISOString(),
              action: 'order.crm_update',
              actorUid: staff.uid,
              actorEmail: staff.email,
              actorRole: staff.role,
              targetId: id,
              sourceDomain: next.sourceDomain,
              ip: getClientIp(req),
              outcome: 'ok',
              detail: changedKeys.join(','),
            }),
          }
        );

        if (!updated) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        if (validationError) {
          res.status(400).json({ error: validationError });
          return;
        }

        res.json({
          success: true,
          order: filterOrderForRole(updated, staff.role, staff.uid),
        });
      } catch (err) {
        handleStoreError(res, err, 'Failed to update CRM order.');
      }
    }
  );

  // Records a Purchase conversion event ONCE only after VERIFIED PAYMENT (paymentStatus === 'paid').
  // Delivery alone while unpaid is strictly rejected!
  app.post(
    '/api/orders/:id/mark-purchase-tracked',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        const existing = await orderStore.getById(id);
        if (!existing) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        if (existing.paymentStatus !== 'paid') {
          res.status(409).json({
            error:
              'Purchase conversion requires verified payment (paymentStatus === "paid"). Delivery alone while unpaid is not eligible.',
            code: 'ORDER_UNPAID',
          });
          return;
        }

        const claim = await orderStore.claimPurchaseEvent(id, staff.email || staff.uid, {
          audit: {
            at: new Date().toISOString(),
            action: 'tracking.purchase_claim',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            sourceDomain: existing.sourceDomain,
            ip: getClientIp(req),
            outcome: 'ok',
          },
        });
        if (claim.status === 'already_sent') {
          res.json({
            success: true,
            alreadyTracked: true,
            eventId: claim.outbox.eventId,
            firedAt: claim.outbox.sentAt || existing.trackingPurchaseFiredAt,
          });
          return;
        }
        if (claim.status !== 'claimed') {
          res.status(409).json({
            error:
              claim.status === 'ineligible'
                ? claim.error
                : `Purchase tracking event cannot be claimed right now (${claim.status}).`,
            code: claim.status.toUpperCase(),
          });
          return;
        }

        const sent = await orderStore.confirmPurchaseEventSent(
          id,
          typeof req.body?.confirmationRef === 'string' ? req.body.confirmationRef : 'server_confirmed',
          {
            audit: {
              at: new Date().toISOString(),
              action: 'tracking.purchase_recorded',
              actorUid: staff.uid,
              actorEmail: staff.email,
              actorRole: staff.role,
              targetId: id,
              sourceDomain: existing.sourceDomain,
              ip: getClientIp(req),
              outcome: 'ok',
            },
          }
        );

        res.json({
          success: true,
          alreadyTracked: false,
          eventId: sent?.eventId || claim.outbox.eventId,
          firedAt: sent?.sentAt,
        });
      } catch (err) {
        handleStoreError(res, err, 'Failed to record purchase tracking state.');
      }
    }
  );

  // =================== DURABLE PURCHASE TRACKING OUTBOX (CLAIM / CONFIRM / RETRY) ===================
  app.get(
    '/api/tracking/outbox',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const limit = Number(req.query.limit) || 100;
        const events = await orderStore.listTrackingOutbox(limit);
        res.json({ events });
      } catch (err) {
        handleStoreError(res, err, 'Failed to load tracking outbox.');
      }
    }
  );

  app.post(
    '/api/orders/:id/tracking/purchase/claim',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        const result = await orderStore.claimPurchaseEvent(id, staff.email || staff.uid, {
          audit: {
            at: new Date().toISOString(),
            action: 'tracking.purchase_claim',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            ip: getClientIp(req),
            outcome: 'ok',
          },
        });
        if (result.status === 'already_sent') {
          res.json({
            success: true,
            status: 'already_sent',
            alreadyTracked: true,
            eventId: result.outbox.eventId,
            outbox: result.outbox,
          });
          return;
        }
        if (result.status !== 'claimed') {
          res.status(409).json({
            error:
              result.status === 'ineligible'
                ? result.error
                : `Purchase event is not claimable (${result.status}).`,
            code: result.status.toUpperCase(),
            ...(result.status !== 'ineligible' ? { outbox: result.outbox } : {}),
          });
          return;
        }
        res.json({
          success: true,
          status: 'claimed',
          alreadyTracked: false,
          eventId: result.outbox.eventId,
          outbox: result.outbox,
        });
      } catch (err) {
        handleStoreError(res, err, 'Failed to claim Purchase tracking event.');
      }
    }
  );

  app.post(
    '/api/orders/:id/tracking/purchase/confirm',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const staff = req.staffUser!;
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        const confirmationRef = cleanText(req.body?.confirmationRef, 120) || 'client_confirmed';
        const outbox = await orderStore.confirmPurchaseEventSent(id, confirmationRef, {
          audit: {
            at: new Date().toISOString(),
            action: 'tracking.purchase_confirm',
            actorUid: staff.uid,
            actorEmail: staff.email,
            actorRole: staff.role,
            targetId: id,
            ip: getClientIp(req),
            outcome: 'ok',
          },
        });
        if (!outbox) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        res.json({ success: true, eventId: outbox.eventId, sentAt: outbox.sentAt, outbox });
      } catch (err) {
        handleStoreError(res, err, 'Failed to confirm Purchase tracking event.');
      }
    }
  );

  app.post(
    '/api/orders/:id/tracking/purchase/fail',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const id = req.params.id;
        if (!isValidSafeId(id)) {
          res.status(400).json({ error: 'Invalid order ID.' });
          return;
        }
        const reason = cleanText(req.body?.error, 240) || 'Dispatch failed';
        const outbox = await orderStore.recordPurchaseEventFailure(id, reason);
        if (!outbox) {
          res.status(404).json({ error: 'Tracking outbox item not found.' });
          return;
        }
        res.json({ success: true, outbox });
      } catch (err) {
        handleStoreError(res, err, 'Failed to record Purchase dispatch failure.');
      }
    }
  );

  // =================== SCHEDULED RETENTION CLEANUP (OVERALL ADMIN / CRON) ===================
  app.post('/api/admin/maintenance/cleanup', requireOverallAdmin, async (req, res) => {
    try {
      const staff = req.staffUser!;
      const nowMs = Date.now();
      const hardDeleteAfterDays = Math.min(
        365,
        Math.max(1, Number(req.body?.hardDeleteAfterDays || 30))
      );
      const leadCleanup = await orderStore.purgeExpiredAbandonedLeads(nowMs, hardDeleteAfterDays);
      const noncesPurged = await orderStore.purgeExpiredNonces(nowMs);

      await orderStore.appendAudit({
        at: new Date(nowMs).toISOString(),
        action: 'maintenance.retention_cleanup',
        actorUid: staff.uid,
        actorEmail: staff.email,
        actorRole: staff.role,
        ip: getClientIp(req),
        outcome: 'ok',
        detail: `redacted=${leadCleanup.redactedCount} hardDeleted=${leadCleanup.hardDeletedCount} noncesPurged=${noncesPurged}`,
      });

      res.json({
        success: true,
        ...leadCleanup,
        noncesPurged,
      });
    } catch (err) {
      handleStoreError(res, err, 'Retention cleanup failed.');
    }
  });

  app.get(
    '/api/crm/summary',
    requireStaffRole(['overall_admin', 'order_dispatcher']),
    async (req, res) => {
      try {
        const [orders, allLeads, outboxItems, recentAudit] = await Promise.all([
          orderStore.getAll(),
          orderStore.listAbandonedLeads({ includeSuppressed: true }),
          orderStore.listTrackingOutbox(200),
          req.staffUser?.role === 'overall_admin'
            ? orderStore.getAuditEvents(50)
            : Promise.resolve([]),
        ]);

        const bySource: Record<
          string,
          { count: number; totalAmount: number; paidRevenue: number; unpaidPipeline: number }
        > = {};
        const byOfferSlug: Record<
          string,
          { count: number; totalAmount: number; paidRevenue: number; unpaidPipeline: number; crmSourceTag?: string }
        > = {};
        const byAttribution: Record<string, { count: number; totalAmount: number; paidRevenue: number }> = {};
        const agentRemittances: Record<
          string,
          { agentUid: string; agentName: string; ordersCount: number; collectedAmount: number; remittedAmount: number; balanceDue: number }
        > = {};
        let paidRevenue = 0;
        let unpaidPipelineAmount = 0;
        let totalDeliveryTripCost = 0;
        let failedDeliveryTripCostTotal = 0;
        let depositPendingCount = 0;
        let depositPaidCount = 0;

        for (const ord of orders) {
          const isPaid = ord.paymentStatus === 'paid';
          const orderVal = Number(ord.totalAmount) || 0;
          if (isPaid) {
            paidRevenue += orderVal;
          } else if (ord.status !== 'cancelled') {
            unpaidPipelineAmount += orderVal;
          }
          totalDeliveryTripCost += Number(ord.totalDeliveryTripCost) || 0;
          for (const att of ord.deliveryAttempts || []) {
            if (att.outcome === 'failed' || att.outcome === 'rescheduled') {
              failedDeliveryTripCostTotal += Number(att.cost) || 0;
            }
          }
          if (ord.depositRequired) {
            if (ord.depositStatus === 'paid') depositPaidCount += 1;
            else if (ord.depositStatus === 'pending') depositPendingCount += 1;
          }

          const src = ord.sourceDomain || 'legacy';
          if (!bySource[src]) {
            bySource[src] = { count: 0, totalAmount: 0, paidRevenue: 0, unpaidPipeline: 0 };
          }
          bySource[src].count += 1;
          bySource[src].totalAmount += orderVal;
          if (isPaid) bySource[src].paidRevenue += orderVal;
          else if (ord.status !== 'cancelled') bySource[src].unpaidPipeline += orderVal;

          if (ord.offerSlug) {
            if (!byOfferSlug[ord.offerSlug]) {
              byOfferSlug[ord.offerSlug] = {
                count: 0,
                totalAmount: 0,
                paidRevenue: 0,
                unpaidPipeline: 0,
                crmSourceTag: ord.crmSourceTag,
              };
            }
            byOfferSlug[ord.offerSlug].count += 1;
            byOfferSlug[ord.offerSlug].totalAmount += orderVal;
            if (isPaid) byOfferSlug[ord.offerSlug].paidRevenue += orderVal;
            else if (ord.status !== 'cancelled') byOfferSlug[ord.offerSlug].unpaidPipeline += orderVal;
          }

          const attr = ord.utmSource || (ord.channel === 'offline' ? 'In-Store POS' : 'Direct');
          if (!byAttribution[attr]) byAttribution[attr] = { count: 0, totalAmount: 0, paidRevenue: 0 };
          byAttribution[attr].count += 1;
          byAttribution[attr].totalAmount += orderVal;
          if (isPaid) byAttribution[attr].paidRevenue += orderVal;

          if (ord.assignedAgentUid) {
            if (!agentRemittances[ord.assignedAgentUid]) {
              agentRemittances[ord.assignedAgentUid] = {
                agentUid: ord.assignedAgentUid,
                agentName: ord.assignedAgentName || ord.assignedAgentUid,
                ordersCount: 0,
                collectedAmount: 0,
                remittedAmount: 0,
                balanceDue: 0,
              };
            }
            const bucket = agentRemittances[ord.assignedAgentUid];
            bucket.ordersCount += 1;
            bucket.collectedAmount += ord.collectedAmount || 0;
            bucket.remittedAmount += ord.remittedAmount || 0;
            bucket.balanceDue = Math.max(0, bucket.collectedAmount - bucket.remittedAmount);
          }
        }

        const abandonedCounts = allLeads.reduce<Record<string, number>>((acc, l) => {
          acc[l.status] = (acc[l.status] || 0) + 1;
          return acc;
        }, {});

        const outboxCounts = outboxItems.reduce<Record<string, number>>((acc, item) => {
          acc[item.status] = (acc[item.status] || 0) + 1;
          return acc;
        }, {});

        res.json({
          storageBackend: orderStore.backendMode,
          totalOrders: orders.length,
          paidRevenue: Math.round(paidRevenue),
          unpaidPipelineAmount: Math.round(unpaidPipelineAmount),
          totalDeliveryTripCost: Math.round(totalDeliveryTripCost),
          failedDeliveryTripCostTotal: Math.round(failedDeliveryTripCostTotal),
          depositPendingCount,
          depositPaidCount,
          bySource,
          byOfferSlug,
          byAttribution,
          agentRemittances: Object.values(agentRemittances),
          abandonedCounts,
          outboxCounts,
          recentAudit,
        });
      } catch (err) {
        handleStoreError(res, err, 'Failed to compute CRM summary.');
      }
    }
  );

  // Read-only explicit pack inventory inspection (staff-only)
  app.get(
    '/api/inventory/packs/:productId',
    requireStaffRole(['overall_admin', 'order_dispatcher', 'store_keeper']),
    async (req, res) => {
      try {
        const productId = req.params.productId;
        if (!isValidSafeId(productId)) {
          res.status(400).json({ error: 'Invalid productId.' });
          return;
        }
        const inv = await orderStore.getPackInventory(productId);
        if (!inv) {
          res.status(404).json({ error: 'Pack inventory record not found.' });
          return;
        }
        res.json({ inventory: inv });
      } catch (err) {
        handleStoreError(res, err, 'Failed to load pack inventory.');
      }
    }
  );

  app.get('/api/audit-logs', requireOverallAdmin, async (req, res) => {
    try {
      const limit = Number(req.query.limit) || 100;
      const events = await orderStore.getAuditEvents(limit);
      res.json({ events });
    } catch (err) {
      handleStoreError(res, err, 'Failed to load audit logs.');
    }
  });

  // =================== NATIVE PREMIUM BUNDLE OFFERS (/offers/:slug) ===================
  // Strictly isolated from regular Single Offers, CartContext, and custom_products_cache.json.
  // Fails closed in production unless BOTH ENABLE_NATIVE_BUNDLES=true AND
  // NATIVE_BUNDLES_FIRESTORE_STAGING_VERIFIED=true are explicitly configured.
  app.get('/api/offers/:slug/status', (req, res) => {
    const spec = resolveNativeBundleSpec(req.params.slug);
    if (!spec) {
      res.status(404).json({ error: 'Bundle offer not found.' });
      return;
    }
    const enabled = isNativeBundlesEnabledServer(process.env, spec);
    const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
    const stagingVerified = isNativeBundlesStagingVerifiedServer(process.env, spec);
    const liveDataBlocked = isProd && (!enabled || !stagingVerified);
    res.json({
      slug: spec.slug,
      enabled,
      devPreviewOnly: spec.devPreviewOnly,
      testMode: isNativeBundlesTestMode(),
      stagingVerified,
      liveDataBlocked,
      currency: spec.currency,
      freeDelivery: spec.freeDelivery,
      unitNoun:
        spec.stockUnit === 'tube'
          ? 'Tubes'
          : spec.stockUnit === 'kit'
          ? 'Kits'
          : 'Packs',
      crmSourceTag: spec.crmSourceTag,
      paymentTermPolicy: spec.paymentTermPolicy,
      offers: spec.packages.map((p) => ({
        packageId: p.packageId,
        title: p.title,
        units: p.units,
        priceNgn: p.priceNgn,
      })),
    });
  });

  app.post('/api/offers/:slug/orders', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const spec = resolveNativeBundleSpec(req.params.slug);
      if (!spec) {
        res.status(404).json({ error: 'Bundle offer not found.' });
        return;
      }

      const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
      if (!isNativeBundlesEnabledServer(process.env, spec)) {
        res.status(403).json({
          error: 'Native bundle offers are currently disabled.',
          code: 'FEATURE_DISABLED',
        });
        return;
      }
      if (isProd && !isNativeBundlesStagingVerifiedServer(process.env, spec)) {
        res.status(503).json({
          error: 'Live bundle orders are blocked pending verified Firestore staging approval.',
          code: 'STAGING_NOT_VERIFIED',
        });
        return;
      }

      // Same-origin enforcement when Origin header is present
      const originHeader = String(req.headers.origin || '').trim();
      if (originHeader) {
        try {
          const parsedOrigin = new URL(originHeader);
          const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
            .split(',')[0]
            .trim()
            .toLowerCase();
          if (reqHost && parsedOrigin.host.toLowerCase() !== reqHost) {
            res.status(403).json({
              error: 'Cross-origin bundle submissions are not permitted.',
              code: 'ORIGIN_MISMATCH',
            });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid request origin.', code: 'ORIGIN_INVALID' });
          return;
        }
      }

      const ipLimit = rateLimiter.check(`native_bundle:${spec.slug}:ip:${ip}`, 20, 10 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.setHeader('Retry-After', String(ipLimit.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests. Please wait a few minutes and retry.' });
        return;
      }

      const body = req.body || {};
      // Honeypot anti-spam trap
      if (typeof body.website_url === 'string' && body.website_url.trim().length > 0) {
        res.status(400).json({ error: 'Submission rejected.' });
        return;
      }

      const rawPackageId = cleanText(body.packageId, 80);
      const hasQuantity = body.quantity !== undefined && body.quantity !== null && body.quantity !== '';
      const parsedQuantity = hasQuantity ? Number(body.quantity) : undefined;
      if (hasQuantity && (!Number.isInteger(parsedQuantity) || (parsedQuantity as number) < 1)) {
        res.status(400).json({
          error: 'Quantity must be a valid positive integer.',
          code: 'INVALID_QUANTITY',
        });
        return;
      }

      let pkg = rawPackageId
        ? spec.packages.find((p) => p.packageId === rawPackageId)
        : undefined;
      if (!pkg && !rawPackageId && parsedQuantity !== undefined) {
        pkg = spec.packages.find((p) => p.units === parsedQuantity);
        if (!pkg) {
          res.status(400).json({
            error: `Unsupported quantity (${parsedQuantity}). Select a valid offer tier.`,
            code: 'INVALID_QUANTITY',
          });
          return;
        }
      }
      if (!pkg) {
        res.status(400).json({
          error: 'Please select a valid bundle package offer.',
          code: 'INVALID_PACKAGE',
        });
        return;
      }
      if (parsedQuantity !== undefined && parsedQuantity !== pkg.units) {
        res.status(400).json({
          error: `Quantity (${parsedQuantity}) does not match selected package (${pkg.units}).`,
          code: 'INVALID_QUANTITY',
        });
        return;
      }

      // Reject tampered client-supplied prices if provided
      if (
        body.expectedPriceNgn !== undefined &&
        Number(body.expectedPriceNgn) !== Math.round(pkg.priceNgn)
      ) {
        res.status(400).json({
          error: `Tampered package price. Expected NGN ${Math.round(pkg.priceNgn)}.`,
          code: 'PRICE_MISMATCH',
        });
        return;
      }
      if (
        body.clientTotal !== undefined &&
        Number(body.clientTotal) !== Math.round(pkg.priceNgn)
      ) {
        res.status(400).json({
          error: `Tampered clientTotal. Expected NGN ${Math.round(pkg.priceNgn)}.`,
          code: 'PRICE_MISMATCH',
        });
        return;
      }
      if (
        body.totalAmount !== undefined &&
        Number(body.totalAmount) !== Math.round(pkg.priceNgn)
      ) {
        res.status(400).json({
          error: `Tampered totalAmount. Expected NGN ${Math.round(pkg.priceNgn)}.`,
          code: 'PRICE_MISMATCH',
        });
        return;
      }
      if (body.currency !== undefined && String(body.currency).toUpperCase() !== spec.currency) {
        res.status(400).json({
          error: `Unsupported currency. Expected ${spec.currency}.`,
          code: 'INVALID_CURRENCY',
        });
        return;
      }

      const customerName = cleanText(body.customerName, 120);
      const phone = normalizePhone(body.phone);
      const whatsappNumber = body.whatsappNumber ? normalizePhone(body.whatsappNumber) : '';
      const email = cleanOptionalEmail(body.email);
      const state = cleanText(body.state, 60);
      const city = cleanText(body.city, 100);
      const deliveryAddress = cleanText(body.deliveryAddress, 320);

      if (customerName.length < 3) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!phone) {
        res.status(400).json({ error: 'Please enter a valid Nigerian phone number.' });
        return;
      }
      if (!isValidNigerianState(state)) {
        res.status(400).json({ error: 'Please select a valid Nigerian state.' });
        return;
      }
      if (city.length < 2) {
        res.status(400).json({ error: 'Please enter your city or LGA.' });
        return;
      }
      if (deliveryAddress.length < 8) {
        res.status(400).json({ error: 'Please enter your full street delivery address.' });
        return;
      }

      const phoneHash = hashSensitiveValue(phone);
      const phoneLimit = rateLimiter.check(
        `native_bundle:${spec.slug}:phone:${phoneHash}`,
        8,
        10 * 60 * 1000
      );
      if (!phoneLimit.allowed) {
        res.setHeader('Retry-After', String(phoneLimit.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many submissions for this phone number. Please wait before retrying.',
        });
        return;
      }

      const idempotencyKey =
        sanitizeIdempotencyKey(req.headers['idempotency-key'] || body.idempotencyKey) || '';
      if (!idempotencyKey) {
        res.status(400).json({
          error: 'A valid Idempotency-Key header is required for safe retries.',
          code: 'MISSING_IDEMPOTENCY_KEY',
        });
        return;
      }

      // Check pack inventory ONLY if an explicit record already exists — NEVER silently seed stock.
      const existingInv = await orderStore.getPackInventory(spec.productId);
      const reservePackItems = existingInv
        ? [{ productId: spec.productId, packageId: pkg.packageId, packageQty: 1 }]
        : undefined;

      const paymentTerms = resolveNativeBundlePaymentTerms(spec, state, city);
      const isolatedProd = buildIsolatedBundleCatalogProduct(spec);
      const testMode = isNativeBundlesTestMode();
      const now = new Date().toISOString();
      const orderNumber = generateOrderNumber('online', spec.orderNumberPrefix || 'BN');
      const lookupToken = generateLookupToken();
      const orderId = `order-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

      const { order: record, duplicate } = await orderStore.createAtomic(
        {
          id: orderId,
          orderNumber,
          customerName,
          phone,
          ...(whatsappNumber ? { whatsappNumber } : {}),
          ...(email ? { email } : {}),
          state,
          city,
          deliveryAddress,
          items: [
            {
              productId: isolatedProd.id,
              productName: `${spec.name} — ${pkg.title}`,
              price: Math.round(pkg.priceNgn),
              unitCost: 0,
              quantity: 1,
              sku: isolatedProd.sku,
              packageTitle: pkg.title,
            },
          ],
          subtotal: Math.round(pkg.priceNgn),
          deliveryFee: 0,
          deliveryMode: 'free_delivery',
          totalAmount: Math.round(pkg.priceNgn),
          currency: spec.currency,
          costAmount: 0,
          adSpendAmount: 0,
          netProfit: Math.round(pkg.priceNgn),
          paymentMethod: 'cash_on_delivery',
          paymentStatus: 'unpaid',
          paymentTerm: paymentTerms.paymentTerm,
          depositRequired: paymentTerms.depositRequired,
          depositStatus: paymentTerms.depositStatus,
          depositAmount: paymentTerms.depositAmount, // ALWAYS null; never invented or auto-charged
          dispatchConfirmationRequired: paymentTerms.dispatchConfirmationRequired,
          ...(paymentTerms.dispatchFeasibilityNote
            ? { dispatchFeasibilityNote: paymentTerms.dispatchFeasibilityNote }
            : {}),
          status: 'pending',
          channel: 'online',
          salesChannel: 'online_store',
          sourceDomain: 'boricart.com.ng',
          offerType: 'premium_bundle',
          offerSlug: spec.slug,
          crmSourceTag: spec.crmSourceTag,
          fulfillmentStage: 'new',
          remittanceStatus: 'pending_collection',
          collectedAmount: 0,
          remittedAmount: 0,
          agentBalanceDue: 0,
          recognizedRevenue: 0,
          deliveryAttempts: [],
          deliveryAttemptCount: 0,
          totalDeliveryTripCost: 0,
          trackingLeadEventId: buildStableLeadEventId(orderNumber),
          trackingLeadFiredAt: now,
          notes: [
            testMode ? 'DEV TEST MODE — DO NOT FULFIL' : 'Native Bundle Offer',
            `Offer: /offers/${spec.slug} (${pkg.packageId}) [${spec.crmSourceTag}]`,
            'Delivery: FREE Nationwide Doorstep Delivery',
            paymentTerms.note,
            existingInv ? 'Inventory: pack reservation active' : 'Inventory: unseeded_awaiting_staging',
          ]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 1000),
          utmSource: cleanText(body.utmSource, 150) || undefined,
          utmMedium: cleanText(body.utmMedium, 150) || undefined,
          utmCampaign: cleanText(body.utmCampaign, 150) || undefined,
          utmContent: cleanText(body.utmContent, 150) || undefined,
          fbclid: cleanText(body.fbclid, 250) || undefined,
          ttclid: cleanText(body.ttclid, 250) || undefined,
          gclid: cleanText(body.gclid, 250) || undefined,
          idempotencyKey,
          phoneHash,
          lookupTokenHash: hashLookupToken(lookupToken),
          createdAt: now,
          updatedAt: now,
        },
        {
          suppressAbandoned: true,
          suppressScopeProductIds: [spec.productId],
          idempotencyScope: `boricart.com.ng:offer:${spec.slug}`,
          reservePackItems,
          audit: {
            at: now,
            action: `offer.native.${spec.slug}.create`,
            targetId: orderId,
            sourceDomain: 'boricart.com.ng',
            ip,
            outcome: 'ok',
          },
        }
      );

      if (duplicate) {
        res.status(200).json({
          success: true,
          durable: true,
          duplicate: true,
          leadEligible: false,
          testMode,
          livePixelsSuppressed: testMode,
          inventoryTracking: existingInv ? 'pack_reserved' : 'unseeded_awaiting_staging',
          order: sanitizePublicOrderResponse(record),
        });
        return;
      }

      res.status(201).json({
        success: true,
        durable: true,
        duplicate: false,
        leadEligible: true,
        testMode,
        livePixelsSuppressed: testMode,
        inventoryTracking: existingInv ? 'pack_reserved' : 'unseeded_awaiting_staging',
        lookupToken,
        order: sanitizePublicOrderResponse(record),
      });
    } catch (err) {
      handleStoreError(res, err, 'Could not confirm your bundle order right now. Please retry.');
    }
  });

  // =================== DEV-ONLY QUICKWIPE PILOT DIAGNOSTICS (NEVER MOUNTED IN PRODUCTION) ===================
  const allowDevDiagnostics =
    process.env.NODE_ENV !== 'production' &&
    process.env.DISABLE_DEV_PILOT_DIAGNOSTICS !== 'true' &&
    options.enableDevPilotDiagnostics !== false;

  if (allowDevDiagnostics) {
    app.get('/api/dev/quickwipe-pilot/status', (_req, res) => {
      res.json({
        devOnly: true,
        liveTrackingDisabled: true,
        liveNotificationsDisabled: true,
        storageMode: 'isolated_in_memory_test_fixture',
        firestoreEmulatorStatus: 'not_available_in_workspace_no_java',
        wholesaleCatalogMutated: false,
        sp6Touched: false,
        quickwipeInWholesaleCatalog: false,
      });
    });

    app.post('/api/dev/quickwipe-pilot/run', async (_req, res) => {
      try {
        if (!options.devPilotRunner) {
          const mod = await import('./quickwipePilotRunner');
          const report = await mod.runQuickWipePilotSuite();
          res.json(report);
          return;
        }
        const report = await options.devPilotRunner();
        res.json(report);
      } catch (err: any) {
        res.status(500).json({
          error: err?.message || 'QuickWipe pilot diagnostic failed.',
        });
      }
    });

    app.post('/api/dev/quickwipe-native/run', async (_req, res) => {
      try {
        const mod = await import('./nativeQuickWipeRunner');
        const report = await mod.runNativeQuickWipeSuite();
        res.json(report);
      } catch (err: any) {
        res.status(500).json({
          error: err?.message || 'Native QuickWipe synthetic test failed.',
        });
      }
    });

    app.post('/api/dev/sp6-native/run', async (_req, res) => {
      try {
        const mod = await import('./nativeQuickWipeRunner');
        const report = await mod.runNativeSp6Suite();
        res.json(report);
      } catch (err: any) {
        res.status(500).json({
          error: err?.message || 'Native SP-6 synthetic test failed.',
        });
      }
    });

    app.post('/api/dev/learning-kit-native/run', async (_req, res) => {
      try {
        const mod = await import('./nativeLearningKitRunner');
        const report = await mod.runNativeLearningKitSuite();
        res.json(report);
      } catch (err: any) {
        res.status(500).json({
          error: err?.message || 'Native Learning Kit synthetic test failed.',
        });
      }
    });
  }

  return {
    app,
    orderStore,
    findProductBySlugOrId,
    getUniqueProducts,
  };
}
