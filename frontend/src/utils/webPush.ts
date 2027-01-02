import { api } from '../api';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getWebPushStatus(): Promise<{
  supported: boolean;
  serverConfigured: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  if (!isWebPushSupported()) {
    return { supported: false, serverConfigured: false, permission: 'unsupported', subscribed: false };
  }
  let serverConfigured = false;
  try {
    const cfg = await api.push.config();
    serverConfigured = Boolean(cfg.enabled && cfg.publicKey);
  } catch {
    serverConfigured = false;
  }
  let subscribed = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    subscribed = Boolean(sub);
  } catch {
    subscribed = false;
  }
  return {
    supported: true,
    serverConfigured,
    permission: Notification.permission,
    subscribed,
  };
}

export async function enableWebPush(): Promise<{ ok: boolean; message: string }> {
  if (!isWebPushSupported()) {
    return { ok: false, message: 'This browser does not support desktop push notifications.' };
  }
  const cfg = await api.push.config();
  if (!cfg.enabled || !cfg.publicKey) {
    return {
      ok: false,
      message: 'Server VAPID keys are not configured yet (add VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY on Render).',
    };
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      message: perm === 'denied'
        ? 'Notifications are blocked in your browser settings. Please allow them for this site.'
        : 'Notification permission was dismissed.',
    };
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.publicKey),
    });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, message: 'Could not read push subscription keys.' };
  }
  await api.push.subscribe({
    endpoint: json.endpoint,
    keys: {
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    },
  });
  return { ok: true, message: 'Desktop / Mobile notifications enabled! Even when browser is closed.' };
}

export async function disableWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      await api.push.unsubscribe(sub.endpoint).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // ignore
  }
}
