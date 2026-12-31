import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Forward,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from './liveSync';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type TaskItem, type TaskStatus, type TaskSyncResponse } from '../types';

type EmployeeTab = 'myAssigned' | 'myPending' | 'submitted' | 'revisionRequired' | 'completed';
type ManagerTab = 'assignedByMe' | 'pendingReviews' | 'approved' | 'revisionRequests' | 'rejected';

const STATUS_BADGE: Record<TaskStatus, { label: string; cls: string }> = {
  new: { label: 'New', cls: 'bg-[#f1f4f7] text-[#556776]' },
  assigned: { label: 'Assigned', cls: 'bg-[#edf2f6] text-[#455c70]' },
  accepted: { label: 'Accepted', cls: 'bg-[#e6f7f5] text-[#0f766e]' },
  in_progress: { label: 'In Progress', cls: 'bg-[#e8f0f8] text-[#2e5a88]' },
  completed_pending_review: { label: 'Completed - Pending Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  under_review: { label: 'Pending Review', cls: 'bg-[#fdf4df] text-[#9b6b12]' },
  revision_required: { label: 'Revision Required', cls: 'bg-[#fbeaea] text-[#b43c3c]' },
  approved: { label: 'Approved', cls: 'bg-[#e4f3ea] text-[#177045]' },
  rejected: { label: 'Rejected', cls: 'bg-[#fbeaea] text-[#a93b3b]' },
  completed: { label: 'Completed', cls: 'bg-[#e4f3ea] text-[#177045]' },
};

const PRIORITY_DOT: Record<TaskItem['priority'], string> = {
  urgent: 'bg-[#cf4a4a]',
  high: 'bg-[#d97706]',
  medium: 'bg-[#4e6c87]',
  low: 'bg-[#94a3b8]',
};

export function TaskSyncBoard({
  onOpenTaskPage,
  onAssignTask,
  onAssignExtraTask,
}: {
  onOpenTaskPage?: (taskId: string) => void;
  onAssignTask?: () => void;
  onAssignExtraTask?: () => void;
}) {
  const { user, users } = useAuth();
  const [sync, setSync] = useState<TaskSyncResponse | null>(null);
  const [mode, setMode] = useState<'employee' | 'manager'>('employee');
  const [empTab, setEmpTab] = useState<EmployeeTab>('myPending');
  const [mgrTab, setMgrTab] = useState<ManagerTab>('pendingReviews');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [commentTask, setCommentTask] = useState<{
    task: TaskItem;
    decision: 'request_changes' | 'reject' | 'return_for_review';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [forwardTask, setForwardTask] = useState<TaskItem | null>(null);
  const [forwardDept, setForwardDept] = useState('all');
  const [forwardToUid, setForwardToUid] = useState('');
  const [forwardNote, setForwardNote] = useState('');

  const load = useCallback(async (manual = false) => {
    if (!user || user.role === 'client') return;
    if (manual) {
      setSyncing(true);
      setFeedback(null);
    }
    try {
      const data = await api.tasksSync();
      setSync(data);
      if (manual) {
        setFeedback({ kind: 'ok', text: `Synced at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.` });
      }
    } catch (err) {
      if (manual) {
        setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Sync failed. Please try again.' });
      }
    } finally {
      if (manual) setSyncing(false);
    }
  }, [user]);

  const handleManualSync = async () => {
    await load(true);
    broadcastTaskSync();
  };

  // Default to Manager view for Admin / Sr. PM / Jr. PM on initial load
  useEffect(() => {
    if (user && ['admin', 'sr_pm', 'jr_pm'].includes(user.role)) {
      setMode('manager');
    } else {
      setMode('employee');
    }
  }, [user?.uid, user?.role]);

  // Load on mount & update only when a user performs an action or clicks Sync (no background auto-polling)
  useEffect(() => {
    void load(false);
    const onLocalSync = () => {
      void load(false);
    };
    const unsub = subscribeTaskSync(onLocalSync);
    return () => {
      unsub();
    };
  }, [load]);

  if (!user || user.role === 'client' || !sync) return null;

  const userName = (uid: string, fallback?: string, role?: TaskItem['assigneeRole']) =>
    fallback || users.find((u) => u.uid === uid)?.displayName || (role ? ROLE_META[role].short : 'User');

  const openTask = (taskId: string) => {
    sessionStorage.setItem('avl_pending_task_id', taskId);
    if (onOpenTaskPage) onOpenTaskPage(taskId);
    window.dispatchEvent(new CustomEvent('avl:open-task', { detail: { taskId, mode: 'view' } }));
  };

  const handleAccept = async (task: TaskItem) => {
    setBusyId(task.id);
    setFeedback(null);
    try {
      const res = await api.acceptTask(task.id);
      setFeedback({ kind: 'ok', text: res.message });
      broadcastTaskSync();
      await load(false);
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not accept task.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitComplete = async (task: TaskItem) => {
    setBusyId(task.id);
    setFeedback(null);
    try {
      const res = await api.completeTask(task.id);
      setFeedback({ kind: 'ok', text: res.message });
      broadcastTaskSync();
      await load();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not submit task.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (task: TaskItem) => {
    setBusyId(task.id);
    setFeedback(null);
    try {
      await api.reviewTask(task.id, 'approve', 'Approved');
      setFeedback({ kind: 'ok', text: `"${task.title}" approved & moved to Completed Tasks. Employee notified.` });
      broadcastTaskSync();
      await load();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not approve task.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (task: TaskItem) => {
    if (!user || (user.role !== 'admin' && task.assignedByUid !== user.uid)) return;
    const ok = window.confirm(
      `Delete "${task.title}"?\n\nThis will remove it from both your list and the assigned employee's page.`
    );
    if (!ok) return;
    setBusyId(task.id);
    setFeedback(null);
    try {
      await api.deleteTask(task.id);
      setFeedback({ kind: 'ok', text: `Deleted "${task.title}" from both your page and the assignee's page.` });
      broadcastTaskSync();
      await load(false);
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not delete task.' });
    } finally {
      setBusyId(null);
    }
  };

  const deptSlugOf = (u: { role: string; departmentSlug?: string; department: string }) => {
    if (u.departmentSlug) return u.departmentSlug;
    if (u.role === 'sr_dmm' || u.role === 'jr_dmm') return 'social_media_marketing';
    if (u.role === 'sr_gd' || u.role === 'jr_gd') return 'graphic_design';
    if (u.role === 'sr_ve' || u.role === 'jr_ve') return 'video_editing';
    if (u.role === 'sr_vg' || u.role === 'jr_vg') return 'videography';
    if (u.role === 'sr_pm' || u.role === 'jr_pm') return 'project_management';
    if (u.role === 'hr_manager') return 'hr';
    return u.department;
  };

  const handleConfirmCommentedReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentTask) return;
    if (!reviewNote.trim()) {
      setFeedback({ kind: 'err', text: 'Please enter a comment / reason.' });
      return;
    }
    setBusyId(commentTask.task.id);
    setFeedback(null);
    try {
      if (commentTask.decision === 'return_for_review') {
        const res = await api.returnTaskForReview(commentTask.task.id, reviewNote.trim());
        setFeedback({ kind: 'ok', text: res.message });
      } else {
        await api.reviewTask(commentTask.task.id, commentTask.decision, reviewNote.trim());
        setFeedback({
          kind: 'ok',
          text:
            commentTask.decision === 'request_changes'
              ? `Changes requested on "${commentTask.task.title}" — returned to employee's My Pending Tasks.`
              : `"${commentTask.task.title}" rejected & employee notified.`,
        });
      }
      setCommentTask(null);
      setReviewNote('');
      broadcastTaskSync();
      await load();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const empTabs: { key: EmployeeTab; label: string; count: number; cls: string }[] = [
    { key: 'myAssigned', label: 'My Assigned Tasks', count: sync.employee.myAssigned.length, cls: 'text-[#2e5a88]' },
    { key: 'myPending', label: 'My Pending Tasks', count: sync.employee.myPending.length, cls: 'text-[#9b6b12]' },
    { key: 'submitted', label: 'Submitted Tasks', count: sync.employee.submitted.length, cls: 'text-[#6c2bd9]' },
    { key: 'revisionRequired', label: 'Revision Required', count: sync.employee.revisionRequired.length, cls: 'text-[#b43c3c]' },
    { key: 'completed', label: 'Completed Tasks', count: sync.employee.completed.length, cls: 'text-[#157547]' },
  ];

  const mgrTabs: { key: ManagerTab; label: string; count: number; cls: string }[] = [
    { key: 'assignedByMe', label: 'Tasks I Assigned', count: sync.manager.assignedByMe.length, cls: 'text-[#2e5a88]' },
    { key: 'pendingReviews', label: 'Pending Reviews', count: sync.manager.pendingReviews.length, cls: 'text-[#9b6b12]' },
    { key: 'approved', label: 'Approved Tasks', count: sync.manager.approved.length, cls: 'text-[#157547]' },
    { key: 'revisionRequests', label: 'Revision Requests', count: sync.manager.revisionRequests.length, cls: 'text-[#b43c3c]' },
    { key: 'rejected', label: 'Rejected Tasks', count: sync.manager.rejected.length, cls: 'text-[#a93b3b]' },
  ];

  const activeList = mode === 'employee' ? sync.employee[empTab] : sync.manager[mgrTab];

  return (
    <section className="card-surface overflow-hidden">
      {/* Header + Live Sync Badge + View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8edf1] bg-[#fafbfc] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <ClipboardCheck className="h-4 w-4 text-[#4e6c87]" />
          <h3 className="text-[14px] font-bold text-[#16232e]">
            {mode === 'manager' ? 'Project Manager Task Tracker' : 'My Task Workspace'}
          </h3>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef3f6] px-2.5 py-0.5 text-[10px] font-bold text-[#3b5973]">
            Manual Sync
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onAssignTask && (
            <button
              type="button"
              onClick={onAssignTask}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1b2936] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#2a3f52] active:scale-95"
            >
              <Plus className="h-3 w-3" /> Assign Task
            </button>
          )}
          {onAssignExtraTask && (
            <button
              type="button"
              onClick={onAssignExtraTask}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 active:scale-95"
            >
              <Plus className="h-3 w-3" /> Extra Task
            </button>
          )}
          {sync.isManagerView && (
            <div className="inline-flex rounded-lg border border-[#dce3e9] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setMode('manager')}
                className={`rounded-md px-3 py-1 text-[11.5px] font-semibold transition ${
                  mode === 'manager' ? 'bg-[#1b2936] text-white' : 'text-[#4c5e6d] hover:text-[#16232e]'
                }`}
              >
                PM View ({sync.manager.pendingReviews.length} pending)
              </button>
              <button
                type="button"
                onClick={() => setMode('employee')}
                className={`rounded-md px-3 py-1 text-[11.5px] font-semibold transition ${
                  mode === 'employee' ? 'bg-[#1b2936] text-white' : 'text-[#4c5e6d] hover:text-[#16232e]'
                }`}
              >
                My Tasks ({sync.employee.myPending.length})
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={handleManualSync}
            title="Refresh & sync tasks now"
            className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4c5e6d] transition hover:bg-[#f4f7f9] active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin text-[#1a73e8]' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync'}
          </button>
        </div>
      </div>

      {/* Automatic Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#edf1f4] px-5 py-2.5">
        {(mode === 'employee' ? empTabs : mgrTabs).map((tab) => {
          const isActive = mode === 'employee' ? empTab === tab.key : mgrTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() =>
                mode === 'employee'
                  ? setEmpTab(tab.key as EmployeeTab)
                  : setMgrTab(tab.key as ManagerTab)
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-semibold transition ${
                isActive
                  ? 'border-[#1f303e] bg-[#1f303e] text-white shadow-sm'
                  : 'border-[#e3e9ee] bg-[#fafbfc] text-[#4c5e6d] hover:bg-white'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`inline-flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                  isActive ? 'bg-white/20 text-white' : 'bg-[#edf1f4] text-[#334656]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 border-b px-5 py-2 text-xs font-semibold ${
            feedback.kind === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.kind === 'err' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Live Task Cards */}
      <div className="p-4">
        {activeList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dce3e9] bg-[#fafbfc] p-8 text-center text-xs text-[#738391]">
            No tasks in this section right now. Tasks move here automatically when status changes.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {activeList.map((t) => {
              const badge = STATUS_BADGE[t.status] || STATUS_BADGE.assigned;
              const canAccept =
                mode === 'employee' &&
                ['new', 'assigned'].includes(t.status) &&
                t.assigneeUid === user.uid;
              const canReturn =
                mode === 'employee' &&
                ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(t.status) &&
                t.assigneeUid === user.uid;
              const canSubmit =
                mode === 'employee' &&
                ['new', 'assigned', 'accepted', 'in_progress', 'revision_required'].includes(t.status) &&
                t.assigneeUid === user.uid;
              const canReview =
                mode === 'manager' &&
                ['completed_pending_review', 'under_review'].includes(t.status) &&
                (t.assignedByUid === user.uid ||
                  user.role === 'admin' ||
                  (t.department !== 'hr' && (user.role === 'sr_pm' || user.role === 'jr_pm')));
              return (
                <div
                  key={t.id}
                  className="flex flex-col justify-between rounded-xl border border-[#e3e9ee] bg-white p-3.5 transition hover:border-[#b9cad8]"
                >
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[t.priority]}`} />
                        <span className="truncate text-[13px] font-bold text-[#16232e]">{t.title}</span>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>

                    {t.description && (
                      <p className="mt-1 line-clamp-2 text-[11.5px] text-[#5c6e7e]">{t.description}</p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#738391]">
                      <span>
                        Assigned By: <strong className="text-[#2c3f4e]">{userName(t.assignedByUid, t.assignedByName, t.assignedByRole)}</strong>
                      </span>
                      <span>
                        To: <strong className="text-[#2c3f4e]">{userName(t.assigneeUid, t.assigneeName, t.assigneeRole)}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> Due {t.dueDate}
                      </span>
                      <span className="uppercase font-semibold">{t.priority}</span>
                      {t.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          <Paperclip className="h-3 w-3" /> {t.attachments.length}
                        </span>
                      )}
                    </div>

                    {t.returnReason && t.status === 'under_review' && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                        <strong>Return Note:</strong> {t.returnReason}
                      </div>
                    )}
                    {t.reviewComment && (t.status === 'revision_required' || t.status === 'approved') && (
                      <div className={`mt-2 rounded-lg px-2.5 py-1.5 text-[11px] ${t.status === 'revision_required' ? 'bg-rose-50 text-rose-800 border border-rose-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
                        <strong>{t.status === 'revision_required' ? 'Revision Comment:' : 'PM Note:'}</strong> {t.reviewComment}
                      </div>
                    )}
                    {t.rejectionReason && t.status === 'rejected' && (
                      <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                        <strong>Rejection Reason:</strong> {t.rejectionReason}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#f1f4f7] pt-2.5">
                    <button
                      type="button"
                      onClick={() => openTask(t.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2c3f4e] hover:bg-[#f4f7f9]"
                    >
                      <Eye className="h-3 w-3" /> View Task
                    </button>

                    {canAccept && (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleAccept(t)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#0f766e] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#115e59] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {busyId === t.id ? 'Accepting…' : 'Accept Task'}
                      </button>
                    )}

                    {canReturn && (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => {
                          setCommentTask({ task: t, decision: 'return_for_review' });
                          setReviewNote('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" /> Return for Review
                      </button>
                    )}

                    {['new', 'assigned', 'accepted', 'in_progress', 'revision_required', 'under_review', 'completed_pending_review'].includes(
                      t.status
                    ) &&
                      (t.assigneeUid === user.uid ||
                        t.assignedByUid === user.uid ||
                        user.role === 'admin' ||
                        (t.department !== 'hr' && user.role === 'sr_pm')) && (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => {
                            setForwardTask(t);
                            setForwardDept('all');
                            setForwardToUid('');
                            setForwardNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d2e3fc] bg-[#eef4ff] px-2.5 py-1 text-[11px] font-bold text-[#1967d2] hover:bg-[#dbeafe] disabled:opacity-50"
                        >
                          <Forward className="h-3 w-3" /> Forward
                        </button>
                      )}

                    {canSubmit && (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleSubmitComplete(t)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#157547] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#11603a] disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        {busyId === t.id ? 'Submitting…' : 'Submit / Mark as Complete'}
                      </button>
                    )}

                    {canReview && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleApprove(t)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#157547] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#11603a] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => {
                            setCommentTask({ task: t, decision: 'request_changes' });
                            setReviewNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          Request Changes
                        </button>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => {
                            setCommentTask({ task: t, decision: 'reject' });
                            setReviewNote('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="h-3 w-3" /> Reject
                        </button>
                      </>
                    )}
                    {(user.role === 'admin' || t.assignedByUid === user.uid) && (
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleDelete(t)}
                        className="ml-auto inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Forward / Reassign Task Modal */}
      {forwardTask && (() => {
        const targets = users.filter((u) => {
          if (!u.active || u.role === 'client' || u.uid === forwardTask.assigneeUid) return false;
          // Employees cannot forward tasks to themselves, Admin, or HR
          if (user.role !== 'admin') {
            if (u.uid === user.uid || u.role === 'admin') return false;
          }
          if (
            user.role !== 'admin' &&
            user.role !== 'hr_manager' &&
            (u.department === 'hr' || u.role === 'hr_manager' || u.departmentSlug === 'hr')
          ) {
            return false;
          }
          if (user.role === 'hr_manager' && u.department !== 'hr' && u.role !== 'hr_manager' && u.departmentSlug !== 'hr') return false;
          if (u.role === 'jr_pm' && user.role !== 'sr_pm' && user.role !== 'admin') return false;
          return true;
        });
        const depts = Array.from(new Set(targets.map((u) => deptSlugOf(u)))).sort();
        const filteredTargets =
          forwardDept === 'all' ? targets : targets.filter((u) => deptSlugOf(u) === forwardDept);
        const activeToUid = filteredTargets.some((u) => u.uid === forwardToUid)
          ? forwardToUid
          : filteredTargets[0]?.uid || '';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setForwardTask(null)}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!activeToUid) return;
                setForwardToUid(activeToUid);
                void (async () => {
                  setBusyId(forwardTask.id);
                  setFeedback(null);
                  try {
                    const res = await api.reassignTask(forwardTask.id, activeToUid, forwardNote.trim() || undefined);
                    setFeedback({ kind: 'ok', text: res.message });
                    setForwardTask(null);
                    setForwardDept('all');
                    setForwardToUid('');
                    setForwardNote('');
                    broadcastTaskSync();
                    await load(false);
                  } catch (err) {
                    setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Forward failed.' });
                  } finally {
                    setBusyId(null);
                  }
                })();
              }}
              className="card-surface w-full max-w-md space-y-3 p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-[#16232e]">
                <Forward className="h-4 w-4 text-[#1967d2]" /> Forward Task — {forwardTask.title}
              </h4>
              <p className="text-[11px] text-[#5c6e7e]">
                Choose a department and team member to forward this task to. They will receive a notification right away.
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Department</label>
                  <select value={forwardDept} onChange={(e) => setForwardDept(e.target.value)} className="field-input text-xs">
                    <option value="all">All Departments</option>
                    {depts.map((slug) => (
                      <option key={slug} value={slug}>
                        {slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Forward To</label>
                  <select value={activeToUid} onChange={(e) => setForwardToUid(e.target.value)} className="field-input text-xs">
                    {filteredTargets.map((u) => (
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
                placeholder="Optional note / instructions..."
                className="field-input text-xs"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setForwardTask(null)} className="btn-secondary">Cancel</button>
                <button
                  type="submit"
                  disabled={busyId === forwardTask.id || !activeToUid}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1967d2] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1557b0] disabled:opacity-50"
                >
                  <Forward className="h-3.5 w-3.5" /> Forward Task
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Inline Revision / Rejection Reason Modal */}
      {commentTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setCommentTask(null)}>
          <form onSubmit={handleConfirmCommentedReview} className="card-surface w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-[#16232e]">
              {commentTask.decision === 'return_for_review'
                ? 'Return for Review'
                : commentTask.decision === 'request_changes'
                  ? 'Request Changes'
                  : 'Reject Task'}{' '}
              — {commentTask.task.title}
            </h4>
            <textarea
              rows={3}
              required
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder={
                commentTask.decision === 'return_for_review'
                  ? 'Enter reason or note for returning this task for review...'
                  : commentTask.decision === 'request_changes'
                    ? 'Describe the required revisions for the employee...'
                    : 'Enter rejection reason...'
              }
              className="field-input text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCommentTask(null)} className="btn-secondary">Cancel</button>
              <button
                type="submit"
                disabled={busyId === commentTask.task.id}
                className={
                  commentTask.decision === 'reject'
                    ? 'btn-danger'
                    : commentTask.decision === 'return_for_review'
                      ? 'rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50'
                      : 'btn-primary'
                }
              >
                {commentTask.decision === 'return_for_review'
                  ? 'Send Back for Review'
                  : commentTask.decision === 'request_changes'
                    ? 'Send Revision Request'
                    : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
