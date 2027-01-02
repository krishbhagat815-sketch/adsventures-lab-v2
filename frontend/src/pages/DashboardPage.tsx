import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  Crosshair,
  Eye,
  FolderKanban,
  Hourglass,
  RotateCcw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import { api, type AnalyticsResponse } from '../api';
import type { PageKey } from '../components/Layout';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { TaskSyncBoard } from '../components/TaskSyncBoard';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type AttendanceAction, type AttendanceRecord, type TaskItem, type WorkflowItem } from '../types';

function greetingForHour(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDuration(mins: number) {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatDMY(iso: string) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function toLocalDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseLocalDateKey(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const STAGE_INDEX: Record<string, number> = {
  strategy: 1,
  scripting: 2,
  pm_requirements: 3,
  production_coord: 4,
  shooting: 5,
  raw_footage_review: 6,
  creative_production: 7,
  first_review: 8,
  second_review: 9,
  client_review: 10,
  post_client_pm_handoff: 11,
  post_client_dmm_handoff: 12,
  ready_to_publish: 13,
  published: 14,
  reported: 15,
};

const ACTIVITY_TABS = ['Time', 'Activity', 'Approved', 'Uploaded'] as const;

export function DashboardPage({
  onNavigate,
}: {
  onNavigate: (page: PageKey) => void;
}) {
  const { user } = useAuth();
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [attendanceHistory, setAttendanceHistory] = useState<AttendanceRecord[]>([]);
  const [activityTab, setActivityTab] = useState<(typeof ACTIVITY_TABS)[number]>('Time');
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const activityDateRef = useRef<HTMLInputElement>(null);
  const [punching, setPunching] = useState(false);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [an, tk, att] = await Promise.all([
        api.analytics(),
        api.tasks().catch(() => ({ tasks: [] })),
        api.attendanceMe().catch(() => null),
      ]);
      setAnalytics(an);
      setTasks(tk.tasks);
      if (att) {
        setAttendance(att.today);
        setAttendanceHistory(Array.isArray(att.history) ? att.history : []);
      }

      if (user?.role !== 'hr_manager') {
        const wf = await api.workflows().catch(() => ({ workflows: [] }));
        setWorkflows(wf.workflows);
      } else {
        setWorkflows([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    }
  }, [user?.role]);

  useEffect(() => {
    loadAll();
    const unsub = subscribeTaskSync(loadAll);
    return () => {
      unsub();
    };
  }, [loadAll]);

  const handlePunch = async (action: AttendanceAction) => {
    setPunching(true);
    setError('');
    try {
      const res = await api.attendancePunch(action);
      setAttendance(res.today);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record attendance.');
    } finally {
      setPunching(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const isWorkflowMine = useCallback(
    (w: WorkflowItem) => {
      if (!user || w.stage === 'reported') return false;
      if (user.role === 'admin') return true;
      if ((w.stage === 'scripting' || w.stage === 'ready_to_publish') && w.assignedJuniorUid) {
        return w.assignedJuniorUid === user.uid;
      }
      if (w.currentOwnerRole === user.role) return true;
      if (w.stage === 'creative_production' && w.assignedCreativeJunior && user.role === w.assignedCreativeJunior) {
        return true;
      }
      if (w.stage === 'shooting' && user.role === 'jr_vg') return true;
      return false;
    },
    [user]
  );

  const metrics = useMemo(() => {
    const overdue = tasks.filter((t) => t.status !== 'completed' && t.dueDate < todayStr).length;
    const dueToday = tasks.filter((t) => t.status !== 'completed' && t.dueDate === todayStr).length;
    const pendingInternal = workflows.filter(
      (w) =>
        isWorkflowMine(w) &&
        (w.stage === 'first_review' || w.stage === 'second_review' || w.stage === 'raw_footage_review')
    ).length;
    const pendingClient = workflows.filter(
      (w) =>
        w.stage === 'client_review' &&
        (user?.role === 'admin' || user?.role === 'sr_pm' || user?.role === 'client')
    ).length;
    const readyToUpload = workflows.filter(
      (w) =>
        w.stage === 'ready_to_publish' &&
        (user?.role === 'admin' || user?.role === 'jr_dmm' || user?.role === 'sr_dmm')
    ).length;
    const deadlines24h = workflows.filter(
      (w) =>
        isWorkflowMine(w) &&
        (w.stage === 'client_review' || w.stage === 'first_review' || w.stage === 'second_review') &&
        w.dueDate <= tomorrowStr
    ).length;
    const openActionItems = overdue + pendingInternal + pendingClient + readyToUpload;
    return { overdue, dueToday, pendingInternal, pendingClient, readyToUpload, deadlines24h, openActionItems };
  }, [tasks, workflows, todayStr, tomorrowStr, isWorkflowMine, user?.role]);

  const actionRequiredItems = useMemo(() => {
    const rows: { id: string; title: string; subtitle: string; badge: string; tone: string; target: PageKey }[] = [];
    for (const w of workflows) {
      if (
        w.stage === 'client_review' &&
        (user?.role === 'admin' || user?.role === 'sr_pm' || user?.role === 'client')
      ) {
        rows.push({
          id: `wf_${w.id}`,
          title: w.title,
          subtitle: `With client · ${w.clientName} · Due ${w.dueDate}`,
          badge: 'Client Approval',
          tone: 'bg-[#e8f0f6] text-[#3c566d]',
          target: 'workflow',
        });
      } else if (
        isWorkflowMine(w) &&
        (w.stage === 'first_review' || w.stage === 'second_review' || w.stage === 'raw_footage_review')
      ) {
        rows.push({
          id: `wf_${w.id}`,
          title: w.title,
          subtitle: `Needs review (${ROLE_META[w.currentOwnerRole].short}) · Due ${w.dueDate}`,
          badge: 'Internal Review',
          tone: 'bg-[#fdf4df] text-[#9b6b12]',
          target: 'workflow',
        });
      } else if (
        w.stage === 'ready_to_publish' &&
        (user?.role === 'admin' || user?.role === 'jr_dmm' || user?.role === 'sr_dmm')
      ) {
        rows.push({
          id: `wf_${w.id}`,
          title: w.title,
          subtitle: `All locks open · Ready for Jr. DMM upload`,
          badge: 'Ready to Upload',
          tone: 'bg-[#e6f4ec] text-[#177045]',
          target: 'workflow',
        });
      }
    }
    for (const t of tasks) {
      if (t.status !== 'completed' && t.dueDate < todayStr) {
        rows.push({
          id: `t_${t.id}`,
          title: t.title,
          subtitle: `Overdue since ${t.dueDate} · ${ROLE_META[t.assigneeRole].short}`,
          badge: 'Overdue',
          tone: 'bg-[#fbeaea] text-[#b43c3c]',
          target: 'tasks',
        });
      }
    }
    return rows.slice(0, 6);
  }, [workflows, tasks, todayStr, isWorkflowMine, user?.role]);

  // Real 7-day rolling data ending today (or ending on an older date picked in the date selector!)
  const localTodayKey = toLocalDateKey(new Date());
  const weeklyData = useMemo(() => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayDate = parseLocalDateKey(localTodayKey);
    let anchor = todayDate;
    if (selectedDayKey && selectedDayKey <= localTodayKey) {
      const picked = parseLocalDateKey(selectedDayKey);
      const diffDays = Math.round((todayDate.getTime() - picked.getTime()) / 86400000);
      // Keep the current 7-day view when selecting within the last 7 days; shift window for older dates.
      if (diffDays > 6) {
        anchor = picked;
      }
    }

    const attByDate = new Map<string, number>();
    for (const h of attendanceHistory) {
      if (h?.date) attByDate.set(h.date, Math.max(0, h.loggedMinutes || 0));
    }
    if (attendance?.date) {
      attByDate.set(attendance.date, Math.max(0, attendance.loggedMinutes || 0));
    }

    const toDatePart = (iso?: string | null) => {
      if (!iso) return '';
      const dt = new Date(iso);
      return Number.isNaN(dt.getTime()) ? iso.slice(0, 10) : toLocalDateKey(dt);
    };

    const out = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - i);
      const dateKey = toLocalDateKey(d);
      const isToday = dateKey === localTodayKey;
      let val = 0;
      if (activityTab === 'Time') {
        val = attByDate.get(dateKey) || 0;
      } else if (activityTab === 'Activity') {
        val = (analytics?.recentAudits || []).filter((a) => toDatePart(a.timestamp) === dateKey).length;
      } else if (activityTab === 'Approved') {
        const wfApproved = workflows.filter(
          (w) => (w.internalApproved || w.clientApproved) && toDatePart(w.updatedAt) === dateKey
        ).length;
        const tkApproved = tasks.filter(
          (t) =>
            (t.status === 'approved' || t.status === 'completed') &&
            toDatePart(t.reviewedAt || t.completedAt || t.updatedAt) === dateKey
        ).length;
        val = wfApproved + tkApproved;
      } else if (activityTab === 'Uploaded') {
        val = workflows.reduce(
          (s, w) => s + w.assets.filter((a) => toDatePart(a.createdAt) === dateKey).length,
          0
        );
      }
      out.push({ day: days[d.getDay()], dateKey, value: val, isToday });
    }
    return out;
  }, [activityTab, attendance, attendanceHistory, analytics, workflows, tasks, localTodayKey, selectedDayKey]);

  const openActivityDatePicker = () => {
    const el = activityDateRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback below
      }
    }
    el.focus();
    el.click();
  };

  const activeDay = useMemo(() => {
    if (selectedDayKey) {
      const match = weeklyData.find((d) => d.dateKey === selectedDayKey);
      if (match) return match;
    }
    return weeklyData.find((d) => d.isToday) || weeklyData[weeklyData.length - 1];
  }, [weeklyData, selectedDayKey]);

  const isViewingToday = !activeDay || activeDay.isToday;

  const weeklyTotalLabel = useMemo(() => {
    const val = activeDay?.value || 0;
    if (activityTab === 'Time') return formatDuration(val);
    return String(val);
  }, [activityTab, activeDay]);

  const dayCaption = isViewingToday
    ? 'today'
    : `${activeDay.day} · ${formatDMY(activeDay.dateKey)}`;

  const weeklySubLabel =
    activityTab === 'Time'
      ? `Hours logged\n${dayCaption}`
      : activityTab === 'Activity'
        ? `Events logged\n${dayCaption}`
        : activityTab === 'Approved'
          ? `Approved items\n${dayCaption}`
          : `Assets uploaded\n${dayCaption}`;

  const handleChartDayClick = (state: { activeLabel?: string | number; activePayload?: Array<{ payload?: { dateKey?: string; isToday?: boolean } }> } | null) => {
    if (!state) return;
    const payload = state.activePayload?.[0]?.payload;
    const row = payload?.dateKey
      ? payload
      : weeklyData.find((d) => d.day === String(state.activeLabel || ''));
    if (!row?.dateKey) return;
    setSelectedDayKey((prev) => (row.isToday || prev === row.dateKey ? null : row.dateKey || null));
  };

  const statusPillLabel =
    attendance?.status === 'in'
      ? 'Marked IN'
      : attendance?.status === 'on_break'
        ? 'On Break'
        : attendance?.status === 'out'
          ? 'Marked OUT'
          : 'Not marked IN';

  const formattedDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  if (!user) return null;

  const totalBar = Math.max(1, metrics.openActionItems);
  const segRed = (metrics.overdue / totalBar) * 100;
  const segAmber = (metrics.pendingInternal / totalBar) * 100;
  const segSlate = (metrics.pendingClient / totalBar) * 100;
  const segGray = (metrics.readyToUpload / totalBar) * 100;

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Hero Greeting + Action Pills Row */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <h2 className="text-[24px] font-bold tracking-tight text-[#16232e]">
            {greetingForHour(new Date().getHours())}, {user.displayName}
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#738391]">
            {formattedDate} · {ROLE_META[user.role].label}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user.role !== 'client' && (
            <button type="button" onClick={() => onNavigate('tasks')} className="btn-primary">
              + Add Task
            </button>
          )}
          <button type="button" onClick={() => onNavigate('start_project')} className="btn-secondary">
            Assign New Task
          </button>
          <button type="button" onClick={() => onNavigate('publishing')} className="btn-secondary">
            Reports
          </button>
        </div>
      </div>

      {/* Attendance Strip (exact color-coded pill buttons matching screenshot) */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] font-bold text-[#16232e]">Attendance</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              attendance?.status === 'in'
                ? 'bg-[#e6f4ec] text-[#157547]'
                : attendance?.status === 'on_break'
                  ? 'bg-[#fdf1e8] text-[#a05a2c]'
                  : 'bg-[#eff3f6] text-[#556776]'
            }`}
          >
            {statusPillLabel}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 pl-1">
            <button
              type="button"
              disabled={punching || attendance?.status === 'in'}
              onClick={() => handlePunch('in')}
              className="rounded-full bg-[#157547] px-5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#0f5d38] disabled:cursor-not-allowed disabled:border disabled:border-[#b9e2c9] disabled:bg-[#e6f4ec] disabled:text-[#157547] disabled:shadow-none"
            >
              IN
            </button>
            <button
              type="button"
              disabled={punching || attendance?.status !== 'in'}
              onClick={() => handlePunch('break')}
              className="rounded-full bg-[#c25e1a] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#a64e13] disabled:cursor-not-allowed disabled:border disabled:border-[#f0cbb2] disabled:bg-[#fdf1e8] disabled:text-[#a05a2c] disabled:shadow-none"
            >
              BREAK
            </button>
            <button
              type="button"
              disabled={punching || attendance?.status !== 'on_break'}
              onClick={() => handlePunch('break_end')}
              className="rounded-full bg-[#1d63dc] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#1750b5] disabled:cursor-not-allowed disabled:border disabled:border-[#c8dcfb] disabled:bg-[#edf4ff] disabled:text-[#1d4ed8] disabled:shadow-none"
            >
              BREAK END
            </button>
            <button
              type="button"
              disabled={punching || !attendance || attendance.status === 'not_marked' || attendance.status === 'out'}
              onClick={() => handlePunch('out')}
              className="rounded-full bg-[#b91c1c] px-5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:border disabled:border-[#f5c7c7] disabled:bg-[#fdf2f2] disabled:text-[#b91c1c] disabled:shadow-none"
            >
              OUT
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('my_attendance')}
          className="text-[12px] font-semibold text-[#3f5970] hover:underline"
        >
          My Attendance →
        </button>
      </div>

      {/* Primary 3-Column Bento Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Card 1: Work overview */}
        <section className="card-surface flex flex-col p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[#16232e]">Work overview</h3>
            <span className="rounded-full border border-[#e3e9ee] bg-[#fafbfc] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#5a6c7a]">
              Live
            </span>
          </div>

          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-[32px] font-bold leading-none text-[#16232e]">{metrics.openActionItems}</span>
            <span className="text-[11.5px] leading-tight text-[#738391]">
              Open action<br />items
            </span>
          </div>

          {/* Slim 4-color segmented bar */}
          <div className="mt-4 flex h-[3px] w-full overflow-hidden rounded-full bg-[#edf1f4]">
            {metrics.openActionItems === 0 ? (
              <>
                <div className="w-1/4 bg-[#cf5a5a]/45" />
                <div className="w-1/4 bg-[#d9a63c]/45" />
                <div className="w-1/4 bg-[#657e96]/45" />
                <div className="w-1/4 bg-[#c5ced6]/65" />
              </>
            ) : (
              <>
                <div style={{ width: `${segRed}%` }} className="bg-[#cf5a5a]" />
                <div style={{ width: `${segAmber}%` }} className="bg-[#d9a63c]" />
                <div style={{ width: `${segSlate}%` }} className="bg-[#657e96]" />
                <div style={{ width: `${segGray}%` }} className="bg-[#9fb1c1]" />
              </>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10.5px] text-[#5e707f]">
            <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-[#cf5a5a]" /> {metrics.overdue} Overdue</span>
            <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-[#d9a63c]" /> {metrics.pendingInternal} Your action</span>
            <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-[#657e96]" /> {metrics.pendingClient} With client</span>
            <span className="inline-flex items-center gap-1"><i className="h-1.5 w-1.5 rounded-full bg-[#b5c0ca]" /> {metrics.deadlines24h} Due soon</span>
          </div>

          {/* 2x3 Inner KPI Grid matching screenshot */}
          <div className="mt-4 grid grid-cols-3 divide-x divide-y divide-[#e8edf1] overflow-hidden rounded-xl border border-[#e8edf1] bg-[#fafbfc]">
            {[
              { label: 'Overdue tasks', value: metrics.overdue, icon: Clock, target: 'tasks' as PageKey },
              { label: 'Pending internal reviews', value: metrics.pendingInternal, icon: Eye, target: 'workflow' as PageKey },
              { label: 'Pending client approvals', value: metrics.pendingClient, icon: Send, target: 'workflow' as PageKey },
              { label: 'Ready to upload', value: metrics.readyToUpload, icon: Upload, target: 'workflow' as PageKey },
              { label: 'Tasks due today', value: metrics.dueToday, icon: Calendar, target: 'tasks' as PageKey },
              { label: 'Approval deadlines in 24 h', value: metrics.deadlines24h, icon: Hourglass, target: 'workflow' as PageKey },
            ].map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.label}
                  type="button"
                  onClick={() => onNavigate(tile.target)}
                  className="flex flex-col items-center justify-center px-2 py-4 text-center transition hover:bg-white"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eef2f5] text-[#6d7f8e]">
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="mt-2 text-[22px] font-semibold leading-none text-[#16232e]">{tile.value}</div>
                  <div className="mt-1.5 text-[10px] leading-snug text-[#70808e]">{tile.label}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Card 2: Today's focus */}
        <section className="card-surface flex flex-col p-5 lg:col-span-4">
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-[#6d7f8e]" />
            <h3 className="text-[14px] font-bold text-[#16232e]">Today&apos;s focus</h3>
          </div>

          {actionRequiredItems.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e3f1e9] text-[#1f7d52]">
                <Check className="h-5 w-5" />
              </div>
              <div className="mt-3 text-[13.5px] font-bold text-[#16232e]">All clear</div>
              <p className="mt-1 max-w-[240px] text-[11.5px] leading-relaxed text-[#738391]">
                Nothing urgent right now. New reviews, overdue tasks and client decisions will appear here.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex-1 space-y-2.5">
              {actionRequiredItems.slice(0, 4).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.target)}
                  className="flex w-full items-start justify-between gap-2 rounded-xl border border-[#e8edf1] bg-[#fafbfc] px-3 py-2.5 text-left transition hover:border-[#c8d4de] hover:bg-white"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[#16232e]">{item.title}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[#738391]">{item.subtitle}</div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${item.tone}`}>
                    {item.badge}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Card 3: Activity (with 4 pill tabs, date picker & 7-day chart) */}
        <section className="card-surface flex flex-col p-5 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-[#16232e]">Activity</h3>
            <div className="flex items-center gap-1.5">
              <div
                onClick={openActivityDatePicker}
                title="Select date (DD/MM/YYYY)"
                className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#e3e9ee] bg-[#fafbfc] px-2.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#5a6c7a] transition hover:border-[#60a5fa]/60 hover:text-[#16232e] dark:border-[#334a5e] dark:bg-[#13202c] dark:text-[#cbd5e1] dark:hover:border-[#60a5fa] dark:hover:text-white"
              >
                <Calendar className="h-3 w-3 shrink-0" />
                <span>{formatDMY(activeDay?.dateKey || localTodayKey)}</span>
                <input
                  ref={activityDateRef}
                  type="date"
                  max={localTodayKey}
                  value={activeDay?.dateKey || localTodayKey}
                  onChange={(e) => {
                    const picked = e.target.value;
                    if (!picked || picked === localTodayKey) {
                      setSelectedDayKey(null);
                    } else {
                      setSelectedDayKey(picked);
                    }
                  }}
                  aria-label="Select activity date"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
              {!isViewingToday && (
                <button
                  type="button"
                  onClick={() => setSelectedDayKey(null)}
                  title="Reset to today"
                  aria-label="Reset to today"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#60a5fa]/40 bg-[#60a5fa]/15 text-[#2563eb] transition hover:bg-[#60a5fa]/25 dark:text-[#93c5fd]"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-[30px] font-bold leading-none tabular-nums text-[#16232e]">{weeklyTotalLabel}</span>
            <span className="whitespace-pre-line text-[11px] leading-tight text-[#738391]">{weeklySubLabel}</span>
          </div>

          <div className="mt-3.5 grid grid-cols-4 gap-1 rounded-xl bg-[#f4f7f9] p-1">
            {ACTIVITY_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActivityTab(tab)}
                className={`rounded-lg px-1.5 py-1 text-[10.5px] font-semibold transition ${
                  activityTab === tab
                    ? 'bg-white text-[#16232e] shadow-sm'
                    : 'text-[#6c7d8c] hover:text-[#16232e]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="mt-3 flex-1">
            {weeklyData.every((d) => d.value === 0) && (
              <p className="text-[11px] text-[#738391]">
                No logged {activityTab.toLowerCase()} recorded in the last 7 days.
              </p>
            )}
            <div className="mt-2 h-32 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyData}
                  margin={{ top: 8, right: 2, left: 2, bottom: 0 }}
                  style={{ cursor: 'pointer' }}
                  onClick={(state) => handleChartDayClick(state)}
                >
                  <XAxis
                    dataKey="day"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.14)', radius: 6 }}
                    contentStyle={{
                      fontSize: 11,
                      borderRadius: 10,
                      border: '1px solid #334a5e',
                      backgroundColor: '#1b2936',
                      color: '#f1f5f9',
                      boxShadow: '0 6px 18px rgba(0,0,0,0.28)',
                    }}
                    labelStyle={{ color: '#94a3b8', fontWeight: 600, marginBottom: 2 }}
                    itemStyle={{ color: '#f8fafc', fontWeight: 700 }}
                    labelFormatter={(_label, payload) => {
                      const row = payload?.[0]?.payload as { day?: string; dateKey?: string } | undefined;
                      return row?.dateKey ? `${row.day} · ${formatDMY(row.dateKey)}` : String(_label || '');
                    }}
                    formatter={(value: number | string) => {
                      const n = Number(value) || 0;
                      if (activityTab === 'Time') return [formatDuration(n), 'Logged'];
                      return [String(n), activityTab];
                    }}
                  />
                  <Bar
                    dataKey="value"
                    cursor="pointer"
                    radius={[5, 5, 2, 2]}
                    minPointSize={3}
                  >
                    {weeklyData.map((entry) => {
                      const isSelected = activeDay?.dateKey === entry.dateKey;
                      return (
                        <Cell
                          key={entry.dateKey}
                          fill={isSelected ? '#60a5fa' : '#5b82a6'}
                          fillOpacity={isSelected ? 1 : 0.55}
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-center text-[10px] text-[#738391]">
              {isViewingToday ? 'Click a bar or date above to view another day' : 'Click same bar or ↺ to return to today'}
            </p>
          </div>
        </section>
      </div>

      {/* Bottom 2-Column Row (matching asymmetric screenshot proportions) */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Action required */}
        <section className="card-surface p-5 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-bold text-[#16232e]">Action required</h3>
            <span className="text-[11.5px] text-[#738391]">One entry per task, most urgent first</span>
          </div>

          {actionRequiredItems.length === 0 ? (
            <div className="mt-3 rounded-xl border border-[#e8edf1] bg-[#fafbfc] px-4 py-5 text-center text-[12px] text-[#6d7f8e]">
              Nothing needs attention right now.
            </div>
          ) : (
            <div className="mt-3 divide-y divide-[#edf1f4] overflow-hidden rounded-xl border border-[#e8edf1]">
              {actionRequiredItems.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => onNavigate(row.target)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 bg-white px-4 py-3 text-left transition hover:bg-[#f7f9fb]"
                >
                  <div>
                    <div className="text-[13px] font-semibold text-[#16232e]">{row.title}</div>
                    <div className="text-[11.5px] text-[#738391]">{row.subtitle}</div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${row.tone}`}>
                    {row.badge}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Project overview */}
        <section className="card-surface flex flex-col p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-[#6d7f8e]" />
              <h3 className="text-[14px] font-bold text-[#16232e]">Project overview</h3>
            </div>
            <span className="text-[11px] text-[#738391]">{workflows.length} active cycles</span>
          </div>

          <div className="mt-3 space-y-2.5">
            {workflows.length === 0 ? (
              <div className="rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-4 text-center text-[12px] text-[#738391]">
                No active project cycles visible for this role.
              </div>
            ) : (
              workflows.slice(0, 3).map((wf) => {
                const stageNum = STAGE_INDEX[wf.stage] || 1;
                const pct = Math.round((stageNum / 15) * 100);
                const onTrack = pct >= 40;
                const canDeleteWf = ['admin', 'sr_pm', 'jr_pm'].includes(user.role);
                return (
                  <div
                    key={wf.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigate('workflow')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigate('workflow');
                      }
                    }}
                    className="w-full cursor-pointer rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-3.5 text-left transition hover:border-[#c8d4de] hover:bg-white"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#738391]">
                      <span>
                        ✓ {wf.assets.length} uploaded · {pct}% · {wf.stage.replace(/_/g, ' ')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            onTrack ? 'bg-[#e3f2ea] text-[#177045]' : 'bg-[#edf1f4] text-[#5c6f7f]'
                          }`}
                        >
                          {onTrack ? 'On track' : 'In progress'}
                        </span>
                        {canDeleteWf && (
                          <button
                            type="button"
                            title={`Delete "${wf.clientName}: ${wf.title}"`}
                            aria-label={`Delete ${wf.title}`}
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (
                                !window.confirm(
                                  `Delete "${wf.clientName}: ${wf.title}"?\n\nThis will permanently remove this project item.`
                                )
                              ) {
                                return;
                              }
                              setError('');
                              try {
                                await api.deleteWorkflow(wf.id);
                                setWorkflows((prev) => prev.filter((item) => item.id !== wf.id));
                                broadcastTaskSync();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to delete project item.');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-bold text-[#16232e]">{wf.clientName}</span>
                      <span className="text-[12px] font-semibold text-[#3f5263]">{pct}%</span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#738391]">
                      {wf.title} · due {wf.dueDate}
                    </div>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#e3e9ee]">
                      <div className="h-full rounded-full bg-[#4e6c87]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="mt-3 text-left text-[12px] font-semibold text-[#3f5970] hover:underline"
          >
            Open Tasks →
          </button>
        </section>
      </div>

      {/* Automatic Real-Time Task Synchronisation Board (Employee & PM Views) */}
      <TaskSyncBoard onOpenTaskPage={() => onNavigate('tasks')} />
    </div>
  );
}
