import { GoogleGenAI, Type } from '@google/genai';
import { verifyFirebaseIdToken, resolveStaffRoleFromFirestore } from '../../server/auth';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const authHeader = String(req.headers?.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const verified = await verifyFirebaseIdToken(match[1].trim());
    const roleRecord = await resolveStaffRoleFromFirestore(verified);
    if (
      !roleRecord ||
      roleRecord.status !== 'active' ||
      !['overall_admin', 'store_keeper'].includes(roleRecord.role)
    ) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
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

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'AI sales copy generator is not configured on this server (GEMINI_API_KEY missing).',
    });
    return;
  }

  const cleanName = productName.trim();
  const cleanCat = (categoryName || 'Everyday Products').trim();
  const normalizedOfferMode: 'single' | 'bundle' | 'tiered' =
    offerMode === 'bundle' ? 'bundle' : offerMode === 'tiered' ? 'tiered' : 'single';
  const cleanPrice = Number(price) > 0 ? `₦${Number(price).toLocaleString('en-NG')}` : 'Not specified';
  const cleanTags = Array.isArray(tags) && tags.length > 0 ? tags.join(', ') : 'None';

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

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
14. faqsList: Array of 4 helpful FAQs — 2 specific to using/buying "${cleanName}" itself plus 2 covering Cash on Delivery inspection and nationwide doorstep delivery (free from ₦25,000).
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
}
