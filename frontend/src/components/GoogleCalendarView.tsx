import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { A4NoteSheetModal, A4NoteTrigger } from './A4NoteSheetModal';
import { DateInputDMY } from './DateInputDMY';
import { broadcastTaskSync, subscribeTaskSync } from './liveSync';
import { RoleBadge } from './RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  type CalendarSharingInfo,
  type CompanyHolidayRecord,
  type PersonalCalendarNote,
  type ProjectReelCalendarEvent,
  type Role,
  type SharedCalendarNote,
  type TaskItem,
  type TaskPriority,
  type WorkflowItem,
} from '../types';

type CalView = 'month' | 'week' | 'day' | 'agenda';
type CalCategory = 'task' | 'workflow' | 'shoot' | 'note' | 'shared' | 'holiday';

interface CalEvent {
  id: string;
  taskId?: string;
  workflowId?: string;
  noteId?: string;
  holidayId?: string;
  projectId?: string;
  reelId?: string;
  sharedFromName?: string;
  assignedByUid?: string;
  assignedByName?: string;
  title: string;
  startDate?: string | null;
  date: string; // YYYY-MM-DD (Deadline / Due Date)
  startTime?: string | null; // 24h HH:MM
  endTime?: string | null;   // 24h HH:MM
  category: CalCategory;
  subtitle: string;
  ownerRole: Role;
  statusLabel: string;
  done: boolean;
  priority?: TaskPriority;
  description?: string;
  clientName?: string;
  color?: string | null;
}

type DragPayload = { kind: 'task' | 'workflow' | 'note'; id: string };

const COLOR_PRESETS = [
  '#1a73e8', // Blue
  '#d93025', // Red
  '#f29900', // Amber
  '#188038', // Green
  '#9334e6', // Purple
  '#e91e63', // Pink
  '#00897b', // Teal
  '#37474f', // Slate
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(26, 115, 232, ${alpha})`;
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return `rgba(26, 115, 232, ${alpha})`;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function customEventInlineStyle(color?: string | null): React.CSSProperties | undefined {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return undefined;
  return {
    backgroundColor: hexToRgba(color, 0.14),
    borderColor: hexToRgba(color, 0.45),
    color,
  };
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const HOURS = Array.from({ length: 12 }, (_, i) => i + 9); // 09:00 .. 20:00 (legacy ref)
const WEEK_HOURS = Array.from({ length: 24 }, (_, i) => i); // 00:00 .. 23:00 (full Google Calendar axis)
const WEEK_HOUR_HEIGHT = 48; // px per hour

function timeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function minutesToHm(mins: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(mins)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

function formatCompactTime(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const suffix = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 || 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`;
}

function formatCompactTimeRange(startMin: number, endMin: number): string {
  const sSuffix = Math.floor(startMin / 60) >= 12 ? 'pm' : 'am';
  const eSuffix = Math.floor(endMin / 60) >= 12 ? 'pm' : 'am';
  const sH = Math.floor(startMin / 60) % 12 || 12;
  const sM = startMin % 60;
  const eH = Math.floor(endMin / 60) % 12 || 12;
  const eM = endMin % 60;
  const sPart = sM === 0 ? `${sH}` : `${sH}:${String(sM).padStart(2, '0')}`;
  const ePart = eM === 0 ? `${eH}` : `${eH}:${String(eM).padStart(2, '0')}`;
  if (sSuffix === eSuffix) {
    return `${sPart} – ${ePart}${eSuffix}`;
  }
  return `${sPart}${sSuffix} – ${ePart}${eSuffix}`;
}

function getCurrentIstMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return h * 60 + m;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

interface PositionedWeekEvent {
  ev: CalEvent;
  startMin: number;
  endMin: number;
  topPx: number;
  heightPx: number;
  col: number;
  totalCols: number;
}

/** Greedy overlap column packer matching Google Calendar's side-by-side event layout. */
function layoutWeekDayEvents(events: CalEvent[]): PositionedWeekEvent[] {
  const items = events
    .map((ev) => {
      const s = timeToMinutes(ev.startTime);
      if (s === null) return null;
      const rawE = timeToMinutes(ev.endTime);
      const e = rawE !== null && rawE > s ? rawE : Math.min(1440, s + 60);
      return { ev, startMin: s, endMin: e };
    })
    .filter((x): x is { ev: CalEvent; startMin: number; endMin: number } => Boolean(x))
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const result: PositionedWeekEvent[] = [];
  let cluster: { ev: CalEvent; startMin: number; endMin: number; col: number }[] = [];
  let clusterEnd = -1;
  let colEnds: number[] = [];

  const flushCluster = () => {
    const totalCols = Math.max(1, colEnds.length);
    for (const c of cluster) {
      const topPx = (c.startMin / 60) * WEEK_HOUR_HEIGHT;
      const durationPx = ((c.endMin - c.startMin) / 60) * WEEK_HOUR_HEIGHT;
      result.push({
        ev: c.ev,
        startMin: c.startMin,
        endMin: c.endMin,
        topPx,
        heightPx: Math.max(24, durationPx - 2),
        col: c.col,
        totalCols,
      });
    }
    cluster = [];
    colEnds = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) {
      flushCluster();
    }
    let assignedCol = colEnds.findIndex((end) => end <= item.startMin);
    if (assignedCol === -1) {
      assignedCol = colEnds.length;
      colEnds.push(item.endMin);
    } else {
      colEnds[assignedCol] = item.endMin;
    }
    cluster.push({ ...item, col: assignedCol });
    if (item.endMin > clusterEnd) clusterEnd = item.endMin;
  }
  if (cluster.length > 0) flushCluster();
  return result;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(d: Date, n: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

function formatTime12(hhmm?: string | null): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr} ${ampm}`;
}

function hourFromTime(hhmm?: string | null): number | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const h = Number(hhmm.slice(0, 2));
  return Number.isNaN(h) ? null : h;
}

function eventPillStyle(e: CalEvent): { pill: string; dot: string; label: string } {
  if (e.category === 'holiday') {
    return { pill: 'bg-rose-50 text-rose-800 border-rose-200', dot: 'bg-rose-600', label: 'Holiday' };
  }
  if (e.category === 'shared') {
    return { pill: 'bg-[#eef2ff] text-[#3730a3] border-[#c7d2fe]', dot: 'bg-[#4f46e5]', label: 'Shared' };
  }
  if (e.category === 'note') {
    return { pill: 'bg-[#e6f7f5] text-[#0f766e] border-[#99e0d9]', dot: 'bg-[#0f766e]', label: 'Personal Note' };
  }
  if (e.done) {
    return { pill: 'bg-[#e6f4ea] text-[#137333] border-[#ceead6]', dot: 'bg-[#137333]', label: 'Completed' };
  }
  if (e.category === 'shoot') {
    return { pill: 'bg-[#fef7e0] text-[#b06000] border-[#fde293]', dot: 'bg-[#f29900]', label: 'Shoot' };
  }
  if (e.category === 'workflow') {
    return { pill: 'bg-[#f3e8fd] text-[#7627bb] border-[#d7aefb]', dot: 'bg-[#8430ce]', label: 'Content' };
  }
  return { pill: 'bg-[#e8f0fe] text-[#1967d2] border-[#d2e3fc]', dot: 'bg-[#1a73e8]', label: 'Task' };
}

export function GoogleCalendarView() {
  const { user, users } = useAuth();
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const [view, setView] = useState<CalView>('month');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [filter, setFilter] = useState<'all' | CalCategory>('all');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [reelUploads, setReelUploads] = useState<ProjectReelCalendarEvent[]>([]);
  const [holidays, setHolidays] = useState<CompanyHolidayRecord[]>([]);
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);
  const [holidayDate, setHolidayDate] = useState(todayKey);
  const [holidayName, setHolidayName] = useState('');
  const [holidayDesc, setHolidayDesc] = useState('');
  const [holidayColor, setHolidayColor] = useState('#be123c');
  const [savingHoliday, setSavingHoliday] = useState(false);
  const canDeclareHoliday = user?.role === 'admin' || user?.role === 'hr_manager';
  const [personalNotes, setPersonalNotes] = useState<PersonalCalendarNote[]>([]);
  const [sharedNotes, setSharedNotes] = useState<SharedCalendarNote[]>([]);
  const [sharingInfo, setSharingInfo] = useState<CalendarSharingInfo | null>(null);
  const [hiddenSharedOwners, setHiddenSharedOwners] = useState<string[]>([]);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTab, setShareTab] = useState<'outgoing' | 'incoming'>('outgoing');
  const [shareDraftUids, setShareDraftUids] = useState<string[]>([]);
  const [shareSearch, setShareSearch] = useState('');
  const [savingShare, setSavingShare] = useState(false);
  const [shareLoadError, setShareLoadError] = useState('');
  const [loadingShare, setLoadingShare] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<CalEvent | null>(null);
  const [markingReelDone, setMarkingReelDone] = useState(false);
  const canMarkReelDone =
    user?.role === 'admin' ||
    user?.role === 'sr_dmm' ||
    user?.role === 'jr_dmm' ||
    user?.role === 'sr_pm' ||
    user?.role === 'jr_pm';
  const [dayModalKey, setDayModalKey] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createKind, setCreateKind] = useState<'task' | 'note'>('task');
  const [createTitle, setCreateTitle] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [a4CreateDescOpen, setA4CreateDescOpen] = useState(false);
  const [a4ViewDescOpen, setA4ViewDescOpen] = useState(false);
  const [a4EditNoteContent, setA4EditNoteContent] = useState('');
  const [createStartDate, setCreateStartDate] = useState(todayKey);
  const [createDate, setCreateDate] = useState(todayKey);
  const [createPriority, setCreatePriority] = useState<TaskPriority>('medium');
  const [createAssignee, setCreateAssignee] = useState('');
  const [createColor, setCreateColor] = useState<string>('#1a73e8');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const [draggingItem, setDraggingItem] = useState<DragPayload | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [moveStartInput, setMoveStartInput] = useState<string>('');
  const [moveDateInput, setMoveDateInput] = useState<string>('');
  const [moveTimeInput, setMoveTimeInput] = useState<string>('');
  const [moveEndTimeInput, setMoveEndTimeInput] = useState<string>('');
  const [createTime, setCreateTime] = useState<string>('');
  const [createEndTime, setCreateEndTime] = useState<string>('');
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [savingMove, setSavingMove] = useState(false);
  const [deletingEvent, setDeletingEvent] = useState(false);
  const [nowIstMinutes, setNowIstMinutes] = useState<number>(() => getCurrentIstMinutes());
  const weekScrollRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef<boolean>(false);
  const [resizingEvent, setResizingEvent] = useState<{
    ev: CalEvent;
    payload: DragPayload;
    edge: 'top' | 'bottom';
    originY: number;
    origStartMin: number;
    origEndMin: number;
    previewStartMin: number;
    previewEndMin: number;
  } | null>(null);
  const resizingRef = useRef(resizingEvent);
  resizingRef.current = resizingEvent;

  useEffect(() => {
    const timer = window.setInterval(() => setNowIstMinutes(getCurrentIstMinutes()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Live drag-to-resize from top edge (startTime) or bottom edge (endTime), snapped to 15-min steps!
  useEffect(() => {
    if (!resizingEvent) return;
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'ns-resize';

    const onMove = (e: PointerEvent) => {
      const cur = resizingRef.current;
      if (!cur) return;
      const rawDeltaMins = ((e.clientY - cur.originY) / WEEK_HOUR_HEIGHT) * 60;
      const snappedDelta = Math.round(rawDeltaMins / 15) * 15;
      let nextStart = cur.origStartMin;
      let nextEnd = cur.origEndMin;
      if (cur.edge === 'top') {
        nextStart = Math.max(0, Math.min(cur.origEndMin - 15, cur.origStartMin + snappedDelta));
      } else {
        nextEnd = Math.min(1439, Math.max(cur.origStartMin + 15, cur.origEndMin + snappedDelta));
      }
      if (nextStart !== cur.previewStartMin || nextEnd !== cur.previewEndMin) {
        setResizingEvent({ ...cur, previewStartMin: nextStart, previewEndMin: nextEnd });
      }
    };

    const onUp = () => {
      const cur = resizingRef.current;
      setResizingEvent(null);
      if (!cur) return;
      if (cur.previewStartMin !== cur.origStartMin || cur.previewEndMin !== cur.origEndMin) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
        void handleRescheduleItem(
          cur.payload,
          cur.ev.date,
          undefined,
          minutesToHm(cur.previewStartMin),
          minutesToHm(cur.previewEndMin)
        );
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [Boolean(resizingEvent)]);

  // Auto-scroll Week view to ~7:30 AM so the day opens right on 8 AM – 6 PM like Google Calendar!
  useEffect(() => {
    if (view !== 'week') return;
    const el = weekScrollRef.current;
    if (el) {
      el.scrollTop = Math.max(0, 7.25 * WEEK_HOUR_HEIGHT);
    }
  }, [view]);

  const showToast = (text: string) => {
    setToastMsg(text);
    window.setTimeout(() => setToastMsg((cur) => (cur === text ? '' : cur)), 3200);
  };

  useEffect(() => {
    setMoveStartInput(selectedEvent?.startDate || '');
    setMoveDateInput(selectedEvent?.date || '');
    setMoveTimeInput(selectedEvent?.startTime || '');
    setMoveEndTimeInput(selectedEvent?.endTime || '');
  }, [selectedEvent]);

  const loadData = useCallback(async () => {
    api.tasks().then((r) => setTasks(r.tasks)).catch(() => {});
    api.holidays.list().then((r) => setHolidays(r.holidays)).catch(() => {});
    api.personalNotes.list().then((r) => setPersonalNotes(r.notes)).catch(() => {});
    api.calendarSharing.sharedNotes().then((r) => setSharedNotes(r.sharedNotes)).catch(() => {});
    api.calendarSharing.get().then((r) => {
      setSharingInfo(r);
      setShareDraftUids(r.sharedWithUids);
    }).catch(() => {});
    if (user?.role !== 'hr_manager') {
      api.workflows().then((r) => setWorkflows(r.workflows)).catch(() => {});
      api.projects.calendarEvents().then((r) => setReelUploads(r.events)).catch(() => {});
    }
  }, [user?.role]);

  const shareCandidates = useMemo(() => {
    if (sharingInfo?.availableMembers && sharingInfo.availableMembers.length > 0) {
      return sharingInfo.availableMembers;
    }
    return users
      .filter((u) => {
        if (!u.active || u.uid === user?.uid || u.role === 'client') return false;
        if (user?.role !== 'admin' && u.role === 'admin') return false;
        return true;
      })
      .map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        role: u.role,
        departmentSlug: u.departmentSlug || u.department,
      }));
  }, [sharingInfo?.availableMembers, users, user?.uid, user?.role]);

  const fetchSharingFresh = useCallback(async () => {
    setLoadingShare(true);
    setShareLoadError('');
    try {
      const r = await api.calendarSharing.get();
      setSharingInfo(r);
      setShareDraftUids(r.sharedWithUids);
    } catch (err) {
      setShareLoadError(err instanceof Error ? err.message : 'Unable to sync sharing settings from server.');
    } finally {
      setLoadingShare(false);
    }
  }, []);

  const handleSaveSharing = async () => {
    setSavingShare(true);
    setShareLoadError('');
    try {
      const res = await api.calendarSharing.update(shareDraftUids);
      setSharingInfo((prev) =>
        prev
          ? { ...prev, sharedWithUids: res.sharedWithUids }
          : { sharedWithUids: res.sharedWithUids, sharedWithMe: [], availableMembers: shareCandidates }
      );
      setShowShareModal(false);
      showToast(
        res.sharedWithUids.length > 0
          ? `Calendar shared with ${res.sharedWithUids.length} teammate(s)!`
          : 'Calendar sharing turned off (private).'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save sharing settings.';
      setShareLoadError(msg);
      showToast(msg);
    } finally {
      setSavingShare(false);
    }
  };

  useEffect(() => {
    loadData();
    const unsub = subscribeTaskSync(() => void loadData());
    return () => unsub();
  }, [loadData]);

  const events = useMemo<CalEvent[]>(() => {
    const out: CalEvent[] = [];
    for (const t of tasks) {
      // Only show tasks that were explicitly assigned/created from Calendar.
      if (t.source !== 'calendar') continue;
      out.push({
        id: `t_${t.id}`,
        taskId: t.id,
        assignedByUid: t.assignedByUid,
        assignedByName: t.assignedByName || users.find((u) => u.uid === t.assignedByUid)?.displayName || undefined,
        title: t.title,
        startDate: t.startDate || null,
        date: t.dueDate,
        startTime: t.startTime || null,
        endTime: t.endTime || null,
        category: 'task',
        subtitle: `Task · ${ROLE_META[t.assigneeRole].short}`,
        ownerRole: t.assigneeRole,
        statusLabel: t.status.replace(/_/g, ' '),
        done: t.status === 'completed' || t.status === 'approved',
        priority: t.priority,
        description: t.description,
        color: t.color || null,
      });
    }
    for (const w of workflows) {
      const isShoot = ['pm_requirements', 'production_coord', 'shooting', 'raw_footage_review'].includes(w.stage);
      out.push({
        id: `w_${w.id}`,
        workflowId: w.id,
        title: `${w.clientName}: ${w.title}`,
        date: w.dueDate,
        startTime: w.startTime || null,
        endTime: w.endTime || null,
        category: isShoot ? 'shoot' : 'workflow',
        subtitle: `${w.contentType} · ${w.platform}`,
        ownerRole: w.currentOwnerRole,
        statusLabel: w.stage.replace(/_/g, ' '),
        done: w.stage === 'published' || w.stage === 'reported',
        description: w.description || w.strategyNotes,
        clientName: w.clientName,
        color: w.color || null,
      });
    }
    for (const n of personalNotes) {
      out.push({
        id: `n_${n.id}`,
        noteId: n.id,
        title: n.title,
        startDate: n.startDate || null,
        date: n.date,
        startTime: n.startTime || null,
        endTime: n.endTime || null,
        category: 'note',
        subtitle: 'Private · Only you',
        ownerRole: user?.role || 'jr_gd',
        statusLabel: 'personal note',
        done: false,
        description: n.content,
        color: n.color || '#0f766e',
      });
    }
    for (const sn of sharedNotes) {
      if (hiddenSharedOwners.includes(sn.ownerUid)) continue;
      out.push({
        id: `sn_${sn.id}`,
        sharedFromName: sn.ownerName,
        title: `${sn.ownerName}: ${sn.title}`,
        startDate: sn.startDate || null,
        date: sn.date,
        startTime: sn.startTime || null,
        endTime: sn.endTime || null,
        category: 'shared',
        subtitle: `Shared by ${sn.ownerName} (Read-Only)`,
        ownerRole: sn.ownerRole,
        statusLabel: 'shared calendar',
        done: false,
        description: sn.content,
        color: sn.color || '#4f46e5',
      });
    }
    for (const u of reelUploads) {
      const label = `${u.contentType === 'post' ? 'Post' : 'Reel'} ${String(u.reelNumber).padStart(2, '0')}`;
      out.push({
        id: u.id,
        projectId: u.projectId,
        reelId: u.reelId,
        title: `${u.clientName}: ${label} — ${u.title}`,
        date: u.uploadDate,
        category: 'workflow',
        subtitle: `Floor Plan Upload · ${u.projectName}`,
        ownerRole: u.assignedEmployeeRole || 'sr_dmm',
        statusLabel: u.done ? 'uploaded & done' : u.stage.replace(/_/g, ' '),
        done: u.done,
        description: `Project: ${u.projectName} (${u.projectId})\n${label}: ${u.title}\nScheduled Upload Date: ${u.uploadDate}${u.assignedEmployeeName ? `\nAssigned: ${u.assignedEmployeeName}` : ''}`,
        clientName: u.clientName,
        color: u.done ? '#137333' : '#8430ce',
      });
    }
    for (const h of holidays) {
      out.push({
        id: h.id,
        holidayId: h.id,
        title: `Holiday: ${h.name}`,
        date: h.date,
        category: 'holiday',
        subtitle: 'Company Holiday · Auto Full Day',
        ownerRole: 'hr_manager',
        statusLabel: 'company holiday (full day)',
        done: true,
        description: `${h.name}${h.description ? `\n${h.description}` : ''}\nDeclared by: ${h.declaredByName}\nAutomatically counts as Full Day for all employees (no IN/OUT required).`,
        color: h.color || '#be123c',
      });
    }
    return filter === 'all' ? out : out.filter((e) => e.category === filter);
  }, [tasks, workflows, reelUploads, personalNotes, sharedNotes, holidays, hiddenSharedOwners, filter, user?.role, users]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    const push = (dk: string, ev: CalEvent) => {
      const list = map.get(dk) || [];
      list.push(ev);
      map.set(dk, list);
    };
    for (const ev of events) {
      if (!ev.date) continue;
      if (ev.startDate && ev.startDate < ev.date) {
        let cur = parseDateKey(ev.startDate);
        const end = parseDateKey(ev.date);
        let guard = 0;
        while (cur <= end && guard < 62) {
          push(toDateKey(cur), ev);
          cur = addDays(cur, 1);
          guard += 1;
        }
      } else {
        push(ev.date, ev);
      }
    }
    return map;
  }, [events]);

  // Month grid (42 cells = 6 weeks Sunday..Saturday)
  const monthGrid = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const start = addDays(firstOfMonth, -firstOfMonth.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = addDays(start, i);
      return {
        date: d,
        key: toDateKey(d),
        inMonth: d.getMonth() === month,
        isToday: toDateKey(d) === todayKey,
      };
    });
  }, [cursor, todayKey]);

  // Week days (Sunday..Saturday containing cursor)
  const weekDays = useMemo(() => {
    const start = addDays(cursor, -cursor.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      return { date: d, key: toDateKey(d), isToday: toDateKey(d) === todayKey };
    });
  }, [cursor, todayKey]);

  const headerTitle = useMemo(() => {
    if (view === 'month' || view === 'agenda') {
      return cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    if (view === 'week') {
      const start = weekDays[0].date;
      const end = weekDays[6].date;
      if (start.getMonth() === end.getMonth()) {
        return `${start.toLocaleDateString('en-US', { month: 'long' })} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`;
      }
      return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    return cursor.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }, [view, cursor, weekDays]);

  const stepPeriod = (dir: -1 | 1) => {
    const next = new Date(cursor);
    if (view === 'month' || view === 'agenda') next.setMonth(next.getMonth() + dir);
    else if (view === 'week') next.setDate(next.getDate() + dir * 7);
    else next.setDate(next.getDate() + dir);
    setCursor(next);
  };

  const canCreate = Boolean(
    user && ['admin', 'sr_pm', 'jr_pm', 'sr_dmm', 'jr_dmm', 'sr_gd', 'sr_ve', 'sr_vg', 'hr_manager'].includes(user.role)
  );

  const assignableUsers = useMemo(() => {
    if (!user) return [];
    const deptOf = (u: { role: string; departmentSlug?: string; department: string }) => {
      if (u.departmentSlug) return u.departmentSlug;
      if (u.role === 'sr_dmm' || u.role === 'jr_dmm') return 'social_media_marketing';
      if (u.role === 'sr_gd' || u.role === 'jr_gd') return 'graphic_design';
      if (u.role === 'sr_ve' || u.role === 'jr_ve') return 'video_editing';
      if (u.role === 'sr_vg' || u.role === 'jr_vg') return 'videography';
      if (u.role === 'sr_pm' || u.role === 'jr_pm') return 'project_management';
      if (u.role === 'hr_manager') return 'hr';
      return u.department;
    };
    const myDept = deptOf(user);
    const list = users.filter((u) => {
      if (u.role === 'client') return false;
      if (user.role === 'admin') return true;
      // Employees cannot assign tasks to Admin or themselves (HR keeps HR internal tracking)
      if (u.role === 'admin') return false;
      if (u.uid === user.uid && user.role !== 'hr_manager') return false;
      if (u.role === 'hr_manager' || u.department === 'hr' || u.departmentSlug === 'hr') {
        return user.role === 'hr_manager';
      }
      if (user.role === 'hr_manager') return false;
      if (u.role === 'jr_pm' && user.role !== 'sr_pm') return false;
      if (user.role === 'sr_pm' || user.role === 'jr_pm' || user.role === 'sr_dmm' || user.role === 'jr_dmm') return true;
      return deptOf(u) === myDept;
    });
    return list;
  }, [users, user]);

  useEffect(() => {
    if (assignableUsers.length > 0 && !assignableUsers.some((u) => u.uid === createAssignee)) {
      setCreateAssignee(assignableUsers[0].uid);
    }
  }, [assignableUsers, createAssignee]);

  const openQuickCreate = (dateKey?: string, kind: 'task' | 'note' = 'task', defaultTime = '') => {
    const baseDate = dateKey || toDateKey(cursor);
    setCreateKind(kind === 'task' && !canCreate ? 'note' : kind);
    setCreateStartDate(baseDate);
    setCreateDate(baseDate);
    setCreateTime(defaultTime);
    const startM = timeToMinutes(defaultTime);
    setCreateEndTime(startM !== null ? minutesToHm(Math.min(1439, startM + 60)) : '');
    setCreateTitle('');
    setCreateDesc('');
    setCreateColor(kind === 'note' ? '#0f766e' : '#1a73e8');
    setCreateError('');
    setShowCreate(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim()) return;
    if (createStartDate && createDate < createStartDate) {
      setCreateError('Deadline Date cannot be earlier than Start Date.');
      return;
    }
    if (createTime && createEndTime && createDate === (createStartDate || createDate) && createEndTime < createTime) {
      setCreateError('End Time cannot be earlier than Start Time.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      if (createKind === 'note') {
        const res = await api.personalNotes.create({
          title: createTitle.trim(),
          content: createDesc.trim(),
          startDate: createStartDate || null,
          date: createDate,
          startTime: createTime || null,
          endTime: createEndTime || null,
          color: createColor || '#0f766e',
        });
        setPersonalNotes((prev) => [...prev, res.note]);
        setShowCreate(false);
        showToast('Private personal note saved!');
      } else {
        await api.createTask({
          title: createTitle.trim(),
          description: createDesc.trim() || 'Scheduled via Calendar',
          assigneeUid: createAssignee || user!.uid,
          priority: createPriority,
          startDate: createStartDate || null,
          dueDate: createDate,
          startTime: createTime || null,
          endTime: createEndTime || null,
          color: createColor || null,
          source: 'calendar',
        });
        setShowCreate(false);
        broadcastTaskSync();
        await loadData();
        const rangeText = createStartDate && createStartDate !== createDate
          ? `${createStartDate} → ${createDate}`
          : createDate;
        const timeText = createTime
          ? ` · ${formatTime12(createTime)}${createEndTime ? ` – ${formatTime12(createEndTime)}` : ''}`
          : createEndTime
            ? ` · until ${formatTime12(createEndTime)}`
            : '';
        showToast(`Task added (${rangeText}${timeText})`);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setCreating(false);
    }
  };

  const canReschedule = Boolean(user && user.role !== 'client');

  const canDeleteEvent = (ev: CalEvent): boolean => {
    if (!user) return false;
    if (ev.noteId) return true; // Only the owner ever receives their personal notes
    if (user.role === 'admin') return Boolean(ev.taskId || ev.workflowId);
    if (ev.workflowId && (user.role === 'sr_pm' || user.role === 'jr_pm')) return true;
    return Boolean(ev.taskId && ev.assignedByUid === user.uid);
  };

  const handleMarkReelUploadDone = async (ev: CalEvent) => {
    if (!ev.projectId || !ev.reelId || ev.done || !canMarkReelDone) return;
    setMarkingReelDone(true);
    try {
      const res = await api.projects.uploadDone(ev.projectId, ev.reelId);
      setReelUploads((prev) =>
        prev.map((u) => (u.reelId === ev.reelId ? { ...u, done: true, stage: 'completed' } : u))
      );
      setSelectedEvent((cur) =>
        cur && cur.reelId === ev.reelId
          ? { ...cur, done: true, statusLabel: 'uploaded & done', color: '#137333' }
          : cur
      );
      broadcastTaskSync();
      const doneCnt = res.project.stats?.completedReels;
      const totCnt = res.project.totalReels;
      showToast(
        res.autoCompleted
          ? `All ${totCnt}/${totCnt} uploaded! Project "${res.project.name}" automatically COMPLETED!`
          : `Marked Uploaded & Done! Project progress updated${doneCnt !== undefined ? ` (${doneCnt}/${totCnt})` : ''}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not mark reel as uploaded.');
    } finally {
      setMarkingReelDone(false);
    }
  };

  const openCreateHolidayModal = () => {
    setEditingHolidayId(null);
    setHolidayDate(todayKey);
    setHolidayName('');
    setHolidayDesc('');
    setHolidayColor('#be123c');
    setShowHolidayModal(true);
  };

  const openEditHolidayModal = (holidayId: string) => {
    const h = holidays.find((x) => x.id === holidayId);
    if (!h) return;
    setEditingHolidayId(h.id);
    setHolidayDate(h.date);
    setHolidayName(h.name);
    setHolidayDesc(h.description || '');
    setHolidayColor(h.color || '#be123c');
    setSelectedEvent(null);
    setShowHolidayModal(true);
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holidayDate || holidayName.trim().length < 2) {
      showToast('Please enter holiday date and name.');
      return;
    }
    setSavingHoliday(true);
    try {
      if (editingHolidayId) {
        const res = await api.holidays.update(editingHolidayId, {
          date: holidayDate,
          name: holidayName.trim(),
          description: holidayDesc.trim() || null,
          color: holidayColor || '#be123c',
        });
        setHolidays((prev) =>
          [...prev.filter((h) => h.id !== editingHolidayId && h.id !== res.holiday.id), res.holiday].sort((a, b) =>
            a.date.localeCompare(b.date)
          )
        );
        setShowHolidayModal(false);
        setEditingHolidayId(null);
        broadcastTaskSync();
        showToast(`Holiday updated: "${res.holiday.name}" (${res.holiday.date})`);
      } else {
        const res = await api.holidays.create({
          date: holidayDate,
          name: holidayName.trim(),
          description: holidayDesc.trim() || undefined,
          color: holidayColor || '#be123c',
        });
        setHolidays((prev) => [...prev.filter((h) => h.id !== res.holiday.id), res.holiday].sort((a, b) => a.date.localeCompare(b.date)));
        setShowHolidayModal(false);
        setHolidayName('');
        setHolidayDesc('');
        broadcastTaskSync();
        showToast(`Holiday "${res.holiday.name}" declared (${res.holiday.date}) — Auto Full Day for all!`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save holiday.');
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleUpdateHolidayColor = async (holidayId: string, color: string) => {
    if (!canDeclareHoliday) return;
    setHolidays((prev) => prev.map((h) => (h.id === holidayId ? { ...h, color } : h)));
    setSelectedEvent((cur) => (cur && cur.holidayId === holidayId ? { ...cur, color } : cur));
    try {
      await api.holidays.update(holidayId, { color });
      showToast('Holiday colour updated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update holiday colour.');
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    if (!canDeclareHoliday) return;
    if (!window.confirm('Remove this company holiday?')) return;
    setDeletingEvent(true);
    try {
      await api.holidays.remove(holidayId);
      setHolidays((prev) => prev.filter((h) => h.id !== holidayId));
      setSelectedEvent(null);
      broadcastTaskSync();
      showToast('Holiday removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove holiday.');
    } finally {
      setDeletingEvent(false);
    }
  };

  const handleDeleteEvent = async (ev: CalEvent) => {
    if (!canDeleteEvent(ev)) return;
    const label = ev.noteId
      ? 'personal note'
      : ev.taskId
        ? 'task'
        : ev.category === 'shoot'
          ? 'shoot item'
          : 'content/workflow item';
    const confirmed = window.confirm(
      `Delete "${ev.title}"?\n\nThis will permanently remove this ${label} from your calendar.`
    );
    if (!confirmed) return;
    setDeletingEvent(true);
    try {
      if (ev.noteId) {
        await api.personalNotes.remove(ev.noteId);
        setPersonalNotes((prev) => prev.filter((n) => n.id !== ev.noteId));
      } else if (ev.taskId) {
        await api.deleteTask(ev.taskId);
        setTasks((prev) => prev.filter((t) => t.id !== ev.taskId));
        broadcastTaskSync();
      } else if (ev.workflowId) {
        await api.deleteWorkflow(ev.workflowId);
        setWorkflows((prev) => prev.filter((w) => w.id !== ev.workflowId));
        broadcastTaskSync();
      }
      setSelectedEvent(null);
      showToast(`Deleted "${ev.title}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setDeletingEvent(false);
    }
  };

  const parseDragPayload = (raw: string): DragPayload | null => {
    if (!raw) return draggingItem;
    try {
      const parsed = JSON.parse(raw) as Partial<DragPayload>;
      if ((parsed.kind === 'task' || parsed.kind === 'workflow' || parsed.kind === 'note') && typeof parsed.id === 'string' && parsed.id) {
        return { kind: parsed.kind, id: parsed.id };
      }
    } catch {
      // Fallback for plain string task id
      return { kind: 'task', id: raw };
    }
    return draggingItem;
  };

  const handleRescheduleItem = async (
    payload: DragPayload,
    newDate: string,
    explicitStartDate?: string | null,
    explicitStartTime?: string | null,
    explicitEndTime?: string | null
  ) => {
    if (payload.kind === 'note') {
      const existingNote = personalNotes.find((n) => n.id === payload.id);
      if (!existingNote) return;
      let nextStart: string | null | undefined = explicitStartDate;
      if (explicitStartDate === undefined) {
        if (existingNote.startDate && existingNote.date && existingNote.date !== newDate) {
          const deltaDays = Math.round(
            (parseDateKey(newDate).getTime() - parseDateKey(existingNote.date).getTime()) / 86400000
          );
          nextStart = toDateKey(addDays(parseDateKey(existingNote.startDate), deltaDays));
        } else {
          nextStart = existingNote.startDate ?? null;
        }
      }
      const nextTime = explicitStartTime !== undefined ? explicitStartTime : existingNote.startTime ?? null;
      const nextEndTime = explicitEndTime !== undefined ? explicitEndTime : existingNote.endTime ?? null;
      if (nextStart && newDate < nextStart) {
        showToast('Deadline Date cannot be earlier than Start Date.');
        return;
      }
      if (nextTime && nextEndTime && (nextStart || newDate) === newDate && nextEndTime < nextTime) {
        showToast('End Time cannot be earlier than Start Time.');
        return;
      }
      if (
        existingNote.date === newDate &&
        (existingNote.startDate ?? null) === (nextStart ?? null) &&
        (existingNote.startTime ?? null) === (nextTime ?? null) &&
        (existingNote.endTime ?? null) === (nextEndTime ?? null)
      ) {
        return;
      }
      setPersonalNotes((prev) =>
        prev.map((n) =>
          n.id === payload.id
            ? { ...n, startDate: nextStart ?? null, date: newDate, startTime: nextTime, endTime: nextEndTime }
            : n
        )
      );
      try {
        await api.personalNotes.update(payload.id, {
          startDate: nextStart ?? null,
          date: newDate,
          startTime: nextTime,
          endTime: nextEndTime,
        });
        const label = nextStart && nextStart !== newDate ? `${nextStart} → ${newDate}` : newDate;
        showToast(`Moved note "${existingNote.title}" → ${label}${nextTime ? ` @ ${formatTime12(nextTime)}${nextEndTime ? ` – ${formatTime12(nextEndTime)}` : ''}` : ''}`);
        setSelectedEvent((cur) =>
          cur && cur.noteId === payload.id
            ? { ...cur, startDate: nextStart ?? null, date: newDate, startTime: nextTime, endTime: nextEndTime }
            : cur
        );
      } catch (err) {
        setPersonalNotes((prev) => prev.map((n) => (n.id === payload.id ? existingNote : n)));
        showToast(err instanceof Error ? err.message : 'Could not move personal note.');
      }
      return;
    }
    if (payload.kind === 'task') {
      const existing = tasks.find((t) => t.id === payload.id);
      if (!existing) return;
      let nextStart: string | null | undefined = explicitStartDate;
      if (explicitStartDate === undefined) {
        if (existing.startDate && existing.dueDate && existing.dueDate !== newDate) {
          const deltaDays = Math.round(
            (parseDateKey(newDate).getTime() - parseDateKey(existing.dueDate).getTime()) / 86400000
          );
          nextStart = toDateKey(addDays(parseDateKey(existing.startDate), deltaDays));
        } else {
          nextStart = existing.startDate ?? null;
        }
      }
      const nextTime = explicitStartTime !== undefined ? explicitStartTime : existing.startTime ?? null;
      const nextEndTime = explicitEndTime !== undefined ? explicitEndTime : existing.endTime ?? null;
      if (nextStart && newDate < nextStart) {
        showToast('Deadline Date cannot be earlier than Start Date.');
        return;
      }
      if (nextTime && nextEndTime && (nextStart || newDate) === newDate && nextEndTime < nextTime) {
        showToast('End Time cannot be earlier than Start Time.');
        return;
      }
      if (
        existing.dueDate === newDate &&
        (existing.startDate ?? null) === (nextStart ?? null) &&
        (existing.startTime ?? null) === (nextTime ?? null) &&
        (existing.endTime ?? null) === (nextEndTime ?? null)
      ) {
        return;
      }
      setTasks((prev) =>
        prev.map((t) =>
          t.id === payload.id
            ? { ...t, startDate: nextStart ?? null, dueDate: newDate, startTime: nextTime, endTime: nextEndTime }
            : t
        )
      );
      try {
        await api.rescheduleTask(payload.id, {
          startDate: nextStart ?? null,
          dueDate: newDate,
          startTime: nextTime,
          endTime: nextEndTime,
        });
        const label = nextStart && nextStart !== newDate ? `${nextStart} → ${newDate}` : newDate;
        showToast(`Moved "${existing.title}" → ${label}${nextTime ? ` @ ${formatTime12(nextTime)}${nextEndTime ? ` – ${formatTime12(nextEndTime)}` : ''}` : ''}`);
        setSelectedEvent((cur) =>
          cur && cur.taskId === payload.id
            ? { ...cur, startDate: nextStart ?? null, date: newDate, startTime: nextTime, endTime: nextEndTime }
            : cur
        );
      } catch (err) {
        setTasks((prev) => prev.map((t) => (t.id === payload.id ? existing : t)));
        showToast(err instanceof Error ? err.message : 'Could not move task.');
      }
      return;
    }

    const existingWf = workflows.find((w) => w.id === payload.id);
    if (!existingWf) return;
    const nextTime = explicitStartTime !== undefined ? explicitStartTime : existingWf.startTime ?? null;
    const nextEndTime = explicitEndTime !== undefined ? explicitEndTime : existingWf.endTime ?? null;
    if (nextTime && nextEndTime && nextEndTime < nextTime) {
      showToast('End Time cannot be earlier than Start Time.');
      return;
    }
    if (
      existingWf.dueDate === newDate &&
      (existingWf.startTime ?? null) === (nextTime ?? null) &&
      (existingWf.endTime ?? null) === (nextEndTime ?? null)
    ) {
      return;
    }
    setWorkflows((prev) =>
      prev.map((w) => (w.id === payload.id ? { ...w, dueDate: newDate, startTime: nextTime, endTime: nextEndTime } : w))
    );
    try {
      await api.rescheduleWorkflow(payload.id, { dueDate: newDate, startTime: nextTime, endTime: nextEndTime });
      showToast(`Moved "${existingWf.clientName}: ${existingWf.title}" → ${newDate}${nextTime ? ` @ ${formatTime12(nextTime)}${nextEndTime ? ` – ${formatTime12(nextEndTime)}` : ''}` : ''}`);
      setSelectedEvent((cur) =>
        cur && cur.workflowId === payload.id ? { ...cur, date: newDate, startTime: nextTime, endTime: nextEndTime } : cur
      );
    } catch (err) {
      setWorkflows((prev) => prev.map((w) => (w.id === payload.id ? existingWf : w)));
      showToast(err instanceof Error ? err.message : 'Could not move item.');
    }
  };

  const handleUpdateEventColor = async (ev: CalEvent, color: string | null) => {
    if (ev.noteId) {
      const existingNote = personalNotes.find((n) => n.id === ev.noteId);
      if (!existingNote) return;
      const nextColor = color || '#0f766e';
      setPersonalNotes((prev) => prev.map((n) => (n.id === ev.noteId ? { ...n, color: nextColor } : n)));
      setSelectedEvent((cur) => (cur && cur.noteId === ev.noteId ? { ...cur, color: nextColor } : cur));
      try {
        await api.personalNotes.update(ev.noteId, { color: nextColor });
        showToast('Personal note colour updated!');
      } catch (err) {
        setPersonalNotes((prev) => prev.map((n) => (n.id === ev.noteId ? existingNote : n)));
        showToast(err instanceof Error ? err.message : 'Could not update note colour.');
      }
      return;
    }
    if (ev.taskId) {
      const existing = tasks.find((t) => t.id === ev.taskId);
      if (!existing) return;
      setTasks((prev) => prev.map((t) => (t.id === ev.taskId ? { ...t, color } : t)));
      setSelectedEvent((cur) => (cur && cur.taskId === ev.taskId ? { ...cur, color } : cur));
      try {
        await api.rescheduleTask(ev.taskId, { color });
        showToast(color ? 'Custom colour updated!' : 'Reset to default colour.');
      } catch (err) {
        setTasks((prev) => prev.map((t) => (t.id === ev.taskId ? existing : t)));
        showToast(err instanceof Error ? err.message : 'Could not update colour.');
      }
      return;
    }
    if (ev.workflowId) {
      const existingWf = workflows.find((w) => w.id === ev.workflowId);
      if (!existingWf) return;
      setWorkflows((prev) => prev.map((w) => (w.id === ev.workflowId ? { ...w, color } : w)));
      setSelectedEvent((cur) => (cur && cur.workflowId === ev.workflowId ? { ...cur, color } : cur));
      try {
        await api.rescheduleWorkflow(ev.workflowId, { color });
        showToast(color ? 'Custom colour updated!' : 'Reset to default colour.');
      } catch (err) {
        setWorkflows((prev) => prev.map((w) => (w.id === ev.workflowId ? existingWf : w)));
        showToast(err instanceof Error ? err.message : 'Could not update colour.');
      }
    }
  };

  const agendaGroups = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    const ym = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    for (const ev of events) {
      if (!ev.date.startsWith(ym)) continue;
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [events, cursor]);

  const dayKey = toDateKey(cursor);
  const dayEvents = eventsByDate.get(dayKey) || [];

  const todayCount = (eventsByDate.get(todayKey) || []).length;
  const monthPrefix = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
  const monthEventCount = events.filter((e) => e.date.startsWith(monthPrefix)).length;
  const privateNotesCount = personalNotes.length;
  const sharedEventsCount = sharedNotes.filter((sn) => !hiddenSharedOwners.includes(sn.ownerUid)).length;

  return (
    <div className="flex min-h-[calc(100vh-110px)] flex-col overflow-hidden rounded-[20px] border border-[#e3e8ef] bg-white shadow-[0_12px_36px_rgba(15,23,42,0.06)]">
      {/* Subtle Top Studio Accent Strip */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#1b2936] via-[#1a73e8] to-[#0f766e]" />

      {/* Aesthetic Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8edf3] bg-white px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => openQuickCreate(todayKey, canCreate ? 'task' : 'note')}
            className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#1a73e8] to-[#2563eb] px-4 py-2 text-xs font-bold text-white shadow-sm shadow-blue-500/25 transition hover:brightness-105 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" /> Create
          </button>
          <button
            type="button"
            onClick={() => setCursor(new Date())}
            className="rounded-full border border-[#dce3ec] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#334656] transition hover:bg-[#f4f7fb]"
          >
            Today
          </button>
          <div className="flex items-center gap-0.5 rounded-full border border-[#e8edf3] bg-[#f8fafc] p-0.5">
            <button
              type="button"
              aria-label="Previous"
              onClick={() => stepPeriod(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#4c5e6d] transition hover:bg-white hover:text-[#16232e] hover:shadow-sm"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => stepPeriod(1)}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#4c5e6d] transition hover:bg-white hover:text-[#16232e] hover:shadow-sm"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h2 className="text-[18px] font-extrabold tracking-tight text-[#16232e] sm:text-[21px]">
            {headerTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canDeclareHoliday && (
            <button
              type="button"
              onClick={openCreateHolidayModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
            >
              <Plus className="h-3.5 w-3.5" /> Holiday
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShareDraftUids(sharingInfo?.sharedWithUids || []);
              setShareSearch('');
              setShowShareModal(true);
              void fetchSharingFresh();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-1.5 text-xs font-bold text-[#3730a3] transition hover:bg-[#e0e7ff]"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share</span>
            {(sharingInfo?.sharedWithUids.length || 0) > 0 && (
              <span className="rounded-full bg-[#4f46e5] px-1.5 py-0.5 text-[10px] font-bold text-white">
                {sharingInfo!.sharedWithUids.length}
              </span>
            )}
          </button>

          {/* Sleek View Switcher */}
          <div className="inline-flex rounded-full border border-[#dce3ec] bg-[#f4f7fb] p-0.5">
            {(['month', 'week', 'day', 'agenda'] as CalView[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded-full px-3.5 py-1 text-xs font-bold capitalize transition ${
                  view === v
                    ? 'bg-[#1b2936] text-white shadow-sm'
                    : 'text-[#4c5e6d] hover:text-[#16232e]'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Aesthetic Filter + Live Stats Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#edf1f5] bg-[#fafbfd] px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['all', 'All', 'bg-[#334656]'],
            ['task', 'Tasks', 'bg-[#1a73e8]'],
            ['workflow', 'Content', 'bg-[#8430ce]'],
            ['shoot', 'Shoots', 'bg-[#f29900]'],
            ['note', 'Notes', 'bg-[#0f766e]'],
            ['shared', 'Shared', 'bg-[#4f46e5]'],
            ['holiday', 'Holidays', 'bg-rose-600'],
          ] as const).map(([key, label, dotCls]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  active
                    ? 'border-[#1b2936] bg-[#1b2936] text-white shadow-sm'
                    : 'border-[#e2e8f0] bg-white text-[#4c5e6d] hover:border-[#cbd5e1] hover:text-[#16232e]'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-white' : dotCls}`} />
                {label}
              </button>
            );
          })}
        </div>

        <div className="hidden items-center gap-2 text-[11px] font-semibold text-[#5e707f] md:flex">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#1a73e8]" />
            Today: <strong className="text-[#16232e]">{todayCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5">
            This Month: <strong className="text-[#16232e]">{monthEventCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cceee9] bg-[#f0fdfa] px-2.5 py-0.5 text-[#0f766e]">
            Notes: <strong>{privateNotesCount}</strong>
          </span>
          {sharedEventsCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6dcfe] bg-[#eef2ff] px-2.5 py-0.5 text-[#3730a3]">
              Shared: <strong>{sharedEventsCount}</strong>
            </span>
          )}
        </div>
      </div>

      {/* MONTH VIEW (Full-Screen 7x6 Google Calendar Grid) */}
      {view === 'month' && (
        <div className="flex flex-1 flex-col overflow-x-auto">
          <div className="min-w-[760px] flex-1 flex flex-col">
            <div className="grid grid-cols-7 border-b border-[#e8edf3] bg-white">
              {WEEKDAYS.map((wd, idx) => (
                <div
                  key={wd}
                  className={`border-r border-[#eef2f6] py-2.5 text-center text-[10.5px] font-extrabold tracking-[0.14em] last:border-r-0 ${
                    idx === 0 || idx === 6 ? 'bg-[#fafbfd] text-[#94a3b8]' : 'text-[#64748b]'
                  }`}
                >
                  {wd}
                </div>
              ))}
            </div>
            <div className="grid flex-1 grid-cols-7 grid-rows-6">
              {monthGrid.map((cell) => {
                const list = eventsByDate.get(cell.key) || [];
                const visible = list.slice(0, 3);
                const extra = list.length - visible.length;
                const isDropTarget = dragOverDate === cell.key;
                const isWeekend = cell.date.getDay() === 0 || cell.date.getDay() === 6;
                return (
                  <div
                    key={cell.key}
                    onClick={() => setDayModalKey(cell.key)}
                    onDragOver={(e) => {
                      if (!draggingItem) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverDate !== cell.key) setDragOverDate(cell.key);
                    }}
                    onDragLeave={() => {
                      if (dragOverDate === cell.key) setDragOverDate(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const payload = parseDragPayload(e.dataTransfer.getData('text/plain'));
                      setDragOverDate(null);
                      setDraggingItem(null);
                      if (payload) void handleRescheduleItem(payload, cell.key);
                    }}
                    className={`flex min-h-[112px] cursor-pointer flex-col border-b border-r border-[#eef2f6] p-2 transition hover:bg-[#f4f8ff] ${
                      isDropTarget
                        ? 'ring-2 ring-inset ring-[#1a73e8] bg-[#e8f0fe]/70'
                        : cell.isToday
                          ? 'bg-[#f4f8ff]/45'
                          : cell.inMonth
                            ? isWeekend
                              ? 'bg-[#fafbfd]'
                              : 'bg-white'
                            : 'bg-[#f8fafc]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 text-[11.5px] font-bold transition ${
                          cell.isToday
                            ? 'bg-gradient-to-br from-[#1a73e8] to-[#2563eb] text-white shadow-sm shadow-blue-500/30'
                            : cell.inMonth
                              ? 'text-[#334155]'
                              : 'text-[#cbd5e1]'
                        }`}
                      >
                        {cell.date.getDate() === 1
                          ? cell.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                          : cell.date.getDate()}
                      </span>
                      {list.length > 0 && (
                        <span className="rounded-full bg-[#eef2f6] px-1.5 py-0.5 text-[9.5px] font-bold text-[#64748b]">
                          {list.length}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {visible.map((ev) => {
                        const st = eventPillStyle(ev);
                        const customStyle = customEventInlineStyle(ev.color);
                        const payload: DragPayload | null = ev.noteId
                          ? { kind: 'note', id: ev.noteId }
                          : ev.taskId
                            ? { kind: 'task', id: ev.taskId }
                            : ev.workflowId
                              ? { kind: 'workflow', id: ev.workflowId }
                              : null;
                        const isDraggable = Boolean(ev.noteId) || (canReschedule && Boolean(payload));
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            draggable={isDraggable}
                            onDragStart={(e) => {
                              if (!payload || !isDraggable) return;
                              setDraggingItem(payload);
                              e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggingItem(null);
                              setDragOverDate(null);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEvent(ev);
                            }}
                            style={
                              customStyle
                                ? { ...customStyle, borderLeftWidth: '3px', borderLeftColor: ev.color || undefined }
                                : undefined
                            }
                            title={
                              isDraggable
                                ? `${ev.startTime ? `${formatTime12(ev.startTime)}${ev.endTime ? ` – ${formatTime12(ev.endTime)}` : ''} · ` : ''}${ev.title} — Drag to reschedule`
                                : ev.title
                            }
                            className={`flex w-full items-center gap-1.5 truncate rounded-lg border border-l-[3px] px-2 py-1 text-left text-[11px] font-semibold transition hover:-translate-y-[0.5px] hover:shadow-sm ${
                              isDraggable ? 'cursor-grab active:cursor-grabbing' : ''
                            } ${customStyle ? '' : st.pill}`}
                          >
                            <span
                              style={ev.color ? { backgroundColor: ev.color } : undefined}
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${ev.color ? '' : st.dot}`}
                            />
                            {ev.startTime && (
                              <span className="shrink-0 text-[9.5px] font-bold opacity-75">
                                {formatTime12(ev.startTime).replace(':00 ', '')}
                              </span>
                            )}
                            <span className="truncate">{ev.title}</span>
                          </button>
                        );
                      })}
                      {extra > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDayModalKey(cell.key);
                          }}
                          className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold text-[#1a73e8] hover:bg-[#e8f0fe]"
                        >
                          +{extra} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* WEEK VIEW (Google Calendar Continuous Proportional Timeline + Horizontal Side Scroll) */}
      {view === 'week' && (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* Quick side-scroll buttons for mouse users */}
          <div className="flex items-center justify-between border-b border-[#e8eaed] bg-[#fafbfc] px-3 py-1.5 text-[10.5px] text-[#70757a] dark:border-[#223241] dark:bg-[#101a24] dark:text-[#94a3b8]">
            <span>Tip: Scroll sideways or use arrows to browse Sun – Sat</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => weekScrollRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
                title="Scroll left"
                aria-label="Scroll week left"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#dce3e9] bg-white text-[#334155] transition hover:bg-[#e8f0fe] hover:text-[#1a73e8] dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#e2e8f0] dark:hover:bg-[#24384c]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => weekScrollRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
                title="Scroll right"
                aria-label="Scroll week right"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#dce3e9] bg-white text-[#334155] transition hover:bg-[#e8f0fe] hover:text-[#1a73e8] dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#e2e8f0] dark:hover:bg-[#24384c]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div ref={weekScrollRef} className="flex-1 overflow-x-auto overflow-y-auto max-h-[700px]">
            <div className="min-w-[1464px]">
              {/* Sticky Day Headers + Sticky IST Corner */}
              <div className="sticky top-0 z-30 grid grid-cols-[64px_repeat(7,minmax(200px,1fr))] border-b border-[#dadce0] bg-white dark:border-[#2a3b4c] dark:bg-[#131f2a]">
                <div className="sticky left-0 z-40 flex items-end justify-end border-r border-[#e8eaed] bg-white pb-2 pr-2 text-[10px] font-semibold tracking-wide text-[#70757a] dark:border-[#223241] dark:bg-[#131f2a] dark:text-[#94a3b8]">
                  IST
                </div>
                {weekDays.map((wd) => (
                  <div
                    key={wd.key}
                    onClick={() => {
                      setCursor(wd.date);
                      setView('day');
                    }}
                    className="cursor-pointer border-r border-[#e8eaed] py-2.5 text-center last:border-r-0 hover:bg-[#f8fbff] dark:border-[#223241] dark:hover:bg-[#1b2b3a]"
                  >
                    <div
                      className={`text-[10.5px] font-semibold tracking-wider ${
                        wd.isToday ? 'text-[#1a73e8] dark:text-[#93c5fd]' : 'text-[#70757a] dark:text-[#94a3b8]'
                      }`}
                    >
                      {WEEKDAYS[wd.date.getDay()]}
                    </div>
                    <div
                      className={`mx-auto mt-1 flex h-10 w-10 items-center justify-center rounded-full text-[20px] font-semibold transition ${
                        wd.isToday
                          ? 'bg-[#1a73e8] text-white shadow-sm dark:bg-[#93c5fd] dark:text-[#0f172a]'
                          : 'text-[#334155] dark:text-[#e2e8f0]'
                      }`}
                    >
                      {wd.date.getDate()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Sticky All-Day / Holidays Strip */}
              <div className="sticky top-[78px] z-20 grid grid-cols-[64px_repeat(7,minmax(200px,1fr))] border-b border-[#dadce0] bg-[#fafbfc] dark:border-[#2a3b4c] dark:bg-[#101a24]">
                <div className="sticky left-0 z-30 flex items-center justify-end border-r border-[#e8eaed] bg-[#fafbfc] pr-2 text-[9.5px] font-semibold text-[#70757a] dark:border-[#223241] dark:bg-[#101a24] dark:text-[#94a3b8]">
                  ALL DAY
                </div>
                {weekDays.map((wd) => {
                  const list = (eventsByDate.get(wd.key) || []).filter(
                    (ev) => timeToMinutes(ev.startTime) === null
                  );
                  const isDropTarget = dragOverDate === wd.key && !dragOverSlot;
                  return (
                    <div
                      key={wd.key}
                      onDragOver={(e) => {
                        if (!draggingItem) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverSlot) setDragOverSlot(null);
                        if (dragOverDate !== wd.key) setDragOverDate(wd.key);
                      }}
                      onDragLeave={() => {
                        if (dragOverDate === wd.key) setDragOverDate(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const payload = parseDragPayload(e.dataTransfer.getData('text/plain'));
                        setDragOverDate(null);
                        setDragOverSlot(null);
                        setDraggingItem(null);
                        if (payload) void handleRescheduleItem(payload, wd.key, undefined, null, null);
                      }}
                      className={`min-h-[34px] space-y-1 border-r border-[#e8eaed] p-1 last:border-r-0 transition dark:border-[#223241] ${
                        isDropTarget ? 'ring-2 ring-inset ring-[#1a73e8] bg-[#e8f0fe]/60 dark:bg-[#1e3a5f]/50' : ''
                      }`}
                    >
                      {list.map((ev) => {
                        const isHoliday = Boolean(ev.holidayId);
                        const bg = ev.color || (isHoliday ? '#16a34a' : ev.noteId ? '#0f766e' : ev.sharedFromName ? '#4f46e5' : '#3b82f6');
                        const textDark = isLightHex(bg);
                        const payload: DragPayload | null = ev.noteId
                          ? { kind: 'note', id: ev.noteId }
                          : ev.taskId
                            ? { kind: 'task', id: ev.taskId }
                            : ev.workflowId
                              ? { kind: 'workflow', id: ev.workflowId }
                              : null;
                        const isDraggable = Boolean(ev.noteId) || (canReschedule && Boolean(payload));
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            draggable={isDraggable}
                            onDragStart={(e) => {
                              if (!payload || !isDraggable) return;
                              setDraggingItem(payload);
                              e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggingItem(null);
                              setDragOverDate(null);
                              setDragOverSlot(null);
                            }}
                            onClick={() => setSelectedEvent(ev)}
                            style={{ backgroundColor: bg, color: textDark ? '#0f172a' : '#ffffff' }}
                            title={isDraggable ? `${ev.title} — Drag into any time slot or date` : ev.title}
                            className={`flex w-full items-center truncate rounded-md px-2 py-0.5 text-left text-[11px] font-semibold shadow-sm transition hover:brightness-95 ${
                              isDraggable ? 'cursor-grab active:cursor-grabbing' : ''
                            }`}
                          >
                            <span className="truncate">{ev.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {/* Continuous 24-Hour Grid with Proportional Floating Event Blocks + Live Red Line */}
              <div
                className="relative grid grid-cols-[64px_repeat(7,minmax(200px,1fr))]"
                style={{ height: WEEK_HOURS.length * WEEK_HOUR_HEIGHT }}
              >
                {/* Sticky Left Time Axis */}
                <div className="sticky left-0 z-[25] border-r border-[#e8eaed] bg-white dark:border-[#223241] dark:bg-[#131f2a]">
                  {WEEK_HOURS.map((hr) => (
                    <div
                      key={hr}
                      style={{ top: hr * WEEK_HOUR_HEIGHT, height: WEEK_HOUR_HEIGHT }}
                      className="absolute left-0 right-0 flex items-start justify-end pr-2 text-[10px] font-medium text-[#70757a] dark:text-[#94a3b8]"
                    >
                      {hr > 0 && (
                        <span className="-translate-y-2 select-none">
                          {hr === 12 ? '12 PM' : hr > 12 ? `${hr - 12} PM` : `${hr} AM`}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {/* 7 Day Columns */}
                {weekDays.map((wd) => {
                  const dayTimedEvents = layoutWeekDayEvents(eventsByDate.get(wd.key) || []);
                  const nowTopPx = (nowIstMinutes / 60) * WEEK_HOUR_HEIGHT;
                  return (
                    <div
                      key={wd.key}
                      className={`relative border-r border-[#e8eaed] last:border-r-0 dark:border-[#223241] ${
                        wd.isToday ? 'bg-[#f8fbff]/40 dark:bg-[#1e3a5f]/10' : ''
                      }`}
                    >
                      {/* Background Drop/Click Hour Slots */}
                      {WEEK_HOURS.map((hr) => {
                        const hrStr = `${String(hr).padStart(2, '0')}:00`;
                        const slotKey = `${wd.key}_${hrStr}`;
                        const isSlotTarget = dragOverSlot === slotKey;
                        return (
                          <div
                            key={hr}
                            style={{ top: hr * WEEK_HOUR_HEIGHT, height: WEEK_HOUR_HEIGHT }}
                            onClick={() => openQuickCreate(wd.key, canCreate ? 'task' : 'note', hrStr)}
                            onDragOver={(e) => {
                              if (!draggingItem) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverSlot !== slotKey) setDragOverSlot(slotKey);
                              if (dragOverDate) setDragOverDate(null);
                            }}
                            onDragLeave={() => {
                              if (dragOverSlot === slotKey) setDragOverSlot(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const payload = parseDragPayload(e.dataTransfer.getData('text/plain'));
                              setDragOverSlot(null);
                              setDragOverDate(null);
                              setDraggingItem(null);
                              if (!payload) return;
                              // Preserve original duration when dragging a multi-hour event to a new hour!
                              const src =
                                payload.kind === 'task'
                                  ? tasks.find((t) => t.id === payload.id)
                                  : payload.kind === 'note'
                                    ? personalNotes.find((n) => n.id === payload.id)
                                    : workflows.find((w) => w.id === payload.id);
                              const oldS = timeToMinutes(src?.startTime);
                              const oldE = timeToMinutes(src?.endTime);
                              const newS = timeToMinutes(hrStr);
                              const nextEnd =
                                newS !== null && oldS !== null && oldE !== null && oldE > oldS
                                  ? minutesToHm(Math.min(1439, newS + (oldE - oldS)))
                                  : null;
                              void handleRescheduleItem(payload, wd.key, undefined, hrStr, nextEnd);
                            }}
                            className={`absolute left-0 right-0 cursor-pointer border-b border-[#e8eaed]/80 transition hover:bg-[#1a73e8]/5 dark:border-[#223241] dark:hover:bg-white/[0.03] ${
                              isSlotTarget ? 'z-10 bg-[#1a73e8]/20 ring-2 ring-inset ring-[#1a73e8]' : ''
                            }`}
                          />
                        );
                      })}

                      {/* Live Current-Time Red Line & Dot (IST) */}
                      {wd.isToday && (
                        <div
                          style={{ top: nowTopPx }}
                          className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                        >
                          <span className="-ml-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#ef4444] shadow-sm" />
                          <div className="h-[2px] flex-1 bg-[#ef4444]" />
                        </div>
                      )}

                      {/* Continuous Proportional Event Blocks */}
                      {dayTimedEvents.map(({ ev, startMin, endMin, topPx, heightPx, col, totalCols }) => {
                        const widthPct = 100 / totalCols;
                        const leftPct = col * widthPct;
                        const defaultBg = ev.noteId
                          ? '#0d9488'
                          : ev.sharedFromName
                            ? '#4f46e5'
                            : ev.category === 'shoot'
                              ? '#5ba4e5'
                              : '#4b9be5';
                        const bg = ev.color || defaultBg;
                        const textDark = isLightHex(bg);
                        const rangeLabel = formatCompactTimeRange(startMin, endMin);
                        const payload: DragPayload | null = ev.noteId
                          ? { kind: 'note', id: ev.noteId }
                          : ev.taskId
                            ? { kind: 'task', id: ev.taskId }
                            : ev.workflowId
                              ? { kind: 'workflow', id: ev.workflowId }
                              : null;
                        const isDraggable = Boolean(ev.noteId) || (canReschedule && Boolean(payload));
                        const isResizingThis = resizingEvent?.ev.id === ev.id;
                        const effStartMin = isResizingThis ? resizingEvent.previewStartMin : startMin;
                        const effEndMin = isResizingThis ? resizingEvent.previewEndMin : endMin;
                        const effTopPx = (effStartMin / 60) * WEEK_HOUR_HEIGHT;
                        const effHeightPx = Math.max(24, ((effEndMin - effStartMin) / 60) * WEEK_HOUR_HEIGHT - 2);
                        const effRangeLabel = formatCompactTimeRange(effStartMin, effEndMin);
                        const isShort = effHeightPx < 42;
                        return (
                          <div
                            key={ev.id}
                            role="button"
                            tabIndex={0}
                            draggable={isDraggable && !resizingEvent}
                            onDragStart={(e) => {
                              if (!payload || !isDraggable || resizingRef.current) {
                                e.preventDefault();
                                return;
                              }
                              setDraggingItem(payload);
                              e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggingItem(null);
                              setDragOverSlot(null);
                              setDragOverDate(null);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (suppressClickRef.current) return;
                              setSelectedEvent(ev);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedEvent(ev);
                              }
                            }}
                            title={`${ev.title}\n${effRangeLabel}${isDraggable ? '\nDrag card to move · Drag top/bottom edge to adjust time' : ''}`}
                            style={{
                              top: effTopPx + 1,
                              height: effHeightPx,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - 5px)`,
                              backgroundColor: bg,
                              color: textDark ? '#0f172a' : '#ffffff',
                            }}
                            className={`group/ev absolute flex flex-col justify-start overflow-hidden rounded-lg px-2 py-1.5 text-left shadow-sm transition-shadow ${
                              isResizingThis
                                ? 'z-30 shadow-xl ring-2 ring-white/90'
                                : 'z-10 ring-1 ring-black/10 hover:z-20 hover:shadow-md hover:brightness-95'
                            } ${isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                          >
                            {/* Top Resize Handle (drag up/down to adjust Start Time) */}
                            {isDraggable && payload && (
                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setResizingEvent({
                                    ev,
                                    payload,
                                    edge: 'top',
                                    originY: e.clientY,
                                    origStartMin: startMin,
                                    origEndMin: endMin,
                                    previewStartMin: startMin,
                                    previewEndMin: endMin,
                                  });
                                }}
                                onClick={(e) => e.stopPropagation()}
                                title="Drag to adjust start time"
                                className="absolute left-0 right-0 top-0 z-20 flex h-2.5 cursor-ns-resize items-start justify-center pt-0.5"
                              >
                                <span
                                  className={`h-1 w-8 rounded-full transition-opacity ${
                                    textDark ? 'bg-black/35' : 'bg-white/75'
                                  } ${isResizingThis && resizingEvent?.edge === 'top' ? 'opacity-100' : 'opacity-0 group-hover/ev:opacity-100'}`}
                                />
                              </div>
                            )}

                            {isShort ? (
                              <div className="truncate text-[11px] font-semibold leading-tight">
                                {ev.title}{' '}
                                <span className="font-normal opacity-90">{formatCompactTime(effStartMin)}</span>
                              </div>
                            ) : (
                              <>
                                <div className="line-clamp-2 text-[11.5px] font-bold leading-snug">
                                  {ev.title}
                                </div>
                                <div className="mt-0.5 truncate text-[10.5px] font-medium opacity-90">
                                  {effRangeLabel}
                                </div>
                              </>
                            )}

                            {/* Bottom Resize Handle (drag up/down to adjust End Time) */}
                            {isDraggable && payload && (
                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setResizingEvent({
                                    ev,
                                    payload,
                                    edge: 'bottom',
                                    originY: e.clientY,
                                    origStartMin: startMin,
                                    origEndMin: endMin,
                                    previewStartMin: startMin,
                                    previewEndMin: endMin,
                                  });
                                }}
                                onClick={(e) => e.stopPropagation()}
                                title="Drag to adjust end time"
                                className="absolute bottom-0 left-0 right-0 z-20 flex h-2.5 cursor-ns-resize items-end justify-center pb-0.5"
                              >
                                <span
                                  className={`h-1 w-8 rounded-full transition-opacity ${
                                    textDark ? 'bg-black/35' : 'bg-white/75'
                                  } ${isResizingThis && resizingEvent?.edge === 'bottom' ? 'opacity-100' : 'opacity-0 group-hover/ev:opacity-100'}`}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DAY VIEW */}
      {view === 'day' && (
        <div className="flex flex-1 flex-col overflow-auto p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full text-xl font-bold ${
                  dayKey === todayKey ? 'bg-[#1a73e8] text-white' : 'bg-[#f1f3f4] text-[#3c4043]'
                }`}
              >
                {cursor.getDate()}
              </div>
              <div>
                <div className="text-sm font-bold text-[#16232e]">
                  {cursor.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                </div>
                <div className="text-xs text-[#70757a]">{dayEvents.length} scheduled item(s)</div>
              </div>
            </div>
            {canCreate && (
              <button type="button" onClick={() => openQuickCreate(dayKey)} className="btn-primary py-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" /> Add on this day
              </button>
            )}
          </div>

          {dayEvents.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[#dadce0] bg-[#fafbfc] p-12 text-center">
              <div>
                <CalendarIcon className="mx-auto h-10 w-10 text-[#9aa0a6]" />
                <p className="mt-2 text-sm font-semibold text-[#3c4043]">No events scheduled for this day.</p>
                <p className="mt-1 text-xs text-[#70757a]">Click &ldquo;Add on this day&rdquo; to schedule a task deadline.</p>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {dayEvents.map((ev) => {
                const st = eventPillStyle(ev);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEvent(ev)}
                    className={`rounded-xl border p-4 text-left transition hover:shadow-sm ${st.pill}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider">
                        {ev.category === 'shoot' ? <Video className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                        {st.label}
                      </span>
                      <RoleBadge role={ev.ownerRole} />
                    </div>
                    <div className="mt-2 text-sm font-bold text-[#16232e]">{ev.title}</div>
                    <div className="mt-1 text-xs opacity-85">{ev.subtitle} · {ev.statusLabel}</div>
                    {ev.description && <p className="mt-2 line-clamp-2 text-[11.5px] opacity-80">{ev.description}</p>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* AGENDA VIEW */}
      {view === 'agenda' && (
        <div className="flex-1 overflow-auto p-5">
          {agendaGroups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#dadce0] bg-[#fafbfc] p-12 text-center text-sm text-[#70757a]">
              No tasks, content deadlines, or shoots scheduled in {headerTitle}.
            </div>
          ) : (
            <div className="divide-y divide-[#e8eaed]">
              {agendaGroups.map(([dk, list]) => {
                const dt = parseDateKey(dk);
                const isToday = dk === todayKey;
                return (
                  <div key={dk} className="grid gap-3 py-3 sm:grid-cols-[160px_1fr]">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${
                          isToday ? 'bg-[#1a73e8] text-white' : 'text-[#3c4043]'
                        }`}
                      >
                        {dt.getDate()}
                      </span>
                      <div className="text-xs font-semibold uppercase text-[#70757a]">
                        {dt.toLocaleDateString('en-US', { month: 'short', weekday: 'short' })}
                      </div>
                    </div>
                    <div className="space-y-2">
                      {list.map((ev) => {
                        const st = eventPillStyle(ev);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition hover:shadow-sm ${st.pill}`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                              {ev.startTime && (
                                <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-[#334155]">
                                  {formatTime12(ev.startTime)}{ev.endTime ? ` – ${formatTime12(ev.endTime)}` : ''}
                                </span>
                              )}
                              <span className="font-bold text-[#16232e]">{ev.title}</span>
                              <span className="opacity-80">{ev.subtitle}</span>
                            </div>
                            <RoleBadge role={ev.ownerRole} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Aesthetic Legend Bar + Drag Tip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8edf3] bg-[#fafbfd] px-5 py-2.5 text-[11px] font-semibold text-[#5e707f]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5"><span className="h-2 w-2 rounded-full bg-[#1a73e8]" /> Tasks</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5"><span className="h-2 w-2 rounded-full bg-[#8430ce]" /> Content</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5"><span className="h-2 w-2 rounded-full bg-[#f29900]" /> Shoots</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ef] bg-white px-2.5 py-0.5"><span className="h-2 w-2 rounded-full bg-[#137333]" /> Completed</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cceee9] bg-[#f0fdfa] px-2.5 py-0.5 text-[#0f766e]"><span className="h-2 w-2 rounded-full bg-[#0f766e]" /> Personal Notes</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6dcfe] bg-[#eef2ff] px-2.5 py-0.5 text-[#3730a3]"><span className="h-2 w-2 rounded-full bg-[#4f46e5]" /> Shared</span>
        </div>
        <span className="text-[10.5px] font-medium text-[#70757a]">
          Drag &amp; drop across dates or hourly slots to reschedule
        </span>
      </div>

      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-[60] rounded-full bg-[#16232e] px-5 py-2.5 text-xs font-bold text-white shadow-2xl">
          {toastMsg}
        </div>
      )}

      {/* Event Detail Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setSelectedEvent(null)}>
          <div className="card-surface max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2 border-b border-[#edf1f4] pb-3">
              <div className="min-w-0">
                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${eventPillStyle(selectedEvent).pill}`}>
                  {eventPillStyle(selectedEvent).label}
                </span>
                <h3 className="mt-2 break-words text-base font-bold text-[#16232e]">{selectedEvent.title}</h3>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {canDeleteEvent(selectedEvent) && (
                  <button
                    type="button"
                    disabled={deletingEvent}
                    onClick={() => handleDeleteEvent(selectedEvent)}
                    title="Delete from Calendar"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingEvent ? 'Deleting…' : 'Delete'}
                  </button>
                )}
                <button type="button" onClick={() => setSelectedEvent(null)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="space-y-2 text-xs text-[#3c4043]">
              {selectedEvent.startDate && (
                <div className="flex items-center justify-between"><span className="text-[#70757a]">Start Date</span><strong>{selectedEvent.startDate}</strong></div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-[#70757a]">{selectedEvent.startDate ? 'Deadline Date' : 'Date'}</span>
                <strong>{selectedEvent.date}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#70757a]">Time</span>
                <strong>
                  {selectedEvent.startTime
                    ? `${formatTime12(selectedEvent.startTime)}${selectedEvent.endTime ? ` – ${formatTime12(selectedEvent.endTime)}` : ''}`
                    : selectedEvent.endTime
                      ? `Until ${formatTime12(selectedEvent.endTime)}`
                      : 'All Day'}
                </strong>
              </div>
              <div className="flex items-center justify-between"><span className="text-[#70757a]">Status</span><strong className="capitalize">{selectedEvent.statusLabel}</strong></div>
              {selectedEvent.noteId && (
                <div className="flex items-center justify-between">
                  <span className="text-[#70757a]">Visibility</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f7f5] px-2 py-0.5 text-[10px] font-bold text-[#0f766e]">
                    <Lock className="h-3 w-3" /> Private (Only You)
                  </span>
                </div>
              )}
              {selectedEvent.sharedFromName && (
                <div className="flex items-center justify-between">
                  <span className="text-[#70757a]">Shared By</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#eef2ff] px-2 py-0.5 text-[10px] font-bold text-[#3730a3]">
                    <Share2 className="h-3 w-3" /> {selectedEvent.sharedFromName} (Read-Only)
                  </span>
                </div>
              )}
              {selectedEvent.priority && (
                <div className="flex items-center justify-between"><span className="text-[#70757a]">Priority</span><strong className="uppercase">{selectedEvent.priority}</strong></div>
              )}
              {!selectedEvent.noteId && (
                <div className="flex items-center justify-between"><span className="text-[#70757a]">Owner</span><RoleBadge role={selectedEvent.ownerRole} /></div>
              )}
              {selectedEvent.assignedByName && !selectedEvent.noteId && (
                <div className="flex items-center justify-between"><span className="text-[#70757a]">Assigned By</span><strong>{selectedEvent.assignedByName}</strong></div>
              )}
              {(selectedEvent.description || selectedEvent.noteId) && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedEvent.noteId) setA4EditNoteContent(selectedEvent.description || '');
                    setA4ViewDescOpen(true);
                  }}
                  className="block w-full rounded-xl bg-[#f8f9fa] p-3 text-left text-xs leading-relaxed text-[#3c4043] transition hover:ring-1 hover:ring-[#4e6c87]"
                >
                  <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#70757a]">
                    <span>{selectedEvent.noteId ? 'Personal Note (A4)' : 'Note / Description'}</span>
                    <span className="font-semibold normal-case text-[#4e6c87] dark:text-[#9ec5ea]">
                      {selectedEvent.noteId ? 'Open & Edit A4 Note' : 'Open A4 Note'}
                    </span>
                  </div>
                  <span className="line-clamp-4 whitespace-pre-wrap break-words">
                    {selectedEvent.description || 'Click to write your private note…'}
                  </span>
                </button>
              )}

              {(Boolean(selectedEvent.noteId) || (canReschedule && (selectedEvent.taskId || selectedEvent.workflowId))) && (
                <div className="space-y-3 border-t border-[#edf1f4] pt-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#556776]">
                      {selectedEvent.taskId || selectedEvent.noteId ? 'Start & Deadline Dates' : 'Move to Another Date'}
                    </label>
                    {selectedEvent.taskId || selectedEvent.noteId ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="mb-0.5 block text-[10px] font-semibold text-[#70757a]">Start Date</span>
                            <input
                              type="date"
                              value={moveStartInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMoveStartInput(val);
                                if (val && moveDateInput && moveDateInput < val) setMoveDateInput(val);
                              }}
                              className="field-input w-full py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <span className="mb-0.5 block text-[10px] font-semibold text-[#70757a]">Deadline Date</span>
                            <input
                              type="date"
                              value={moveDateInput}
                              min={moveStartInput || undefined}
                              onChange={(e) => setMoveDateInput(e.target.value)}
                              className="field-input w-full py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <div className="mb-0.5 flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-[#70757a]">Time (Optional — blank = All Day)</span>
                            {(moveTimeInput || moveEndTimeInput) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMoveTimeInput('');
                                  setMoveEndTimeInput('');
                                }}
                                className="text-[10px] font-semibold text-[#4e6c87] hover:underline"
                              >
                                Make All Day
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="mb-0.5 block text-[10px] text-[#70757a]">Start Time</span>
                              <input
                                type="time"
                                value={moveTimeInput}
                                onChange={(e) => setMoveTimeInput(e.target.value)}
                                className="field-input w-full py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <span className="mb-0.5 block text-[10px] text-[#70757a]">End Time</span>
                              <input
                                type="time"
                                value={moveEndTimeInput}
                                onChange={(e) => setMoveEndTimeInput(e.target.value)}
                                className="field-input w-full py-1.5 text-xs"
                              />
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={
                            savingMove ||
                            !moveDateInput ||
                            (moveDateInput === selectedEvent.date &&
                              (moveStartInput || '') === (selectedEvent.startDate || '') &&
                              (moveTimeInput || '') === (selectedEvent.startTime || '') &&
                              (moveEndTimeInput || '') === (selectedEvent.endTime || ''))
                          }
                          onClick={async () => {
                            if (!moveDateInput) return;
                            const payload: DragPayload | null = selectedEvent.noteId
                              ? { kind: 'note', id: selectedEvent.noteId }
                              : selectedEvent.taskId
                                ? { kind: 'task', id: selectedEvent.taskId }
                                : null;
                            if (!payload) return;
                            setSavingMove(true);
                            await handleRescheduleItem(
                              payload,
                              moveDateInput,
                              moveStartInput || null,
                              moveTimeInput || null,
                              moveEndTimeInput || null
                            );
                            setSavingMove(false);
                          }}
                          className="btn-primary w-full justify-center py-1.5 text-xs"
                        >
                          {savingMove ? 'Updating…' : 'Update Date & Time'}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="date"
                            value={moveDateInput}
                            onChange={(e) => setMoveDateInput(e.target.value)}
                            className="field-input w-full py-1.5 text-xs"
                          />
                          <input
                            type="time"
                            value={moveTimeInput}
                            aria-label="Start Time"
                            onChange={(e) => setMoveTimeInput(e.target.value)}
                            className="field-input w-full py-1.5 text-xs"
                          />
                          <input
                            type="time"
                            value={moveEndTimeInput}
                            aria-label="End Time"
                            onChange={(e) => setMoveEndTimeInput(e.target.value)}
                            className="field-input w-full py-1.5 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={
                            savingMove ||
                            !moveDateInput ||
                            (moveDateInput === selectedEvent.date &&
                              (moveTimeInput || '') === (selectedEvent.startTime || '') &&
                              (moveEndTimeInput || '') === (selectedEvent.endTime || ''))
                          }
                          onClick={async () => {
                            if (!moveDateInput || !selectedEvent.workflowId) return;
                            setSavingMove(true);
                            await handleRescheduleItem(
                              { kind: 'workflow', id: selectedEvent.workflowId },
                              moveDateInput,
                              undefined,
                              moveTimeInput || null,
                              moveEndTimeInput || null
                            );
                            setSavingMove(false);
                          }}
                          className="btn-primary w-full justify-center py-1.5 text-xs"
                        >
                          {savingMove ? 'Moving…' : 'Update Date & Time'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-[#556776]">Custom Calendar Colour</label>
                      {selectedEvent.color && (
                        <button
                          type="button"
                          onClick={() => handleUpdateEventColor(selectedEvent, null)}
                          className="text-[10.5px] font-semibold text-[#4e6c87] hover:underline"
                        >
                          Reset Default
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {COLOR_PRESETS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => handleUpdateEventColor(selectedEvent, hex)}
                          style={{ backgroundColor: hex }}
                          aria-label={`Set colour ${hex}`}
                          className={`h-6 w-6 rounded-full border-2 transition ${
                            selectedEvent.color === hex ? 'scale-110 border-[#16232e] ring-2 ring-[#4e6c87]/30' : 'border-white shadow-sm'
                          }`}
                        />
                      ))}
                      <label
                        title="Pick any custom colour"
                        className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[#dce3e9] bg-white px-2 text-[10px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                      >
                        <input
                          type="color"
                          value={selectedEvent.color || '#1a73e8'}
                          onChange={(e) => handleUpdateEventColor(selectedEvent, e.target.value)}
                          className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                        />
                        Custom
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {selectedEvent.projectId && selectedEvent.reelId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e3e9ef] bg-[#f8fafc] p-3">
                  <div>
                    <div className="text-[11px] font-bold text-[#16232e]">Upload Progress Sync</div>
                    <div className="text-[10.5px] text-[#556776]">
                      {selectedEvent.done
                        ? 'Synced — counted in Project Progress & Upload Tracking.'
                        : 'Mark Done to update Project Progress automatically.'}
                    </div>
                  </div>
                  {selectedEvent.done ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Uploaded &amp; Done
                    </span>
                  ) : canMarkReelDone ? (
                    <button
                      type="button"
                      disabled={markingReelDone}
                      onClick={() => void handleMarkReelUploadDone(selectedEvent)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {markingReelDone ? 'Updating…' : 'Uploaded Done'}
                    </button>
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10.5px] font-semibold text-amber-800">
                      Pending Upload
                    </span>
                  )}
                </div>
              )}

              {selectedEvent.holidayId && (
                <div className="space-y-3 border-t border-[#edf1f4] pt-3">
                  <div className="rounded-xl border border-rose-300/60 bg-rose-50 px-3.5 py-2.5 text-[11.5px] font-medium text-rose-900 dark:border-rose-500/40 dark:bg-[#2a1720] dark:text-rose-100">
                    Automatically counts as <strong className="font-bold">Full Day</strong> for all employees (no IN/OUT required).
                  </div>

                  {canDeclareHoliday && (
                    <>
                      <div>
                        <label className="mb-1.5 block text-[11px] font-semibold text-[#556776]">Holiday Colour</label>
                        <div className="flex flex-wrap items-center gap-2">
                          {['#be123c', ...COLOR_PRESETS].map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => void handleUpdateHolidayColor(selectedEvent.holidayId!, hex)}
                              style={{ backgroundColor: hex }}
                              aria-label={`Set holiday colour ${hex}`}
                              className={`h-6 w-6 rounded-full border-2 transition ${
                                (selectedEvent.color || '#be123c') === hex
                                  ? 'scale-110 border-white ring-2 ring-[#60a5fa]'
                                  : 'border-white/70 shadow-sm'
                              }`}
                            />
                          ))}
                          <label
                            title="Pick any custom colour"
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[#dce3e9] bg-white px-2 text-[10px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                          >
                            <input
                              type="color"
                              value={selectedEvent.color || '#be123c'}
                              onChange={(e) => void handleUpdateHolidayColor(selectedEvent.holidayId!, e.target.value)}
                              className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                            />
                            Custom
                          </label>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => openEditHolidayModal(selectedEvent.holidayId!)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#3b82f6]/40 bg-[#eff6ff] px-3.5 py-1.5 text-xs font-bold text-[#1d4ed8] transition hover:bg-[#dbeafe] dark:border-blue-400/40 dark:bg-[#1e324a] dark:text-blue-200"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit Holiday
                        </button>
                        <button
                          type="button"
                          disabled={deletingEvent}
                          onClick={() => void handleDeleteHoliday(selectedEvent.holidayId!)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove Holiday
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {canDeleteEvent(selectedEvent) && (
                <div className="flex justify-end border-t border-[#edf1f4] pt-3">
                  <button
                    type="button"
                    disabled={deletingEvent}
                    onClick={() => handleDeleteEvent(selectedEvent)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingEvent ? 'Deleting…' : 'Delete from Calendar'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Day Cell Popup Modal */}
      {dayModalKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setDayModalKey(null)}>
          <div className="card-surface w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">
                  {parseDateKey(dayModalKey).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                </h3>
                <p className="text-[11px] text-[#70757a]">{(eventsByDate.get(dayModalKey) || []).length} event(s)</p>
              </div>
              <button type="button" onClick={() => setDayModalKey(null)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {(eventsByDate.get(dayModalKey) || []).length === 0 ? (
                <p className="py-4 text-center text-xs text-[#70757a]">No events on this date.</p>
              ) : (
                (eventsByDate.get(dayModalKey) || []).map((ev) => {
                  const st = eventPillStyle(ev);
                  return (
                    <div
                      key={ev.id}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs ${st.pill}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDayModalKey(null);
                          setSelectedEvent(ev);
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate font-semibold text-[#16232e]">{ev.title}</span>
                        <RoleBadge role={ev.ownerRole} />
                      </button>
                      {canDeleteEvent(ev) && (
                        <button
                          type="button"
                          disabled={deletingEvent}
                          title="Delete from Calendar"
                          aria-label={`Delete ${ev.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteEvent(ev);
                          }}
                          className="shrink-0 rounded-md border border-rose-200 bg-rose-50 p-1 text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    const dk = dayModalKey;
                    setDayModalKey(null);
                    openQuickCreate(dk, 'task');
                  }}
                  className="btn-primary w-full justify-center py-2 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Task
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const dk = dayModalKey;
                  setDayModalKey(null);
                  openQuickCreate(dk, 'note');
                }}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#99e0d9] bg-[#e6f7f5] px-3.5 py-2 text-xs font-bold text-[#0f766e] transition hover:bg-[#ccf0eb] ${
                  canCreate ? '' : 'sm:col-span-2'
                }`}
              >
                <Lock className="h-3.5 w-3.5" /> Add Personal Note
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Create Task / Event Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setShowCreate(false)}>
          <form onSubmit={handleCreateTask} className="card-surface max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <h3 className="text-sm font-bold text-[#16232e]">
                {createKind === 'note' ? 'Add Personal Note (Private)' : 'Add to Calendar'}
              </h3>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                <X className="h-4 w-4" />
              </button>
            </div>
            {canCreate && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#f1f3f4] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setCreateKind('task');
                    setCreateColor('#1a73e8');
                    setCreateError('');
                  }}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${
                    createKind === 'task' ? 'bg-white text-[#1a73e8] shadow-sm' : 'text-[#5f6368]'
                  }`}
                >
                  Task
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateKind('note');
                    setCreateColor('#0f766e');
                    setCreateError('');
                  }}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-bold transition ${
                    createKind === 'note' ? 'bg-white text-[#0f766e] shadow-sm' : 'text-[#5f6368]'
                  }`}
                >
                  <Lock className="h-3 w-3" /> Personal Note
                </button>
              </div>
            )}
            {createKind === 'note' && (
              <div className="flex items-center gap-2 rounded-lg border border-[#99e0d9] bg-[#e6f7f5] px-3 py-2 text-[11px] font-medium text-[#0f766e]">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>Private to you — NOT shown in Department Tasks or to other employees.</span>
              </div>
            )}
            {createError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{createError}</div>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Title *</label>
              <input
                required
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder={createKind === 'note' ? 'e.g., My personal reminder' : 'e.g., Shoot planning call'}
                className="field-input text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Start Date *</label>
                <DateInputDMY
                  required
                  value={createStartDate}
                  onChange={(val) => {
                    setCreateStartDate(val);
                    if (val && createDate < val) setCreateDate(val);
                  }}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Deadline Date *</label>
                <DateInputDMY
                  required
                  min={createStartDate || undefined}
                  value={createDate}
                  onChange={setCreateDate}
                />
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-[#556776]">Timing (Optional — blank = All Day)</label>
                {(createTime || createEndTime) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreateTime('');
                      setCreateEndTime('');
                    }}
                    className="text-[10.5px] font-semibold text-[#4e6c87] hover:underline"
                  >
                    Clear Time
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="mb-1 block text-[10.5px] font-semibold text-[#70757a]">Start Time</span>
                  <input
                    type="time"
                    value={createTime}
                    onChange={(e) => setCreateTime(e.target.value)}
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <span className="mb-1 block text-[10.5px] font-semibold text-[#70757a]">End Time</span>
                  <input
                    type="time"
                    value={createEndTime}
                    onChange={(e) => setCreateEndTime(e.target.value)}
                    className="field-input text-xs"
                  />
                </div>
              </div>
            </div>
            {createKind === 'task' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Priority</label>
                  <select value={createPriority} onChange={(e) => setCreatePriority(e.target.value as TaskPriority)} className="field-input text-xs">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Assign To</label>
                  <select value={createAssignee} onChange={(e) => setCreateAssignee(e.target.value)} className="field-input text-xs">
                    {assignableUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>{u.displayName} ({ROLE_META[u.role].short})</option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#556776]">Event Colour</label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setCreateColor(hex)}
                    style={{ backgroundColor: hex }}
                    aria-label={`Choose colour ${hex}`}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      createColor === hex ? 'scale-110 border-[#16232e] ring-2 ring-[#4e6c87]/30' : 'border-white shadow-sm'
                    }`}
                  />
                ))}
                <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[#dce3e9] bg-white px-2 text-[10.5px] font-semibold text-[#334656] hover:bg-[#f4f7f9]">
                  <input
                    type="color"
                    value={createColor}
                    onChange={(e) => setCreateColor(e.target.value)}
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                  />
                  Custom
                </label>
              </div>
            </div>
            <A4NoteTrigger
              label="Description / Note"
              value={createDesc}
              placeholder="Click to open A4 note sheet & write details…"
              onOpen={() => setA4CreateDescOpen(true)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={creating} className="btn-primary">
                {creating ? 'Saving…' : createKind === 'note' ? 'Save Personal Note' : 'Save Event'}
              </button>
            </div>
          </form>
        </div>
      )}
      <A4NoteSheetModal
        open={a4CreateDescOpen}
        title={createTitle.trim() ? `Note — ${createTitle.trim()}` : 'Calendar Event Note (A4 Sheet)'}
        subtitle={`Date: ${createDate}`}
        value={createDesc}
        onChange={setCreateDesc}
        onClose={() => setA4CreateDescOpen(false)}
      />

      {selectedEvent && selectedEvent.noteId ? (
        <A4NoteSheetModal
          open={a4ViewDescOpen}
          title={selectedEvent.title}
          subtitle={`Private Note · ${selectedEvent.startDate && selectedEvent.startDate !== selectedEvent.date ? `${selectedEvent.startDate} → ${selectedEvent.date}` : selectedEvent.date}`}
          value={a4EditNoteContent}
          onChange={setA4EditNoteContent}
          onClose={async () => {
            setA4ViewDescOpen(false);
            if (a4EditNoteContent !== (selectedEvent.description || '')) {
              const nid = selectedEvent.noteId!;
              setPersonalNotes((prev) => prev.map((n) => (n.id === nid ? { ...n, content: a4EditNoteContent } : n)));
              setSelectedEvent((cur) => (cur && cur.noteId === nid ? { ...cur, description: a4EditNoteContent } : cur));
              try {
                await api.personalNotes.update(nid, { content: a4EditNoteContent });
                showToast('Personal note updated!');
              } catch {
                showToast('Could not save note changes.');
              }
            }
          }}
        />
      ) : (
        selectedEvent && (
          <A4NoteSheetModal
            open={a4ViewDescOpen}
            title={selectedEvent.title}
            subtitle={`Date: ${selectedEvent.date} · A4 Read View`}
            value={selectedEvent.description || ''}
            readOnly
            onClose={() => setA4ViewDescOpen(false)}
          />
        )
      )}

      {/* Share & Sync Calendar Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setShowShareModal(false)}>
          <div className="card-surface w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-[#4f46e5]" />
                <h3 className="text-sm font-bold text-[#16232e]">Share &amp; Sync Calendar</h3>
              </div>
              <button type="button" onClick={() => setShowShareModal(false)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#f1f3f4] p-1">
              <button
                type="button"
                onClick={() => setShareTab('outgoing')}
                className={`rounded-lg py-1.5 text-xs font-bold transition ${
                  shareTab === 'outgoing' ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#5f6368]'
                }`}
              >
                Share My Calendar ({shareDraftUids.length})
              </button>
              <button
                type="button"
                onClick={() => setShareTab('incoming')}
                className={`rounded-lg py-1.5 text-xs font-bold transition ${
                  shareTab === 'incoming' ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#5f6368]'
                }`}
              >
                Shared With Me ({sharingInfo?.sharedWithMe.length || 0})
              </button>
            </div>

            {shareTab === 'outgoing' ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#5f6368]">
                  Select teammates who can view your calendar notes (<strong>read-only</strong>). Unselected users see nothing, and you can stop sharing anytime.
                </p>
                <input
                  type="text"
                  value={shareSearch}
                  onChange={(e) => setShareSearch(e.target.value)}
                  placeholder="Search teammate…"
                  className="field-input py-1.5 text-xs"
                />
                {shareLoadError && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                    {shareLoadError}
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setShareDraftUids(shareCandidates.map((m) => m.uid))}
                    className="text-[#4f46e5] hover:underline"
                  >
                    Select All ({shareCandidates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareDraftUids([])}
                    className="text-[#687a89] hover:underline"
                  >
                    Stop Sharing All
                  </button>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {(() => {
                    const filteredMembers = shareCandidates.filter((m) => {
                      const q = shareSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        m.displayName.toLowerCase().includes(q) ||
                        ROLE_META[m.role].short.toLowerCase().includes(q)
                      );
                    });
                    if (filteredMembers.length === 0) {
                      return (
                        <div className="rounded-lg border border-dashed border-[#dadce0] bg-[#fafbfc] p-4 text-center text-xs text-[#70757a]">
                          {loadingShare ? 'Loading teammates…' : 'No teammates found.'}
                        </div>
                      );
                    }
                    return filteredMembers.map((m) => {
                      const checked = shareDraftUids.includes(m.uid);
                      return (
                        <label
                          key={m.uid}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                            checked ? 'border-[#4f46e5] bg-[#eef2ff]/60' : 'border-[#e3e9ee] bg-white hover:bg-[#f8fafc]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setShareDraftUids((prev) =>
                                  prev.includes(m.uid) ? prev.filter((x) => x !== m.uid) : [...prev, m.uid]
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#4f46e5]"
                            />
                            <span className="font-semibold text-[#16232e]">{m.displayName}</span>
                          </div>
                          <RoleBadge role={m.role} />
                        </label>
                      );
                    });
                  })()}
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setShowShareModal(false)} className="btn-secondary text-xs">
                    Cancel
                  </button>
                  <button type="button" disabled={savingShare} onClick={handleSaveSharing} className="btn-primary text-xs">
                    {savingShare ? 'Saving…' : 'Save Sharing'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#5f6368]">
                  Teammates who shared their calendar with you. Toggle visibility on your calendar grid below:
                </p>
                {(sharingInfo?.sharedWithMe || []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#dadce0] bg-[#fafbfc] p-6 text-center text-xs text-[#70757a]">
                    No teammate has shared their calendar with you yet.
                  </div>
                ) : (
                  <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                    {sharingInfo!.sharedWithMe.map((owner) => {
                      const shown = !hiddenSharedOwners.includes(owner.uid);
                      return (
                        <label
                          key={owner.uid}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                            shown ? 'border-[#c7d2fe] bg-[#eef2ff]/60' : 'border-[#e3e9ee] bg-white opacity-70'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={shown}
                              onChange={() =>
                                setHiddenSharedOwners((prev) =>
                                  prev.includes(owner.uid) ? prev.filter((x) => x !== owner.uid) : [...prev, owner.uid]
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#4f46e5]"
                            />
                            <span className="font-semibold text-[#16232e]">{owner.displayName}</span>
                          </div>
                          <RoleBadge role={owner.role} />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* HR / Admin: Declare or Edit Company Holiday Modal */}
      {showHolidayModal && canDeclareHoliday && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4"
          onClick={() => {
            setShowHolidayModal(false);
            setEditingHolidayId(null);
          }}
        >
          <form
            onSubmit={handleSaveHoliday}
            onClick={(e) => e.stopPropagation()}
            className="card-surface w-full max-w-md space-y-3 p-5"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#16232e]">
                  {editingHolidayId ? 'Edit Company Holiday' : 'Declare Company Holiday'}
                </h3>
                <p className="mt-0.5 text-[11.5px] text-[#738391]">
                  Automatically counts as Full Day for all employees (same as Sunday).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowHolidayModal(false);
                  setEditingHolidayId(null);
                }}
                className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Holiday Date *</label>
              <DateInputDMY
                required
                value={holidayDate}
                onChange={setHolidayDate}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Holiday Name *</label>
              <input
                type="text"
                required
                maxLength={100}
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                placeholder="e.g., Republic Day, Diwali, Holi"
                className="field-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Description (Optional)</label>
              <textarea
                rows={2}
                maxLength={300}
                value={holidayDesc}
                onChange={(e) => setHolidayDesc(e.target.value)}
                placeholder="Optional note for employees..."
                className="field-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#556776]">Calendar Colour</label>
              <div className="flex flex-wrap items-center gap-2">
                {['#be123c', ...COLOR_PRESETS].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setHolidayColor(hex)}
                    style={{ backgroundColor: hex }}
                    aria-label={`Pick holiday colour ${hex}`}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      holidayColor === hex ? 'scale-110 border-white ring-2 ring-[#60a5fa]' : 'border-white/70 shadow-sm'
                    }`}
                  />
                ))}
                <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[#dce3e9] bg-white px-2 text-[10px] font-semibold text-[#334656] hover:bg-[#f4f7f9]">
                  <input
                    type="color"
                    value={holidayColor}
                    onChange={(e) => setHolidayColor(e.target.value)}
                    className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                  />
                  Custom
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowHolidayModal(false);
                  setEditingHolidayId(null);
                }}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingHoliday}
                style={{ backgroundColor: holidayColor }}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {editingHolidayId ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {savingHoliday ? 'Saving…' : editingHolidayId ? 'Save Changes' : 'Declare Holiday'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
