/**
 * Cross-tab & in-tab live synchronization helper.
 * Ensures dashboards, TaskSyncBoard, TasksPage, and NotificationBell update instantly
 * whenever a task is assigned, submitted, revised, approved, or rejected — zero manual refresh!
 */
const CHANNEL_NAME = 'avl_live_sync';

export function broadcastTaskSync() {
  window.dispatchEvent(new Event('avl:tasks-refresh'));
  window.dispatchEvent(new Event('avl:notifications-refresh'));
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage({ type: 'task_sync', ts: Date.now() });
      ch.close();
    }
  } catch {
    // fallback to polling
  }
}

export function subscribeTaskSync(onSync: () => void): () => void {
  const onLocal = () => onSync();
  window.addEventListener('avl:tasks-refresh', onLocal);

  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = () => onSync();
    }
  } catch {
    ch = null;
  }

  return () => {
    window.removeEventListener('avl:tasks-refresh', onLocal);
    try {
      ch?.close();
    } catch {
      // ignore
    }
  };
}
