import { ProductReview, ProductFaq } from '../types';
import { auth } from '../firebase/config';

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
 * Requires an active verified staff Firebase Auth session.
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
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  if (!token) {
    throw new Error('Please sign in as authorized staff to generate AI sales copy.');
  }

  const response = await fetch('/api/gemini/generate-sales-page', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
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
