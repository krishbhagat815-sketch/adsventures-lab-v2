import type { NextFunction, Request, Response } from 'express';
import type { PortalType, UserProfile } from '../../shared/types.js';
import { authAdmin } from './config.js';
import { sanitizeUser } from './password.js';
import { canAccessAdminPortal, canAccessUserPortal, verifyPortalToken } from './portal-auth.js';
import { store } from './store.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      portal?: PortalType;
      sessionToken?: string;
    }
  }
}

async function resolveBearerUser(
  req: Request
): Promise<{ ok: true; user: UserProfile; portal?: PortalType; token: string } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Authentication required. Please sign in.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Missing bearer token.' };
  }

  // 1) Try signed portal session token first
  const portalCheck = verifyPortalToken(token);
  if (portalCheck.ok) {
    const profile = await store.getUser(portalCheck.payload.sub);
    if (!profile || !profile.active) {
      return { ok: false, status: 403, error: 'Account inactive or profile missing.' };
    }
    return { ok: true, user: profile, portal: portalCheck.payload.portal, token };
  }

  // 2) Otherwise try Firebase Admin ID token verification (when configured)
  if (authAdmin) {
    try {
      const decoded = await authAdmin.verifyIdToken(token);
      const profile = await store.getUser(decoded.uid);
      if (!profile || !profile.active) {
        return { ok: false, status: 403, error: 'Account inactive or profile missing.' };
      }
      const claimPortal = decoded.portal === 'admin' || decoded.portal === 'user' ? (decoded.portal as PortalType) : undefined;
      return { ok: true, user: profile, portal: claimPortal, token };
    } catch {
      return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token.' };
    }
  }

  return { ok: false, status: 401, error: portalCheck.error };
}

/**
 * General authenticated middleware (accepts valid Admin OR User portal session token).
 * Never silently falls back to an admin user!
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const resolved = await resolveBearerUser(req);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }
    req.user = sanitizeUser(resolved.user) as UserProfile;
    req.portal = resolved.portal;
    req.sessionToken = resolved.token;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

/**
 * Strict Portal Middleware:
 * - Validates token portal scope matches required portal
 * - Re-checks live DB role & portalAccess authorization on EVERY request (prevents privilege escalation & token reuse)
 */
export function requirePortalAuth(requiredPortal: PortalType) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const resolved = await resolveBearerUser(req);
      if (!resolved.ok) {
        res.status(resolved.status).json({ error: resolved.error });
        return;
      }

      const { user, portal, token } = resolved;

      // Reject cross-portal token reuse (e.g. a User Portal token hitting /api/admin/*)
      if (portal !== requiredPortal) {
        await store.addAudit({
          category: 'security',
          actorUid: user.uid,
          actorRole: user.role,
          message: `PORTAL BLOCKED (403): ${portal || 'unscoped'} session attempted to access ${requiredPortal.toUpperCase()} API (${req.path}).`,
        });
        res.status(403).json({
          error: `Cross-portal access denied. A valid ${requiredPortal.toUpperCase()} Portal session is required.`,
        });
        return;
      }

      // Live DB authorization re-check (never trust frontend or stale role claims)
      if (requiredPortal === 'admin' && !canAccessAdminPortal(user)) {
        await store.addAudit({
          category: 'security',
          actorUid: user.uid,
          actorRole: user.role,
          message: `ADMIN API BLOCKED (403): ${user.displayName} (${user.role}) lacks Admin Portal authorization.`,
        });
        res.status(403).json({
          error: 'Admin Portal access denied. Authorised Admin role required.',
        });
        return;
      }

      if (requiredPortal === 'user' && !canAccessUserPortal(user)) {
        await store.addAudit({
          category: 'security',
          actorUid: user.uid,
          actorRole: user.role,
          message: `USER API BLOCKED (403): ${user.displayName} (${user.role}) lacks User Portal authorization.`,
        });
        res.status(403).json({
          error: 'User Portal access denied. Admin-only accounts cannot access the User Portal unless separately authorised.',
        });
        return;
      }

      req.user = sanitizeUser(user) as UserProfile;
      req.portal = requiredPortal;
      req.sessionToken = token;
      next();
    } catch {
      res.status(401).json({ error: 'Portal authentication failed.' });
    }
  };
}

export const requireAdminPortal = requirePortalAuth('admin');
export const requireUserPortal = requirePortalAuth('user');
