import type { AbandonedLead, Order, Product } from '../types';

/**
 * Isolated DEV-only CRM preview fixtures.
 * Intentionally empty so zero synthetic/fake customer PII or fabricated orders
 * ever ship in this workspace or staging bundle.
 */
export const CRM_PREVIEW_PRODUCTS: Product[] = [];
export const CRM_PREVIEW_ORDERS: Order[] = [];
export const CRM_PREVIEW_LEADS: AbandonedLead[] = [];
export const CRM_PREVIEW_AUDIT: any[] = [];
