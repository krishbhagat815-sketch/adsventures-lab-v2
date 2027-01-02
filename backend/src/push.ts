import crypto from 'crypto';
import * as webpush from 'web-push';
import { store } from './store.js';

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

const VAPID_PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || '').trim();
const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || '').trim();
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:admin@adsventureslab.com').trim();

let configured = false;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    configured = true;
  } catch (err) {
    console.warn('[WebPush] Invalid VAPID keys; background push disabled:', err instanceof Error ? err.message : err);
  }
}

export function isWebPushConfigured(): boolean {
  return configured;
}

export function getVapidPublicKey(): string | null {
  return configured ? VAPID_PUBLIC_KEY : null;
}

export function makePushSubscriptionId(endpoint: string): string {
  return `ps_${crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24)}`;
}

/**
 * Send a real background OS push notification to every subscribed device for `uid`.
 * Safe fire-and-forget: never throws, auto-deletes expired (404/410) subscriptions.
 */
export async function sendWebPushToUser(uid: string, payload: WebPushPayload): Promise<{ sent: number; failed: number }> {
  if (!configured || !uid) return { sent: 0, failed: 0 };
  let subs = [];
  try {
    subs = await store.listPushSubscriptionsForUser(uid);
  } catch {
    return { sent: 0, failed: 0 };
  }
  if (subs.length === 0) return { sent: 0, failed: 0 };

  const json = JSON.stringify({
    title: payload.title || 'AdsVentures Lab',
    body: payload.body || '',
    url: payload.url || '/',
    tag: payload.tag || `avl-${Date.now()}`,
  });

  let sent = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          json,
          {
            urgency: 'high',
            TTL: 60 * 60 * 24,
          }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await store.deletePushSubscription(sub.id).catch(() => {});
        }
      }
    })
  );
  return { sent, failed };
}

export async function sendWebPushToUsers(uids: string[], payload: WebPushPayload): Promise<void> {
  if (!configured || uids.length === 0) return;
  const unique = Array.from(new Set(uids.filter(Boolean)));
  await Promise.all(unique.map((uid) => sendWebPushToUser(uid, payload).catch(() => {})));
}
