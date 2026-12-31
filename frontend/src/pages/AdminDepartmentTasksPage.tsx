import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Forward,
  Layers,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type DynamicDepartmentSummary } from '../api';
import { A4NoteSheetModal } from '../components/A4NoteSheetModal';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  type TaskItem,
  type TaskPriority,
  type TaskStatus,
  type UserProfile,
} from '../types';

const STATUS_OPTIONS: { value: TaskStatus; label: string; cls: string }[] = [
  { value: 'new', label: 'New', cls: 'bg-[#f1f4f7] text-[#556776]' },
  { value: 'assigned', label: 'Assigned', cls: 'bg-[#edf2f6] text-[#455c70]' },
  { value: 'accepted', label: 'Accepted', cls: 'bg-[#e6f7f5] text-[#0f766e]' },
  { value: 'in_progress', label: 'In Progress', cls: 'bg-[#e8f0f8] text-[#2e5a88]' },
  { value: 'completed_pending_review', label: 'Pending Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  { value: 'under_review', label: 'Under Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  { value: 'revision_required', label: 'Revision Required', cls: 'bg-[#fbeaea] text-[#b43c3c]' },
  { value: 'approved', label: 'Approved', cls: 'bg-[#e4f3ea] text-[#177045]' },
  { value: 'rejected', label: 'Rejected', cls: 'bg-[#fbeaea] text-[#a93b3b]' },
  { value: 'completed', label: 'Completed', cls: 'bg-[#e4f3ea] text-[#177045]' },
];

const PRIORITY_STYLE: Record<TaskPriority, string> = {
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  high: 'bg-amber-50 text-amber-700 border-amber-200',
  medium: 'bg-sky-50 text-sky-700 border-sky-200',
  low: 'bg-slate-50 text-slate-600 border-slate-200',
};

function userDeptSlug(u: UserProfile): string {
  if (u.departmentSlug) return u.departmentSlug;
  if (u.role === 'sr_dmm' || u.role === 'jr_dmm') return 'social_media_marketing';
  if (u.role === 'sr_gd' || u.role === 'jr_gd') return 'graphic_design';
  if (u.role === 'sr_ve' || u.role === 'jr_ve') return 'video_editing';
  if (u.role === 'sr_vg' || u.role === 'jr_vg') return 'videography';
  if (u.role === 'sr_pm' || u.role === 'jr_pm') return 'project_management';
  if (u.role === 'hr_manager') return 'hr';
  return u.department || 'project_management';
}

function taskDeptSlug(t: TaskItem, usersById: Map<string, UserProfile>): string {
  if (t.assigneeDepartmentSlug) return t.assigneeDepartmentSlug;
  const assignee = usersById.get(t.assigneeUid);
  if (assignee) return userDeptSlug(assignee);
  if (t.department === 'hr') return 'hr';
  if (t.department === 'digital_marketing') return 'social_media_marketing';
  if (t.department === 'creative_production') return 'graphic_design';
  return 'project_management';
}

function displayDeptName(slug: string, name: string): string {
  if (slug === 'social_media_marketing' && name.toLowerCase() === 'social media marketing') {
    return 'Digital Marketing';
  }
  return name;
}

export function AdminDepartmentTasksPage({
  onAssignNewTask,
}: {
  onAssignNewTask: () => void;
}) {
  const { user, users, refreshData } = useAuth();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [departments, setDepartments] = useState<DynamicDepartmentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [forwardTask, setForwardTask] = useState<TaskItem | null>(null);
  const [forwardDept, setForwardDept] = useState<string>('all');
  const [forwardToUid, setForwardToUid] = useState<string>('');
  const [forwardNote, setForwardNote] = useState('');
  const [noteTask, setNoteTask] = useState<TaskItem | null>(null);
  const [reviewTask, setReviewTask] = useState<TaskItem | null>(null);
  const [reviewComment, setReviewComment] = useState('');

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const flash = (kind: 'ok' | 'err', text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner((cur) => (cur?.text === text ? null : cur)), 3800);
  };

  const loadAll = useCallback(async (showSpin = false) => {
    if (showSpin) setLoading(true);
    try {
      const [taskRes, deptRes] = await Promise.all([
        api.tasks(),
        user?.role === 'admin'
          ? api.admin.departments().catch(() => ({ departments: [] as DynamicDepartmentSummary[] }))
          : api.hr.departments().catch(() => ({ departments: [] as DynamicDepartmentSummary[] })),
      ]);
      setTasks(taskRes.tasks);
      setDepartments(deptRes.departments);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to load department tasks.');
    } finally {
      if (showSpin) setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void loadAll(true);
    const unsub = subscribeTaskSync(() => void loadAll(false));
    return () => unsub();
  }, [loadAll]);

  const usersById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of users) map.set(u.uid, u);
    return map;
  }, [users]);

  const deptList = useMemo(() => {
    const map = new Map<string, { slug: string; name: string }>();
    for (const d of departments) {
      map.set(d.slug, { slug: d.slug, name: displayDeptName(d.slug, d.name) });
    }
    // Guarantee every task's dept appears even if custom dept was modified
    for (const t of tasks) {
      const slug = taskDeptSlug(t, usersById);
      if (!map.has(slug)) {
        map.set(slug, {
          slug,
          name: slug.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        });
      }
    }
    return Array.from(map.values());
  }, [departments, tasks, usersById]);

  const countByDept = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      const slug = taskDeptSlug(t, usersById);
      counts.set(slug, (counts.get(slug) || 0) + 1);
    }
    return counts;
  }, [tasks, usersById]);

  const employeeOptions = useMemo(
    () => users.filter((u) => u.active && u.role !== 'client'),
    [users]
  );

  const forwardCandidates = useMemo(() => {
    return employeeOptions.filter((u) => {
      if (forwardTask && u.uid === forwardTask.assigneeUid) return false;
      if (forwardDept !== 'all' && userDeptSlug(u) !== forwardDept) return false;
      return true;
    });
  }, [employeeOptions, forwardDept, forwardTask]);

  useEffect(() => {
    if (forwardTask && forwardCandidates.length > 0 && !forwardCandidates.some((u) => u.uid === forwardToUid)) {
      setForwardToUid(forwardCandidates[0].uid);
    }
  }, [forwardTask, forwardCandidates, forwardToUid]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const slug = taskDeptSlug(t, usersById);
      if (selectedDept !== 'all' && slug !== selectedDept) return false;
      if (statusFilter === 'pending_review') {
        if (!['under_review', 'completed_pending_review'].includes(t.status)) return false;
      } else if (statusFilter === 'overdue') {
        if (['completed', 'approved'].includes(t.status) || !t.dueDate || t.dueDate >= today) return false;
      } else if (statusFilter === 'active') {
        if (['completed', 'approved', 'rejected'].includes(t.status)) return false;
      } else if (statusFilter !== 'all' && t.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (dateFilter && t.dueDate !== dateFilter) return false;
      if (memberFilter !== 'all' && t.assigneeUid !== memberFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const assignee = usersById.get(t.assigneeUid)?.displayName?.toLowerCase() || '';
        const assigner = (t.assignedByName || usersById.get(t.assignedByUid)?.displayName || '').toLowerCase();
        if (
          !t.title.toLowerCase().includes(q) &&
          !(t.description || '').toLowerCase().includes(q) &&
          !assignee.includes(q) &&
          !assigner.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, usersById, selectedDept, statusFilter, priorityFilter, dateFilter, memberFilter, search, today]);

  const groupedByDept = useMemo(() => {
    const groups = new Map<string, { slug: string; name: string; items: TaskItem[] }>();
    for (const t of filteredTasks) {
      const slug = taskDeptSlug(t, usersById);
      const deptMeta = deptList.find((d) => d.slug === slug);
      const name = deptMeta?.name || slug.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
      const cur = groups.get(slug) || { slug, name, items: [] };
      cur.items.push(t);
      groups.set(slug, cur);
    }
    return Array.from(groups.values()).sort((a, b) => b.items.length - a.items.length);
  }, [filteredTasks, usersById, deptList]);

  const stats = useMemo(() => {
    const total = tasks.length;
    const active = tasks.filter((t) => !['completed', 'approved', 'rejected'].includes(t.status)).length;
    const pendingReview = tasks.filter((t) => ['under_review', 'completed_pending_review'].includes(t.status)).length;
    const overdue = tasks.filter((t) => !['completed', 'approved'].includes(t.status) && t.dueDate && t.dueDate < today).length;
    const completed = tasks.filter((t) => ['completed', 'approved'].includes(t.status)).length;
    return { total, active, pendingReview, overdue, completed };
  }, [tasks, today]);

  const handleStatusChange = async (task: TaskItem, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    setBusyId(task.id);
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t)));
    try {
      await api.updateTaskStatus(task.id, nextStatus);
      broadcastTaskSync();
      flash('ok', `Updated "${task.title}" → ${nextStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
      flash('err', err instanceof Error ? err.message : 'Unable to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDueDateChange = async (task: TaskItem, nextDate: string) => {
    if (!nextDate || task.dueDate === nextDate) return;
    setBusyId(task.id);
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, dueDate: nextDate } : t)));
    try {
      await api.rescheduleTask(task.id, { dueDate: nextDate });
      broadcastTaskSync();
      flash('ok', `Moved "${task.title}" due date → ${nextDate}.`);
    } catch (err) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)));
      flash('err', err instanceof Error ? err.message : 'Unable to change due date.');
    } finally {
      setBusyId(null);
    }
  };

  const handleForwardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forwardTask || !forwardToUid) return;
    setBusyId(forwardTask.id);
    try {
      await api.reassignTask(forwardTask.id, forwardToUid, forwardNote.trim() || undefined);
      setForwardTask(null);
      setForwardNote('');
      broadcastTaskSync();
      await loadAll(false);
      flash('ok', `Reassigned "${forwardTask.title}" successfully.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to reassign task.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewDecision = async (decision: 'approve' | 'request_changes' | 'reject') => {
    if (!reviewTask) return;
    setBusyId(reviewTask.id);
    try {
      await api.reviewTask(reviewTask.id, decision, reviewComment.trim() || undefined);
      setReviewTask(null);
      setReviewComment('');
      broadcastTaskSync();
      await loadAll(false);
      flash('ok', `Review saved (${decision.replace(/_/g, ' ')}).`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (task: TaskItem) => {
    const ok = window.confirm(
      `Delete "${task.title}"?\n\nThis will permanently remove this task for the assignee and assigner.`
    );
    if (!ok) return;
    setBusyId(task.id);
    try {
      await api.deleteTask(task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      broadcastTaskSync();
      flash('ok', `Deleted "${task.title}".`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to delete task.');
    } finally {
      setBusyId(null);
    }
  };

  const clearFilters = () => {
    setSelectedDept('all');
    setSearch('');
    setStatusFilter('all');
    setPriorityFilter('all');
    setDateFilter('');
    setMemberFilter('all');
  };

  return (
    <div className="space-y-4">
      {/* Header card */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef4ff] text-[#1a73e8]">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[16px] font-bold text-[#16232e]">Department Tasks Control Center</h2>
            <p className="text-xs text-[#687a89]">
              View, filter, change status, edit due dates, reassign, review, or delete tasks across every department.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void refreshData();
              void loadAll(true);
            }}
            className="btn-secondary py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button type="button" onClick={onAssignNewTask} className="btn-primary py-2 text-xs">
            <PlusCircle className="h-3.5 w-3.5" /> Assign New Task
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
            banner.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {banner.kind === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Summary pills */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: 'Total Tasks', value: stats.total, key: 'all', accent: 'text-[#16232e]' },
          { label: 'Active', value: stats.active, key: 'active', accent: 'text-[#1a73e8]' },
          { label: 'Pending Review', value: stats.pendingReview, key: 'pending_review', accent: 'text-[#b45309]' },
          { label: 'Overdue', value: stats.overdue, key: 'overdue', accent: 'text-[#cf4a4a]' },
          { label: 'Completed', value: stats.completed, key: 'completed', accent: 'text-[#177045]' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusFilter(card.key)}
            className={`card-surface p-3.5 text-left transition hover:border-[#4e6c87] ${
              statusFilter === card.key ? 'ring-2 ring-[#4e6c87]/35 border-[#4e6c87]' : ''
            }`}
          >
            <div className="text-[11px] font-semibold text-[#687a89]">{card.label}</div>
            <div className={`mt-1 text-2xl font-bold ${card.accent}`}>{card.value}</div>
          </button>
        ))}
      </div>

      {/* Department Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedDept('all')}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedDept === 'all'
              ? 'border-[#1b2936] bg-[#1b2936] text-white'
              : 'border-[#dce3e9] bg-white text-[#3f5263] hover:bg-[#f4f7f9]'
          }`}
        >
          All Departments
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${selectedDept === 'all' ? 'bg-white/20 text-white' : 'bg-[#eef2f6] text-[#455c70]'}`}>
            {tasks.length}
          </span>
        </button>
        {deptList.map((d) => {
          const count = countByDept.get(d.slug) || 0;
          const active = selectedDept === d.slug;
          return (
            <button
              key={d.slug}
              type="button"
              onClick={() => setSelectedDept(d.slug)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#1a73e8] bg-[#1a73e8] text-white'
                  : 'border-[#dce3e9] bg-white text-[#3f5263] hover:bg-[#f4f7f9]'
              }`}
            >
              {d.name}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? 'bg-white/20 text-white' : 'bg-[#eef2f6] text-[#455c70]'}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 max-w-[300px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8c9aa6]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search task, employee, assigner…"
            className="w-full rounded-xl border border-[#dce3e9] bg-white py-2 pl-8 pr-3 text-xs text-[#16232e] placeholder:text-[#8c9aa6] focus:border-[#4e6c87] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All statuses</option>
          <option value="active">Active (Open)</option>
          <option value="pending_review">Pending Review</option>
          <option value="overdue">Overdue</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select
          value={memberFilter}
          onChange={(e) => setMemberFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All employees</option>
          {employeeOptions.map((u) => (
            <option key={u.uid} value={u.uid}>
              {u.displayName} ({ROLE_META[u.role].short})
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-xs font-medium text-[#2c3f4e]"
          title="Filter by due date"
        />
        <button type="button" onClick={clearFilters} className="px-2 py-1 text-xs font-semibold text-[#4e6c87] hover:underline">
          Clear
        </button>
      </div>

      {/* Department-grouped tasks */}
      {loading ? (
        <div className="card-surface p-10 text-center text-xs font-semibold text-[#687a89]">
          Loading department tasks…
        </div>
      ) : groupedByDept.length === 0 ? (
        <div className="card-surface p-12 text-center">
          <ClipboardList className="mx-auto h-9 w-9 text-[#9aa0a6]" />
          <p className="mt-2 text-sm font-bold text-[#16232e]">No tasks found for this filter.</p>
          <p className="mt-1 text-xs text-[#687a89]">Try switching department tabs or clearing filters.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDept.map((group) => (
            <section key={group.slug} className="card-surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e9ee] bg-[#f8fafc] px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <Layers className="h-4 w-4 text-[#1a73e8]" />
                  <h3 className="text-[14px] font-bold text-[#16232e]">{group.name}</h3>
                  <span className="rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[10.5px] font-bold text-[#1967d2]">
                    {group.items.length} task{group.items.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-[#687a89]">
                  Pending Review:{' '}
                  {group.items.filter((t) => ['under_review', 'completed_pending_review'].includes(t.status)).length}
                  {' · '}
                  Overdue:{' '}
                  {group.items.filter((t) => !['completed', 'approved'].includes(t.status) && t.dueDate && t.dueDate < today).length}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-xs">
                  <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[10.5px] font-bold uppercase tracking-wider text-[#687a89]">
                    <tr>
                      <th className="px-4 py-2.5">Task &amp; Note</th>
                      <th className="px-4 py-2.5">Assigned To</th>
                      <th className="px-4 py-2.5">Assigned By</th>
                      <th className="px-4 py-2.5">Priority</th>
                      <th className="px-4 py-2.5">Due Date</th>
                      <th className="px-4 py-2.5">Status Control</th>
                      <th className="px-4 py-2.5 text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf1f4]">
                    {group.items.map((task) => {
                      const assignee = usersById.get(task.assigneeUid);
                      const assigner = usersById.get(task.assignedByUid);
                      const isOverdue = !['completed', 'approved'].includes(task.status) && Boolean(task.dueDate && task.dueDate < today);
                      const canForward = !['completed', 'approved', 'rejected'].includes(task.status);
                      const needsReview = ['under_review', 'completed_pending_review'].includes(task.status);
                      const rowBusy = busyId === task.id;
                      return (
                        <tr key={task.id} className="hover:bg-[#f8fbff]">
                          <td className="px-4 py-3 align-top max-w-[260px]">
                            <div className="font-bold text-[#16232e]">{task.title}</div>
                            {task.description && (
                              <button
                                type="button"
                                onClick={() => setNoteTask(task)}
                                className="mt-1 inline-flex max-w-full items-center gap-1 text-[11px] font-medium text-[#4e6c87] hover:underline"
                              >
                                <FileText className="h-3 w-3 shrink-0" />
                                <span className="truncate">{task.description}</span>
                              </button>
                            )}
                            {task.readAt && (
                              <div className="mt-1 text-[10px] text-emerald-700">
                                Read by {task.readByName || assignee?.displayName || 'Assignee'}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="font-semibold text-[#16232e]">{assignee?.displayName || task.assigneeUid}</div>
                            <div className="mt-1">
                              <RoleBadge role={task.assigneeRole} />
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top text-[#4c5e6d]">
                            <div className="font-medium text-[#16232e]">
                              {task.assignedByName || assigner?.displayName || ROLE_META[task.assignedByRole].short}
                            </div>
                            <div className="text-[10.5px] text-[#738391]">{ROLE_META[task.assignedByRole].short}</div>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase ${PRIORITY_STYLE[task.priority]}`}>
                              {task.priority}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <input
                              type="date"
                              disabled={rowBusy}
                              value={task.dueDate || ''}
                              onChange={(e) => handleDueDateChange(task, e.target.value)}
                              className={`rounded-lg border px-2 py-1 text-[11.5px] font-medium ${
                                isOverdue ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-[#dce3e9] bg-white text-[#2c3f4e]'
                              }`}
                            />
                            {isOverdue && (
                              <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-rose-600">
                                <Clock className="h-3 w-3" /> Overdue
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <select
                              disabled={rowBusy}
                              value={task.status}
                              onChange={(e) => handleStatusChange(task, e.target.value as TaskStatus)}
                              className="rounded-lg border border-[#dce3e9] bg-white px-2 py-1.5 text-[11.5px] font-semibold text-[#16232e] disabled:opacity-60"
                            >
                              {STATUS_OPTIONS.map((s) => (
                                <option key={s.value} value={s.value}>{s.label}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {needsReview && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => {
                                    setReviewTask(task);
                                    setReviewComment('');
                                  }}
                                  className="rounded-md bg-[#1a73e8] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1557b0] disabled:opacity-50"
                                >
                                  Review
                                </button>
                              )}
                              {canForward && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => {
                                    setForwardTask(task);
                                    setForwardDept('all');
                                    setForwardToUid('');
                                    setForwardNote('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9] disabled:opacity-50"
                                >
                                  <Forward className="h-3 w-3" /> Reassign
                                </button>
                              )}
                              {(user?.role === 'admin' || task.assignedByUid === user?.uid) && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => handleDelete(task)}
                                  title={user?.role === 'admin' ? 'Delete task (Admin)' : 'Delete task you assigned'}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Reassign / Forward Modal */}
      {forwardTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setForwardTask(null)}>
          <form onSubmit={handleForwardSubmit} className="card-surface w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">Reassign Department Task</h3>
                <p className="text-[11px] text-[#687a89]">{forwardTask.title}</p>
              </div>
              <button type="button" onClick={() => setForwardTask(null)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Department</label>
              <select value={forwardDept} onChange={(e) => setForwardDept(e.target.value)} className="field-input text-xs">
                <option value="all">All Departments</option>
                {deptList.map((d) => (
                  <option key={d.slug} value={d.slug}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Assign To Employee *</label>
              <select required value={forwardToUid} onChange={(e) => setForwardToUid(e.target.value)} className="field-input text-xs">
                {forwardCandidates.length === 0 ? (
                  <option value="">No employees in this department</option>
                ) : (
                  forwardCandidates.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({ROLE_META[u.role].short})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Note (Optional)</label>
              <textarea
                rows={3}
                value={forwardNote}
                onChange={(e) => setForwardNote(e.target.value)}
                placeholder="Reason or instructions for the new assignee…"
                className="field-input text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setForwardTask(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={busyId === forwardTask.id || !forwardToUid} className="btn-primary">
                {busyId === forwardTask.id ? 'Reassigning…' : 'Confirm Reassign'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review Modal */}
      {reviewTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/45 p-4" onClick={() => setReviewTask(null)}>
          <div className="card-surface w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">Admin Task Review</h3>
                <p className="text-[11px] text-[#687a89]">{reviewTask.title}</p>
              </div>
              <button type="button" onClick={() => setReviewTask(null)} className="rounded p-1 text-[#70757a] hover:bg-[#f1f3f4]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Review Comment (Optional)</label>
              <textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Add approval note or revision instructions…"
                className="field-input text-xs"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyId === reviewTask.id}
                onClick={() => handleReviewDecision('request_changes')}
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                Request Changes
              </button>
              <button
                type="button"
                disabled={busyId === reviewTask.id}
                onClick={() => handleReviewDecision('reject')}
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={busyId === reviewTask.id}
                onClick={() => handleReviewDecision('approve')}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {/* A4 Note Modal */}
      {noteTask && (
        <A4NoteSheetModal
          open
          title={noteTask.title}
          subtitle={`Due: ${noteTask.dueDate} · A4 Read View`}
          value={noteTask.description || ''}
          readOnly
          onClose={() => setNoteTask(null)}
        />
      )}
    </div>
  );
}
