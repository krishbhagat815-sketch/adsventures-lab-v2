import { AlertCircle, CheckCircle2, Clock, Eye, Forward, Plus, RotateCcw, Search, ShieldAlert, Trash2, X, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type DynamicDepartmentSummary } from '../api';
import { A4NoteSheetModal, A4NoteTrigger } from '../components/A4NoteSheetModal';
import { FloorPlanTaskEditor, type FloorPlanEditorState } from '../components/FloorPlanTaskEditor';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { TaskSyncBoard } from '../components/TaskSyncBoard';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, isFloorPlanTask, type ClientRecord, type TaskItem, type TaskPriority, type TaskStatus, type WorkflowItem } from '../types';

const TASK_TABS = [
  'All',
  'Today',
  'Tomorrow',
  'Overdue',
  'Reminder Due',
  'Auto-Approval Due Soon',
  'Ready to Upload',
  'Waiting for Client',
  'Waiting for Review',
  'Changes Required',
  'In Progress',
  'Approval Deadline ≤ 24 h',
  'Extra Tasks',
  'Completed',
] as const;

const DOT_COLORS: Record<TaskPriority, string> = {
  urgent: 'bg-[#cf4a4a]',
  high: 'bg-[#d97706]',
  medium: 'bg-[#4e6c87]',
  low: 'bg-[#94a3b8]',
};

const INTERNAL_STATUS_BADGE: Record<TaskStatus, { label: string; cls: string }> = {
  new: { label: 'New', cls: 'bg-[#f1f4f7] text-[#556776]' },
  assigned: { label: 'Assigned', cls: 'bg-[#edf2f6] text-[#455c70]' },
  accepted: { label: 'Accepted', cls: 'bg-[#e6f7f5] text-[#0f766e]' },
  in_progress: { label: 'In Progress', cls: 'bg-[#e8f0f8] text-[#2e5a88]' },
  completed_pending_review: { label: 'Completed - Pending Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  under_review: { label: 'Waiting Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  revision_required: { label: 'Revision Required', cls: 'bg-[#fbeaea] text-[#b43c3c]' },
  approved: { label: 'Approved', cls: 'bg-[#e4f3ea] text-[#177045]' },
  rejected: { label: 'Rejected', cls: 'bg-[#fbeaea] text-[#a93b3b]' },
  completed: { label: 'Completed', cls: 'bg-[#e4f3ea] text-[#177045]' },
};

export function TasksPage({
  showCreateModal,
  onCloseCreateModal,
}: {
  showCreateModal?: boolean;
  onCloseCreateModal?: () => void;
}) {
  const { user, users } = useAuth();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [departments, setDepartments] = useState<DynamicDepartmentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Filters matching screenshot
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<(typeof TASK_TABS)[number]>('All');

  // Create modal fields
  const [localCreateOpen, setLocalCreateOpen] = useState(false);
  const [taskMode, setTaskMode] = useState<'project' | 'extra'>('project');
  const [modalDept, setModalDept] = useState<string>('all');
  const [modalPreviewView, setModalPreviewView] = useState<'match' | 'by_date' | 'by_dept'>('match');
  const [workflowId, setWorkflowId] = useState<string>('');
  const createOpen = Boolean(showCreateModal || localCreateOpen);
  const openCreateModal = (mode: 'project' | 'extra') => {
    setTaskMode(mode);
    setModalDept('all');
    if (mode === 'extra') setWorkflowId('');
    setError('');
    setLocalCreateOpen(true);
  };
  const closeCreate = () => {
    setLocalCreateOpen(false);
    onCloseCreateModal?.();
  };

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [a4CreateNoteOpen, setA4CreateNoteOpen] = useState(false);
  const [a4ViewNoteOpen, setA4ViewNoteOpen] = useState(false);
  const [assigneeUid, setAssigneeUid] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [submitting, setSubmitting] = useState(false);

  // Task Details & PM Review modal state
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [completeNote, setCompleteNote] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [forwardDept, setForwardDept] = useState<string>('all');
  const [forwardToUid, setForwardToUid] = useState<string>('');
  const [forwardNote, setForwardNote] = useState<string>('');
  const [actionBusy, setActionBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [floorPlanState, setFloorPlanState] = useState<FloorPlanEditorState>({
    loading: false,
    entries: [],
    namedCount: 0,
    total: 0,
    allNamed: false,
  });
  const handleFloorPlanState = useCallback((state: FloorPlanEditorState) => {
    setFloorPlanState(state);
  }, []);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [tk, wf, cl, dp] = await Promise.all([
        api.tasks(),
        user?.role === 'hr_manager' ? Promise.resolve({ workflows: [] }) : api.workflows().catch(() => ({ workflows: [] })),
        user?.role === 'hr_manager' ? Promise.resolve({ clients: [] }) : api.clients().catch(() => ({ clients: [] })),
        user?.role === 'admin'
          ? api.admin.departments().catch(() => ({ departments: [] as DynamicDepartmentSummary[] }))
          : user?.role === 'hr_manager'
            ? api.hr.departments().catch(() => ({ departments: [] as DynamicDepartmentSummary[] }))
            : Promise.resolve({ departments: [] as DynamicDepartmentSummary[] }),
      ]);
      setTasks(tk.tasks);
      setWorkflows(wf.workflows);
      setClients(cl.clients.filter((c) => c.status === 'Active'));
      setDepartments(dp.departments);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load tasks.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Listen for Notification Bell actions ("View Task", "Review Work", "Request Changes") & silent live refreshes
  useEffect(() => {
    const pendingId = sessionStorage.getItem('avl_pending_task_id');
    if (pendingId) {
      sessionStorage.removeItem('avl_pending_task_id');
      setSelectedTaskId(pendingId);
      setModalError('');
      setReviewComment('');
      setCompleteNote('');
      setReturnReason('');
      setForwardDept('all');
      setForwardToUid('');
      setForwardNote('');
    }
    const onOpenTask = (ev: Event) => {
      const custom = ev as CustomEvent<{ taskId?: string }>;
      if (custom.detail?.taskId) {
        sessionStorage.removeItem('avl_pending_task_id');
        setSelectedTaskId(custom.detail.taskId);
        setModalError('');
        setReviewComment('');
        setCompleteNote('');
        setReturnReason('');
        setForwardDept('all');
        setForwardToUid('');
        setForwardNote('');
        void loadData(true);
      }
    };
    const unsub = subscribeTaskSync(() => {
      void loadData(true);
    });
    window.addEventListener('avl:open-task', onOpenTask);
    return () => {
      unsub();
      window.removeEventListener('avl:open-task', onOpenTask);
    };
  }, [loadData]);

  const assignableTargets = useMemo(() => {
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
    const filtered = users.filter((u) => {
      if (u.role === 'client') return false;
      if (user.role === 'admin') return true;
      // Non-Admin employees cannot assign tasks to Admin or themselves (HR keeps own HR checklist tracking)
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
    // Sort HR Juniors BEFORE self so HR Manager immediately picks juniors first!
    if (user.role === 'hr_manager') {
      return [...filtered].sort((a, b) => (a.uid === user.uid ? 1 : b.uid === user.uid ? -1 : 0));
    }
    return filtered;
  }, [users, user]);
  const deptSlugOf = useCallback((u: { role: string; departmentSlug?: string; department: string }) => {
    if (u.departmentSlug) return u.departmentSlug;
    if (u.role === 'sr_dmm' || u.role === 'jr_dmm') return 'social_media_marketing';
    if (u.role === 'sr_gd' || u.role === 'jr_gd') return 'graphic_design';
    if (u.role === 'sr_ve' || u.role === 'jr_ve') return 'video_editing';
    if (u.role === 'sr_vg' || u.role === 'jr_vg') return 'videography';
    if (u.role === 'sr_pm' || u.role === 'jr_pm') return 'project_management';
    if (u.role === 'hr_manager') return 'hr';
    return u.department;
  }, []);

  const modalDeptOptions = useMemo(() => {
    const slugs = new Set<string>();
    assignableTargets.forEach((u) => slugs.add(deptSlugOf(u)));
    return Array.from(slugs).sort();
  }, [assignableTargets, deptSlugOf]);

  const modalAssignees = useMemo(() => {
    if (modalDept === 'all') return assignableTargets;
    return assignableTargets.filter((u) => deptSlugOf(u) === modalDept);
  }, [assignableTargets, modalDept, deptSlugOf]);

  useEffect(() => {
    if (modalAssignees.length > 0 && !modalAssignees.some((u) => u.uid === assigneeUid)) {
      setAssigneeUid((modalAssignees.find((u) => u.uid !== user?.uid) || modalAssignees[0]).uid);
    }
  }, [modalAssignees, assigneeUid, user?.uid]);

  const userMap = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const wfMap = useMemo(() => new Map(workflows.map((w) => [w.id, w])), [workflows]);

  const formatDeptName = useCallback(
    (slug: string): string => {
      if (slug === 'social_media_marketing' || slug === 'digital_marketing') return 'Digital Marketing';
      if (slug === 'hr') return 'Human Resource';
      if (slug === 'project_management') return 'Project Management';
      if (slug === 'graphic_design') return 'Graphic Design';
      if (slug === 'video_editing') return 'Video Editing';
      if (slug === 'videography') return 'Videography';
      if (slug === 'creative_production') return 'Creative Production';
      const match = departments.find((d) => d.slug === slug);
      if (match?.name) return match.name;
      return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    },
    [departments]
  );

  const resolveTaskDeptSlug = useCallback(
    (t: TaskItem): string => {
      if (t.assigneeDepartmentSlug) return t.assigneeDepartmentSlug;
      const assignee = userMap.get(t.assigneeUid);
      if (assignee) return deptSlugOf(assignee);
      if (t.assigneeRole === 'sr_dmm' || t.assigneeRole === 'jr_dmm') return 'social_media_marketing';
      if (t.assigneeRole === 'sr_gd' || t.assigneeRole === 'jr_gd') return 'graphic_design';
      if (t.assigneeRole === 'sr_ve' || t.assigneeRole === 'jr_ve') return 'video_editing';
      if (t.assigneeRole === 'sr_vg' || t.assigneeRole === 'jr_vg') return 'videography';
      if (t.assigneeRole === 'sr_pm' || t.assigneeRole === 'jr_pm') return 'project_management';
      if (t.assigneeRole === 'hr_manager') return 'hr';
      return t.department;
    },
    [userMap, deptSlugOf]
  );

  const filterDeptOptions = useMemo(() => {
    const canSeeHr = user?.role === 'admin' || user?.role === 'hr_manager';
    const bySlug = new Map<string, string>();
    const add = (slug?: string | null, explicitName?: string) => {
      if (!slug || slug === 'client' || slug === 'executive') return;
      if (slug === 'hr' && !canSeeHr) return;
      const label =
        explicitName && !(slug === 'social_media_marketing' && explicitName.toLowerCase() === 'social media marketing')
          ? explicitName
          : formatDeptName(slug);
      if (!bySlug.has(slug)) bySlug.set(slug, label);
    };

    // Core departments always visible
    add('project_management', 'Project Management');
    add('social_media_marketing', 'Digital Marketing');
    add('graphic_design', 'Graphic Design');
    add('video_editing', 'Video Editing');
    add('videography', 'Videography');
    if (canSeeHr) add('hr', 'Human Resource');

    // Dynamic DB departments (for Admin/HR)
    for (const d of departments) add(d.slug, d.name);

    // Every department represented by users & tasks (includes custom departments for all roles)
    for (const u of users) {
      if (u.role === 'client' || u.role === 'admin') continue;
      add(deptSlugOf(u));
    }
    for (const t of tasks) add(resolveTaskDeptSlug(t));

    return Array.from(bySlug.entries())
      .map(([slug, label]) => ({ slug, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [user?.role, departments, users, tasks, deptSlugOf, resolveTaskDeptSlug, formatDeptName]);

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const rows = useMemo(() => {
    return tasks.map((t) => {
      const wf = t.workflowId ? wfMap.get(t.workflowId) : undefined;
      const clientName = wf?.clientName || 'Internal';
      const contentType = wf?.contentType || 'Task';
      const assignee = userMap.get(t.assigneeUid);
      const assignedBy = userMap.get(t.assignedByUid);
      const clientStatus = wf
        ? wf.clientApproved
          ? 'Client Approved'
          : wf.stage === 'client_review'
            ? 'Waiting for Client'
            : 'Internal only'
        : 'Internal only';
      const round = wf ? (wf.revisionCount > 0 ? String(wf.revisionCount) : '1') : '—';
      return { task: t, wf, clientName, contentType, assignee, assignedBy, clientStatus, round };
    });
  }, [tasks, wfMap, userMap]);

  const filtered = useMemo(() => {
    return rows.filter(({ task, wf, clientName }) => {
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!task.title.toLowerCase().includes(q) && !task.description.toLowerCase().includes(q) && !clientName.toLowerCase().includes(q)) {
          return false;
        }
      }
      if (deptFilter !== 'all') {
        const taskSlug = resolveTaskDeptSlug(task);
        if (taskSlug !== deptFilter && task.department !== deptFilter) return false;
      }
      if (clientFilter !== 'all' && clientName !== clientFilter) return false;
      if (memberFilter !== 'all' && task.assigneeUid !== memberFilter) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;

      if (activeTab === 'Today' && task.dueDate !== today) return false;
      if (activeTab === 'Tomorrow' && task.dueDate !== tomorrow) return false;
      if (activeTab === 'Overdue' && !(task.status !== 'completed' && task.dueDate < today)) return false;
      if (activeTab === 'Ready to Upload' && wf?.stage !== 'ready_to_publish') return false;
      if (activeTab === 'Waiting for Client' && wf?.stage !== 'client_review') return false;
      if (activeTab === 'Waiting for Review' && !['under_review', 'completed_pending_review'].includes(task.status)) return false;
      if (activeTab === 'Changes Required' && !['revision_required', 'rejected'].includes(task.status)) return false;
      if (activeTab === 'In Progress' && task.status !== 'in_progress') return false;
      if (activeTab === 'Completed' && !['completed', 'approved'].includes(task.status)) return false;
      if (activeTab === 'Approval Deadline ≤ 24 h' && !(task.dueDate <= tomorrow && !['completed', 'approved'].includes(task.status))) return false;
      if (activeTab === 'Reminder Due' && task.status !== 'assigned') return false;
      if (activeTab === 'Auto-Approval Due Soon' && wf?.stage !== 'client_review') return false;
      if (activeTab === 'Extra Tasks' && Boolean(task.workflowId)) return false;
      return true;
    });
  }, [rows, search, deptFilter, clientFilter, memberFilter, priorityFilter, activeTab, today, tomorrow, resolveTaskDeptSlug]);

  const clearFilters = () => {
    setSearch('');
    setDeptFilter('all');
    setClientFilter('all');
    setMemberFilter('all');
    setPriorityFilter('all');
    setActiveTab('All');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await api.createTask({
        title: title.trim(),
        description: description.trim(),
        assigneeUid,
        priority,
        dueDate,
        workflowId: taskMode === 'extra' ? null : workflowId || null,
      });
      setTitle('');
      setDescription('');
      setWorkflowId('');
      setSuccess(
        taskMode === 'extra'
          ? 'Extra task assigned successfully! Employee has been notified.'
          : 'Task assigned successfully. Employee has been notified.'
      );
      closeCreate();
      broadcastTaskSync();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Task assignment blocked.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptTask = async (taskId: string) => {
    setError('');
    setSuccess('');
    setModalError('');
    setActionBusy(true);
    try {
      const res = await api.acceptTask(taskId);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setSuccess(res.message);
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to accept task.';
      setModalError(msg);
      setError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleForwardTask = async (taskId: string, targetUid: string, note: string) => {
    setError('');
    setSuccess('');
    setModalError('');
    if (!targetUid) {
      setModalError('Please select an employee to forward this task to.');
      return;
    }
    setActionBusy(true);
    try {
      const res = await api.reassignTask(taskId, targetUid, note.trim() || undefined);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setSuccess(res.message);
      setForwardNote('');
      setForwardToUid('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to forward task.';
      setModalError(msg);
      setError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleReturnForReview = async (taskId: string, reason: string) => {
    setError('');
    setSuccess('');
    setModalError('');
    if (reason.trim().length < 2) {
      setModalError('Please enter a reason or note before returning this task for review.');
      return;
    }
    setActionBusy(true);
    try {
      const res = await api.returnTaskForReview(taskId, reason.trim());
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setSuccess(res.message);
      setReturnReason('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not return task for review.';
      setModalError(msg);
      setError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkComplete = async (
    taskId: string,
    comment?: string,
    floorPlanEntries?: FloorPlanEditorState['entries']
  ) => {
    setError('');
    setSuccess('');
    setModalError('');
    setActionBusy(true);
    try {
      const res = await api.completeTask(taskId, comment, floorPlanEntries);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setSuccess(res.message);
      setCompleteNote('');
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not submit task.';
      setError(msg);
      setModalError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleReviewDecision = async (taskId: string, decision: 'approve' | 'request_changes' | 'reject') => {
    setError('');
    setSuccess('');
    setModalError('');
    if ((decision === 'request_changes' || decision === 'reject') && !reviewComment.trim()) {
      setModalError(
        decision === 'request_changes'
          ? 'Please enter revision comments before requesting changes.'
          : 'Please enter a rejection reason before rejecting this task.'
      );
      return;
    }
    setActionBusy(true);
    try {
      const res = await api.reviewTask(taskId, decision, reviewComment.trim());
      setTasks((prev) => prev.map((t) => (t.id === taskId ? res.task : t)));
      setReviewComment('');
      setSuccess(
        decision === 'approve'
          ? 'Task approved! Employee has been notified.'
          : decision === 'request_changes'
            ? 'Changes requested. Task returned to employee & notification sent.'
            : 'Task rejected. Employee has been notified.'
      );
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Review action failed.';
      setModalError(msg);
      setError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteTask = async (task: TaskItem) => {
    if (user?.role !== 'admin' && task.assignedByUid !== user?.uid) return;
    const confirmed = window.confirm(
      `Delete "${task.title}"?\n\nThis will permanently remove this task from both your page and the assigned employee's page.`
    );
    if (!confirmed) return;
    setError('');
    setSuccess('');
    setModalError('');
    setActionBusy(true);
    try {
      await api.deleteTask(task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      if (selectedTaskId === task.id) setSelectedTaskId(null);
      setSuccess(`Deleted "${task.title}". Removed from both your page and the assignee's page.`);
      broadcastTaskSync();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete task.';
      setModalError(msg);
      setError(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) || null : null),
    [tasks, selectedTaskId]
  );

  if (user?.role === 'client') {
    return (
      <div className="card-surface p-8 text-center">
        <ShieldAlert className="mx-auto h-9 w-9 text-[#157547]" />
        <h2 className="mt-2 text-base font-bold text-[#16232e]">Internal Tasks</h2>
        <p className="mt-1 text-xs text-[#738391]">Clients review deliverables inside Project Progress.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Automatic Live-Synced Employee & PM Task Sections */}
      <TaskSyncBoard
        onAssignTask={assignableTargets.length > 0 ? () => openCreateModal('project') : undefined}
        onAssignExtraTask={assignableTargets.length > 0 ? () => openCreateModal('extra') : undefined}
      />

      {/* Search + 5 Filter Dropdowns + Clear (exact match to screenshot) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[210px] flex-1 max-w-[310px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8797a5]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks..."
            className="w-full rounded-xl border border-[#dce3e9] bg-white py-2 pl-8 pr-3 text-[12.5px] text-[#16232e] placeholder:text-[#8c9aa6] focus:border-[#4e6c87] focus:outline-none"
          />
        </div>

        <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All departments</option>
          {filterDeptOptions.map((d) => (
            <option key={d.slug} value={d.slug}>
              {d.label}
            </option>
          ))}
        </select>

        <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All clients</option>
          {clients.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          <option value="Internal">Internal</option>
        </select>

        <select value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All team members</option>
          {assignableTargets.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
        </select>

        <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <button type="button" onClick={clearFilters} className="px-2 py-1 text-[12px] font-semibold text-[#3f5263] hover:text-[#16232e]">
          Clear
        </button>
      </div>

      {/* 14 Pill Filter Tabs (exact match to screenshot) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {TASK_TABS.map((tab) => (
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

      {/* Clean White Tasks Table */}
      <div className="card-surface overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#738391]">Loading tasks…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">No tasks match these filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="w-9 px-4 py-3"><input type="checkbox" aria-label="Select all" className="rounded border-[#cfd8e0]" /></th>
                  <th className="px-3 py-3">Task</th>
                  <th className="px-3 py-3">Client</th>
                  <th className="px-3 py-3">Department</th>
                  <th className="px-3 py-3">Assigned by</th>
                  <th className="px-3 py-3">Assigned to</th>
                  <th className="px-3 py-3">Internal status</th>
                  <th className="px-3 py-3">Client status</th>
                  <th className="px-3 py-3 text-center">Round</th>
                  <th className="px-3 py-3">Actions</th>
                  <th className="px-4 py-3">Internal deadline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {filtered.map(({ task, clientName, contentType, assignee, assignedBy, clientStatus, round }) => {
                  const badge = INTERNAL_STATUS_BADGE[task.status];
                  const deptLabel = formatDeptName(resolveTaskDeptSlug(task));
                  const assignedByLabel =
                    assignedBy?.displayName || task.assignedByName || ROLE_META[task.assignedByRole].short;
                  const assignedToLabel =
                    assignee?.displayName || ROLE_META[task.assigneeRole].short;
                  return (
                    <tr key={task.id} className="hover:bg-[#f8fafb]">
                      <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${task.title}`} className="rounded border-[#cfd8e0]" /></td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#16232e]">
                          <span className={`h-2 w-2 rounded-full ${DOT_COLORS[task.priority]}`} />
                          <span className="truncate max-w-[210px]">{task.title}</span>
                          {!task.workflowId && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-800">
                              Extra
                            </span>
                          )}
                        </div>
                        <div className="truncate max-w-[240px] pl-3.5 text-[11px] text-[#7c8c99]">
                          {task.workflowId ? contentType : 'Extra Task'}{task.description ? ` · ${task.description}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-medium text-[#2f4252]">{clientName}</td>
                      <td className="px-3 py-3 font-medium text-[#2f4252]">{deptLabel}</td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-[#16232e]">{assignedByLabel}</div>
                        <div className="text-[10.5px] text-[#7c8c99]">{ROLE_META[task.assignedByRole].short}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-[#16232e]">{assignedToLabel}</div>
                        <div className="text-[10.5px] font-medium text-[#3b5973]">
                          {ROLE_META[task.assigneeRole].short}
                        </div>
                        {task.readAt ? (
                          <div
                            title={`Read by ${task.readByName || assignedToLabel} on ${new Date(task.readAt).toLocaleString()}`}
                            className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-700"
                          >
                            ✓ Read by {task.readByName || assignedToLabel}
                          </div>
                        ) : (
                          <div className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#f1f4f7] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#7c8c99]">
                            Unread
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            clientStatus === 'Client Approved'
                              ? 'bg-[#e4f3ea] text-[#177045]'
                              : clientStatus === 'Waiting for Client'
                                ? 'bg-[#e8f0f6] text-[#3b5973]'
                                : 'bg-[#f1f4f7] text-[#6d7f8e]'
                          }`}
                        >
                          {clientStatus}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center text-[#566877]">{round}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTaskId(task.id);
                              setModalError('');
                              setReviewComment('');
                              setCompleteNote('');
                              setReturnReason('');
                              if (task.assigneeUid === user?.uid && !task.readAt) {
                                api.markTaskRead(task.id).then((res) => {
                                  setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
                                }).catch(() => {});
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2 py-1 text-[11px] font-semibold text-[#2c3f4e] hover:bg-[#f1f4f7]"
                          >
                            <Eye className="h-3 w-3" /> View
                          </button>

                          {['new', 'assigned'].includes(task.status) && task.assigneeUid === user?.uid && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleAcceptTask(task.id)}
                              className="rounded-md bg-[#0f766e] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-white hover:bg-[#115e59] disabled:opacity-50"
                            >
                              Accept Task
                            </button>
                          )}

                          {['new', 'assigned', 'accepted', 'in_progress', 'revision_required', 'under_review', 'completed_pending_review'].includes(task.status) &&
                            (task.assigneeUid === user?.uid ||
                              task.assignedByUid === user?.uid ||
                              user?.role === 'admin' ||
                              (task.department !== 'hr' && user?.role === 'sr_pm')) && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => {
                                  setSelectedTaskId(task.id);
                                  setModalError('');
                                  setReviewComment('');
                                  setCompleteNote('');
                                  setReturnReason('');
                                  setForwardDept('all');
                                  setForwardToUid('');
                                  setForwardNote('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[#d2e3fc] bg-[#eef4ff] px-2.5 py-1 text-[10.5px] font-bold text-[#1967d2] hover:bg-[#dbeafe] disabled:opacity-50"
                              >
                                <Forward className="h-3 w-3" /> Forward
                              </button>
                            )}

                          {['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(task.status) &&
                            task.assigneeUid === user?.uid && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => {
                                  setSelectedTaskId(task.id);
                                  setModalError('');
                                  setReviewComment('');
                                  setCompleteNote('');
                                  setReturnReason('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[10.5px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                              >
                                <RotateCcw className="h-3 w-3" /> Return for Review
                              </button>
                            )}

                          {['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(task.status) &&
                            (task.assigneeUid === user?.uid || user?.role === 'admin') && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => {
                                  if (isFloorPlanTask(task)) {
                                    setSelectedTaskId(task.id);
                                    setModalError('');
                                    setReviewComment('');
                                    setCompleteNote('');
                                    setReturnReason('');
                                    if (task.assigneeUid === user?.uid && !task.readAt) {
                                      api.markTaskRead(task.id).then((res) => {
                                        setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
                                      }).catch(() => {});
                                    }
                                    return;
                                  }
                                  void handleMarkComplete(task.id);
                                }}
                                className="rounded-md bg-[#157547] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-white hover:bg-[#11603a] disabled:opacity-50"
                              >
                                {isFloorPlanTask(task) ? 'Open Floor Plan' : 'Mark as Complete'}
                              </button>
                            )}

                          {['completed_pending_review', 'under_review'].includes(task.status) &&
                            (task.assignedByUid === user?.uid ||
                              user?.role === 'admin' ||
                              (task.department !== 'hr' && (user?.role === 'sr_pm' || user?.role === 'jr_pm'))) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedTaskId(task.id);
                                  setModalError('');
                                  setReviewComment('');
                                }}
                                className="rounded-md bg-[#1a73e8] px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#1557b0]"
                              >
                                Review
                              </button>
                            )}
                          {(user?.role === 'admin' || task.assignedByUid === user?.uid) && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDeleteTask(task)}
                              title={user?.role === 'admin' ? 'Delete task (Admin)' : 'Delete task you assigned'}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[#3f5263]">{task.dueDate}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Assign Task / Extra Task Modal with Date-wise & Department-wise Task Preview */}
      {createOpen && (() => {
        const fmtSlug = (slug: string) =>
          slug === 'social_media_marketing'
            ? 'Digital Marketing'
            : slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const taskDeptSlugOf = (t: TaskItem) => {
          if (t.assigneeDepartmentSlug) return t.assigneeDepartmentSlug;
          const u = userMap.get(t.assigneeUid);
          if (u) return deptSlugOf(u);
          if (t.assigneeRole === 'sr_dmm' || t.assigneeRole === 'jr_dmm') return 'social_media_marketing';
          if (t.assigneeRole === 'sr_gd' || t.assigneeRole === 'jr_gd') return 'graphic_design';
          if (t.assigneeRole === 'sr_ve' || t.assigneeRole === 'jr_ve') return 'video_editing';
          if (t.assigneeRole === 'sr_vg' || t.assigneeRole === 'jr_vg') return 'videography';
          if (t.assigneeRole === 'sr_pm' || t.assigneeRole === 'jr_pm') return 'project_management';
          if (t.assigneeRole === 'hr_manager') return 'hr';
          return t.department;
        };

        const matchingTasks = tasks.filter((t) => {
          const dateOk = !dueDate || t.dueDate === dueDate;
          const deptOk = modalDept === 'all' || taskDeptSlugOf(t) === modalDept;
          return dateOk && deptOk;
        });

        const byDateMap = new Map<string, TaskItem[]>();
        tasks.forEach((t) => {
          const deptOk = modalDept === 'all' || taskDeptSlugOf(t) === modalDept;
          if (!deptOk) return;
          const key = t.dueDate || 'No Deadline';
          const list = byDateMap.get(key) || [];
          list.push(t);
          byDateMap.set(key, list);
        });
        const byDateGroups = Array.from(byDateMap.entries()).sort(([a], [b]) => a.localeCompare(b));

        const byDeptMap = new Map<string, TaskItem[]>();
        tasks.forEach((t) => {
          const key = taskDeptSlugOf(t);
          const list = byDeptMap.get(key) || [];
          list.push(t);
          byDeptMap.set(key, list);
        });
        const byDeptGroups = Array.from(byDeptMap.entries()).sort(([a], [b]) => a.localeCompare(b));

        const renderMiniTask = (t: TaskItem) => {
          const badge = INTERNAL_STATUS_BADGE[t.status];
          const who = t.assigneeName || userMap.get(t.assigneeUid)?.displayName || ROLE_META[t.assigneeRole].short;
          const deptLbl = fmtSlug(taskDeptSlugOf(t));
          return (
            <div key={t.id} className="rounded-lg border border-[#e3e9ee] bg-white px-2.5 py-2 text-[11px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 font-semibold text-[#16232e]">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_COLORS[t.priority]}`} />
                  <span className="truncate">{t.title}</span>
                  {!t.workflowId && (
                    <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                      Extra
                    </span>
                  )}
                </div>
                <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-3.5 text-[10.5px] text-[#6d7f8e]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#2c3f4e]">{who}</span>
                  <span>· {deptLbl}</span>
                  <span>· Due {t.dueDate}</span>
                </div>
                {(user?.role === 'admin' || t.assignedByUid === user?.uid) && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleDeleteTask(t)}
                    title={user?.role === 'admin' ? 'Delete task (Admin)' : 'Delete task you assigned'}
                    className="inline-flex items-center gap-0.5 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-2.5 w-2.5" /> Delete
                  </button>
                )}
              </div>
            </div>
          );
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-3 sm:p-4" onClick={closeCreate}>
            <div
              className="card-surface grid max-h-[92vh] w-full max-w-4xl overflow-hidden lg:grid-cols-12"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Left: Assign Task / Extra Task Form */}
              <form onSubmit={handleCreate} className="overflow-y-auto p-5 lg:col-span-6">
                <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[15px] font-bold text-[#16232e]">
                      {taskMode === 'extra' ? 'Assign Extra Task' : 'Assign New Task'}
                    </h3>
                    {taskMode === 'extra' && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        Extra Task
                      </span>
                    )}
                  </div>
                  <button type="button" onClick={closeCreate} aria-label="Close modal" className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9] lg:hidden">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Project Task vs Extra Task toggle */}
                <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-[#f1f5f9] p-1">
                  <button
                    type="button"
                    onClick={() => setTaskMode('project')}
                    className={`rounded-lg py-1.5 text-xs font-bold transition ${
                      taskMode === 'project' ? 'bg-white text-[#16232e] shadow-sm' : 'text-[#556776] hover:text-[#16232e]'
                    }`}
                  >
                    Regular / Project Task
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTaskMode('extra');
                      setWorkflowId('');
                    }}
                    className={`rounded-lg py-1.5 text-xs font-bold transition ${
                      taskMode === 'extra' ? 'bg-amber-500 text-white shadow-sm' : 'text-[#556776] hover:text-[#16232e]'
                    }`}
                  >
                    Extra Task
                  </button>
                </div>

                {taskMode === 'extra' && (
                  <p className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
                    This task will be saved as an <strong>Extra Task</strong> and shown under the <strong>Extra Tasks</strong> filter tab.
                  </p>
                )}

                <div className="mt-3.5 space-y-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#556776]">Department</label>
                    <select value={modalDept} onChange={(e) => setModalDept(e.target.value)} className="field-input">
                      <option value="all">All Departments</option>
                      {modalDeptOptions.map((slug) => (
                        <option key={slug} value={slug}>
                          {fmtSlug(slug)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#556776]">Select Employee</label>
                    <select value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} className="field-input">
                      {modalAssignees.length === 0 ? (
                        <option value="">No assignable employees</option>
                      ) : (
                        modalAssignees.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} — {u.designation || ROLE_META[u.role].label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#556776]">Task Title</label>
                    <input
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={taskMode === 'extra' ? 'e.g., Urgent Story Resize' : 'Edit Instagram Reel'}
                      className="field-input"
                    />
                  </div>

                  <A4NoteTrigger
                    label="Task Description"
                    value={description}
                    placeholder="Edit the raw footage, add subtitles, transitions and background music."
                    onOpen={() => setA4CreateNoteOpen(true)}
                  />

                  <div>
                    <span className="mb-2 block text-xs font-semibold text-[#556776]">Priority</span>
                    <div className="flex flex-wrap items-center gap-5">
                      {(['low', 'medium', 'high', 'urgent'] as TaskPriority[]).map((p) => {
                        const selected = priority === p;
                        return (
                          <label
                            key={p}
                            className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold capitalize text-[#16232e]"
                          >
                            <input
                              type="radio"
                              name="task-priority"
                              value={p}
                              checked={selected}
                              onChange={() => setPriority(p)}
                              className="sr-only"
                            />
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full border-2 transition ${
                                selected
                                  ? 'border-[#4e6c87] bg-[#4e6c87] dark:border-white dark:bg-white'
                                  : 'border-[#94a3b8] bg-transparent'
                              }`}
                            >
                              {selected && (
                                <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-[#162230]" />
                              )}
                            </span>
                            <span>{p}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#556776]">Deadline</label>
                    <input
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="field-input"
                    />
                  </div>

                  {taskMode === 'project' && workflows.length > 0 && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#556776]">Link to Project (Optional)</label>
                      <select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)} className="field-input">
                        <option value="">No specific project (Standalone)</option>
                        {workflows.map((wf) => {
                          const label = wf.title.toLowerCase().startsWith(wf.clientName.toLowerCase())
                            ? wf.title
                            : `${wf.clientName} — ${wf.title}`;
                          return (
                            <option key={wf.id} value={wf.id}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" onClick={closeCreate} className="btn-secondary">Cancel</button>
                  <button
                    type="submit"
                    disabled={submitting || !assigneeUid}
                    className={
                      taskMode === 'extra'
                        ? 'inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50'
                        : 'btn-primary'
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {submitting ? 'Assigning…' : taskMode === 'extra' ? 'Assign Extra Task' : 'Assign Task'}
                  </button>
                </div>
              </form>

              {/* Right: Live Date-wise & Department-wise Tasks Preview */}
              <div className="flex flex-col border-t border-[#e8edf1] bg-[#f8fafc] lg:col-span-6 lg:border-l lg:border-t-0">
                <div className="flex items-center justify-between gap-2 border-b border-[#e8edf1] px-4 py-3.5">
                  <div>
                    <h4 className="text-[13px] font-bold text-[#16232e]">
                      Date &amp; Department Tasks
                    </h4>
                    <p className="text-[10.5px] text-[#6d7f8e]">
                      {dueDate || 'All dates'} · {modalDept === 'all' ? 'All Departments' : fmtSlug(modalDept)}
                    </p>
                  </div>
                  <button type="button" onClick={closeCreate} aria-label="Close modal" className="hidden rounded-lg p-1 text-[#738391] hover:bg-[#e8edf1] lg:block">
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* View Mode Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e8edf1] px-4 py-2">
                  {(
                    [
                      { key: 'match', label: `Selected (${matchingTasks.length})` },
                      { key: 'by_date', label: `By Date (${byDateGroups.length})` },
                      { key: 'by_dept', label: `By Department (${byDeptGroups.length})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setModalPreviewView(tab.key)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        modalPreviewView === tab.key
                          ? 'bg-[#1b2936] text-white'
                          : 'border border-[#dce3e9] bg-white text-[#4c5e6d] hover:text-[#16232e]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Scrollable Task List */}
                <div className="max-h-[420px] flex-1 space-y-2.5 overflow-y-auto p-3.5 lg:max-h-[520px]">
                  {modalPreviewView === 'match' && (
                    matchingTasks.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#cfd8e0] bg-white p-6 text-center text-[11.5px] text-[#738391]">
                        No tasks scheduled on <strong>{dueDate}</strong>
                        {modalDept !== 'all' ? <> in <strong>{fmtSlug(modalDept)}</strong></> : ''}.
                        <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                          <button type="button" onClick={() => setModalPreviewView('by_date')} className="text-[11px] font-bold text-[#1a73e8] hover:underline">
                            View by date
                          </button>
                          <span>·</span>
                          <button type="button" onClick={() => setModalPreviewView('by_dept')} className="text-[11px] font-bold text-[#1a73e8] hover:underline">
                            View by department
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">{matchingTasks.map(renderMiniTask)}</div>
                    )
                  )}

                  {modalPreviewView === 'by_date' && (
                    byDateGroups.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#cfd8e0] bg-white p-6 text-center text-[11.5px] text-[#738391]">
                        No tasks found for this department.
                      </div>
                    ) : (
                      byDateGroups.map(([dateKey, list]) => {
                        const isSelected = dateKey === dueDate;
                        return (
                          <div key={dateKey} className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) setDueDate(dateKey);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1 text-left text-[11px] font-bold transition ${
                                isSelected
                                  ? 'bg-[#e8f0fe] text-[#1967d2]'
                                  : 'bg-[#edf1f4] text-[#334656] hover:bg-[#e1e7ec]'
                              }`}
                            >
                              <span>{dateKey}</span>
                              <span>{list.length} task{list.length === 1 ? '' : 's'}</span>
                            </button>
                            <div className="space-y-1.5">{list.map(renderMiniTask)}</div>
                          </div>
                        );
                      })
                    )
                  )}

                  {modalPreviewView === 'by_dept' && (
                    byDeptGroups.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#cfd8e0] bg-white p-6 text-center text-[11.5px] text-[#738391]">
                        No tasks found.
                      </div>
                    ) : (
                      byDeptGroups.map(([slug, list]) => {
                        const isSelected = slug === modalDept;
                        return (
                          <div key={slug} className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() => setModalDept(slug)}
                              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1 text-left text-[11px] font-bold transition ${
                                isSelected
                                  ? 'bg-[#e8f0fe] text-[#1967d2]'
                                  : 'bg-[#edf1f4] text-[#334656] hover:bg-[#e1e7ec]'
                              }`}
                            >
                              <span>{fmtSlug(slug)}</span>
                              <span>{list.length} task{list.length === 1 ? '' : 's'}</span>
                            </button>
                            <div className="space-y-1.5">{list.map(renderMiniTask)}</div>
                          </div>
                        );
                      })
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Task Details & Project Manager Review Modal */}
      {selectedTask && (() => {
        const badge = INTERNAL_STATUS_BADGE[selectedTask.status];
        const assigneeName = selectedTask.assigneeName || userMap.get(selectedTask.assigneeUid)?.displayName || ROLE_META[selectedTask.assigneeRole].short;
        const assignerName = selectedTask.assignedByName || userMap.get(selectedTask.assignedByUid)?.displayName || ROLE_META[selectedTask.assignedByRole].short;
        const canAccept =
          ['new', 'assigned'].includes(selectedTask.status) &&
          selectedTask.assigneeUid === user?.uid;
        const canForward =
          ['new', 'assigned', 'accepted', 'in_progress', 'revision_required', 'under_review', 'completed_pending_review'].includes(
            selectedTask.status
          ) &&
          (selectedTask.assigneeUid === user?.uid ||
            selectedTask.assignedByUid === user?.uid ||
            user?.role === 'admin' ||
            (selectedTask.department !== 'hr' && user?.role === 'sr_pm'));
        const forwardTargets = users.filter((u) => {
          if (!u.active || u.role === 'client') return false;
          if (u.uid === selectedTask.assigneeUid) return false;
          // Employees cannot forward tasks to themselves, Admin, or HR
          if (user?.role !== 'admin') {
            if (u.uid === user?.uid || u.role === 'admin') return false;
          }
          if (
            user?.role !== 'admin' &&
            user?.role !== 'hr_manager' &&
            (u.department === 'hr' || u.role === 'hr_manager' || u.departmentSlug === 'hr')
          ) {
            return false;
          }
          if (user?.role === 'hr_manager' && u.department !== 'hr' && u.role !== 'hr_manager' && u.departmentSlug !== 'hr') return false;
          if (u.role === 'jr_pm' && user?.role !== 'sr_pm' && user?.role !== 'admin') return false;
          return true;
        });
        const forwardDeptOptions = Array.from(new Set(forwardTargets.map((u) => deptSlugOf(u)))).sort();
        const filteredForwardTargets =
          forwardDept === 'all' ? forwardTargets : forwardTargets.filter((u) => deptSlugOf(u) === forwardDept);
        const effectiveForwardToUid = filteredForwardTargets.some((u) => u.uid === forwardToUid)
          ? forwardToUid
          : filteredForwardTargets[0]?.uid || '';
        const canReturn =
          ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(selectedTask.status) &&
          selectedTask.assigneeUid === user?.uid;
        const canComplete =
          ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(selectedTask.status) &&
          (selectedTask.assigneeUid === user?.uid || user?.role === 'admin');
        const canReview =
          ['completed_pending_review', 'under_review'].includes(selectedTask.status) &&
          (selectedTask.assignedByUid === user?.uid ||
            user?.role === 'admin' ||
            (selectedTask.department !== 'hr' && (user?.role === 'sr_pm' || user?.role === 'jr_pm')));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setSelectedTaskId(null)}>
            <div className="card-surface max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-start justify-between gap-3 border-b border-[#edf1f4] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="rounded-full bg-[#f1f4f7] px-2 py-0.5 text-[10.5px] font-bold uppercase text-[#556776]">
                      {selectedTask.priority}
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-[#16232e]">{selectedTask.title}</h3>
                  <p className="mt-0.5 text-[11px] text-[#7c8c99]">Task ID: {selectedTask.id}</p>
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
                <div><span className="text-[#738391]">Assigned By:</span> <strong className="text-[#16232e]">{assignerName}</strong> ({ROLE_META[selectedTask.assignedByRole].short})</div>
                <div><span className="text-[#738391]">Assigned To:</span> <strong className="text-[#16232e]">{assigneeName}</strong> ({ROLE_META[selectedTask.assigneeRole].short})</div>
                {selectedTask.projectName && (
                  <div><span className="text-[#738391]">Project:</span> <strong className="text-[#1967d2]">{selectedTask.projectName}</strong>{selectedTask.projectId ? ` (${selectedTask.projectId})` : ''}</div>
                )}
                {selectedTask.taskCategory && (
                  <div><span className="text-[#738391]">Category:</span> <strong className="text-[#16232e]">{selectedTask.taskCategory}</strong></div>
                )}
                {((selectedTask.reelNumbers && selectedTask.reelNumbers.length > 0) || selectedTask.reelNumber) && (
                  <div>
                    <span className="text-[#738391]">Reels / Posts:</span>{' '}
                    <strong className="text-[#1967d2]">
                      {selectedTask.reelNumbers && selectedTask.reelNumbers.length > 0
                        ? selectedTask.reelNumbers.map((n) => `#${String(n).padStart(2, '0')}`).join(', ')
                        : `#${String(selectedTask.reelNumber).padStart(2, '0')}`}
                    </strong>
                  </div>
                )}
                <div><span className="text-[#738391]">Department:</span> <strong className="capitalize text-[#16232e]">{(selectedTask.assigneeDepartmentSlug || selectedTask.department) === 'social_media_marketing' ? 'Digital Marketing' : (selectedTask.assigneeDepartmentSlug || selectedTask.department).replace(/_/g, ' ')}</strong></div>
                <div><span className="text-[#738391]">Deadline:</span> <strong className="text-[#16232e]">{selectedTask.dueDate}</strong></div>
                <div><span className="text-[#738391]">Assigned On:</span> <strong className="text-[#16232e]">{new Date(selectedTask.createdAt).toLocaleString()}</strong></div>
                <div>
                  <span className="text-[#738391]">Read By:</span>{' '}
                  {selectedTask.readAt ? (
                    <strong className="text-[#157547]">
                      {selectedTask.readByName || assigneeName} · {new Date(selectedTask.readAt).toLocaleString()}
                    </strong>
                  ) : (
                    <span className="font-semibold text-[#7c8c99]">Not read yet by {assigneeName}</span>
                  )}
                </div>
                {selectedTask.forwardedByName && (
                  <div><span className="text-[#738391]">Forwarded By:</span> <strong className="text-[#1967d2]">{selectedTask.forwardedByName}</strong>{selectedTask.forwardedAt ? ` · ${new Date(selectedTask.forwardedAt).toLocaleString()}` : ''}</div>
                )}
                {selectedTask.completedAt && (
                  <div><span className="text-[#738391]">Completed:</span> <strong className="text-[#157547]">{selectedTask.completedByName} · {new Date(selectedTask.completedAt).toLocaleString()}</strong></div>
                )}
                {selectedTask.reviewedAt && (
                  <div className="sm:col-span-2"><span className="text-[#738391]">Reviewed By:</span> <strong className="text-[#16232e]">{selectedTask.reviewedByName} · {new Date(selectedTask.reviewedAt).toLocaleString()}</strong></div>
                )}
              </div>

              {selectedTask.description && (
                <button
                  type="button"
                  onClick={() => setA4ViewNoteOpen(true)}
                  className="mt-3 block w-full rounded-xl border border-[#e8edf1] bg-white p-3.5 text-left text-xs leading-relaxed text-[#2c3f4e] transition hover:border-[#4e6c87]"
                >
                  <div className="mb-1 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#738391]">
                    <span>Description / Note</span>
                    <span className="font-semibold normal-case text-[#4e6c87] dark:text-[#9ec5ea]">Click to open A4 Note</span>
                  </div>
                  <span className="line-clamp-4 whitespace-pre-wrap break-words">{selectedTask.description}</span>
                </button>
              )}

              {selectedTask.returnReason && selectedTask.status === 'under_review' && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <div className="flex items-center gap-1.5 font-bold text-amber-900">
                    <RotateCcw className="h-3.5 w-3.5" /> Returned for Review — Reason
                  </div>
                  <p className="mt-1">{selectedTask.returnReason}</p>
                </div>
              )}

              {(selectedTask.reviewComment || selectedTask.rejectionReason) &&
                !(selectedTask.returnReason && selectedTask.status === 'under_review' && !selectedTask.rejectionReason) && (
                <div className={`mt-3 rounded-xl border p-3.5 text-xs ${selectedTask.status === 'approved' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
                  <div className="font-bold">
                    {selectedTask.rejectionReason ? 'Rejection Reason' : 'Project Manager Review Comment'}
                  </div>
                  <p className="mt-1">{selectedTask.rejectionReason || selectedTask.reviewComment}</p>
                </div>
              )}

              {/* Employee Accept Task Panel */}
              {canAccept && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4">
                  <div className="text-xs text-teal-950">
                    <div className="font-bold">New Task Assigned to You</div>
                    <p className="mt-0.5 text-[11.5px] text-teal-900">
                      Click Accept Task to confirm you&apos;ve started — <strong>{assignerName}</strong> will be notified.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleAcceptTask(selectedTask.id)}
                    className="rounded-xl bg-[#0f766e] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white hover:bg-[#115e59] disabled:opacity-50"
                  >
                    {actionBusy ? 'Accepting…' : 'Accept Task'}
                  </button>
                </div>
              )}

              {/* Forward / Reassign Task Panel (Available to every department!) */}
              {canForward && forwardTargets.length > 0 && (
                <div className="mt-4 space-y-2.5 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff] p-4">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#1967d2]">
                    <Forward className="h-3.5 w-3.5" /> Forward / Send Task to Someone Else
                  </div>
                  <p className="text-[11px] text-[#3f5263]">
                    Pass this exact task to another team member (any non-HR department). They will get a live notification immediately.
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Department</label>
                      <select
                        value={forwardDept}
                        onChange={(e) => setForwardDept(e.target.value)}
                        className="field-input text-xs"
                      >
                        <option value="all">All Departments</option>
                        {forwardDeptOptions.map((slug) => (
                          <option key={slug} value={slug}>
                            {slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Forward To</label>
                      <select
                        value={effectiveForwardToUid}
                        onChange={(e) => setForwardToUid(e.target.value)}
                        className="field-input text-xs"
                      >
                        {filteredForwardTargets.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({ROLE_META[u.role].short})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={forwardNote}
                    onChange={(e) => setForwardNote(e.target.value)}
                    placeholder="Optional note / instructions for the person receiving this task..."
                    className="field-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={actionBusy || !effectiveForwardToUid}
                    onClick={() => handleForwardTask(selectedTask.id, effectiveForwardToUid, forwardNote)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1967d2] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1557b0] disabled:opacity-50"
                  >
                    <Forward className="h-3.5 w-3.5" />
                    {actionBusy ? 'Forwarding…' : 'Forward Task'}
                  </button>
                </div>
              )}

              {/* Employee Return for Review Panel */}
              {canReturn && (
                <div className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-500/35 dark:bg-[#231d14]">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300">
                    <RotateCcw className="h-3.5 w-3.5" /> Return Task for Review
                  </div>
                  <p className="text-[11.5px] text-amber-900/90 dark:text-amber-100/85">
                    Need clarification or want <strong className="dark:text-white">{assignerName}</strong> to review this task before marking it complete? Add your reason below.
                  </p>
                  <textarea
                    rows={2}
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="Reason / note for returning this task for review (required)..."
                    className="field-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleReturnForReview(selectedTask.id, returnReason)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {actionBusy ? 'Sending…' : 'Send Back for Review'}
                  </button>
                </div>
              )}

              {/* Floor Plan Reel & Post Names Editor (for DMM / Assignee to edit; PM / Admin read-only after submit) */}
              {isFloorPlanTask(selectedTask) && selectedTask.projectId && (
                <FloorPlanTaskEditor
                  projectId={selectedTask.projectId}
                  projectName={selectedTask.projectName}
                  editable={canComplete}
                  onStateChange={handleFloorPlanState}
                />
              )}

              {/* Employee Completion Panel */}
              {canComplete && (() => {
                const floorPlanBlocked =
                  isFloorPlanTask(selectedTask) && (floorPlanState.loading || !floorPlanState.allNamed);
                const remaining = Math.max(0, floorPlanState.total - floorPlanState.namedCount);
                return (
                  <div className="mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-500/35 dark:bg-[#11241d]">
                    <div className="text-xs font-bold text-[#157547] dark:text-emerald-300">Submit Completed Work</div>
                    <textarea
                      rows={2}
                      value={completeNote}
                      onChange={(e) => setCompleteNote(e.target.value)}
                      placeholder="Optional completion note or link for your Project Manager..."
                      className="field-input text-xs"
                    />
                    {isFloorPlanTask(selectedTask) && !floorPlanState.loading && !floorPlanState.allNamed && floorPlanState.total > 0 && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        Please enter names for all {floorPlanState.total} reels/posts ({remaining} remaining) to enable submit.
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={actionBusy || floorPlanBlocked}
                      onClick={() =>
                        handleMarkComplete(
                          selectedTask.id,
                          completeNote.trim(),
                          isFloorPlanTask(selectedTask) ? floorPlanState.entries : undefined
                        )
                      }
                      className="btn-success text-xs font-bold uppercase tracking-wide disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {actionBusy ? 'Submitting…' : isFloorPlanTask(selectedTask) ? 'Submit Floor Plan' : 'Mark as Complete'}
                    </button>
                  </div>
                );
              })()}

              {/* Project Manager Review Panel */}
              {canReview && (
                <div className="mt-4 space-y-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff] p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#1967d2]">
                    <Clock className="h-4 w-4" /> Project Manager Review
                  </div>
                  <textarea
                    rows={2}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="Comments (required for Request Changes or Reject Task)..."
                    className="field-input text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReviewDecision(selectedTask.id, 'approve')}
                      className="btn-success text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve Task
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReviewDecision(selectedTask.id, 'request_changes')}
                      className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReviewDecision(selectedTask.id, 'reject')}
                      className="btn-danger text-xs"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject Task
                    </button>
                  </div>
                </div>
              )}

              {/* Activity & Review History Timeline */}
              {(user?.role === 'admin' || selectedTask.assignedByUid === user?.uid) && (
                <div className="mt-4 flex justify-end border-t border-[#edf1f4] pt-3">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => handleDeleteTask(selectedTask)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Task (Remove for Assignee too)
                  </button>
                </div>
              )}

              {(selectedTask.history || []).length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#738391]">
                    Activity &amp; Review History ({selectedTask.history!.length})
                  </div>
                  <ol className="space-y-1.5 text-xs">
                    {[...(selectedTask.history || [])].reverse().map((h) => (
                      <li key={h.id} className="rounded-lg border border-[#e8edf1] bg-white px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong className="text-[#16232e]">{h.actorName}</strong> ({ROLE_META[h.actorRole].short}) — {h.action}
                          </span>
                          <span className="text-[10.5px] text-[#8393a1]">{new Date(h.timestamp).toLocaleString()}</span>
                        </div>
                        {h.comment && <p className="mt-0.5 italic text-[#5c6e7e]">&ldquo;{h.comment}&rdquo;</p>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
        );
      })()}
      <A4NoteSheetModal
        open={a4CreateNoteOpen}
        title={title.trim() ? `Note — ${title.trim()}` : 'Task Description (A4 Note)'}
        subtitle="Write full instructions, brief, links, or script · Saves automatically to Task Description"
        value={description}
        onChange={setDescription}
        onClose={() => setA4CreateNoteOpen(false)}
        placeholder="Edit the raw footage, add subtitles, transitions and background music…"
      />

      {selectedTask && (
        <A4NoteSheetModal
          open={a4ViewNoteOpen}
          title={selectedTask.title}
          subtitle={`Description / Note · Assigned by ${selectedTask.assignedByName || ROLE_META[selectedTask.assignedByRole].short}`}
          value={selectedTask.description}
          readOnly
          onClose={() => setA4ViewNoteOpen(false)}
        />
      )}
    </div>
  );
}
