import { Product } from '../types';

export type SalesCopyStatusLabel =
  | 'Tailored'
  | 'Generic'
  | 'Topic Mismatch'
  | 'Stiff Grammar'
  | 'Incomplete';

export interface SalesCopyAuditResult {
  needsRewrite: boolean;
  isGeneric: boolean;
  isStiffGrammar: boolean;
  isIncomplete: boolean;
  isTopicMismatch: boolean;
  hasPreWrittenFix: boolean;
  reasons: string[];
  label: SalesCopyStatusLabel;
}

const GENERIC_PHRASES: string[] = [
  'experience the ultimate ease with',
  'built for nigerian homes',
  'make life easier every day with',
  'how nigerian families are finally taking control',
  'how one simple change made life easier for blessing',
  'blessing in ikeja',
  'blessing in abuja',
  'most regular products on the market are built with cheap materials',
  'many cheap products in the market spoil too fast',
  'engineered specifically for reliability and heavy-duty daily use',
  'is made strong for everyday nigerian homes. it works fast, lasts long',
  'spend less time on exhausting tasks and more time relaxing with family',
  'high-grade materials tested to withstand continuous daily use',
  'save hours every week:',
  'commercial-grade abs & stainless steel',
  'universal nigerian home standards',
  'strong everyday material',
  'works for: homes, kitchens & offices in nigeria',
  'follow the quick-start diagram included in the box',
  'category: ff',
  'upgrade your daily routine with',
  'a strong, practical helper for your home or office. simple to use, lasts long',
  'take your ', // combined carefully below only if matching exact generic closing
  'enjoy easy, stress-free use every day!',
  'enjoy effortless, reliable everyday results!',
  'designed with modern ergonomics, it delivers effortless results',
];

const STIFF_GRAMMAR_PHRASES: string[] = [
  'unsightly',
  'abrasive scrubbing',
  'caustic fumes',
  'corrode',
  'degrade',
  'shear strength',
  'substrates',
  'omnidirectional',
  'aviation-grade',
  'pristine',
  'ergonomic',
  'craftsmanship',
  'unparalleled',
  'hydraulic hinge',
  'liquefies',
  'septic tanks',
  'porous sealant',
  'neutralizing mold spores chemically',
  'structural bonding',
  'fireproof circuit protections',
  'delivers maximum results with zero complicated maintenance',
  'illuminate softly',
  'instantaneous',
];

function extractSignificantProductKeywords(name: string): string[] {
  const stopWords = new Set([
    'boricart',
    'pro',
    'for',
    'with',
    'and',
    'the',
    'products',
    'product',
    'pack',
    'set',
    'pcs',
    'piece',
    'pieces',
    'new',
    'original',
    'plus',
    'mini',
    'ultra',
    'smart',
    'in',
    'on',
    'of',
    'to',
    'a',
    'an',
  ]);
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));
}

export function auditProductSalesCopy(
  product: Partial<Product>,
  preWrittenIds?: Set<string>
): SalesCopyAuditResult {
  const reasons: string[] = [];

  const headline = (product.headline || '').trim();
  const shortDescription = (product.shortDescription || '').trim();
  const description = (product.description || '').trim();
  const storyHeadline = (product.storyHeadline || '').trim();
  const storyText = (product.storyText || '').trim();
  const problem = (product.problem || '').trim();
  const solution = (product.solution || '').trim();
  const specifications = (product.specifications || '').trim();
  const usageInstructions = (product.usageInstructions || '').trim();
  const benefits = Array.isArray(product.benefits) ? product.benefits.filter((b) => b && b.trim()) : [];

  const fullText = [
    headline,
    shortDescription,
    description,
    storyHeadline,
    storyText,
    problem,
    solution,
    specifications,
    usageInstructions,
    benefits.join(' '),
  ]
    .join(' ')
    .toLowerCase();

  // 1. Check generic boilerplate
  let isGeneric = false;
  for (const phrase of GENERIC_PHRASES) {
    if (phrase === 'take your ') {
      if (
        fullText.includes('take your ') &&
        fullText.includes('out of the box and check all parts')
      ) {
        isGeneric = true;
        reasons.push('Contains generic template usage steps');
        break;
      }
      continue;
    }
    if (fullText.includes(phrase)) {
      isGeneric = true;
      reasons.push(`Contains old generic template phrase ("${phrase}")`);
      break;
    }
  }

  // 2. Check stiff / complex grammar from pre-human-language era
  let isStiffGrammar = false;
  const matchedStiff: string[] = [];
  for (const stiff of STIFF_GRAMMAR_PHRASES) {
    if (fullText.includes(stiff)) {
      isStiffGrammar = true;
      matchedStiff.push(stiff);
    }
  }
  if (isStiffGrammar) {
    reasons.push(`Uses stiff or technical grammar (${matchedStiff.slice(0, 3).join(', ')})`);
  }

  // 3. Check category / topic mismatches
  let isTopicMismatch = false;
  const nameAndCat = `${product.name || ''} ${product.categoryName || ''}`.toLowerCase();
  const isPersonalCareOrBeauty =
    nameAndCat.includes('beauty') ||
    nameAndCat.includes('cream') ||
    nameAndCat.includes('skin') ||
    nameAndCat.includes('eye') ||
    nameAndCat.includes('eyes') ||
    nameAndCat.includes('face') ||
    nameAndCat.includes('freckle') ||
    nameAndCat.includes('spot') ||
    nameAndCat.includes('massager') ||
    nameAndCat.includes('lotion') ||
    nameAndCat.includes('serum') ||
    nameAndCat.includes('fashion');

  if (isPersonalCareOrBeauty) {
    const hardwareMismatches = [
      'stainless steel',
      'commercial-grade abs',
      'nigerian home standards',
      'plumbing',
      'bathroom tiles',
      'heavy-duty daily use',
      'kitchens & offices',
    ];
    for (const hw of hardwareMismatches) {
      if (fullText.includes(hw)) {
        isTopicMismatch = true;
        reasons.push(`Topic mismatch: beauty/personal-care item mentions "${hw}"`);
        break;
      }
    }
  }

  // Verify the problem/solution/benefits actually reference the product's core topic
  const topicKeywords = extractSignificantProductKeywords(product.name || '');
  const coreSalesText = `${problem} ${solution} ${benefits.join(' ')}`.toLowerCase();
  if (topicKeywords.length > 0 && coreSalesText.trim().length > 20) {
    const hasTopicMatch = topicKeywords.some((kw) => coreSalesText.includes(kw));
    if (!hasTopicMatch && !isTopicMismatch && (isGeneric || problem.length < 30)) {
      isTopicMismatch = true;
      reasons.push('Problem/solution text does not directly describe this specific product');
    }
  }

  // 4. Check incomplete sales copy sections
  let isIncomplete = false;
  const missing: string[] = [];
  if (!headline) missing.push('headline');
  if (!shortDescription) missing.push('short summary');
  if (!description || description.length < 40) missing.push('detailed description');
  if (!storyHeadline || !storyText || storyText.length < 60) missing.push('relatable Nigerian story');
  if (!problem || !solution) missing.push('problem & solution');
  if (benefits.length < 3) missing.push('at least 3 benefits');
  if (!usageInstructions) missing.push('how-to-use steps');

  if (missing.length > 0) {
    isIncomplete = true;
    reasons.push(`Missing/short sections: ${missing.join(', ')}`);
  }

  const needsRewrite = isGeneric || isStiffGrammar || isTopicMismatch || isIncomplete;

  let label: SalesCopyStatusLabel = 'Tailored';
  if (isGeneric) label = 'Generic';
  else if (isTopicMismatch) label = 'Topic Mismatch';
  else if (isStiffGrammar) label = 'Stiff Grammar';
  else if (isIncomplete) label = 'Incomplete';

  return {
    needsRewrite,
    isGeneric,
    isStiffGrammar,
    isIncomplete,
    isTopicMismatch,
    hasPreWrittenFix: Boolean(product.id && preWrittenIds?.has(product.id)),
    reasons,
    label,
  };
}
