import crypto from 'crypto';
import type { Request } from 'express';
import type { OrderSourceDomain } from '../src/types';

export interface SignedIntakeVerificationResult {
  ok: true;
  sourceDomain: OrderSourceDomain;
  timestamp: number;
  nonce: string;
}

export interface SignedIntakeErrorResult {
  ok: false;
  status: number;
  error: string;
}

const DEFAULT_MAX_CLOCK_SKEW_SECONDS = 300; // 5 minutes
const NONCE_REGEX = /^[A-Za-z0-9_-]{16,128}$/;

export function computeIntakeSignature(
  secret: string,
  timestamp: string | number,
  nonce: string,
  rawBody: string
): string {
  const payload = `${timestamp}.${nonce}.${rawBody}`;
  const digest = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export async function verifySignedIntakeRequest(
  req: Pick<Request, 'headers'>,
  rawBody: string,
  options: {
    secret?: string;
    allowedSource?: OrderSourceDomain;
    reserveNonce: (nonceKey: string, ttlMs: number, nowMs?: number) => Promise<boolean>;
    nowSeconds?: number;
    maxSkewSeconds?: number;
  }
): Promise<SignedIntakeVerificationResult | SignedIntakeErrorResult> {
  const secret = (options.secret ?? process.env.SHOPATBORICART_WEBHOOK_SECRET ?? '').trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: 'Signed intake secret is not configured on this server.',
    };
  }

  const allowedSource: OrderSourceDomain = options.allowedSource || 'shopatboricart.com.ng';
  const rawSource = String(req.headers['x-boricart-source'] || '').trim().toLowerCase();
  const rawTimestamp = String(req.headers['x-boricart-timestamp'] || '').trim();
  const rawNonce = String(req.headers['x-boricart-nonce'] || '').trim();
  const rawSignature = String(req.headers['x-boricart-signature'] || '').trim();

  if (rawSource !== allowedSource) {
    return {
      ok: false,
      status: 403,
      error: 'Unauthorized or missing X-Boricart-Source header.',
    };
  }

  if (!/^\d{10}$/.test(rawTimestamp)) {
    return {
      ok: false,
      status: 401,
      error: 'Missing or invalid X-Boricart-Timestamp header (expected unix seconds).',
    };
  }

  const ts = Number(rawTimestamp);
  const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxSkew = options.maxSkewSeconds ?? DEFAULT_MAX_CLOCK_SKEW_SECONDS;
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > maxSkew) {
    return {
      ok: false,
      status: 401,
      error: 'Request timestamp expired or outside allowed clock skew window.',
    };
  }

  if (!NONCE_REGEX.test(rawNonce)) {
    return {
      ok: false,
      status: 401,
      error: 'Missing or invalid X-Boricart-Nonce header (expected 16-128 URL-safe chars).',
    };
  }

  if (!/^sha256=[0-9a-f]{64}$/i.test(rawSignature)) {
    return {
      ok: false,
      status: 401,
      error: 'Missing or malformed X-Boricart-Signature header.',
    };
  }

  const expected = computeIntakeSignature(secret, rawTimestamp, rawNonce, rawBody);
  const expectedBuf = Buffer.from(expected.toLowerCase(), 'utf8');
  const providedBuf = Buffer.from(rawSignature.toLowerCase(), 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid HMAC signature.',
    };
  }

  // Atomic durable replay reservation AFTER signature verification so unauthenticated noise cannot poison the nonce table
  const nonceKey = `${allowedSource}:${rawNonce}`;
  const reserved = await options.reserveNonce(nonceKey, maxSkew * 2 * 1000, nowSec * 1000);
  if (!reserved) {
    return {
      ok: false,
      status: 409,
      error: 'Replay detected: nonce has already been used.',
    };
  }

  return {
    ok: true,
    sourceDomain: allowedSource,
    timestamp: ts,
    nonce: rawNonce,
  };
}
