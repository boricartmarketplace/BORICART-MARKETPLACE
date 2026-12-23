import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import type { AdminRole } from '../src/types';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  iat: number;
  exp: number;
  rawToken: string;
}

export interface AuthenticatedStaffUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  role: AdminRole;
  status: 'active';
  rawToken: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedFirebaseToken;
      staffUser?: AuthenticatedStaffUser;
    }
  }
}

const VALID_ROLES = new Set<AdminRole>(['overall_admin', 'store_keeper', 'order_dispatcher']);
export const ROOT_OVERALL_ADMIN_EMAIL = 'boricartmarketplace@gmail.com';

interface FirebaseConfigFile {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseConfigFile | null = null;
function loadFirebaseConfig(): FirebaseConfigFile {
  if (cachedConfig) return cachedConfig;
  let fileConfig: Partial<FirebaseConfigFile> = {};
  try {
    const configPath = path.resolve('firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    }
  } catch {
    fileConfig = {};
  }
  cachedConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID || fileConfig.projectId || '',
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID || fileConfig.firestoreDatabaseId || '(default)',
  };
  return cachedConfig;
}

// Cache Google's public x509 signing certs for Firebase Auth ID tokens (no IAM required!)
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public signing certificates (${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 21600) : 3600;
  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256) against Google's
 * public x509 certificates. Works on ANY Firebase project (including Starter Tier)
 * with ZERO IAM or service account privileges required.
 */
export async function verifyFirebaseIdToken(rawToken: string): Promise<VerifiedFirebaseToken> {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new Error('Missing authentication token.');
  }
  const parts = rawToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: Record<string, any>;
  let payload: Record<string, any>;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8'));
  } catch {
    throw new Error('Malformed token encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown token signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, base64UrlDecode(sigB64));
  if (!signatureValid) {
    throw new Error('Invalid token signature.');
  }

  const { projectId } = loadFirebaseConfig();
  if (!projectId) {
    throw new Error('Firebase project ID not configured.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued-at time is invalid.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) {
    throw new Error('Authentication token subject is invalid.');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  if (!email) {
    throw new Error('Authentication token does not include an email address.');
  }

  return {
    uid: payload.sub.trim(),
    email,
    emailVerified,
    name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    iat: payload.iat,
    exp: payload.exp,
    rawToken,
  };
}

function readFirestoreString(field: any): string {
  return typeof field?.stringValue === 'string' ? field.stringValue : '';
}

/**
 * Resolves the caller's authoritative staff role using the caller's own verified
 * Firebase ID token against Firestore REST API (enforced by Firestore Security Rules —
 * no service account or IAM role required!).
 */
export async function resolveStaffRoleFromFirestore(
  tokenUser: VerifiedFirebaseToken
): Promise<{ role: AdminRole; status: 'active' | 'suspended'; name?: string } | null> {
  if (!tokenUser.emailVerified) {
    return null;
  }

  // Bootstrapped primary owner account (only when email is cryptographically verified by Firebase Auth)
  if (tokenUser.email === ROOT_OVERALL_ADMIN_EMAIL) {
    return { role: 'overall_admin', status: 'active', name: tokenUser.name || 'Boricart Super Admin' };
  }

  const { projectId, firestoreDatabaseId } = loadFirebaseConfig();
  if (!projectId) return null;
  const dbId = firestoreDatabaseId || '(default)';
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents`;

  const headers = { Authorization: `Bearer ${tokenUser.rawToken}` };

  // 1. Direct lookup by UID: /admins/{uid}
  try {
    const res = await fetch(`${baseUrl}/admins/${encodeURIComponent(tokenUser.uid)}`, { headers });
    if (res.ok) {
      const docJson = await res.json();
      const fields = docJson?.fields || {};
      const role = readFirestoreString(fields.role) as AdminRole;
      const status = readFirestoreString(fields.status) === 'suspended' ? 'suspended' : 'active';
      const email = readFirestoreString(fields.email).toLowerCase();
      if (VALID_ROLES.has(role) && (!email || email === tokenUser.email)) {
        return {
          role,
          status,
          name: readFirestoreString(fields.name) || tokenUser.name,
        };
      }
    }
  } catch {
    // Fall through to fail-closed
  }

  return null;
}

export interface AuthDeps {
  verifyToken?: (rawToken: string) => Promise<VerifiedFirebaseToken>;
  resolveRole?: (
    user: VerifiedFirebaseToken
  ) => Promise<{ role: AdminRole; status: 'active' | 'suspended'; name?: string } | null>;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match && match[1] ? match[1].trim() : null;
}

export function createAuthMiddleware(deps: AuthDeps = {}) {
  const verify = deps.verifyToken || verifyFirebaseIdToken;
  const resolveRole = deps.resolveRole || resolveStaffRoleFromFirestore;

  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawToken = extractBearerToken(req);
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const verified = await verify(rawToken);
      if (!verified.emailVerified) {
        res.status(403).json({ error: 'Verified email address is required.' });
        return;
      }
      req.authUser = verified;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  };

  const resolveStaff = async (
    req: Request,
    res: Response,
    allowedRoles: AdminRole[]
  ): Promise<boolean> => {
    const rawToken = extractBearerToken(req);
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return false;
    }

    let verified: VerifiedFirebaseToken;
    try {
      verified = await verify(rawToken);
    } catch {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return false;
    }

    if (!verified.emailVerified) {
      res.status(403).json({ error: 'Verified email address is required.' });
      return false;
    }

    const roleRecord = await resolveRole(verified);
    if (!roleRecord || roleRecord.status !== 'active' || !VALID_ROLES.has(roleRecord.role)) {
      res.status(403).json({ error: 'Access denied. Account is not an active staff member.' });
      return false;
    }

    if (!allowedRoles.includes(roleRecord.role)) {
      res.status(403).json({ error: 'Insufficient role permissions for this action.' });
      return false;
    }

    req.authUser = verified;
    req.staffUser = {
      uid: verified.uid,
      email: verified.email,
      emailVerified: verified.emailVerified,
      name: roleRecord.name || verified.name,
      role: roleRecord.role,
      status: 'active',
      rawToken: verified.rawToken,
    };
    return true;
  };

  const requireStaffRole = (allowedRoles: AdminRole[]) => {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const ok = await resolveStaff(req, res, allowedRoles);
      if (ok) next();
    };
  };

  const requireOverallAdmin = requireStaffRole(['overall_admin']);

  return {
    requireAuth,
    requireStaffRole,
    requireOverallAdmin,
    resolveStaff,
  };
}

/**
 * Redacts order fields based on least-privilege staff role boundaries.
 */
export function filterOrderForRole(
  order: Record<string, any>,
  role: AdminRole,
  actorUid?: string
): Record<string, any> | null {
  const { lookupTokenHash: _h, idempotencyKey: _k, ...safe } = order;

  if (role === 'overall_admin') {
    return safe;
  }

  if (role === 'order_dispatcher') {
    const {
      costAmount: _c,
      adSpendAmount: _a,
      netProfit: _n,
      items,
      ...rest
    } = safe;
    return {
      ...rest,
      items: Array.isArray(items)
        ? items.map((i: Record<string, any>) => {
            const { costPrice: _cp, adSpend: _as, ...itemRest } = i;
            return itemRest;
          })
        : [],
    };
  }

  if (role === 'store_keeper') {
    // Store keepers only view offline POS sales (not online customer delivery records/PII)
    if (safe.channel !== 'offline') return null;
    if (safe.cashierUid && actorUid && safe.cashierUid !== actorUid) {
      return {
        ...safe,
        customerName: 'Walk-in Customer',
        phone: '[redacted]',
        email: '',
        deliveryAddress: 'In-Store Sale',
      };
    }
    return safe;
  }

  return null;
}
