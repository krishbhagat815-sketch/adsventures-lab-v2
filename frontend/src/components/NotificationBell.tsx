import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from './liveSync';
import { useAuth } from '../context/AuthContext';
import { playRingtoneById } from '../utils/ringtones';
import { disableWebPush, enableWebPush, getWebPushStatus } from '../utils/webPush';
import type { NotificationRecord, NotificationType } from '../types';

const SOUND_PREF_KEY = 'avl_notif_sound';
let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function unlockNotificationAudio(): void {
  const ctx = ensureAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

/**
 * Crisp, loud, unmistakable 2-burst bell ringtone using Web Audio API.
 * Properly awaits AudioContext.resume() BEFORE scheduling notes so Chrome/Edge always play sound.
 */
export async function playNotificationRingtone(
  ringtoneId?: string,
  customDataUrl?: string | null
): Promise<boolean> {
  const ctx = ensureAudioContext();
  return playRingtoneById(ctx, ringtoneId, customDataUrl);
}

// Shared dedupe set across NotificationBell & TeamChatPage so incoming chat messages
// ring ONCE immediately (never twice, and never for old history on initial load).
let sharedSeenChatIds: Set<string> | null = null;
export function markChatMessagesSeen(ids: string[]): string[] {
  if (sharedSeenChatIds === null) {
    sharedSeenChatIds = new Set(ids);
    return [];
  }
  const fresh: string[] = [];
  for (const id of ids) {
    if (!sharedSeenChatIds.has(id)) {
      sharedSeenChatIds.add(id);
      fresh.push(id);
    }
  }
  return fresh;
}
export function resetSeenChatIds(): void {
  sharedSeenChatIds = null;
}

let latestChatUnreadCount = 0;
export function broadcastChatUnreadCount(count: number): void {
  const safe = Math.max(0, count);
  latestChatUnreadCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:chat-unread', { detail: safe }));
  }
}

let latestNotificationUnreadCount = 0;
export function broadcastNotificationUnreadCount(count: number): void {
  const safe = Math.max(0, count);
  latestNotificationUnreadCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:notif-unread', { detail: safe }));
  }
}

let latestApprovalsPendingCount = 0;
export function broadcastApprovalsPendingCount(count: number): void {
  const safe = Math.max(0, count);
  latestApprovalsPendingCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:approvals-pending', { detail: safe }));
  }
}

let latestProjectsUnreadCount = 0;
export function broadcastProjectsUnreadCount(count: number): void {
  const safe = Math.max(0, count);
  latestProjectsUnreadCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:projects-unread', { detail: safe }));
  }
}

let latestAssignTaskUnreadCount = 0;
export function broadcastAssignTaskUnreadCount(count: number): void {
  const safe = Math.max(0, count);
  latestAssignTaskUnreadCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:assign-task-unread', { detail: safe }));
  }
}

let latestDeptTasksUnreadCount = 0;
export function broadcastDeptTasksUnreadCount(count: number): void {
  const safe = Math.max(0, count);
  latestDeptTasksUnreadCount = safe;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<number>('avl:dept-tasks-unread', { detail: safe }));
  }
}

function makeLiveBadge(eventName: string, getInitial: () => number, bgCls: string) {
  return function LiveBadge() {
    const [count, setCount] = useState<number>(getInitial);
    useEffect(() => {
      setCount(getInitial());
      const handler = (ev: Event) => {
        const detail = (ev as CustomEvent<number>).detail;
        if (typeof detail === 'number') setCount(Math.max(0, detail));
      };
      window.addEventListener(eventName, handler);
      return () => window.removeEventListener(eventName, handler);
    }, []);
    if (count <= 0) return null;
    const label = count > 99 ? '99+' : String(count);
    return (
      <span
        className={`ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold leading-none text-white shadow-sm ${bgCls}`}
      >
        {label}
      </span>
    );
  };
}

export const ApprovalsPendingBadge = makeLiveBadge('avl:approvals-pending', () => latestApprovalsPendingCount, 'bg-[#25D366]');
export const ProjectsUnreadBadge = makeLiveBadge('avl:projects-unread', () => latestProjectsUnreadCount, 'bg-[#25D366]');
export const AssignTaskUnreadBadge = makeLiveBadge('avl:assign-task-unread', () => latestAssignTaskUnreadCount, 'bg-[#25D366]');
export const DeptTasksUnreadBadge = makeLiveBadge('avl:dept-tasks-unread', () => latestDeptTasksUnreadCount, 'bg-[#25D366]');

const PROJECT_NOTIF_TYPES = new Set<string>([
  'project_created',
  'reel_delay_alert',
  'deadline_approaching',
  'reel_completed',
  'reel_uploaded_done',
  'project_completed_auto',
  'project_completed_manual',
]);
const ASSIGN_REVIEW_NOTIF_TYPES = new Set<string>([
  'task_completed_pending_review',
  'task_returned_for_review',
  'task_accepted',
  'task_approved',
  'task_revision_required',
  'task_rejected',
]);
const DEPT_TASK_NOTIF_TYPES = new Set<string>([
  'task_assigned',
  'task_forwarded',
  'task_revision_required',
  'task_returned_for_review',
]);

function isProjectSectionNotif(n: NotificationRecord): boolean {
  if (n.read) return false;
  if (/^Holiday Declared:/i.test(n.title || '')) return false;
  if (!n.projectId) return false;
  return PROJECT_NOTIF_TYPES.has(n.type) || Boolean(n.projectId);
}

function isAssignTaskSectionNotif(n: NotificationRecord): boolean {
  return !n.read && Boolean(n.taskId) && ASSIGN_REVIEW_NOTIF_TYPES.has(n.type);
}

function isDeptTaskSectionNotif(n: NotificationRecord): boolean {
  return !n.read && Boolean(n.taskId) && DEPT_TASK_NOTIF_TYPES.has(n.type);
}

let latestNotificationItems: NotificationRecord[] = [];
let latestPendingApprovalIds: string[] = [];
let latestActiveUserUid = '';
let dismissedSectionIds = new Set<string>();
let dismissedApprovalIds = new Set<string>();
let activeOpenSection: 'projects' | 'assign_task' | 'dept_tasks' | 'approvals' | null = null;

function dismissedStorageKey(uid: string): string {
  return `avl_seen_sec_notifs_${uid}`;
}

function dismissedApprovalsStorageKey(uid: string): string {
  return `avl_seen_approvals_${uid}`;
}

function loadIdSetFromStorage(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSetToStorage(key: string, set: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = Array.from(set).slice(-400);
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function loadDismissedSectionIds(uid: string): Set<string> {
  return uid ? loadIdSetFromStorage(dismissedStorageKey(uid)) : new Set();
}

function saveDismissedSectionIds(uid: string, set: Set<string>): void {
  if (uid) saveIdSetToStorage(dismissedStorageKey(uid), set);
}

export function dismissApprovalsBadge(): void {
  broadcastApprovalsPendingCount(0);
  if (latestPendingApprovalIds.length === 0) return;
  for (const id of latestPendingApprovalIds) dismissedApprovalIds.add(id);
  if (latestActiveUserUid) {
    saveIdSetToStorage(dismissedApprovalsStorageKey(latestActiveUserUid), dismissedApprovalIds);
  }
}

export function setActiveBadgeSection(section: 'projects' | 'assign_task' | 'dept_tasks' | 'approvals' | null): void {
  activeOpenSection = section;
  if (section === 'approvals') {
    dismissApprovalsBadge();
  } else if (section) {
    void markSectionNotificationsRead(section);
  }
}

function isUnreadForSection(n: NotificationRecord, matcher: (x: NotificationRecord) => boolean): boolean {
  if (dismissedSectionIds.has(n.id)) return false;
  return matcher(n);
}

export async function markSectionNotificationsRead(section: 'projects' | 'assign_task' | 'dept_tasks'): Promise<void> {
  const matcher =
    section === 'projects'
      ? isProjectSectionNotif
      : section === 'assign_task'
        ? isAssignTaskSectionNotif
        : isDeptTaskSectionNotif;
  const targets = latestNotificationItems.filter((n) => isUnreadForSection(n, matcher));

  // Immediately clear badge to 0 AND persist dismissed IDs so 3s polling NEVER restores them!
  if (section === 'projects') broadcastProjectsUnreadCount(0);
  if (section === 'assign_task') broadcastAssignTaskUnreadCount(0);
  if (section === 'dept_tasks') broadcastDeptTasksUnreadCount(0);

  if (targets.length === 0) return;
  const targetIds = new Set(targets.map((t) => t.id));
  for (const id of targetIds) dismissedSectionIds.add(id);
  saveDismissedSectionIds(latestActiveUserUid, dismissedSectionIds);
  latestNotificationItems = latestNotificationItems.map((n) =>
    targetIds.has(n.id) ? { ...n, read: true } : n
  );

  // Best-effort persist read state on backend too (never triggers badge restore)
  await Promise.all(targets.map((t) => api.notifications.markRead(t.id).catch(() => null)));
}

export function NotificationUnreadBadge({ compact = false }: { compact?: boolean }) {
  const [count, setCount] = useState<number>(latestNotificationUnreadCount);
  useEffect(() => {
    setCount(latestNotificationUnreadCount);
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<number>).detail;
      if (typeof detail === 'number') setCount(Math.max(0, detail));
    };
    window.addEventListener('avl:notif-unread', handler);
    return () => window.removeEventListener('avl:notif-unread', handler);
  }, []);
  if (count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  return compact ? (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#cf4a4a] px-1 text-[9.5px] font-extrabold leading-none text-white shadow-sm">
      {label}
    </span>
  ) : (
    <span className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#cf4a4a] px-1.5 text-[10px] font-extrabold leading-none text-white shadow-sm">
      {label}
    </span>
  );
}

export function ChatUnreadBadge({ compact = false }: { compact?: boolean }) {
  const [count, setCount] = useState<number>(latestChatUnreadCount);
  useEffect(() => {
    setCount(latestChatUnreadCount);
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<number>).detail;
      if (typeof detail === 'number') setCount(Math.max(0, detail));
    };
    window.addEventListener('avl:chat-unread', handler);
    return () => window.removeEventListener('avl:chat-unread', handler);
  }, []);
  if (count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  return compact ? (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#25D366] px-1 text-[9.5px] font-extrabold leading-none text-white shadow-sm">
      {label}
    </span>
  ) : (
    <span className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[10px] font-extrabold leading-none text-white shadow-sm">
      {label}
    </span>
  );
}

function typeMeta(type: NotificationType): { icon: React.ComponentType<{ className?: string }>; cls: string } {
  switch (type) {
    case 'task_completed_pending_review':
      return { icon: ClipboardCheck, cls: 'bg-[#fdf4df] text-[#9b6b12]' };
    case 'task_returned_for_review':
      return { icon: RotateCcw, cls: 'bg-amber-50 text-amber-700' };
    case 'task_accepted':
      return { icon: CheckCircle2, cls: 'bg-[#e6f7f5] text-[#0f766e]' };
    case 'task_approved':
      return { icon: CheckCircle2, cls: 'bg-[#e4f3ea] text-[#157547]' };
    case 'task_revision_required':
      return { icon: RefreshCw, cls: 'bg-[#fbeaea] text-[#b43c3c]' };
    case 'task_rejected':
      return { icon: XCircle, cls: 'bg-[#fbeaea] text-[#b43c3c]' };
    case 'deadline_approaching':
      return { icon: AlertTriangle, cls: 'bg-[#fdf1e8] text-[#a05a2c]' };
    case 'reel_delay_alert':
      return { icon: AlertTriangle, cls: 'bg-rose-50 text-rose-700' };
    case 'project_completed_auto':
    case 'reel_uploaded_done':
    case 'reel_completed':
      return { icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-700' };
    case 'project_completed_manual':
      return { icon: ClipboardCheck, cls: 'bg-amber-50 text-amber-800' };
    case 'project_production_ready':
    case 'project_created':
    case 'project_assigned':
      return { icon: CheckCircle2, cls: 'bg-[#eef4ff] text-[#1967d2]' };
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

function useSoundPreference() {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    try {
      localStorage.setItem(SOUND_PREF_KEY, soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  return { soundEnabled, setSoundEnabled, soundEnabledRef };
}

export function NotificationBell({
  onOpenTask,
}: {
  onOpenTask?: (taskId: string, mode?: 'view' | 'review' | 'changes') => void;
}) {
  const { user, portalUser, adminUser } = useAuth();
  const activeUser = user || portalUser || adminUser;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [ringing, setRinging] = useState(false);
  const [toastNotif, setToastNotif] = useState<NotificationRecord | null>(null);
  const { soundEnabled, setSoundEnabled, soundEnabledRef } = useSoundPreference();

  const wrapRef = useRef<HTMLDivElement>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const ringTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Unlock Web Audio on every user interaction until running
  useEffect(() => {
    const unlock = () => {
      unlockNotificationAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const triggerAlert = useCallback((newest?: NotificationRecord) => {
    if (soundEnabledRef.current) {
      void playNotificationRingtone(activeUser?.ringtoneId, activeUser?.customRingtoneDataUrl);
    }
    setRinging(true);
    if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
    ringTimerRef.current = window.setTimeout(() => setRinging(false), 4000);

    if (newest) {
      setToastNotif(newest);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToastNotif(null), 8000);
    }
  }, [soundEnabledRef, activeUser?.ringtoneId, activeUser?.customRingtoneDataUrl]);

  const load = useCallback(async () => {
    if (!activeUser) return;
    try {
      const [res, chatRes, hrRes] = await Promise.all([
        api.notifications.list(),
        api.chat().catch(() => null),
        api.hrRequests.approvals().catch(() => null),
      ]);
      const next = res.notifications;
      const prevSeen = seenIdsRef.current;
      let alertRecord: NotificationRecord | undefined;
      if (prevSeen === null) {
        seenIdsRef.current = new Set(next.map((n) => n.id));
      } else {
        const freshUnread = next.filter((n) => !n.read && !prevSeen.has(n.id));
        next.forEach((n) => prevSeen.add(n.id));
        if (freshUnread.length > 0) {
          alertRecord = freshUnread[0];
        }
      }

      // Check incoming Team Chat messages globally so ringtone plays on EVERY page!
      // Strict privacy guard: only messages belonging to threads activeUser participates in.
      if (chatRes?.chatEnabled && Array.isArray(chatRes.messages)) {
        const myGroupIds = new Set((chatRes.groups || []).map((g) => g.id));
        const myMessages = chatRes.messages.filter((m) => {
          if (m.threadId.startsWith('dm_')) {
            return m.threadId.slice(3).split('__').includes(activeUser.uid);
          }
          return myGroupIds.has(m.threadId);
        });
        const unreadChat = myMessages.filter(
          (m) => m.senderUid !== activeUser.uid && !(m.readByUids || []).includes(activeUser.uid)
        ).length;
        broadcastChatUnreadCount(unreadChat);

        const freshChatIds = markChatMessagesSeen(myMessages.map((m) => m.id));
        if (freshChatIds.length > 0) {
          const freshSet = new Set(freshChatIds);
          const incoming = myMessages.filter(
            (m) => freshSet.has(m.id) && m.senderUid !== activeUser.uid
          );
          if (incoming.length > 0 && !alertRecord) {
            const latest = incoming[incoming.length - 1];
            alertRecord = {
              id: `chat_toast_${latest.id}`,
              recipientUid: activeUser.uid,
              type: 'task_assigned',
              title: `New Chat — ${latest.senderName}`,
              message: latest.text,
              read: false,
              createdAt: latest.timestamp,
            };
          }
        }
      } else {
        broadcastChatUnreadCount(0);
      }

      if (alertRecord) {
        triggerAlert(alertRecord);
      }
      setItems(next);
      setUnreadCount(res.unreadCount);
      broadcastNotificationUnreadCount(res.unreadCount);

      if (latestActiveUserUid !== activeUser.uid) {
        latestActiveUserUid = activeUser.uid;
        dismissedSectionIds = loadDismissedSectionIds(activeUser.uid);
        dismissedApprovalIds = loadIdSetFromStorage(dismissedApprovalsStorageKey(activeUser.uid));
      }

      // Real-time pending count for Approvals / Admin Approval (clears on click, re-lights on brand-new requests!)
      if (hrRes && Array.isArray(hrRes.requests)) {
        const actionableIds = hrRes.requests
          .filter((r) => {
            if (r.status !== 'pending') return false;
            if (activeUser.role === 'admin') return true;
            const needsAdmin =
              Boolean(r.requiresAdminApproval) ||
              r.role === 'hr_manager' ||
              r.role === 'sr_pm' ||
              r.role === 'jr_pm' ||
              r.departmentSlug === 'hr';
            return !needsAdmin && r.uid !== activeUser.uid;
          })
          .map((r) => r.id);
        latestPendingApprovalIds = actionableIds;
        if (activeOpenSection === 'approvals') {
          dismissApprovalsBadge();
        } else {
          const unseen = actionableIds.filter((id) => !dismissedApprovalIds.has(id)).length;
          broadcastApprovalsPendingCount(unseen);
        }
      }

      // Real-time unread counts for All Projects, Assign New Task & Department Tasks
      latestNotificationItems = next;

      if (activeOpenSection === 'projects') {
        void markSectionNotificationsRead('projects');
      } else {
        broadcastProjectsUnreadCount(next.filter((n) => isUnreadForSection(n, isProjectSectionNotif)).length);
      }
      if (activeOpenSection === 'assign_task') {
        void markSectionNotificationsRead('assign_task');
      } else {
        broadcastAssignTaskUnreadCount(next.filter((n) => isUnreadForSection(n, isAssignTaskSectionNotif)).length);
      }
      if (activeOpenSection === 'dept_tasks') {
        void markSectionNotificationsRead('dept_tasks');
      } else {
        broadcastDeptTasksUnreadCount(next.filter((n) => isUnreadForSection(n, isDeptTaskSectionNotif)).length);
      }
    } catch {
      // silent polling failure
    }
  }, [activeUser, triggerAlert]);

  useEffect(() => {
    seenIdsRef.current = null;
    resetSeenChatIds();
    broadcastNotificationUnreadCount(0);
    broadcastChatUnreadCount(0);
    broadcastApprovalsPendingCount(0);
    broadcastProjectsUnreadCount(0);
    broadcastAssignTaskUnreadCount(0);
    broadcastDeptTasksUnreadCount(0);
    latestNotificationItems = [];
    latestPendingApprovalIds = [];
    latestActiveUserUid = activeUser?.uid || '';
    dismissedSectionIds = activeUser?.uid ? loadDismissedSectionIds(activeUser.uid) : new Set();
    dismissedApprovalIds = activeUser?.uid ? loadIdSetFromStorage(dismissedApprovalsStorageKey(activeUser.uid)) : new Set();
  }, [activeUser?.uid]);

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      void load();
    }, 3000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const handler = () => {
      void load();
    };
    window.addEventListener('avl:notifications-refresh', handler);
    const unsub = subscribeTaskSync(handler);
    return () => {
      window.removeEventListener('avl:notifications-refresh', handler);
      unsub();
    };
  }, [load]);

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
      setUnreadCount((c) => {
        const next = Math.max(0, c - 1);
        broadcastNotificationUnreadCount(next);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    try {
      await api.notifications.markAllRead();
      setItems((prev) => prev.map((x) => ({ ...x, read: true, readAt: new Date().toISOString() })));
      setUnreadCount(0);
      broadcastNotificationUnreadCount(0);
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
    setToastNotif(null);
    if (n.taskId) {
      sessionStorage.setItem('avl_pending_task_id', n.taskId);
      if (onOpenTask) {
        onOpenTask(n.taskId, mode);
      }
      window.dispatchEvent(new CustomEvent('avl:open-task', { detail: { taskId: n.taskId, mode } }));
    }
  };

  const handleTestRing = async () => {
    const ok = await playNotificationRingtone(activeUser?.ringtoneId, activeUser?.customRingtoneDataUrl);
    setFeedback(
      ok
        ? 'Ringtone played! Sound is working.'
        : 'Browser blocked audio. Click anywhere on the page and try again.'
    );
    setRinging(true);
    if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
    ringTimerRef.current = window.setTimeout(() => setRinging(false), 1800);
  };

  return (
    <>
      <div className="relative" ref={wrapRef}>
        <button
          type="button"
          aria-label="Notifications"
          onClick={() => {
            unlockNotificationAudio();
            setOpen((v) => !v);
            setFeedback('');
            setRinging(false);
            void load();
          }}
          className={`relative flex h-8 w-8 items-center justify-center rounded-lg border bg-white text-[#4b5e6e] transition hover:bg-[#f4f7f9] ${
            ringing ? 'border-[#1a73e8] text-[#1a73e8] ring-2 ring-[#1a73e8]/30' : 'border-[#e2e8ee]'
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
            className="fixed right-3 top-[58px] z-50 flex max-h-[80vh] w-[calc(100vw-24px)] max-w-[420px] flex-col overflow-hidden rounded-2xl border border-[#dce3e9] bg-white shadow-2xl sm:absolute sm:right-0 sm:top-10 sm:w-[400px]"
            role="dialog"
            aria-label="Notification Center"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf1f4] bg-[#fafbfc] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-bold text-[#16232e]">Notifications</span>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-[#cf4a4a]/15 px-2 py-0.5 text-[10.5px] font-bold text-[#b43c3c]">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  title={soundEnabled ? 'Mute notification ringtone' : 'Unmute notification ringtone'}
                  onClick={() => {
                    const next = !soundEnabled;
                    setSoundEnabled(next);
                    if (next) void playNotificationRingtone();
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold transition ${
                    soundEnabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                  {soundEnabled ? 'ON' : 'Muted'}
                </button>
                <button
                  type="button"
                  onClick={handleTestRing}
                  className="rounded-md border border-[#dce3e9] bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-[#455c70] hover:bg-[#f1f5f9]"
                >
                  Test Ring
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAll}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4e6c87] hover:text-[#16232e]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" /> Read all
                  </button>
                )}
              </div>
            </div>

            {feedback && (
              <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[11.5px] font-semibold text-emerald-800">
                {feedback}
              </div>
            )}

            <DesktopPushControl compact onFeedback={(t) => setFeedback(t)} />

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
                  const isReviewable = isCompletion || n.type === 'task_returned_for_review';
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

                          {isReviewable && (
                            <div className="mt-2 space-y-0.5 rounded-lg border border-[#e3eaf0] bg-white px-2.5 py-2 text-[11px] text-[#455c70]">
                              {n.taskTitle && <div><strong>Task:</strong> {n.taskTitle}</div>}
                              {n.departmentSlug && <div><strong>Department:</strong> {deptLabel(n.departmentSlug)}</div>}
                              {n.assignedByName && <div><strong>Assigned By:</strong> {n.assignedByName}</div>}
                              {n.completedByName && (
                                <div>
                                  <strong>{isCompletion ? 'Completed By:' : 'Returned By:'}</strong> {n.completedByName}
                                </div>
                              )}
                              <div>
                                <strong>Status:</strong>{' '}
                                {isCompletion ? 'Completed - Pending Review' : 'Returned for Review'}
                              </div>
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

                          {n.taskId && isReviewable && (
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

                          {n.taskId && !isReviewable && (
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

      {/* Live Floating Notification Toast Popup */}
      {toastNotif && (() => {
        const meta = typeMeta(toastNotif.type);
        const Icon = meta.icon;
        return (
          <div
            role="status"
            className="fixed right-4 top-16 z-[100] w-[calc(100vw-32px)] max-w-[380px] overflow-hidden rounded-2xl border border-[#1a73e8]/30 bg-white shadow-2xl"
          >
            <div className="flex items-start gap-3 p-4">
              <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${meta.cls}`}>
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-[#16232e]">{toastNotif.title}</span>
                  <button
                    type="button"
                    aria-label="Close notification"
                    onClick={() => setToastNotif(null)}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-[12px] leading-snug text-[#455c70]">{toastNotif.message}</p>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-[#8ea3b5]">{fmtWhen(toastNotif.createdAt)}</span>
                  {toastNotif.taskId && (
                    <button
                      type="button"
                      onClick={() => openTaskAction(toastNotif, 'view')}
                      className="rounded-lg bg-[#1b2936] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#2a3f52]"
                    >
                      View Task
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}

/** Compact Desktop/Mobile Background Push Alerts toggle & Test control */
function DesktopPushControl({
  compact = false,
  onFeedback,
}: {
  compact?: boolean;
  onFeedback?: (text: string) => void;
}) {
  const [status, setStatus] = useState<{
    supported: boolean;
    serverConfigured: boolean;
    permission: NotificationPermission | 'unsupported';
    subscribed: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const next = await getWebPushStatus();
    setStatus(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!status || !status.supported) return null;

  const isOn = status.subscribed && status.permission === 'granted';

  const handleEnable = async () => {
    setBusy(true);
    try {
      const res = await enableWebPush();
      onFeedback?.(res.message);
      await refresh();
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not enable desktop notifications.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      await disableWebPush();
      onFeedback?.('Desktop notifications turned off for this browser.');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const res = await api.push.test();
      onFeedback?.(
        res.ok
          ? 'Test popup sent! Check your Windows/Mac/Mobile notification tray.'
          : 'No active push subscription found on this device. Click Enable first.'
      );
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not send test push.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${
        compact
          ? 'border-b border-[#edf1f4] bg-[#f4f8fc] px-4 py-2 text-[11px] dark:border-[#2a3b4c] dark:bg-[#13202c]'
          : 'px-5 py-3.5 text-xs'
      }`}
    >
      <div className="min-w-0">
        <div className="font-bold text-[#16232e] dark:text-white">
          Desktop / Mobile Alerts {isOn ? '— ON' : ''}
        </div>
        <div className="text-[10.5px] text-[#5c6e7e] dark:text-[#94a3b8]">
          {!status.serverConfigured
            ? 'Pending server VAPID keys on Render'
            : isOn
              ? 'Receive popups even when browser is closed.'
              : status.permission === 'denied'
                ? 'Blocked in browser site settings — please allow.'
                : 'Get OS popups outside the website (Tasks, Chat, Approvals).'}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {isOn ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTest()}
              className="rounded-lg border border-[#dce3e9] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#16232e] hover:bg-[#f1f5f9] disabled:opacity-50 dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#f1f5f9]"
            >
              Test Push
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDisable()}
              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300"
            >
              Off
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !status.serverConfigured || status.permission === 'denied'}
            onClick={() => void handleEnable()}
            className="rounded-lg bg-[#157547] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#0f5d38] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Enabling…' : 'Enable Alerts'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Full-page Notifications view for the sidebar "Notifications" menu item */
export function NotificationsPanel({
  onOpenTask,
}: {
  onOpenTask?: (taskId: string, mode?: 'view' | 'review' | 'changes') => void;
}) {
  const { user, portalUser, adminUser } = useAuth();
  const activeUser = user || portalUser || adminUser;
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const { soundEnabled, setSoundEnabled } = useSoundPreference();

  const load = useCallback(async (silent = false) => {
    if (!activeUser) return;
    if (!silent) setLoading(true);
    try {
      const res = await api.notifications.list();
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
      broadcastNotificationUnreadCount(res.unreadCount);
    } catch {
      // ignore
    } finally {
      if (!silent) setLoading(false);
    }
  }, [activeUser]);

  useEffect(() => {
    void load(false);
    const handler = () => void load(true);
    window.addEventListener('avl:notifications-refresh', handler);
    const unsub = subscribeTaskSync(handler);
    return () => {
      window.removeEventListener('avl:notifications-refresh', handler);
      unsub();
    };
  }, [load]);

  const handleMarkRead = async (n: NotificationRecord) => {
    if (n.read) return;
    await api.notifications.markRead(n.id).catch(() => {});
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    setUnreadCount((c) => {
      const next = Math.max(0, c - 1);
      broadcastNotificationUnreadCount(next);
      return next;
    });
    window.dispatchEvent(new CustomEvent('avl:notifications-refresh'));
  };

  const handleMarkAll = async () => {
    await api.notifications.markAllRead().catch(() => {});
    setItems((prev) => prev.map((x) => ({ ...x, read: true })));
    setUnreadCount(0);
    broadcastNotificationUnreadCount(0);
    window.dispatchEvent(new CustomEvent('avl:notifications-refresh'));
  };

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">
            Notifications {unreadCount > 0 && <span className="ml-1.5 rounded-full bg-[#cf4a4a] px-2 py-0.5 text-[11px] font-bold text-white">{unreadCount} unread</span>}
          </h2>
          <p className="mt-0.5 text-xs text-[#738391]">
            All task assignments, completions, reviews, approvals &amp; workflow alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) void playNotificationRingtone();
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              soundEnabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-slate-100 text-slate-600'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {soundEnabled ? 'Sound ON' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await playNotificationRingtone();
              setFeedback(ok ? 'Ringtone played!' : 'Click anywhere on page first to unlock browser sound.');
            }}
            className="btn-secondary py-1.5 text-xs"
          >
            Test Ring
          </button>
          <button type="button" onClick={() => void load(false)} className="btn-secondary py-1.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          {unreadCount > 0 && (
            <button type="button" onClick={handleMarkAll} className="btn-primary py-1.5 text-xs">
              <CheckCheck className="h-3.5 w-3.5" /> Mark all read
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="card-surface overflow-hidden">
        <DesktopPushControl onFeedback={(t) => setFeedback(t)} />
      </div>

      <div className="card-surface overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#738391]">Loading notifications…</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell className="mx-auto mb-2 h-7 w-7 text-[#b8c4ce]" />
            <p className="text-sm font-semibold text-[#5e707f]">No notifications yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#edf1f4]">
            {items.map((n) => {
              const meta = typeMeta(n.type);
              const Icon = meta.icon;
              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-start gap-3 px-5 py-4 text-xs ${n.read ? 'bg-white' : 'bg-[#f4f8fc]'}`}
                >
                  <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.cls}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#16232e]">{n.title}</span>
                      {!n.read && <span className="h-2 w-2 rounded-full bg-[#1a73e8]" />}
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#455c70]">{n.message}</p>
                    <div className="mt-1 text-[11px] text-[#8393a1]">{fmtWhen(n.createdAt)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {n.taskId && (
                      <button
                        type="button"
                        onClick={async () => {
                          await handleMarkRead(n);
                          sessionStorage.setItem('avl_pending_task_id', n.taskId!);
                          if (onOpenTask) onOpenTask(n.taskId!, 'view');
                          window.dispatchEvent(new CustomEvent('avl:open-task', { detail: { taskId: n.taskId, mode: 'view' } }));
                        }}
                        className="btn-secondary py-1 text-[11px]"
                      >
                        <Eye className="h-3 w-3" /> View Task
                      </button>
                    )}
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n)}
                        className="rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4e6c87] hover:bg-[#f4f7f9]"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
