import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { INITIAL_PRODUCTS } from './src/data/initialCatalog';
import { injectProductMeta } from './src/utils/seoMetaInjector';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Persistent local media uploads directory for product photos and videos
const UPLOADS_DIR = path.resolve('uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

app.use(express.json({ limit: '25mb' }));

// Serve uploaded photos & videos with strict nosniff header and Range streaming support
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    next();
  },
  express.static(UPLOADS_DIR, { maxAge: '7d', dotfiles: 'deny' })
);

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
    // ISO Base Media File Format: 'ftyp', 'moov', 'mdat', 'wide', or 'free' box at offset 4
    const boxType = buf.subarray(4, 8).toString('ascii');
    return ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(boxType);
  }
  if (mime === 'video/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

// Persistent Media Upload Endpoint (Images up to 10MB, Videos up to 50MB)
app.post(
  '/api/upload-media',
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
  (req, res) => {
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

      // Verify path remains strictly inside UPLOADS_DIR
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(targetPath, buffer);
      res.status(201).json({
        url: `/uploads/${safeName}`,
        kind: spec.kind,
        mimeType: rawContentType,
        size: buffer.length,
      });
    } catch (err: any) {
      console.error('Media upload error:', err);
      res.status(500).json({ error: 'Failed to store uploaded media file.' });
    }
  }
);

// In-memory catalog cache for dynamic OpenGraph and SEO social media crawling
const productsCatalogMap = new Map<string, any>();

// Seed with INITIAL_PRODUCTS
for (const p of INITIAL_PRODUCTS) {
  if (p.slug) productsCatalogMap.set(p.slug.toLowerCase(), p);
  if (p.id) productsCatalogMap.set(p.id.toLowerCase(), p);
}

// Load custom products from disk cache if exists
const CUSTOM_PRODUCTS_PATH = path.resolve('custom_products_cache.json');
try {
  if (fs.existsSync(CUSTOM_PRODUCTS_PATH)) {
    const raw = fs.readFileSync(CUSTOM_PRODUCTS_PATH, 'utf-8');
    const customList = JSON.parse(raw);
    if (Array.isArray(customList)) {
      for (const p of customList) {
        if (p.slug) productsCatalogMap.set(p.slug.toLowerCase(), p);
        if (p.id) productsCatalogMap.set(p.id.toLowerCase(), p);
      }
    }
  }
} catch (e) {
  console.warn('Could not read custom_products_cache.json:', e);
}

function findProductBySlug(slug: string) {
  const clean = slug.toLowerCase().trim();
  if (productsCatalogMap.has(clean)) {
    return productsCatalogMap.get(clean);
  }
  // Try searching with dashes converted to spaces
  for (const p of productsCatalogMap.values()) {
    if (p.slug && p.slug.toLowerCase() === clean) return p;
    if (p.id && p.id.toLowerCase() === clean) return p;
    if (p.name && p.name.toLowerCase().replace(/\s+/g, '-') === clean) return p;
  }
  return null;
}

// Initialize GoogleGenAI client (Server-side only)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// API Route: AI-Powered Product-Specific Sales Page Generator (Natural Everyday Nigerian English)
app.post('/api/gemini/generate-sales-page', async (req, res) => {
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

  const cleanName = productName.trim();
  const cleanCat = (categoryName || 'Everyday Products').trim();
  const normalizedOfferMode: 'single' | 'bundle' | 'tiered' =
    offerMode === 'bundle' ? 'bundle' : offerMode === 'tiered' ? 'tiered' : 'single';
  const cleanPrice = Number(price) > 0 ? `₦${Number(price).toLocaleString('en-NG')}` : 'Not specified';
  const cleanTags = Array.isArray(tags) && tags.length > 0 ? tags.join(', ') : 'None';

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'AI sales copy generator is not configured on the server (GEMINI_API_KEY missing).',
    });
    return;
  }

  try {
    const bundleContext =
      normalizedOfferMode === 'bundle' && bundleItemsSummary
        ? `Offer Type: MULTI-PRODUCT BUNDLE PACK combining: ${bundleItemsSummary}`
        : `Offer Type: SINGLE PRODUCT (${normalizedOfferMode === 'tiered' ? 'with multi-unit pack options' : 'single item order'})`;

    const prompt = `Write complete sales page copy for THIS EXACT product in SIMPLE, NATURAL, CLEAR ENGLISH that everyday Nigerians easily understand.

Product Name: "${cleanName}"
Category: "${cleanCat}"
Selling Price: ${cleanPrice}
Product Tags: ${cleanTags}
${bundleContext}
Existing Product Notes: "${existingDescription || 'None provided — infer accurately from Product Name & Category'}"
Specifications Hint: "${specifications || 'None provided — write realistic specs strictly matching this exact product type'}"
Store Policy: We operate 100% online and deliver straight to customers' doorsteps across all 36 states in Nigeria and FCT Abuja. Orders strictly above ₦15,000 get FREE Nationwide Doorstep Delivery; orders of ₦15,000 or less pay the customer's state doorstep delivery fee. Customers inspect their order at their gate/doorstep and pay on delivery, with a 7-day free swap guarantee for faults.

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
4. storyHeadline: Specific real-life story title about "${cleanName}" (e.g. "How Zainab Faded..." or "How Tunde Fixed...").
5. storyText: 2-3 short, believable paragraphs about an everyday Nigerian buyer across cities like Abuja, Port Harcourt, Ibadan, Kano, Enugu, or Lagos solving the exact real problem that "${cleanName}" solves. Simple words only!
6. problem: Plain 1-2 sentences describing the exact everyday trouble people face before using "${cleanName}".
7. solution: Plain 1-2 sentences explaining how "${cleanName}" solves that exact trouble cleanly.
8. benefits: Array of 5 clear bullet points specific to "${cleanName}", each starting with a short bold-friendly phrase and plain explanation.
9. urgencyNotice: Friendly promo alert mentioning "${cleanName}", pay on delivery, and FREE Nationwide Doorstep Delivery above ₦15,000.
10. timerHeadline: Simple countdown heading (e.g., "🔥 TODAY'S OFFER ENDS IN:").
11. timerHours: Number (24).
12. guaranteeText: Clear promise about checking "${cleanName}" at the doorstep before paying, 7-day free swap for faults, and nationwide doorstep delivery.
13. reviewsList: Array of 4 realistic Nigerian buyer reviews from different cities/states commenting specifically on using "${cleanName}" in simple everyday English.
14. faqsList: Array of 4 helpful FAQs — 2 specific to using/buying "${cleanName}" itself (size, safety, how it works) plus 2 covering Cash on Delivery inspection and nationwide doorstep delivery (free above ₦15,000).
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
            benefits: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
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
      res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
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

    res.json(parsed);
  } catch (error: any) {
    console.error('Gemini sales page generation error:', error);
    res.status(502).json({
      error: error?.message || 'Failed to generate product-specific sales copy from Gemini API.',
    });
  }
});

// Endpoint to sync newly created/updated product meta for social sharing
app.post('/api/sync-product-meta', (req, res) => {
  try {
    const product = req.body;
    if (product && (product.slug || product.id)) {
      if (product.slug) productsCatalogMap.set(product.slug.toLowerCase(), product);
      if (product.id) productsCatalogMap.set(product.id.toLowerCase(), product);

      const allList = Array.from(new Set(Array.from(productsCatalogMap.values())));
      fs.writeFileSync(CUSTOM_PRODUCTS_PATH, JSON.stringify(allList, null, 2), 'utf-8');
      res.json({ success: true, count: productsCatalogMap.size });
      return;
    }
    res.status(400).json({ error: 'Product data required' });
  } catch (err: any) {
    console.error('Error syncing product meta:', err);
    res.status(500).json({ error: err.message });
  }
});

// =================== PERSISTENT SERVER-SIDE ORDER STORE ===================
// Dual-write backup alongside Firestore so customer orders from Facebook/Instagram/TikTok
// in-app browsers or restricted mobile networks are NEVER lost.
const ORDERS_STORE_PATH = path.resolve('orders_store.json');
const ordersStoreMap = new Map<string, Record<string, any>>();

function loadOrdersStoreFromDisk() {
  try {
    if (fs.existsSync(ORDERS_STORE_PATH)) {
      const raw = fs.readFileSync(ORDERS_STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const order of parsed) {
          if (order && typeof order.id === 'string' && order.id.trim()) {
            ordersStoreMap.set(order.id, order);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Could not read orders_store.json:', err);
  }
}

function saveOrdersStoreToDisk() {
  const list = Array.from(ordersStoreMap.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
  const tmpPath = `${ORDERS_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(tmpPath, ORDERS_STORE_PATH);
}

loadOrdersStoreFromDisk();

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
const VALID_PAYMENT_STATUSES = new Set(['unpaid', 'paid']);

function isValidOrderId(id: string): boolean {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

// Fetch all server-stored orders (sorted newest first)
app.get('/api/orders', (_req, res) => {
  try {
    const orders = Array.from(ordersStoreMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    res.json({ orders });
  } catch (err) {
    console.error('Error listing server orders:', err);
    res.status(500).json({ error: 'Failed to load orders.' });
  }
});

// Create / upsert an order in server backup storage
app.post('/api/orders', (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid order payload.' });
      return;
    }

    const id = typeof body.id === 'string' && isValidOrderId(body.id)
      ? body.id.trim()
      : `order-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 200) : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 50) : '';
    const items = Array.isArray(body.items) ? body.items : [];
    const totalAmount = Number(body.totalAmount);

    if (!customerName || !phone || items.length === 0 || !Number.isFinite(totalAmount) || totalAmount < 0) {
      res.status(400).json({ error: 'Order requires customerName, phone, items, and valid totalAmount.' });
      return;
    }

    const now = new Date().toISOString();
    const orderRecord: Record<string, any> = {
      id,
      orderNumber:
        typeof body.orderNumber === 'string' && body.orderNumber.trim()
          ? body.orderNumber.trim().slice(0, 60)
          : `BOR-${Date.now().toString().slice(-6)}`,
      customerName,
      phone,
      whatsappNumber: typeof body.whatsappNumber === 'string' ? body.whatsappNumber.trim().slice(0, 50) : undefined,
      email: typeof body.email === 'string' ? body.email.trim().slice(0, 200) : '',
      state: typeof body.state === 'string' ? body.state.trim().slice(0, 100) : '',
      city: typeof body.city === 'string' ? body.city.trim().slice(0, 120) : '',
      deliveryAddress: typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim().slice(0, 500) : '',
      items: items.slice(0, 50),
      subtotal: Number.isFinite(Number(body.subtotal)) ? Number(body.subtotal) : totalAmount,
      deliveryFee: Number.isFinite(Number(body.deliveryFee)) ? Number(body.deliveryFee) : 0,
      totalAmount,
      paymentMethod: typeof body.paymentMethod === 'string' ? body.paymentMethod : 'cash_on_delivery',
      paymentStatus: VALID_PAYMENT_STATUSES.has(body.paymentStatus) ? body.paymentStatus : 'unpaid',
      status: VALID_ORDER_STATUSES.has(body.status) ? body.status : 'pending',
      channel: body.channel === 'offline' ? 'offline' : 'online',
      salesChannel: typeof body.salesChannel === 'string' ? body.salesChannel : 'online_store',
      cashierName: typeof body.cashierName === 'string' ? body.cashierName.slice(0, 120) : undefined,
      costAmount: Number.isFinite(Number(body.costAmount)) ? Number(body.costAmount) : undefined,
      adSpendAmount: Number.isFinite(Number(body.adSpendAmount)) ? Number(body.adSpendAmount) : undefined,
      netProfit: Number.isFinite(Number(body.netProfit)) ? Number(body.netProfit) : undefined,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 1000) : '',
      utmSource: typeof body.utmSource === 'string' ? body.utmSource.slice(0, 200) : undefined,
      utmMedium: typeof body.utmMedium === 'string' ? body.utmMedium.slice(0, 200) : undefined,
      utmCampaign: typeof body.utmCampaign === 'string' ? body.utmCampaign.slice(0, 200) : undefined,
      utmContent: typeof body.utmContent === 'string' ? body.utmContent.slice(0, 200) : undefined,
      utmTerm: typeof body.utmTerm === 'string' ? body.utmTerm.slice(0, 200) : undefined,
      fbclid: typeof body.fbclid === 'string' ? body.fbclid.slice(0, 250) : undefined,
      ttclid: typeof body.ttclid === 'string' ? body.ttclid.slice(0, 250) : undefined,
      gclid: typeof body.gclid === 'string' ? body.gclid.slice(0, 250) : undefined,
      createdAt: typeof body.createdAt === 'string' && body.createdAt ? body.createdAt : now,
      updatedAt: now,
    };

    // Strip undefined fields cleanly
    Object.keys(orderRecord).forEach((k) => {
      if (orderRecord[k] === undefined) delete orderRecord[k];
    });

    ordersStoreMap.set(id, orderRecord);
    saveOrdersStoreToDisk();

    res.status(201).json({ success: true, order: orderRecord });
  } catch (err) {
    console.error('Error saving server order:', err);
    res.status(500).json({ error: 'Failed to save order.' });
  }
});

// Update order status / paymentStatus
app.patch('/api/orders/:id', (req, res) => {
  try {
    const id = req.params.id;
    if (!isValidOrderId(id)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const existing = ordersStoreMap.get(id);
    if (!existing) {
      res.status(404).json({ error: 'Order not found in server backup.' });
      return;
    }

    const { status, paymentStatus } = req.body || {};
    if (status !== undefined) {
      if (!VALID_ORDER_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }
      existing.status = status;
    }
    if (paymentStatus !== undefined) {
      if (!VALID_PAYMENT_STATUSES.has(paymentStatus)) {
        res.status(400).json({ error: 'Invalid payment status.' });
        return;
      }
      existing.paymentStatus = paymentStatus;
    }
    existing.updatedAt = new Date().toISOString();
    ordersStoreMap.set(id, existing);
    saveOrdersStoreToDisk();

    res.json({ success: true, order: existing });
  } catch (err) {
    console.error('Error updating server order:', err);
    res.status(500).json({ error: 'Failed to update order.' });
  }
});

// Delete order from server backup
app.delete('/api/orders/:id', (req, res) => {
  try {
    const id = req.params.id;
    if (!isValidOrderId(id)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const deleted = ordersStoreMap.delete(id);
    if (deleted) {
      saveOrdersStoreToDisk();
    }
    res.json({ success: true, deleted });
  } catch (err) {
    console.error('Error deleting server order:', err);
    res.status(500).json({ error: 'Failed to delete order.' });
  }
});

// Helper to extract product slug from URL
function extractProductSlug(urlPath: string): string | null {
  const cleanPath = urlPath.split('?')[0].split('#')[0];
  const match = cleanPath.match(/^\/(?:product|products|p)\/([^/]+)/i);
  if (match && match[1]) {
    return decodeURIComponent(match[1]);
  }
  return null;
}



// Mount Vite or serve static assets
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.get(['/admin', '/admin/*', '/admin-login', '/admin-dashboard'], (_req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });

    app.use(express.static(path.resolve('dist')));

    // Intercept product routes in production for OpenGraph previews
    app.get(['/product/:slug', '/products/:slug', '/p/:slug'], (req, res) => {
      try {
        const slug = req.params.slug;
        const indexPath = path.resolve('dist/index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');

        let prod = findProductBySlug(slug);
        if (!prod) {
          const formattedName = slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          prod = {
            name: formattedName,
            slug: slug,
            mainImage: 'https://www.boricart.com.ng/assets/aistudio/image_11326346.png',
            shortDescription: `Order ${formattedName} online at Boricart Nigeria. Up to 35% discount, Pay on Delivery, and express nationwide shipping.`,
            regularPrice: 4500,
          };
        }

        const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'www.boricart.com.ng';
        const rendered = injectProductMeta(template, prod, host, req.originalUrl);
        res.status(200).set({ 'Content-Type': 'text/html' }).send(rendered);
      } catch (err) {
        res.sendFile(path.resolve('dist/index.html'));
      }
    });

    app.get('*', (req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    // Product routes with OpenGraph injection in dev
    app.get(['/product/:slug', '/products/:slug', '/p/:slug'], async (req, res, next) => {
      try {
        const slug = req.params.slug;
        const indexPath = path.resolve('index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);

        let prod = findProductBySlug(slug);
        if (!prod) {
          const formattedName = slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
          prod = {
            name: formattedName,
            slug: slug,
            mainImage: 'https://www.boricart.com.ng/assets/aistudio/image_11326346.png',
            shortDescription: `Order ${formattedName} online at Boricart Nigeria. Up to 35% discount, Pay on Delivery, and express nationwide shipping.`,
            regularPrice: 4500,
          };
        }

        const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'www.boricart.com.ng';
        template = injectProductMeta(template, prod, host, req.originalUrl);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });

    app.use(vite.middlewares);

    // Fallback for any client SPA routes in development
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/uploads')) {
        return next();
      }
      try {
        const url = req.originalUrl;
        const indexPath = path.resolve('index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Boricart full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
