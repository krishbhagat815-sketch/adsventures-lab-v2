import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  RefreshCw,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from './liveSync';
import { useAuth } from '../context/AuthContext';
import type { NotificationRecord, NotificationType } from '../types';

const SOUND_PREF_KEY = 'avl_notif_sound';
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/** Crisp 4-note Web Audio ringtone chime — zero external files, works offline */
export function playNotificationRingtone() {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes: [number, number, number][] = [
      [659.25, 0.0, 0.2],   // E5
      [830.61, 0.14, 0.22], // G#5
      [987.77, 0.28, 0.25], // B5
      [1318.51, 0.44, 0.4], // E6
    ];
    for (const [freq, delay, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.24, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.03);
    }
  } catch {
    // ignore autoplay blocks cleanly
  }
}

function typeMeta(type: NotificationType): { icon: React.ComponentType<{ className?: string }>; cls: string } {
  switch (type) {
    case 'task_completed_pending_review':
      return { icon: ClipboardCheck, cls: 'bg-[#fdf4df] text-[#9b6b12]' };
    case 'task_approved':
      return { icon: CheckCircle2, cls: 'bg-[#e4f3ea] text-[#157547]' };
    case 'task_revision_required':
      return { icon: RefreshCw, cls: 'bg-[#fbeaea] text-[#b43c3c]' };
    case 'task_rejected':
      return { icon: XCircle, cls: 'bg-[#fbeaea] text-[#b43c3c]' };
    case 'deadline_approaching':
      return { icon: AlertTriangle, cls: 'bg-[#fdf1e8] text-[#a05a2c]' };
    case 'task_assigned':
    default:
      return { icon: Clock, cls: 'bg-[#e8f0f8] text-[#2e5a88]' };
  }
}

function fmtWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function deptLabel(slug?: string | null) {
  if (!slug) return '';
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function NotificationBell({
  onOpenTask,
}: {
  onOpenTask?: (taskId: string, mode?: 'view' | 'review' | 'changes') => void;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const [ringing, setRinging] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const ringTimerRef = useRef<number | null>(null);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem(SOUND_PREF_KEY, soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  // Unlock Web Audio on first user interaction so ringtone auto-plays reliably
  useEffect(() => {
    const unlock = () => {
      getAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const triggerRing = useCallback(() => {
    if (soundEnabledRef.current) {
      playNotificationRingtone();
    }
    setRinging(true);
    if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
    ringTimerRef.current = window.setTimeout(() => setRinging(false), 3500);
  }, []);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.notifications.list();
      const next = res.notifications;
      const prevSeen = seenIdsRef.current;
      if (prevSeen === null) {
        // Initial load: seed seen IDs without ringing on old notifications
        seenIdsRef.current = new Set(next.map((n) => n.id));
      } else {
        const hasNewUnread = next.some((n) => !n.read && !prevSeen.has(n.id));
        next.forEach((n) => prevSeen.add(n.id));
        if (hasNewUnread) {
          triggerRing();
        }
      }
      setItems(next);
      setUnreadCount(res.unreadCount);
    } catch {
      // silent polling failure
    }
  }, [user, triggerRing]);

  useEffect(() => {
    seenIdsRef.current = null;
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [load]);

  // Listen for custom global refresh event + cross-tab BroadcastChannel
  useEffect(() => {
    const handler = () => load();
    window.addEventListener('avl:notifications-refresh', handler);
    const unsub = subscribeTaskSync(handler);
    return () => {
      window.removeEventListener('avl:notifications-refresh', handler);
      unsub();
    };
  }, [load]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const handleMarkRead = async (n: NotificationRecord) => {
    if (n.read) return;
    try {
      await api.notifications.markRead(n.id);
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true, readAt: new Date().toISOString() } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    try {
      await api.notifications.markAllRead();
      setItems((prev) => prev.map((x) => ({ ...x, read: true, readAt: new Date().toISOString() })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const handleQuickApprove = async (n: NotificationRecord) => {
    if (!n.taskId) return;
    setBusyId(n.id);
    setFeedback('');
    try {
      await api.reviewTask(n.taskId, 'approve', 'Approved from notification');
      await handleMarkRead(n);
      setFeedback(`Approved "${n.taskTitle || 'task'}". Employee notified.`);
      broadcastTaskSync();
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to approve task.');
    } finally {
      setBusyId(null);
    }
  };

  const openTaskAction = async (n: NotificationRecord, mode: 'view' | 'review' | 'changes') => {
    await handleMarkRead(n);
    setOpen(false);
    if (n.taskId) {
      sessionStorage.setItem('avl_pending_task_id', n.taskId);
      if (onOpenTask) {
        onOpenTask(n.taskId, mode);
      }
      window.dispatchEvent(new CustomEvent('avl:open-task', { detail: { taskId: n.taskId, mode } }));
    }
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => {
          getAudioContext();
          setOpen((v) => !v);
          setFeedback('');
          setRinging(false);
          load();
        }}
        className={`relative flex h-8 w-8 items-center justify-center rounded-lg border bg-white text-[#4b5e6e] transition hover:bg-[#f4f7f9] ${
          ringing ? 'border-[#1a73e8] ring-2 ring-[#1a73e8]/30 text-[#1a73e8]' : 'border-[#e2e8ee]'
        }`}
      >
        <Bell className={`h-4 w-4 ${ringing ? 'animate-bounce' : ''}`} />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#cf4a4a] px-1 text-[9.5px] font-bold text-white shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed right-3 top-[58px] z-50 flex max-h-[80vh] w-[calc(100vw-24px)] max-w-[400px] flex-col overflow-hidden rounded-2xl border border-[#dce3e9] bg-white shadow-2xl sm:absolute sm:right-0 sm:top-10 sm:w-[390px]"
          role="dialog"
          aria-label="Notification Center"
        >
          <div className="flex items-center justify-between border-b border-[#edf1f4] bg-[#fafbfc] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-[13.5px] font-bold text-[#16232e]">Notifications</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#cf4a4a]/15 px-2 py-0.5 text-[10.5px] font-bold text-[#b43c3c]">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                title={soundEnabled ? 'Mute notification ringtone' : 'Unmute notification ringtone'}
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playNotificationRingtone();
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold transition ${
                  soundEnabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                }`}
              >
                {soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                {soundEnabled ? 'Sound ON' : 'Muted'}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAll}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4e6c87] hover:text-[#16232e]"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[11.5px] font-semibold text-emerald-800">
              {feedback}
            </div>
          )}

          <div className="flex-1 divide-y divide-[#edf1f4] overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-8 text-center">
                <Bell className="mx-auto mb-2 h-6 w-6 text-[#b8c4ce]" />
                <p className="text-xs font-semibold text-[#5e707f]">No notifications yet.</p>
                <p className="mt-0.5 text-[11px] text-[#8ea3b5]">
                  Task assignments, completions &amp; reviews appear here live.
                </p>
              </div>
            ) : (
              items.map((n) => {
                const meta = typeMeta(n.type);
                const Icon = meta.icon;
                const isCompletion = n.type === 'task_completed_pending_review';
                return (
                  <div
                    key={n.id}
                    className={`px-4 py-3 text-xs transition ${n.read ? 'bg-white' : 'bg-[#f4f8fc]'}`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${meta.cls}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-[#16232e]">{n.title}</span>
                          {!n.read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#1a73e8]" />}
                        </div>
                        <p className="mt-0.5 text-[11.5px] leading-snug text-[#455c70]">{n.message}</p>

                        {isCompletion && (
                          <div className="mt-2 space-y-0.5 rounded-lg border border-[#e3eaf0] bg-white px-2.5 py-2 text-[11px] text-[#455c70]">
                            {n.taskTitle && <div><strong>Task:</strong> {n.taskTitle}</div>}
                            {n.departmentSlug && <div><strong>Department:</strong> {deptLabel(n.departmentSlug)}</div>}
                            {n.assignedByName && <div><strong>Assigned By:</strong> {n.assignedByName}</div>}
                            {n.completedByName && <div><strong>Completed By:</strong> {n.completedByName}</div>}
                            <div><strong>Status:</strong> Completed - Pending Review</div>
                          </div>
                        )}

                        <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-[#8393a1]">
                          <span>{fmtWhen(n.createdAt)}</span>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => handleMarkRead(n)}
                              className="font-semibold text-[#4e6c87] hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                        </div>

                        {n.taskId && isCompletion && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => openTaskAction(n, 'view')}
                              className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#2c3f4e] hover:bg-[#f1f4f7]"
                            >
                              <Eye className="h-3 w-3" /> View Task
                            </button>
                            <button
                              type="button"
                              onClick={() => openTaskAction(n, 'review')}
                              className="inline-flex items-center gap-1 rounded-md border border-[#d2e3fc] bg-[#e8f0fe] px-2 py-1 text-[10.5px] font-semibold text-[#1967d2] hover:bg-[#dbeafe]"
                            >
                              Review Work
                            </button>
                            <button
                              type="button"
                              disabled={busyId === n.id}
                              onClick={() => handleQuickApprove(n)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#157547] px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-[#11603a] disabled:opacity-50"
                            >
                              Approve Task
                            </button>
                            <button
                              type="button"
                              onClick={() => openTaskAction(n, 'changes')}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              Request Changes
                            </button>
                          </div>
                        )}

                        {n.taskId && !isCompletion && (
                          <div className="mt-2">
                            <button
                              type="button"
                              onClick={() => openTaskAction(n, 'view')}
                              className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#2c3f4e] hover:bg-[#f1f4f7]"
                            >
                              <Eye className="h-3 w-3" /> View Task
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
