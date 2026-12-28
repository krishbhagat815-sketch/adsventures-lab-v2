import crypto from 'crypto';
import type { PortalType, UserProfile } from '../../shared/types.js';

const SESSION_SECRET =
  process.env.PORTAL_SESSION_SECRET ||
  crypto.createHash('sha256').update(`adsventures-lab-v2:${process.env.FIREBASE_PROJECT_ID || 'local-dev'}`).digest('hex');

const DEFAULT_TTL_MS = 1 * 60 * 60 * 1000; // 1 hour (strict maximum)

// Server-side revocation store (logout & session invalidation)
const revokedJtis = new Set<string>();

export interface PortalTokenPayload {
  sub: string; // uid
  portal: PortalType;
  role: UserProfile['role'];
  jti: string;
  iat: number;
  exp: number;
}

export function resolvePortalAccess(user: UserProfile): PortalType[] {
  if (Array.isArray(user.portalAccess) && user.portalAccess.length > 0) {
    return Array.from(new Set(user.portalAccess));
  }
  // Safe backward-compatible default:
  // - Admin accounts ONLY get Admin Portal unless explicitly granted 'user'
  // - Non-admin accounts (including Sr. PM, HR, Juniors, Clients) ONLY get User Portal
  return user.role === 'admin' ? ['admin'] : ['user'];
}

export function canAccessAdminPortal(user: UserProfile): boolean {
  if (!user.active) return false;
  const portals = resolvePortalAccess(user);
  const roleAuthorized = user.role === 'admin' || user.isAdminAuthorized === true;
  return roleAuthorized && portals.includes('admin');
}

export function canAccessUserPortal(user: UserProfile): boolean {
  if (!user.active) return false;
  const portals = resolvePortalAccess(user);
  return portals.includes('user');
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function sign(unsigned: string): string {
  return base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(unsigned).digest());
}

export function issuePortalToken(
  user: UserProfile,
  portal: PortalType,
  ttlMs: number = DEFAULT_TTL_MS
): { token: string; expiresAt: string; payload: PortalTokenPayload } {
  const now = Date.now();
  const payload: PortalTokenPayload = {
    sub: user.uid,
    portal,
    role: user.role,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + ttlMs,
  };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'AVL' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const unsigned = `${header}.${body}`;
  const sig = sign(unsigned);
  return {
    token: `${unsigned}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
    payload,
  };
}

export function verifyPortalToken(
  token: string
): { ok: true; payload: PortalTokenPayload } | { ok: false; error: string } {
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, error: 'Malformed session token.' };

  const [header, body, sig] = parts;
  const unsigned = `${header}.${body}`;
  const expectedSig = sign(unsigned);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { ok: false, error: 'Invalid session token signature.' };
  }

  let payload: PortalTokenPayload;
  try {
    payload = JSON.parse(base64UrlDecode(body)) as PortalTokenPayload;
  } catch {
    return { ok: false, error: 'Invalid session token payload.' };
  }

  if (!payload.sub || (payload.portal !== 'admin' && payload.portal !== 'user') || !payload.jti) {
    return { ok: false, error: 'Incomplete session token claims.' };
  }
  if (revokedJtis.has(payload.jti)) {
    return { ok: false, error: 'Session has been revoked. Please sign in again.' };
  }
  if (Date.now() > payload.exp) {
    return { ok: false, error: 'Session expired. Please sign in again.' };
  }
  return { ok: true, payload };
}

export function revokePortalToken(token: string): boolean {
  const check = verifyPortalToken(token);
  if (!check.ok) return false;
  revokedJtis.add(check.payload.jti);
  return true;
}
