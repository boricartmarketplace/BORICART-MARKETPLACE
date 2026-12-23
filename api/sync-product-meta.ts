import fs from 'fs';
import path from 'path';
import { verifyFirebaseIdToken, resolveStaffRoleFromFirestore } from '../server/auth';
import { sanitizePublicProduct } from '../server/pricing';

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

  let roleRecord: { role: string; status: string } | null = null;
  try {
    const verified = await verifyFirebaseIdToken(match[1].trim());
    roleRecord = await resolveStaffRoleFromFirestore(verified);
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return;
  }

  if (
    !roleRecord ||
    roleRecord.status !== 'active' ||
    !['overall_admin', 'store_keeper'].includes(roleRecord.role)
  ) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  try {
    const product = req.body;
    if (product && (product.slug || product.id)) {
      const cachePath = path.resolve(process.cwd(), 'custom_products_cache.json');
      let customList: any[] = [];
      try {
        if (fs.existsSync(cachePath)) {
          customList = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
          if (!Array.isArray(customList)) customList = [];
        }
      } catch {
        customList = [];
      }

      const cleanSlug = String(product.slug || product.id).toLowerCase();
      const existingIdx = customList.findIndex(
        (p) =>
          (p.slug && String(p.slug).toLowerCase() === cleanSlug) ||
          (p.id && String(p.id).toLowerCase() === cleanSlug)
      );

      if (roleRecord.role === 'store_keeper' && existingIdx >= 0) {
        res.status(403).json({
          error: 'Shopkeepers can add new products only and cannot modify existing products.',
        });
        return;
      }

      const sanitized = sanitizePublicProduct(product);
      if (existingIdx >= 0) {
        customList[existingIdx] = sanitized;
      } else {
        customList.push(sanitized);
      }

      try {
        fs.writeFileSync(cachePath, JSON.stringify(customList, null, 2), 'utf-8');
      } catch {
        // Read-only filesystem in serverless environments
      }

      res.status(200).json({ success: true, count: customList.length });
      return;
    }
    res.status(400).json({ error: 'Product data required' });
  } catch {
    res.status(500).json({ error: 'Failed to sync product metadata.' });
  }
}
