import type { Request, Response, NextFunction } from 'express';

/**
 * Security headers compatible with AI Studio iframe preview, Firebase Auth popups,
 * and Meta/Google/TikTok/Pinterest storefront pixels.
 */
export function applySecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=()'
  );
  // Avoid caching API responses containing auth/order state
  if (_req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  const envOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  for (const o of envOrigins) allowed.add(o);

  if (process.env.APP_URL) {
    allowed.add(process.env.APP_URL.trim().replace(/\/$/, ''));
  }

  // Known Boricart production domains
  allowed.add('https://www.boricart.com.ng');
  allowed.add('https://boricart.com.ng');
  return allowed;
}

/**
 * Strict CORS middleware: allows same-origin and explicitly allowlisted origins only.
 * Never sets Access-Control-Allow-Origin: * on API endpoints.
 */
export function applyCors(req: Request, res: Response, next: NextFunction): void {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!originHeader) {
    next();
    return;
  }

  const normalizedOrigin = originHeader.replace(/\/$/, '');
  const reqHost = (
    (typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : '') ||
    req.headers.host ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  let sameOrigin = false;
  try {
    const parsed = new URL(normalizedOrigin);
    if (reqHost && parsed.host.toLowerCase() === reqHost) {
      sameOrigin = true;
    }
    if (
      process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      sameOrigin = true;
    }
  } catch {
    sameOrigin = false;
  }

  const allowedOrigins = getAllowedOrigins();
  if (sameOrigin || allowedOrigins.has(normalizedOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Idempotency-Key, X-Client-Request-Id'
    );
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    if (sameOrigin || allowedOrigins.has(normalizedOrigin)) {
      res.status(204).end();
    } else {
      res.status(403).json({ error: 'Origin not allowed.' });
    }
    return;
  }

  next();
}
