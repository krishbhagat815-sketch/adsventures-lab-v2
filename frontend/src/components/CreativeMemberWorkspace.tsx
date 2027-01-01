import {
  Activity,
  AlertCircle,
  Calendar,
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  FolderKanban,
  Forward,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type DepartmentWorkspaceResponse } from '../api';
import { useAuth } from '../context/AuthContext';
import { A4NoteSheetModal, A4NoteTrigger } from './A4NoteSheetModal';
import { broadcastTaskSync, subscribeTaskSync } from './liveSync';
import { ChatUnreadBadge, NotificationBell } from './NotificationBell';
import { RefreshPageButton } from './RefreshPageButton';
import { ThemeToggleButton } from './ThemeToggle';
import { UserAvatar } from './UserAvatar';
import { AttendancePage } from '../pages/AttendancePage';
import { EnhancedProfilePage } from '../pages/EnhancedProfilePage';
import { HrRequestFormPage } from '../pages/PersonalHrSection';
import { ProjectsPage } from '../pages/ProjectsPage';
import { TeamChatPage } from '../pages/TeamChatPage';
import { CalendarPage } from '../pages/WorkspaceViewsPage';
import {
  ROLE_META,
  type AttendanceAction,
  type AttendanceRecord,
  type ClientRecord,
  type TaskItem,
  type TaskPriority,
  type TaskStatus,
  type UserActivityEvent,
  type WorkflowItem,
} from '../types';

type CreativeNavKey =
  | 'dashboard'
  | 'tasks'
  | 'projects'
  | 'dept_calendar'
  | 'activity'
  | 'dept_chat'
  | 'personal_profile'
  | 'personal_attendance'
  | 'personal_regularization'
  | 'personal_leave'
  | 'personal_comp_off';

const MY_TASK_TABS = [
  'All',
  'Today',
  'Tomorrow',
  'Overdue',
  'Waiting for Review',
  'Changes Required',
  'In Progress',
  'Extra Tasks',
  'Completed',
] as const;

type MyTaskTab = (typeof MY_TASK_TABS)[number];

const PRIORITY_DOT: Record<TaskPriority, string> = {
  urgent: 'bg-[#cf4a4a]',
  high: 'bg-[#d97706]',
  medium: 'bg-[#4e6c87]',
  low: 'bg-[#94a3b8]',
};

const PRIORITY_BADGE: Record<TaskPriority, { label: string; cls: string }> = {
  urgent: { label: 'Urgent', cls: 'bg-[#fbeaea] text-[#b43c3c]' },
  high: { label: 'High', cls: 'bg-[#fef3e2] text-[#b45309]' },
  medium: { label: 'Medium', cls: 'bg-[#edf2f6] text-[#3b5973]' },
  low: { label: 'Low', cls: 'bg-[#f1f4f7] text-[#6d7f8e]' },
};

const STATUS_BADGE: Record<TaskStatus, { label: string; cls: string }> = {
  new: { label: 'Not Started', cls: 'bg-[#f1f4f7] text-[#556776]' },
  assigned: { label: 'Assigned', cls: 'bg-[#edf2f6] text-[#455c70]' },
  accepted: { label: 'Accepted', cls: 'bg-[#e6f7f5] text-[#0f766e]' },
  in_progress: { label: 'In Progress', cls: 'bg-[#e8f0f8] text-[#2e5a88]' },
  completed_pending_review: { label: 'Submitted for Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  under_review: { label: 'Waiting for Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  revision_required: { label: 'Changes Required', cls: 'bg-[#fbeaea] text-[#b43c3c]' },
  approved: { label: 'PM Approved', cls: 'bg-[#e4f3ea] text-[#177045]' },
  rejected: { label: 'Rejected', cls: 'bg-[#fbeaea] text-[#a93b3b]' },
  completed: { label: 'Completed', cls: 'bg-[#e4f3ea] text-[#177045]' },
};

const DEFAULT_CREATIVE_SIDEBAR_GRADIENT =
  'linear-gradient(178deg, #1a276c 0%, #164b77 52%, #13766e 100%)';

function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getEffectiveLoggedSeconds(task: TaskItem, nowMs: number): number {
  const base = task.loggedSeconds || 0;
  if (!task.timerRunning || !task.timerStartedAt) return base;
  const startedMs = new Date(task.timerStartedAt).getTime();
  if (Number.isNaN(startedMs) || nowMs <= startedMs) return base;
  return base + Math.floor((nowMs - startedMs) / 1000);
}

function formatDurationMinutes(totalSeconds: number): string {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatLiveTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function resolveCreativeSidebarBg(uid?: string | null): string {
  if (!uid || typeof window === 'undefined') return DEFAULT_CREATIVE_SIDEBAR_GRADIENT;
  try {
    const raw = localStorage.getItem(`avl_profile_prefs_${uid}`);
    if (!raw) return DEFAULT_CREATIVE_SIDEBAR_GRADIENT;
    const parsed = JSON.parse(raw) as {
      themeMode?: string;
      primaryHex?: string;
      secondaryHex?: string;
    };
    if (parsed.themeMode === 'solid' && parsed.primaryHex) return parsed.primaryHex;
    if (parsed.themeMode === 'gradient' && parsed.primaryHex && parsed.secondaryHex) {
      return `linear-gradient(160deg, ${parsed.primaryHex} 0%, ${parsed.secondaryHex} 100%)`;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CREATIVE_SIDEBAR_GRADIENT;
}

export function CreativeMemberWorkspace({
  ws,
  onNavigate,
  onRefreshWorkspace,
}: {
  ws: DepartmentWorkspaceResponse;
  onNavigate: (path: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}) {
  const { portalUser, users, logoutPortal } = useAuth();
  const [activeKey, setActiveKey] = useState<CreativeNavKey>('dashboard');
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [attendance, setAttendance] = useState<AttendanceRecord | null>(null);
  const [punching, setPunching] = useState(false);

  const [tasks, setTasks] = useState<TaskItem[]>(ws.tasks || []);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>(ws.projects || []);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [activityEvents, setActivityEvents] = useState<UserActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);

  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // My Tasks filters (matching Screenshot 1)
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [contentTypeFilter, setContentTypeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [activeTab, setActiveTab] = useState<MyTaskTab>('All');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Task Detail Modal state
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [completeNote, setCompleteNote] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [forwardDept, setForwardDept] = useState('all');
  const [forwardToUid, setForwardToUid] = useState('');
  const [forwardNote, setForwardNote] = useState('');
  const [modalError, setModalError] = useState('');
  const [a4ViewNoteOpen, setA4ViewNoteOpen] = useState(false);

  // Senior Assign Task modal state (only used when senior has assignable juniors)
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssigneeUid, setNewAssigneeUid] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newDueDate, setNewDueDate] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [newWorkflowId, setNewWorkflowId] = useState('');
  const [a4CreateNoteOpen, setA4CreateNoteOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    const [attRes, tasksRes, wfRes, clRes] = await Promise.all([
      api.attendanceMe().catch(() => null),
      api.tasks().catch(() => ({ tasks: ws.tasks || [] })),
      api.workflows().catch(() => ({ workflows: ws.projects || [] })),
      api.clients().catch(() => ({ clients: [] })),
    ]);
    if (attRes) setAttendance(attRes.today);
    setTasks(tasksRes.tasks);
    setWorkflows(wfRes.workflows);
    setClients(clRes.clients.filter((c) => c.status === 'Active'));
  }, [ws.tasks, ws.projects]);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    try {
      const res = await api.userPortal.activity();
      setActivityEvents(res.events);
    } catch {
      // ignore
    } finally {
      setActivityLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const unsub = subscribeTaskSync(() => {
      void loadData();
      if (activeKey === 'activity') void loadActivity();
    });
    const onManualRefresh = () => {
      void loadData();
      if (activeKey === 'activity') void loadActivity();
    };
    window.addEventListener('avl:manual-refresh', onManualRefresh);
    return () => {
      unsub();
      window.removeEventListener('avl:manual-refresh', onManualRefresh);
    };
  }, [loadData, loadActivity, activeKey]);

  useEffect(() => {
    if (activeKey === 'activity') {
      void loadActivity();
    }
  }, [activeKey, loadActivity]);

  // Listen for notification bell open-task events
  useEffect(() => {
    const pendingId = sessionStorage.getItem('avl_pending_task_id');
    if (pendingId) {
      sessionStorage.removeItem('avl_pending_task_id');
      setActiveKey('tasks');
      setSelectedTaskId(pendingId);
    }
    const onOpenTask = (ev: Event) => {
      const custom = ev as CustomEvent<{ taskId?: string }>;
      if (custom.detail?.taskId) {
        sessionStorage.removeItem('avl_pending_task_id');
        setActiveKey('tasks');
        setSelectedTaskId(custom.detail.taskId);
        setModalError('');
        void loadData();
      }
    };
    window.addEventListener('avl:open-task', onOpenTask);
    return () => window.removeEventListener('avl:open-task', onOpenTask);
  }, [loadData]);

  // Tick every second only when at least one task timer is actively running
  const hasRunningTimer = useMemo(
    () => tasks.some((t) => t.assigneeUid === portalUser?.uid && t.timerRunning),
    [tasks, portalUser?.uid]
  );

  useEffect(() => {
    if (!hasRunningTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningTimer]);

  const handlePunch = async (action: AttendanceAction) => {
    setPunching(true);
    setFeedback(null);
    try {
      const res = await api.attendancePunch(action);
      setAttendance(res.today);
      if (action === 'in') setBannerDismissed(true);
      await loadData();
      if (activeKey === 'activity') await loadActivity();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to record attendance.' });
    } finally {
      setPunching(false);
    }
  };

  const handleAcceptTask = async (taskId: string) => {
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.acceptTask(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      broadcastTaskSync();
      await loadData();
      if (activeKey === 'activity') await loadActivity();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not accept task.';
      setFeedback({ kind: 'err', text: msg });
      setModalError(msg);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleStartWork = async (taskId: string) => {
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.startTaskWork(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      broadcastTaskSync();
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start work timer.';
      setFeedback({ kind: 'err', text: msg });
      setModalError(msg);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handlePauseTimer = async (taskId: string) => {
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.pauseTaskTimer(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not pause timer.';
      setFeedback({ kind: 'err', text: msg });
      setModalError(msg);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSubmitComplete = async (taskId: string, comment?: string) => {
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.completeTask(taskId, comment);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      setCompleteNote('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit task.';
      setFeedback({ kind: 'err', text: msg });
      setModalError(msg);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleReturnForReview = async (taskId: string, reason: string) => {
    if (reason.trim().length < 2) {
      setModalError('Please enter a reason or note before returning for review.');
      return;
    }
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.returnTaskForReview(taskId, reason.trim());
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      setReturnReason('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not return task.';
      setModalError(msg);
      setFeedback({ kind: 'err', text: msg });
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleForwardTask = async (taskId: string, targetUid: string, note: string) => {
    if (!targetUid) {
      setModalError('Please select a team member to forward this task to.');
      return;
    }
    setBusyTaskId(taskId);
    setFeedback(null);
    setModalError('');
    try {
      const res = await api.reassignTask(taskId, targetUid, note.trim() || undefined);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setFeedback({ kind: 'ok', text: res.message });
      setForwardNote('');
      setForwardToUid('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to forward task.';
      setModalError(msg);
      setFeedback({ kind: 'err', text: msg });
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDeleteTask = async (task: TaskItem) => {
    if (!portalUser || (portalUser.role !== 'admin' && task.assignedByUid !== portalUser.uid)) return;
    if (!window.confirm(`Delete "${task.title}"? This will remove it for both you and the assignee.`)) return;
    setBusyTaskId(task.id);
    try {
      await api.deleteTask(task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      if (selectedTaskId === task.id) setSelectedTaskId(null);
      setFeedback({ kind: 'ok', text: `Deleted "${task.title}".` });
      broadcastTaskSync();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to delete task.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const userMap = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const wfMap = useMemo(() => new Map(workflows.map((w) => [w.id, w])), [workflows]);

  // Tasks strictly belonging to the logged-in Editor / Graphic Designer (or assigned by them if senior)
  const myTasks = useMemo(() => {
    if (!portalUser) return [];
    return tasks
      .filter((t) => t.assigneeUid === portalUser.uid)
      .slice()
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [tasks, portalUser]);

  const assignableJuniors = useMemo(() => {
    if (!portalUser || !ROLE_META[portalUser.role].isSenior) return [];
    return users.filter(
      (u) =>
        u.active &&
        u.uid !== portalUser.uid &&
        u.role !== 'admin' &&
        u.role !== 'client' &&
        u.department !== 'hr' &&
        (u.departmentSlug || '') === (portalUser.departmentSlug || ws.department.slug)
    );
  }, [users, portalUser, ws.department.slug]);

  useEffect(() => {
    if (assignableJuniors.length > 0 && !assignableJuniors.some((u) => u.uid === newAssigneeUid)) {
      setNewAssigneeUid(assignableJuniors[0].uid);
    }
  }, [assignableJuniors, newAssigneeUid]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAssigneeUid) return;
    setCreating(true);
    setFeedback(null);
    try {
      await api.createTask({
        title: newTitle.trim(),
        description: newDesc.trim(),
        assigneeUid: newAssigneeUid,
        priority: newPriority,
        dueDate: newDueDate,
        workflowId: newWorkflowId || null,
      });
      setNewTitle('');
      setNewDesc('');
      setNewWorkflowId('');
      setCreateOpen(false);
      setFeedback({ kind: 'ok', text: 'Task assigned successfully.' });
      broadcastTaskSync();
      await loadData();
      await onRefreshWorkspace();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to assign task.' });
    } finally {
      setCreating(false);
    }
  };

  if (!portalUser) return null;

  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const isClosed = (s: TaskStatus) => ['approved', 'completed', 'rejected'].includes(s);
  const isSubmitted = (s: TaskStatus) => ['completed_pending_review', 'under_review'].includes(s);

  // Dashboard KPI metrics (matching Screenshot 3)
  const kpis = {
    overdue: myTasks.filter((t) => !isClosed(t.status) && !isSubmitted(t.status) && t.dueDate < todayStr).length,
    dueToday: myTasks.filter((t) => !isClosed(t.status) && t.dueDate === todayStr).length,
    due24h: myTasks.filter((t) => !isClosed(t.status) && t.dueDate <= tomorrowStr).length,
    inProgress: myTasks.filter((t) => t.status === 'in_progress').length,
    notStarted: myTasks.filter((t) => ['new', 'assigned', 'accepted'].includes(t.status)).length,
    changesRequired: myTasks.filter((t) => t.status === 'revision_required').length,
    waitingReview: myTasks.filter((t) => isSubmitted(t.status)).length,
    pmApproved: myTasks.filter((t) => t.status === 'approved').length,
    completed: myTasks.filter((t) => t.status === 'completed').length,
  };

  const totalLoggedSeconds = myTasks.reduce((sum, t) => sum + getEffectiveLoggedSeconds(t, nowMs), 0);

  // Next up queue: tasks ready to start, resume, or currently running
  const nextUpTasks = myTasks.filter((t) =>
    ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(t.status)
  );

  // Enriched rows for My Tasks table (Screenshot 1)
  const enrichedMyTasks = myTasks.map((t) => {
    const wf = t.workflowId ? wfMap.get(t.workflowId) : undefined;
    const clientName = wf?.clientName || 'Internal';
    const contentType = wf?.contentType || (t.workflowId ? 'Project Task' : 'Extra Task');
    return { task: t, wf, clientName, contentType };
  });

  const clientOptions = Array.from(
    new Set([...clients.map((c) => c.name), ...enrichedMyTasks.map((r) => r.clientName)])
  ).sort();
  const contentTypeOptions = Array.from(
    new Set(['Reel', 'Poster', 'Carousel', 'Promo Video', 'Extra Task', ...enrichedMyTasks.map((r) => r.contentType)])
  );

  const filteredMyTasks = enrichedMyTasks.filter(({ task, clientName, contentType }) => {
    if (search.trim()) {
      const q = search.toLowerCase();
      if (
        !task.title.toLowerCase().includes(q) &&
        !task.description.toLowerCase().includes(q) &&
        !clientName.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    if (clientFilter !== 'all' && clientName !== clientFilter) return false;
    if (contentTypeFilter !== 'all' && contentType !== contentTypeFilter) return false;
    if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;

    if (activeTab === 'Today' && task.dueDate !== todayStr) return false;
    if (activeTab === 'Tomorrow' && task.dueDate !== tomorrowStr) return false;
    if (activeTab === 'Overdue' && !(!isClosed(task.status) && !isSubmitted(task.status) && task.dueDate < todayStr)) {
      return false;
    }
    if (activeTab === 'Waiting for Review' && !isSubmitted(task.status)) return false;
    if (activeTab === 'Changes Required' && !['revision_required', 'rejected'].includes(task.status)) return false;
    if (activeTab === 'In Progress' && task.status !== 'in_progress') return false;
    if (activeTab === 'Extra Tasks' && Boolean(task.workflowId)) return false;
    if (activeTab === 'Completed' && !['completed', 'approved'].includes(task.status)) return false;
    return true;
  });

  const clearMyTaskFilters = () => {
    setSearch('');
    setClientFilter('all');
    setContentTypeFilter('all');
    setPriorityFilter('all');
    setActiveTab('All');
  };

  // Sidebar permission filter (defaults to showing all 5 Workspace + 5 Personal items)
  const allowedSet = Array.isArray(portalUser.allowedSidebarKeys)
    ? new Set(portalUser.allowedSidebarKeys)
    : null;
  const canSee = (key: string) => (allowedSet ? allowedSet.has(key) : true);

  const workspaceItems: { key: CreativeNavKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'dashboard', label: 'My Dashboard', Icon: LayoutGrid },
    { key: 'tasks', label: 'My Tasks', Icon: CheckSquare },
    { key: 'projects', label: 'Projects', Icon: FolderKanban },
    { key: 'dept_calendar', label: 'Calendar', Icon: Calendar },
    { key: 'activity', label: 'Activity', Icon: Activity },
    { key: 'dept_chat', label: 'Team Chat', Icon: MessageSquare },
  ];
  const workspaceNav = workspaceItems.filter((i) => i.key === 'activity' || i.key === 'projects' || canSee(i.key));

  const personalItems: { key: CreativeNavKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'personal_profile', label: 'Profile', Icon: User },
    { key: 'personal_attendance', label: 'My Attendance', Icon: Clock },
    { key: 'personal_regularization', label: 'Regularization', Icon: Edit3 },
    { key: 'personal_leave', label: 'Leave', Icon: CalendarCheck },
    { key: 'personal_comp_off', label: 'Comp-Off', Icon: CalendarPlus },
  ];
  const personalNav = personalItems.filter((i) => canSee(i.key));

  const pageTitleMap: Record<CreativeNavKey, string> = {
    dashboard: 'My Dashboard',
    tasks: 'My Tasks',
    projects: 'Projects',
    dept_calendar: 'Calendar',
    activity: 'Activity',
    dept_chat: 'Team Chat',
    personal_profile: 'Profile',
    personal_attendance: 'My Attendance',
    personal_regularization: 'Regularization',
    personal_leave: 'Leave',
    personal_comp_off: 'Comp-Off',
  };

  const firstName = portalUser.displayName.split(/\s+/)[0] || portalUser.displayName;
  const formattedFullDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const attStatus = attendance?.status || ws.attendanceStatus || 'not_marked';
  const statusPillLabel =
    attStatus === 'in'
      ? 'Marked IN'
      : attStatus === 'on_break'
        ? 'On Break'
        : attStatus === 'out'
          ? 'Marked OUT'
          : 'Not marked IN';

  const sidebarStyle = { background: resolveCreativeSidebarBg(portalUser.uid) };

  const sidebarNavCls = (active: boolean) =>
    `flex w-full items-center ${collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'} rounded-xl py-2 text-[12.5px] transition ${
      active
        ? 'border border-white/25 bg-white/15 font-semibold text-white shadow-sm'
        : 'border border-transparent font-medium text-white/80 hover:bg-white/10 hover:text-white'
    }`;

  const sidebar = (
    <div style={sidebarStyle} className="flex h-full flex-col text-white transition-all">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        {!collapsed ? (
          <div className="min-w-0">
            <img
              src="/brand/adsventureslab-white.png"
              alt="AdsVentures Lab"
              className="h-8 w-auto object-contain"
            />
            <div className="mt-1 text-[10px] font-medium text-white/70">Project &amp; Client Management</div>
          </div>
        ) : (
          <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-xs font-extrabold text-white">
            AL
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition hover:bg-white/20 lg:flex"
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1 text-white/75 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label="Workspace navigation">
        {!collapsed && (
          <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-wide text-white/60">
            Workspace
          </div>
        )}
        <div className="space-y-1">
          {workspaceNav.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              title={collapsed ? label : undefined}
              onClick={() => {
                setActiveKey(key);
                setMobileOpen(false);
              }}
              className={`relative ${sidebarNavCls(activeKey === key)}`}
            >
              <Icon className="h-4 w-4 shrink-0 text-white/85" />
              {!collapsed && <span className="truncate">{label}</span>}
              {key === 'dept_chat' && <ChatUnreadBadge compact={collapsed} />}
            </button>
          ))}
        </div>

        <div className="mt-5 border-t border-white/10 pt-3">
          {!collapsed && (
            <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-wide text-white/60">
              Personal
            </div>
          )}
          <div className="space-y-1">
            {personalNav.map(({ key, label, Icon }) => (
              <button
                key={key}
                type="button"
                title={collapsed ? label : undefined}
                onClick={() => {
                  setActiveKey(key);
                  setMobileOpen(false);
                }}
                className={sidebarNavCls(activeKey === key)}
              >
                <Icon className="h-4 w-4 shrink-0 text-white/85" />
                {!collapsed && <span className="truncate">{label}</span>}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Footer */}
      <div className="border-t border-white/10 px-3.5 py-3">
        {!collapsed && (
          <>
            <div className="flex items-center gap-2 text-[10.5px] font-medium text-white/75">
              <span className="h-2 w-2 rounded-full bg-[#38d399]" />
              <span>Live — connected</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveKey('personal_profile');
                setMobileOpen(false);
              }}
              className="mt-2.5 flex w-full items-center gap-2.5 rounded-lg p-1 text-left transition hover:bg-white/10"
              title="Open Profile, Photo & Ringtone Settings"
            >
              <UserAvatar name={portalUser.displayName} avatarUrl={portalUser.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-bold text-white">{portalUser.displayName}</div>
                <div className="mt-0.5">
                  <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white">
                    Team Member
                  </span>
                </div>
              </div>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={async () => {
            await logoutPortal('user');
            onNavigate('/user/login');
          }}
          title="Sign out"
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/25 py-1.5 text-[12px] font-semibold text-white/95 transition hover:bg-white/10"
        >
          <LogOut className="h-3.5 w-3.5" />
          {!collapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  // Activity Log grouped by date (matching Screenshot 2)
  const groupedActivity = useMemo(() => {
    const groups = new Map<string, { label: string; items: UserActivityEvent[] }>();
    for (const ev of activityEvents) {
      const dt = new Date(ev.timestamp);
      const dateKey = Number.isNaN(dt.getTime()) ? ev.timestamp.slice(0, 10) : dt.toISOString().slice(0, 10);
      const label = Number.isNaN(dt.getTime())
        ? dateKey
        : dt.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });
      const existing = groups.get(dateKey) || { label, items: [] };
      existing.items.push(ev);
      groups.set(dateKey, existing);
    }
    return Array.from(groups.values());
  }, [activityEvents]);

  const openTaskModal = (task: TaskItem) => {
    setSelectedTaskId(task.id);
    setModalError('');
    setCompleteNote('');
    setReturnReason('');
    setForwardDept('all');
    setForwardToUid('');
    setForwardNote('');
    if (task.assigneeUid === portalUser.uid && !task.readAt) {
      api
        .markTaskRead(task.id)
        .then((res) => {
          setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
        })
        .catch(() => {});
    }
  };

  const renderMyDashboard = () => (
    <div className="space-y-4">
      {/* Greeting + Quick Nav Pills (Screenshot 3) */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <h2 className="text-[24px] font-bold tracking-tight text-[#16232e]">
            {greetingForHour(new Date().getHours())}, {firstName}
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#738391]">
            {formattedFullDate} · Team Member · {ws.department.name}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveKey('tasks')}
            className="rounded-full bg-[#13265c] px-4 py-1.5 text-[12px] font-semibold text-white shadow-sm transition hover:bg-[#0f1d47]"
          >
            My Tasks
          </button>
          <button
            type="button"
            onClick={() => setActiveKey('dept_calendar')}
            className="rounded-full border border-[#dce3e9] bg-white px-4 py-1.5 text-[12px] font-semibold text-[#16232e] transition hover:bg-[#f6f8fa]"
          >
            Calendar
          </button>
        </div>
      </div>

      {/* Attendance Strip Card (Screenshot 3) */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] font-bold text-[#16232e]">Attendance</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              attStatus === 'in'
                ? 'bg-[#e6f4ec] text-[#157547]'
                : attStatus === 'on_break'
                  ? 'bg-[#fdf1e8] text-[#a05a2c]'
                  : 'bg-[#eff3f6] text-[#556776]'
            }`}
          >
            {statusPillLabel}
          </span>
          <div className="flex flex-wrap items-center gap-1.5 pl-1">
            <button
              type="button"
              disabled={punching || attStatus === 'in'}
              onClick={() => handlePunch('in')}
              className="rounded-full bg-[#157547] px-5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#0f5d38] disabled:cursor-not-allowed disabled:bg-[#cce7d7] disabled:text-[#157547] disabled:shadow-none"
            >
              IN
            </button>
            <button
              type="button"
              disabled={punching || attStatus !== 'in'}
              onClick={() => handlePunch('break')}
              className="rounded-full bg-[#c25e1a] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#a64e13] disabled:cursor-not-allowed disabled:bg-[#e5cfc0] disabled:text-white/90 disabled:shadow-none"
            >
              BREAK
            </button>
            <button
              type="button"
              disabled={punching || attStatus !== 'on_break'}
              onClick={() => handlePunch('break_end')}
              className="rounded-full bg-[#1d63dc] px-4 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#1750b5] disabled:cursor-not-allowed disabled:bg-[#c8d0e7] disabled:text-white/90 disabled:shadow-none"
            >
              BREAK END
            </button>
            <button
              type="button"
              disabled={punching || attStatus === 'not_marked' || attStatus === 'out'}
              onClick={() => handlePunch('out')}
              className="rounded-full bg-[#b91c1c] px-5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#991b1b] disabled:cursor-not-allowed disabled:bg-[#dfc2be] disabled:text-white/90 disabled:shadow-none"
            >
              OUT
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveKey('personal_attendance')}
          className="text-[12px] font-bold text-[#16232e] hover:underline"
        >
          My Attendance →
        </button>
      </div>

      {/* 5 KPI Stat Cards Row (Screenshot 3) */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {(
          [
            {
              value: kpis.overdue,
              label: 'Overdue',
              sub: kpis.overdue === 0 ? 'nothing overdue' : `${kpis.overdue} past deadline`,
              tab: 'Overdue' as MyTaskTab,
            },
            {
              value: kpis.dueToday,
              label: 'Due today',
              sub: `${kpis.due24h} due in the next 24 h`,
              tab: 'Today' as MyTaskTab,
            },
            {
              value: kpis.inProgress,
              label: 'In progress',
              sub: `${kpis.notStarted} not started`,
              tab: 'In Progress' as MyTaskTab,
            },
            {
              value: kpis.changesRequired,
              label: 'Changes required',
              sub: 'returned by the Sr. PM',
              tab: 'Changes Required' as MyTaskTab,
            },
            {
              value: kpis.waitingReview,
              label: 'Waiting for review',
              sub: `${kpis.pmApproved} PM approved · ${kpis.completed} completed`,
              tab: 'Waiting for Review' as MyTaskTab,
            },
          ] as const
        ).map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => {
              setActiveTab(card.tab);
              setActiveKey('tasks');
            }}
            className="card-surface p-4 text-left transition hover:border-[#c8d4de]"
          >
            <div className="text-[26px] font-bold leading-none text-[#16232e]">{card.value}</div>
            <div className="mt-2.5 text-[12.5px] font-semibold text-[#334656]">{card.label}</div>
            <div className="mt-0.5 text-[11px] text-[#738391]">{card.sub}</div>
          </button>
        ))}
      </div>

      {/* Next up Card (Screenshot 3) */}
      <section className="card-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-block border-b-2 border-[#164b77] pb-1 text-[14px] font-bold text-[#16232e]">
            Next up
          </h3>
          <span className="text-[11.5px] text-[#738391]">
            Start work = status &ldquo;In Progress&rdquo; + timer, in one step · My time logged:{' '}
            <strong className="text-[#334656]">{formatDurationMinutes(totalLoggedSeconds)}</strong>
          </span>
        </div>

        <div className="mt-3 rounded-xl border border-[#e3e9ee] bg-[#fafbfc] p-3">
          {nextUpTasks.length === 0 ? (
            <div className="py-3 text-center text-[12px] text-[#738391]">Nothing waiting to be started.</div>
          ) : (
            <div className="space-y-2">
              {nextUpTasks.slice(0, 6).map((task) => {
                const wf = task.workflowId ? wfMap.get(task.workflowId) : undefined;
                const clientName = wf?.clientName || 'Internal';
                const secs = getEffectiveLoggedSeconds(task, nowMs);
                const busy = busyTaskId === task.id;
                const badge = STATUS_BADGE[task.status];
                return (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e3e9ee] bg-white px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => openTaskModal(task)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[task.priority]}`} />
                        <span className="truncate text-[13px] font-semibold text-[#16232e] hover:underline">
                          {task.title}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {task.timerRunning && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f4ec] px-2 py-0.5 text-[10.5px] font-bold text-[#157547]">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#157547]" />
                            {formatLiveTimer(secs)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 pl-4 text-[11px] text-[#738391]">
                        {clientName} · Due {task.dueDate} · Logged {formatDurationMinutes(secs)}
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!task.timerRunning ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStartWork(task.id)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#13265c] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0f1d47] disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" />
                          {task.status === 'in_progress' || (task.loggedSeconds || 0) > 0 ? 'Resume' : 'Start work'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePauseTimer(task.id)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#dce3e9] bg-white px-3 py-1 text-[11px] font-semibold text-[#334656] transition hover:bg-[#f6f8fa] disabled:opacity-50"
                        >
                          <Pause className="h-3 w-3" /> Pause
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSubmitComplete(task.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#157547] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0f5d38] disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" /> Submit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* My tasks Summary Table (Screenshot 3) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="inline-block border-b-2 border-[#164b77] pb-1 text-[14px] font-bold text-[#16232e]">
            My tasks
          </h3>
          {myTasks.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveKey('tasks')}
              className="text-[12px] font-semibold text-[#164b77] hover:underline"
            >
              Open My Tasks →
            </button>
          )}
        </div>

        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {myTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-5 text-center text-[12px] text-[#738391]">
                      No tasks assigned yet.
                    </td>
                  </tr>
                ) : (
                  myTasks.slice(0, 8).map((task) => {
                    const wf = task.workflowId ? wfMap.get(task.workflowId) : undefined;
                    const clientName = wf?.clientName || 'Internal';
                    const badge = STATUS_BADGE[task.status];
                    const secs = getEffectiveLoggedSeconds(task, nowMs);
                    return (
                      <tr
                        key={task.id}
                        onClick={() => openTaskModal(task)}
                        className="cursor-pointer transition hover:bg-[#f8fafb]"
                      >
                        <td className="px-4 py-3 font-semibold text-[#16232e]">
                          <div className="flex items-center gap-2">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[task.priority]}`} />
                            <span className="truncate max-w-[280px]">{task.title}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#4c5e6d]">{clientName}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#4c5e6d]">{task.dueDate}</td>
                        <td className="px-4 py-3 text-right font-medium text-[#334656]">
                          {task.timerRunning ? formatLiveTimer(secs) : formatDurationMinutes(secs)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );

  const renderMyTasks = () => (
    <div className="space-y-3.5">
      {/* Search + Client / Content Type / Priority + Clear (Screenshot 1) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[210px] flex-1 max-w-[290px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8797a5]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks..."
            className="w-full rounded-xl border border-[#dce3e9] bg-white py-2 pl-8 pr-3 text-[12.5px] text-[#16232e] placeholder:text-[#8c9aa6] focus:border-[#164b77] focus:outline-none"
          />
        </div>

        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]"
        >
          <option value="all">All clients</option>
          {clientOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={contentTypeFilter}
          onChange={(e) => setContentTypeFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]"
        >
          <option value="all">All content types</option>
          {contentTypeOptions.map((ct) => (
            <option key={ct} value={ct}>
              {ct}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]"
        >
          <option value="all">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <button
          type="button"
          onClick={clearMyTaskFilters}
          className="px-2 py-1 text-[12px] font-semibold text-[#3f5263] hover:text-[#16232e]"
        >
          Clear
        </button>

        {assignableJuniors.length > 0 && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#13265c] px-3.5 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-[#0f1d47]"
          >
            <Plus className="h-3.5 w-3.5" /> Assign Task
          </button>
        )}
      </div>

      {/* 9 Filter Pills (Screenshot 1) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {MY_TASK_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition ${
              activeTab === tab
                ? 'border-[#1f303e] bg-white text-[#16232e] shadow-sm'
                : 'border-[#e3e9ee] bg-[#fafbfc] text-[#4c5e6d] hover:bg-white'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Clean White Tasks Table (Screenshot 1) */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="w-9 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all tasks"
                    checked={filteredMyTasks.length > 0 && filteredMyTasks.every((r) => selectedIds.has(r.task.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(filteredMyTasks.map((r) => r.task.id)));
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                    className="rounded border-[#cfd8e0]"
                  />
                </th>
                <th className="px-3 py-3">Task</th>
                <th className="px-3 py-3">Client</th>
                <th className="px-3 py-3">Content type</th>
                <th className="px-3 py-3">Priority</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-4 py-3">Internal deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {filteredMyTasks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-5 text-center text-[12px] text-[#738391]">
                    No tasks match these filters.
                  </td>
                </tr>
              ) : (
                filteredMyTasks.map(({ task, clientName, contentType }) => {
                  const pBadge = PRIORITY_BADGE[task.priority];
                  const sBadge = STATUS_BADGE[task.status];
                  const secs = getEffectiveLoggedSeconds(task, nowMs);
                  const canWork = ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(
                    task.status
                  );
                  const busy = busyTaskId === task.id;
                  return (
                    <tr key={task.id} className="hover:bg-[#f8fafb]">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${task.title}`}
                          checked={selectedIds.has(task.id)}
                          onChange={(e) => {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(task.id);
                              else next.delete(task.id);
                              return next;
                            });
                          }}
                          className="rounded border-[#cfd8e0]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => openTaskModal(task)}
                          className="text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#16232e] hover:underline">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[task.priority]}`} />
                            <span className="truncate max-w-[240px]">{task.title}</span>
                            {!task.workflowId && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800">
                                Extra
                              </span>
                            )}
                          </div>
                          {task.description && (
                            <div className="mt-0.5 truncate max-w-[260px] pl-3.5 text-[11px] text-[#7c8c99]">
                              {task.description}
                            </div>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-3 font-medium text-[#2f4252]">{clientName}</td>
                      <td className="px-3 py-3 text-[#4c5e6d]">{contentType}</td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${pBadge.cls}`}>
                          {pBadge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${sBadge.cls}`}>
                            {sBadge.label}
                          </span>
                          {task.timerRunning && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f4ec] px-2 py-0.5 text-[10.5px] font-bold text-[#157547]">
                              {formatLiveTimer(secs)}
                            </span>
                          )}
                          {(task.status === 'new' || task.status === 'assigned') &&
                            task.assigneeUid === portalUser.uid && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleAcceptTask(task.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#99e0d9] bg-[#e6f7f5] px-2 py-0.5 text-[10.5px] font-semibold text-[#0f766e] hover:bg-[#ccf0eb] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-2.5 w-2.5" /> Accept
                              </button>
                            )}
                          {canWork && !task.timerRunning && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleStartWork(task.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-[#13265c] px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-[#0f1d47] disabled:opacity-50"
                            >
                              <Play className="h-2.5 w-2.5" /> Start
                            </button>
                          )}
                          {canWork && task.timerRunning && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handlePauseTimer(task.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#334656] hover:bg-[#f1f4f7] disabled:opacity-50"
                            >
                              <Pause className="h-2.5 w-2.5" /> Pause
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openTaskModal(task)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#334656] hover:bg-[#f1f4f7]"
                          >
                            <Eye className="h-2.5 w-2.5" /> View
                          </button>
                          {(portalUser.role === 'admin' || task.assignedByUid === portalUser.uid) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteTask(task)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              <Trash2 className="h-2.5 w-2.5" /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[#3f5263]">{task.dueDate}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  const renderActivity = () => (
    <div className="space-y-3">
      <div>
        <h2 className="inline-block border-b-2 border-[#164b77] pb-1 text-[14px] font-bold text-[#16232e]">
          Activity log
        </h2>
      </div>

      <div className="card-surface overflow-hidden">
        {activityLoading && activityEvents.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">Loading activity log…</div>
        ) : groupedActivity.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">No activity recorded yet.</div>
        ) : (
          <div className="divide-y divide-[#edf1f4]">
            {groupedActivity.map((group) => (
              <div key={group.label} className="px-5 py-4">
                <div className="mb-3 text-[12px] font-bold text-[#16232e]">{group.label}</div>
                <div className="space-y-0">
                  {group.items.map((ev, idx) => {
                    const isReview = ev.kind === 'review';
                    const isLast = idx === group.items.length - 1;
                    const dt = new Date(ev.timestamp);
                    const timeStr = Number.isNaN(dt.getTime())
                      ? ''
                      : dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
                    return (
                      <div key={ev.id} className="relative flex items-start justify-between gap-4 pb-4 last:pb-0">
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className="absolute left-[13px] top-7 bottom-0 w-px bg-[#e8edf1]"
                          />
                        )}
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                              isReview
                                ? 'bg-[#fdf4df] text-[#9b6b12]'
                                : 'bg-[#f1f4f7] text-[#6d7f8e]'
                            }`}
                          >
                            {isReview ? <Eye className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                          </span>
                          <div className="min-w-0 pt-0.5">
                            <div className="text-[12.5px] font-medium text-[#2c3f4e]">{ev.message}</div>
                            <div className="mt-0.5 text-[11px] text-[#7c8c99]">{ev.actorName}</div>
                          </div>
                        </div>
                        <span className="shrink-0 pt-0.5 text-[11px] font-medium text-[#738391]">{timeStr}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderMainContent = () => {
    switch (activeKey) {
      case 'dashboard':
        return renderMyDashboard();
      case 'tasks':
        return renderMyTasks();
      case 'projects':
        return <ProjectsPage onAssignTaskForProject={() => setActiveKey('tasks')} />;
      case 'dept_calendar':
        return <CalendarPage />;
      case 'activity':
        return renderActivity();
      case 'dept_chat':
        return <TeamChatPage />;
      case 'personal_profile':
        return <EnhancedProfilePage departmentName={ws.department.name} />;
      case 'personal_attendance':
        return <AttendancePage mode="personal" />;
      case 'personal_regularization':
        return <HrRequestFormPage type="regularization" />;
      case 'personal_leave':
        return <HrRequestFormPage type="leave" />;
      case 'personal_comp_off':
        return <HrRequestFormPage type="comp_off" />;
      default:
        return renderMyDashboard();
    }
  };

  const selectedTask = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) || null : null;

  return (
    <div className="flex min-h-screen bg-[#f4f7f9]">
      <aside className={`hidden shrink-0 transition-all lg:block ${collapsed ? 'w-[68px]' : 'w-[228px]'}`}>
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#16232e]/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[228px]">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between gap-3 border-b border-[#e3e9ee] bg-white px-4 lg:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#dce3e9] p-1.5 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[18px] font-bold tracking-tight text-[#1a2b7a] dark:text-[#9ec5ea]">
              {pageTitleMap[activeKey]}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <RefreshPageButton />
            <ThemeToggleButton portal="user" />
            <NotificationBell
              onOpenTask={() => {
                setActiveKey('tasks');
              }}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1480px] flex-1 space-y-4 p-4 lg:px-7 lg:py-4">
          {!bannerDismissed && attStatus === 'not_marked' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e3e9ee] bg-white px-4 py-2 shadow-sm">
              <div className="flex items-center gap-2.5 text-[12.5px] text-[#4c5e6d]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#b8c4ce]" />
                <span>
                  <strong className="font-bold text-[#16232e]">You have not marked IN today.</strong> Logging in does not
                  mark attendance. Press IN when you start work — task timers need it.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={punching}
                  onClick={() => handlePunch('in')}
                  className="rounded-full bg-[#157547] px-3.5 py-1 text-[11.5px] font-bold text-white transition hover:bg-[#0f5d38] disabled:opacity-50"
                >
                  IN
                </button>
                <button
                  type="button"
                  onClick={() => setBannerDismissed(true)}
                  className="text-[12px] font-semibold text-[#3f5263] hover:text-[#16232e]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                feedback.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <span className="flex items-center gap-2">
                {feedback.kind === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                {feedback.text}
              </span>
              <button type="button" onClick={() => setFeedback(null)} className="text-[11px] font-bold opacity-70 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {renderMainContent()}
        </main>
      </div>

      {/* Task Details, Timer & Actions Modal */}
      {selectedTask && (() => {
        const sBadge = STATUS_BADGE[selectedTask.status];
        const assigneeName = selectedTask.assigneeName || userMap.get(selectedTask.assigneeUid)?.displayName || ROLE_META[selectedTask.assigneeRole].short;
        const assignerName = selectedTask.assignedByName || userMap.get(selectedTask.assignedByUid)?.displayName || ROLE_META[selectedTask.assignedByRole].short;
        const canWork = ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(selectedTask.status) && selectedTask.assigneeUid === portalUser.uid;
        const secs = getEffectiveLoggedSeconds(selectedTask, nowMs);
        const busy = busyTaskId === selectedTask.id;

        const forwardTargets = users.filter((u) => {
          if (!u.active || u.role === 'client' || u.uid === selectedTask.assigneeUid) return false;
          if (u.uid === portalUser.uid || u.role === 'admin') return false;
          if (u.department === 'hr' || u.role === 'hr_manager' || u.departmentSlug === 'hr') return false;
          if (u.role === 'jr_pm') return false;
          return true;
        });
        const deptSlugOf = (u: { role: string; departmentSlug?: string; department: string }) =>
          u.departmentSlug || u.department;
        const forwardDeptOptions = Array.from(new Set(forwardTargets.map(deptSlugOf))).sort();
        const filteredForwardTargets =
          forwardDept === 'all' ? forwardTargets : forwardTargets.filter((u) => deptSlugOf(u) === forwardDept);
        const effectiveForwardUid = filteredForwardTargets.some((u) => u.uid === forwardToUid)
          ? forwardToUid
          : filteredForwardTargets[0]?.uid || '';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setSelectedTaskId(null)}>
            <div className="card-surface max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3 border-b border-[#edf1f4] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${sBadge.cls}`}>
                      {sBadge.label}
                    </span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-bold ${PRIORITY_BADGE[selectedTask.priority].cls}`}>
                      {PRIORITY_BADGE[selectedTask.priority].label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#f1f4f7] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#334656]">
                      <Clock className="h-3 w-3" />
                      {selectedTask.timerRunning ? formatLiveTimer(secs) : formatDurationMinutes(secs)}
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-[#16232e]">{selectedTask.title}</h3>
                </div>
                <button type="button" onClick={() => setSelectedTaskId(null)} className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]">
                  <X className="h-4 w-4" />
                </button>
              </div>

              {modalError && (
                <div role="alert" className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="mt-4 grid gap-3 rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-4 text-xs sm:grid-cols-2">
                <div><span className="text-[#738391]">Assigned By:</span> <strong className="text-[#16232e]">{assignerName}</strong></div>
                <div><span className="text-[#738391]">Assigned To:</span> <strong className="text-[#16232e]">{assigneeName}</strong></div>
                <div><span className="text-[#738391]">Internal Deadline:</span> <strong className="text-[#16232e]">{selectedTask.dueDate}</strong></div>
                <div><span className="text-[#738391]">Time Logged:</span> <strong className="text-[#16232e]">{formatDurationMinutes(secs)}</strong></div>
              </div>

              {selectedTask.description && (
                <button
                  type="button"
                  onClick={() => setA4ViewNoteOpen(true)}
                  className="mt-3 block w-full rounded-xl border border-[#e8edf1] bg-white p-3.5 text-left text-xs leading-relaxed text-[#2c3f4e] transition hover:border-[#164b77]"
                >
                  <div className="mb-1 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#738391]">
                    <span>Brief / Instructions</span>
                    <span className="font-semibold normal-case text-[#164b77]">Open A4 Note</span>
                  </div>
                  <span className="line-clamp-4 whitespace-pre-wrap break-words">{selectedTask.description}</span>
                </button>
              )}

              {(selectedTask.reviewComment || selectedTask.rejectionReason) && (
                <div className={`mt-3 rounded-xl border p-3.5 text-xs ${selectedTask.status === 'approved' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
                  <div className="font-bold">
                    {selectedTask.rejectionReason ? 'Rejection Reason' : 'PM Review Feedback'}
                  </div>
                  <p className="mt-1">{selectedTask.rejectionReason || selectedTask.reviewComment}</p>
                </div>
              )}

              {canWork && (
                <div className="mt-4 space-y-3 rounded-xl border border-[#e3e9ee] bg-[#f8fafc] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#16232e]">Work &amp; Timer Controls</div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(selectedTask.status === 'new' || selectedTask.status === 'assigned') && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleAcceptTask(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#99e0d9] bg-[#e6f7f5] px-4 py-1.5 text-xs font-semibold text-[#0f766e] hover:bg-[#ccf0eb] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Accept Task
                        </button>
                      )}
                      {!selectedTask.timerRunning ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStartWork(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#13265c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0f1d47] disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {selectedTask.status === 'in_progress' || (selectedTask.loggedSeconds || 0) > 0 ? 'Resume Work' : 'Start Work'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePauseTimer(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#dce3e9] bg-white px-4 py-1.5 text-xs font-semibold text-[#334656] hover:bg-[#f1f4f7] disabled:opacity-50"
                        >
                          <Pause className="h-3.5 w-3.5" /> Pause Timer
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={completeNote}
                    onChange={(e) => setCompleteNote(e.target.value)}
                    placeholder="Optional completion note or drive/file link for PM review..."
                    className="field-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSubmitComplete(selectedTask.id, completeNote.trim())}
                    className="btn-success text-xs font-bold"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {busy ? 'Submitting…' : 'Submit for Review'}
                  </button>
                </div>
              )}

              {canWork && forwardTargets.length > 0 && (
                <div className="mt-4 space-y-2 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff] p-4">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#1967d2]">
                    <Forward className="h-3.5 w-3.5" /> Forward Task
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select value={forwardDept} onChange={(e) => setForwardDept(e.target.value)} className="field-input text-xs">
                      <option value="all">All Departments</option>
                      {forwardDeptOptions.map((s) => (
                        <option key={s} value={s}>
                          {s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                        </option>
                      ))}
                    </select>
                    <select value={effectiveForwardUid} onChange={(e) => setForwardToUid(e.target.value)} className="field-input text-xs">
                      {filteredForwardTargets.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({ROLE_META[u.role].short})
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    value={forwardNote}
                    onChange={(e) => setForwardNote(e.target.value)}
                    placeholder="Optional note for teammate..."
                    className="field-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !effectiveForwardUid}
                    onClick={() => handleForwardTask(selectedTask.id, effectiveForwardUid, forwardNote)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1967d2] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1557b0] disabled:opacity-50"
                  >
                    <Forward className="h-3.5 w-3.5" /> Forward Task
                  </button>
                </div>
              )}

              {canWork && (
                <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <RotateCcw className="h-3.5 w-3.5" /> Return for Review / Clarification
                  </div>
                  <textarea
                    rows={2}
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="Reason / note for returning this task..."
                    className="field-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReturnForReview(selectedTask.id, returnReason)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Send Back for Review
                  </button>
                </div>
              )}

              {(portalUser.role === 'admin' || selectedTask.assignedByUid === portalUser.uid) && (
                <div className="mt-4 flex justify-end border-t border-[#edf1f4] pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteTask(selectedTask)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Task
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Senior Assign Task Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setCreateOpen(false)}>
          <form onSubmit={handleCreateTask} className="card-surface w-full max-w-lg p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
              <h3 className="text-[15px] font-bold text-[#16232e]">Assign Task to Team Member</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Team Member</label>
                <select value={newAssigneeUid} onChange={(e) => setNewAssigneeUid(e.target.value)} className="field-input">
                  {assignableJuniors.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({u.designation || ROLE_META[u.role].label})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Task Title</label>
                <input required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g., Edit Brand Reel v1" className="field-input" />
              </div>
              <A4NoteTrigger
                label="Task Description"
                value={newDesc}
                placeholder="Instructions, references, dimensions, or raw footage link..."
                onOpen={() => setA4CreateNoteOpen(true)}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Priority</label>
                  <select value={newPriority} onChange={(e) => setNewPriority(e.target.value as TaskPriority)} className="field-input">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Internal Deadline</label>
                  <input type="date" required value={newDueDate} onChange={(e) => setNewDueDate(e.target.value)} className="field-input" />
                </div>
              </div>
              {workflows.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Link to Project (Optional)</label>
                  <select value={newWorkflowId} onChange={(e) => setNewWorkflowId(e.target.value)} className="field-input">
                    <option value="">Extra / Standalone Task</option>
                    {workflows.map((wf) => (
                      <option key={wf.id} value={wf.id}>
                        {wf.clientName} — {wf.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={creating || !newAssigneeUid} className="btn-primary">
                <Plus className="h-3.5 w-3.5" /> {creating ? 'Assigning…' : 'Assign Task'}
              </button>
            </div>
          </form>
        </div>
      )}

      <A4NoteSheetModal
        open={a4CreateNoteOpen}
        title={newTitle.trim() ? `Note — ${newTitle.trim()}` : 'Task Description (A4 Note)'}
        value={newDesc}
        onChange={setNewDesc}
        onClose={() => setA4CreateNoteOpen(false)}
      />

      {selectedTask && (
        <A4NoteSheetModal
          open={a4ViewNoteOpen}
          title={selectedTask.title}
          subtitle={`Assigned by ${selectedTask.assignedByName || ROLE_META[selectedTask.assignedByRole].short}`}
          value={selectedTask.description}
          readOnly
          onClose={() => setA4ViewNoteOpen(false)}
        />
      )}
    </div>
  );
}
