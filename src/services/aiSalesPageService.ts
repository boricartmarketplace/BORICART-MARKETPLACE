import { ProductReview, ProductFaq } from '../types';

export interface GeneratedSalesPageData {
  headline: string;
  shortDescription: string;
  description?: string;
  storyHeadline: string;
  storyText: string;
  problem: string;
  solution: string;
  benefits: string[];
  urgencyNotice: string;
  timerHeadline: string;
  timerHours: number;
  guaranteeText?: string;
  reviewsList: ProductReview[];
  faqsList: ProductFaq[];
  specifications?: string;
  usageInstructions?: string;
}

/**
 * Calls server-side Gemini API to generate natural, everyday Nigerian-English
 * sales page copy tailored specifically to the product.
 */
export async function generateSalesPageWithAI(params: {
  productName: string;
  categoryName?: string;
  existingDescription?: string;
  specifications?: string;
  offerMode?: 'single' | 'bundle' | 'tiered';
  bundleItemsSummary?: string;
  price?: number;
  tags?: string[];
}): Promise<GeneratedSalesPageData> {
  const response = await fetch('/api/gemini/generate-sales-page', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    let serverError = `Failed to generate sales copy (Status: ${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.error && typeof errBody.error === 'string') {
        serverError = errBody.error;
      }
    } catch {
      // keep default error text
    }
    throw new Error(serverError);
  }

  const data: GeneratedSalesPageData = await response.json();
  return data;
}
