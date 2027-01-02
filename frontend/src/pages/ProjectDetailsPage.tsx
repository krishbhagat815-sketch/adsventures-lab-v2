import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileBarChart2,
  Film,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  Upload,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { DateInputDMY } from '../components/DateInputDMY';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { ProductionSheetTracker } from '../components/ProductionSheetTracker';
import { RoleBadge } from '../components/RoleBadge';
import { UserAvatar } from '../components/UserAvatar';
import { exportProductionExcel } from '../utils/exportProductionExcel';
import { useAuth } from '../context/AuthContext';
import {
  DELAY_REASON_OPTIONS,
  MANUAL_COMPLETION_REASON_OPTIONS,
  REEL_PRODUCTION_STAGES,
  ROLE_META,
  type ProjectDetailsBundle,
  type ProjectReelItem,
  type ProjectStatus,
  type ReelStage,
} from '../types';

export type ProjectDetailTab =
  | 'overview'
  | 'team'
  | 'tasks'
  | 'reels'
  | 'timeline'
  | 'delays'
  | 'uploads'
  | 'notifications'
  | 'activity'
  | 'reports';

const TABS: { key: ProjectDetailTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'overview', label: 'Overview', Icon: FileBarChart2 },
  { key: 'reels', label: 'Reel Production', Icon: Film },
  { key: 'delays', label: 'Delayed Tasks', Icon: AlertTriangle },
  { key: 'uploads', label: 'Upload Tracking', Icon: Upload },
  { key: 'notifications', label: 'Notifications', Icon: Bell },
  { key: 'activity', label: 'Activity History', Icon: Activity },
  { key: 'reports', label: 'Reports', Icon: FileBarChart2 },
];

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; cls: string }> = {
  planning: { label: 'Planning', cls: 'bg-[#f1f4f7] text-[#556776]' },
  active: { label: 'Active', cls: 'bg-[#e8f0f8] text-[#2e5a88]' },
  in_production: { label: 'In Production', cls: 'bg-[#eef4ff] text-[#1967d2]' },
  production_ready: { label: 'Production Ready', cls: 'bg-[#e6f7f5] text-[#0f766e]' },
  publishing: { label: 'Publishing', cls: 'bg-[#f3e8fd] text-[#7627bb]' },
  delayed: { label: 'Delayed', cls: 'bg-rose-50 text-rose-700 border border-rose-200' },
  completed: { label: 'Completed (Auto)', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  manually_completed: { label: 'Manually Completed', cls: 'bg-amber-50 text-amber-800 border border-amber-200' },
};

function reelStageBadge(stage: ReelStage) {
  if (stage === 'completed') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (stage === 'delayed') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (stage === 'revision_required') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (['approved', 'ready_for_publishing', 'uploaded'].includes(stage)) return 'bg-[#e6f7f5] text-[#0f766e] border-[#cceee9]';
  if (['editing_in_progress', 'editing_completed', 'script_in_progress'].includes(stage)) return 'bg-[#eef4ff] text-[#1967d2] border-[#d2e3fc]';
  return 'bg-[#f1f4f7] text-[#556776] border-[#dce3e9]';
}

export function ProjectDetailsPage({
  projectId,
  initialTab = 'overview',
  onBack,
  onAssignTaskForProject,
}: {
  projectId: string;
  initialTab?: ProjectDetailTab;
  onBack: () => void;
  onAssignTaskForProject: (projectId: string) => void;
}) {
  const { user, users } = useAuth();
  const [bundle, setBundle] = useState<ProjectDetailsBundle | null>(null);
  const [tab, setTab] = useState<ProjectDetailTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Report Delay Modal State (Mandatory validation!)
  const [delayReel, setDelayReel] = useState<ProjectReelItem | null>(null);
  const [delayDate, setDelayDate] = useState('');
  const [delayCategory, setDelayCategory] = useState('');
  const [delayDetail, setDelayDetail] = useState('');
  const [delayError, setDelayError] = useState('');
  const [submittingDelay, setSubmittingDelay] = useState(false);

  // Manual Complete Modal State (Admin & Sr. PM ONLY — Mandatory validation!)
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualCategory, setManualCategory] = useState('');
  const [manualDetail, setManualDetail] = useState('');
  const [manualConfirmed, setManualConfirmed] = useState(false);
  const [manualError, setManualError] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);

  // Edit Reel / Post Modal State (opened from pencil icon next to Done!)
  const [editingReel, setEditingReel] = useState<ProjectReelItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editType, setEditType] = useState<'reel' | 'post'>('reel');
  const [editStage, setEditStage] = useState<ReelStage>('script_pending');
  const [editAssignee, setEditAssignee] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [editUploadDate, setEditUploadDate] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [exportingExcel, setExportingExcel] = useState(false);

  const handleDownloadExcel = async () => {
    if (!bundle || exportingExcel) return;
    setExportingExcel(true);
    try {
      await exportProductionExcel(bundle);
      setFeedback({ kind: 'ok', text: 'Styled Excel (.xlsx) report downloaded!' });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not export Excel file.' });
    } finally {
      setExportingExcel(false);
    }
  };

  const openEditReelModal = (r: ProjectReelItem) => {
    setEditingReel(r);
    setEditTitle(r.title);
    setEditType(r.contentType === 'post' ? 'post' : 'reel');
    setEditStage(r.stage);
    setEditAssignee(r.assignedEmployeeUid || '');
    setEditDeadline(r.deadline || '');
    setEditUploadDate(r.scheduledUploadDate || '');
    setEditError('');
  };

  const handleSaveReelEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReel || !bundle) return;
    if (!editTitle.trim()) {
      setEditError('Title / Name is required.');
      return;
    }
    setEditSaving(true);
    setEditError('');
    try {
      const payload: Parameters<typeof api.projects.updateReel>[2] = {
        title: editTitle.trim(),
        contentType: editType,
        scheduledUploadDate: editUploadDate || null,
      };
      if (editStage !== editingReel.stage && canEditReelStage(editStage)) {
        payload.stage = editStage;
      }
      if (canManage) {
        if (editAssignee !== (editingReel.assignedEmployeeUid || '')) {
          payload.assignedEmployeeUid = editAssignee || null;
        }
        if (editDeadline && editDeadline !== editingReel.deadline) {
          payload.deadline = editDeadline;
        }
      }
      await api.projects.updateReel(bundle.project.id, editingReel.id, payload);
      setEditingReel(null);
      setFeedback({ kind: 'ok', text: `${editType === 'post' ? 'Post' : 'Reel'} updated successfully!` });
      broadcastTaskSync();
      await load(true);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not update item.');
    } finally {
      setEditSaving(false);
    }
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.projects.get(projectId);
      setBundle(data);
      setError('');
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Unable to load project details.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load(false);
    const unsub = subscribeTaskSync(() => void load(true));
    const onRefresh = () => void load(true);
    window.addEventListener('avl:manual-refresh', onRefresh);
    return () => {
      unsub();
      window.removeEventListener('avl:manual-refresh', onRefresh);
    };
  }, [load]);

  const canManage = user?.role === 'admin' || user?.role === 'sr_pm';
  const canDmmDone =
    user?.role === 'admin' ||
    user?.role === 'sr_dmm' ||
    user?.role === 'jr_dmm' ||
    user?.role === 'sr_pm' ||
    user?.role === 'jr_pm';

  const canEditReelStage = (nextStage: ReelStage): boolean => {
    if (!user) return false;
    if (user.role === 'admin' || user.role === 'sr_pm' || user.role === 'jr_pm') return true;
    if (user.role === 'sr_dmm' || user.role === 'jr_dmm') {
      return ['script_pending', 'script_in_progress', 'script_completed', 'uploaded', 'completed', 'delayed'].includes(nextStage);
    }
    if (user.role === 'sr_vg' || user.role === 'jr_vg') {
      return ['shooting_pending', 'shooting_completed', 'delayed'].includes(nextStage);
    }
    if (['sr_ve', 'jr_ve', 'sr_gd', 'jr_gd'].includes(user.role)) {
      return ['editing_in_progress', 'editing_completed', 'review_pending', 'delayed'].includes(nextStage);
    }
    return false;
  };

  const flash = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => setFeedback((cur) => (cur?.text === text ? null : cur)), 4500);
  };

  const handleStageChange = async (reel: ProjectReelItem, nextStage: ReelStage) => {
    if (nextStage === 'delayed') {
      openDelayModal(reel);
      return;
    }
    setBusyId(reel.id);
    try {
      await api.projects.updateReel(projectId, reel.id, { stage: nextStage });
      flash('ok', `Reel ${String(reel.reelNumber).padStart(2, '0')} updated to "${nextStage.replace(/_/g, ' ')}".`);
      broadcastTaskSync();
      await load(true);
    } catch (e) {
      flash('err', e instanceof Error ? e.message : 'Unable to update reel stage.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReassignReel = async (reel: ProjectReelItem, assigneeUid: string) => {
    setBusyId(reel.id);
    try {
      await api.projects.updateReel(projectId, reel.id, { assignedEmployeeUid: assigneeUid || null });
      flash('ok', `Reel ${String(reel.reelNumber).padStart(2, '0')} assignee updated.`);
      await load(true);
    } catch (e) {
      flash('err', e instanceof Error ? e.message : 'Unable to reassign reel.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadDone = async (reel: ProjectReelItem) => {
    if (!canDmmDone) return;
    setBusyId(reel.id);
    try {
      const res = await api.projects.uploadDone(projectId, reel.id);
      if (res.autoCompleted) {
        flash('ok', `🎉 All ${res.project.totalReels} reels uploaded! Project AUTOMATICALLY COMPLETED.`);
      } else {
        flash('ok', `Reel ${String(reel.reelNumber).padStart(2, '0')} marked DONE (${res.project.stats.completedReels}/${res.project.totalReels}).`);
      }
      broadcastTaskSync();
      await load(true);
    } catch (e) {
      flash('err', e instanceof Error ? e.message : 'Unable to mark upload Done.');
    } finally {
      setBusyId(null);
    }
  };

  const openDelayModal = (reel: ProjectReelItem) => {
    setDelayReel(reel);
    setDelayDate('');
    setDelayCategory('');
    setDelayDetail('');
    setDelayError('');
  };

  const handleDelaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delayReel) return;
    if (!delayDate.trim()) {
      setDelayError('Expected New Completion Date is mandatory.');
      return;
    }
    if (!delayCategory.trim()) {
      setDelayError('Delay Reason is mandatory. Empty reasons are not allowed.');
      return;
    }
    if (delayCategory === 'Other' && delayDetail.trim().length < 3) {
      setDelayError('Please provide a detailed explanation when selecting "Other".');
      return;
    }
    setSubmittingDelay(true);
    setDelayError('');
    try {
      await api.projects.reportDelay(projectId, delayReel.id, {
        expectedCompletionDate: delayDate.trim(),
        reasonCategory: delayCategory.trim(),
        reasonDetail: delayDetail.trim(),
      });
      flash('ok', `Delay reported for Reel ${String(delayReel.reelNumber).padStart(2, '0')}. Managers notified!`);
      setDelayReel(null);
      broadcastTaskSync();
      await load(true);
    } catch (err) {
      setDelayError(err instanceof Error ? err.message : 'Unable to report delay.');
    } finally {
      setSubmittingDelay(false);
    }
  };

  const handleManualCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCategory.trim()) {
      setManualError('Completion Reason is mandatory and cannot be empty.');
      return;
    }
    if (manualCategory === 'Other' && manualDetail.trim().length < 3) {
      setManualError('A detailed explanation is required when selecting "Other".');
      return;
    }
    if (!manualConfirmed) {
      setManualError('Please check the confirmation checkbox to proceed.');
      return;
    }
    setSubmittingManual(true);
    setManualError('');
    try {
      await api.projects.manualComplete(projectId, {
        reasonCategory: manualCategory.trim(),
        reasonDetail: manualDetail.trim(),
        confirmed: true,
      });
      flash('ok', 'Project marked as Manually Completed. Pending reels & reason preserved in audit history.');
      setShowManualModal(false);
      setManualCategory('');
      setManualDetail('');
      setManualConfirmed(false);
      broadcastTaskSync();
      await load(true);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Unable to manually complete project.');
    } finally {
      setSubmittingManual(false);
    }
  };

  if (loading) return <div className="card-surface p-10 text-center text-sm text-[#738391]">Loading project workspace…</div>;
  if (error || !bundle) {
    return (
      <div className="card-surface mx-auto max-w-xl p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h3 className="mt-3 text-base font-bold text-[#16232e]">Could Not Open Project</h3>
        <p className="mt-1 text-xs text-[#738391]">{error || 'Project not found.'}</p>
        <button type="button" onClick={onBack} className="btn-secondary mt-4">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Projects
        </button>
      </div>
    );
  }

  const { project, teamMembers, tasks, reels, delays, notifications, activities } = bundle;
  const st = PROJECT_STATUS_META[project.status];
  const isClosed = project.status === 'completed' || project.status === 'manually_completed';
  const nonHrUsers = users.filter((u) => u.active && u.role !== 'client' && u.role !== 'admin' && u.role !== 'hr_manager' && u.department !== 'hr');

  const stageCounts = REEL_PRODUCTION_STAGES.map((s) => ({
    ...s,
    count: reels.filter((r) => r.stage === s.key).length,
  })).filter((s) => s.count > 0);

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="card-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-[#4e6c87] hover:underline">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to All Projects
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[19px] font-extrabold text-[#16232e]">{project.name}</h2>
              <span className="rounded-md bg-[#eef2f6] px-2 py-0.5 font-mono text-[11px] font-bold text-[#334656]">{project.id}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>{st.label}</span>
              {project.completionType && (
                <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase ${project.completionType === 'automatic' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {project.completionType === 'automatic' ? 'Automatically Completed' : 'Manually Completed'}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#738391]">
              Client: <strong className="text-[#2c3f4e]">{project.clientName}</strong> · Start: <strong>{project.startDate}</strong> · Production Deadline: <strong>{project.productionDeadline}</strong> · First Publishing: <strong className="text-[#157547]">{project.firstPublishingDate}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isClosed && (
              <button type="button" onClick={() => onAssignTaskForProject(project.id)} className="btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Assign Task
              </button>
            )}
            {canManage && !isClosed && (
              <button
                type="button"
                onClick={() => {
                  setShowManualModal(true);
                  setManualCategory('');
                  setManualDetail('');
                  setManualConfirmed(false);
                  setManualError('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <Lock className="h-3.5 w-3.5" /> Manually Complete Project
              </button>
            )}
          </div>
        </div>

        {/* 15-Day Progress Strip */}
        <div className="mt-4 grid gap-3 border-t border-[#edf1f4] pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl bg-[#f7f9fb] p-3">
            <div className="text-[10.5px] font-semibold text-[#738391]">Production Countdown</div>
            <div className={`mt-1 text-lg font-extrabold ${project.stats.isOverdue ? 'text-rose-600' : 'text-[#16232e]'}`}>
              {isClosed ? 'Closed' : project.stats.isOverdue ? 'OVERDUE' : `${project.stats.remainingDays}d left`}
            </div>
            <div className="text-[10.5px] text-[#738391]">Day {project.stats.daysCompleted} of {project.stats.totalProductionDays}</div>
          </div>
          <div className="rounded-xl bg-[#f7f9fb] p-3">
            <div className="text-[10.5px] font-semibold text-[#738391]">Total Reels</div>
            <div className="mt-1 text-lg font-extrabold text-[#16232e]">{project.stats.totalReels}</div>
            <div className="text-[10.5px] text-[#738391]">{project.stats.productionReadyReels} production-ready</div>
          </div>
          <div className="rounded-xl bg-emerald-50 p-3">
            <div className="text-[10.5px] font-semibold text-emerald-700">Uploaded (Done)</div>
            <div className="mt-1 text-lg font-extrabold text-emerald-800">{project.stats.completedReels}</div>
            <div className="text-[10.5px] text-emerald-700">{project.stats.uploadProgressPct}% uploaded</div>
          </div>
          <div className="rounded-xl bg-amber-50 p-3">
            <div className="text-[10.5px] font-semibold text-amber-800">Pending Reels</div>
            <div className="mt-1 text-lg font-extrabold text-amber-900">{project.stats.pendingReels}</div>
            <div className="text-[10.5px] text-amber-800">Not yet uploaded</div>
          </div>
          <div className="rounded-xl bg-rose-50 p-3">
            <div className="text-[10.5px] font-semibold text-rose-700">Delayed Reels</div>
            <div className="mt-1 text-lg font-extrabold text-rose-800">{project.stats.delayedReels}</div>
            <div className="text-[10.5px] text-rose-700">{delays.length} delay log(s)</div>
          </div>
        </div>
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#556776]">
            <span>Production Progress</span>
            <span>{project.stats.productionProgressPct}% Ready · {project.stats.uploadProgressPct}% Uploaded</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e8edf1]">
            <div
              className={`h-full rounded-full transition-all ${project.status === 'delayed' ? 'bg-rose-500' : isClosed ? 'bg-emerald-500' : 'bg-[#1a73e8]'}`}
              style={{ width: `${project.stats.uploadProgressPct > 0 ? project.stats.uploadProgressPct : project.stats.productionProgressPct}%` }}
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div role="status" className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${feedback.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* 10 Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map(({ key, label, Icon }) => {
          const active = tab === key;
          const badge =
            key === 'delays' && delays.filter((d) => d.status === 'active').length > 0
              ? delays.filter((d) => d.status === 'active').length
              : key === 'notifications' && notifications.filter((n) => !n.read).length > 0
                ? notifications.filter((n) => !n.read).length
                : 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-semibold transition ${
                active
                  ? 'border-[#1b2936] bg-[#1b2936] text-white'
                  : 'border-[#dce3e9] bg-white text-[#4c5e6d] hover:bg-[#f4f7f9]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
              {badge > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[9.5px] font-bold text-white">{badge}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (() => {
        const PROCESS_STEPS = [
          'Floor Plan',
          'Scripting',
          'Shooting',
          'Editing',
          'Graphic Design',
          'Review / QA',
          'Publishing / Upload',
        ] as const;

        const isApprovedStatus = (s: string) => s === 'approved' || s === 'completed';
        const isReviewStatus = (s: string) => s === 'completed_pending_review';
        const isRevisionStatus = (s: string) => s === 'revision_required' || s === 'rejected';

        const namedReelsCount = reels.filter(
          (r) =>
            r.title.trim().length > 0 &&
            !/^(reel|post)\s*\d+$/i.test(r.title.trim())
        ).length;

        const stepSummaries = PROCESS_STEPS.map((stepName) => {
          const norm = stepName.toLowerCase();
          const stepTasks = tasks.filter(
            (t) => (t.taskCategory || '').trim().toLowerCase() === norm && t.status !== 'rejected'
          );

          if (stepName === 'Floor Plan') {
            const approvedTask = stepTasks.find((t) => isApprovedStatus(t.status));
            const reviewTask = stepTasks.find((t) => isReviewStatus(t.status));
            const revTask = tasks.find(
              (t) => (t.taskCategory || '').trim().toLowerCase() === norm && isRevisionStatus(t.status)
            );
            const activeTask = stepTasks[0] || null;
            const statusKey = approvedTask
              ? 'approved'
              : reviewTask
                ? 'review'
                : activeTask
                  ? 'in_progress'
                  : revTask
                    ? 'revision'
                    : 'pending';
            const latestTask = approvedTask || reviewTask || activeTask || revTask || null;
            return {
              stepName,
              statusKey,
              approvedCount: approvedTask ? 1 : 0,
              totalCount: 1,
              pct: approvedTask ? 100 : reviewTask ? 75 : activeTask ? 35 : 0,
              assigneeName: latestTask?.assigneeName || null,
              reviewedByName: approvedTask?.reviewedByName || null,
              reviewedAt: approvedTask?.reviewedAt || null,
              subtitle: `${namedReelsCount} / ${reels.length} reels & posts named`,
              reelBadges: [] as { id: string; label: string; title: string; status: 'approved' | 'review' | 'in_progress' | 'revision' | 'pending'; owner?: string }[],
            };
          }

          const reelBadges = reels.map((r) => {
            const matches = tasks.filter((t) => {
              if ((t.taskCategory || '').trim().toLowerCase() !== norm) return false;
              const ids = t.reelIds || [];
              const nums = t.reelNumbers || [];
              return (
                ids.includes(r.id) ||
                t.reelId === r.id ||
                nums.includes(r.reelNumber) ||
                t.reelNumber === r.reelNumber
              );
            });
            const nonRej = matches.filter((t) => t.status !== 'rejected');
            const latest =
              nonRej.find((t) => isApprovedStatus(t.status)) ||
              nonRej.find((t) => isReviewStatus(t.status)) ||
              nonRej[0] ||
              matches[0] ||
              null;
            let status: 'approved' | 'review' | 'in_progress' | 'revision' | 'pending' = 'pending';
            if (latest) {
              if (isApprovedStatus(latest.status)) status = 'approved';
              else if (isReviewStatus(latest.status)) status = 'review';
              else if (isRevisionStatus(latest.status)) status = 'revision';
              else status = 'in_progress';
            }
            // Fallback to live reel completion for Publishing / Review when updated via Calendar/Reel Tracker!
            if (stepName === 'Publishing / Upload' && r.uploadStatus === 'Completed' && r.stage === 'completed') {
              status = 'approved';
            }
            if (stepName === 'Review / QA' && (r.reviewStatus === 'Approved' || r.finalApprovalStatus === 'Approved')) {
              status = 'approved';
            }
            return {
              id: r.id,
              label: `${r.contentType === 'post' ? 'P' : 'R'}${String(r.reelNumber).padStart(2, '0')}`,
              title: r.title,
              status,
              owner: latest?.assigneeName || r.assignedEmployeeName || undefined,
            };
          });

          const totalCount = reels.length;
          const approvedCount = reelBadges.filter((b) => b.status === 'approved').length;
          const reviewCount = reelBadges.filter((b) => b.status === 'review').length;
          const activeCount = reelBadges.filter((b) => b.status === 'in_progress').length;
          const revCount = reelBadges.filter((b) => b.status === 'revision').length;
          const projectWideApproved = stepTasks.some((t) => isApprovedStatus(t.status) && (!t.reelIds || t.reelIds.length === 0) && !t.reelId);
          const pct =
            projectWideApproved || (totalCount > 0 && approvedCount === totalCount)
              ? 100
              : totalCount > 0
                ? Math.round(((approvedCount + reviewCount * 0.65 + activeCount * 0.3) / totalCount) * 100)
                : 0;
          const statusKey =
            projectWideApproved || (totalCount > 0 && approvedCount === totalCount)
              ? 'approved'
              : reviewCount > 0
                ? 'review'
                : revCount > 0
                  ? 'revision'
                  : activeCount > 0 || stepTasks.length > 0
                    ? 'in_progress'
                    : 'pending';
          const latestApproved = stepTasks.find((t) => isApprovedStatus(t.status));
          return {
            stepName,
            statusKey,
            approvedCount: projectWideApproved ? totalCount : approvedCount,
            totalCount,
            pct,
            assigneeName: stepTasks[0]?.assigneeName || null,
            reviewedByName: latestApproved?.reviewedByName || null,
            reviewedAt: latestApproved?.reviewedAt || null,
            subtitle:
              totalCount > 0
                ? `${projectWideApproved ? totalCount : approvedCount} / ${totalCount} approved`
                : stepTasks.length > 0
                  ? `${stepTasks.length} task(s)`
                  : 'Not assigned yet',
            reelBadges,
          };
        });

        const approvedStepsCount = stepSummaries.filter((s) => s.statusKey === 'approved').length;
        const overallPct = Math.round((approvedStepsCount / PROCESS_STEPS.length) * 100);

        const stepBadgeMeta = (key: string) => {
          if (key === 'approved') return { label: '✓ Approved', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' };
          if (key === 'review') return { label: '⏳ Under Review', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300' };
          if (key === 'revision') return { label: '✕ Revision', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300' };
          if (key === 'in_progress') return { label: '● In Progress', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300' };
          return { label: '○ Not Started', cls: 'bg-[#edf1f4] text-[#6d7f8e] dark:bg-[#233240] dark:text-[#94a3b8]' };
        };

        return (
        <div className="space-y-4">
          {/* Live 7-Step Process Pipeline (auto-updates whenever a task is approved!) */}
          <div className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#16232e] dark:text-white">
                  Project Process Tracker (Live)
                </h3>
                <p className="mt-0.5 text-[11px] text-[#738391] dark:text-[#94a3b8]">
                  Har process task approve hote hi yahan automatically update ho jata hai.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#e8f0fe] px-3 py-1 text-[11px] font-bold text-[#1967d2] dark:bg-blue-500/20 dark:text-blue-300">
                  {approvedStepsCount} / {PROCESS_STEPS.length} Processes Approved ({overallPct}%)
                </span>
              </div>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#e8edf1] dark:bg-[#233240]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${overallPct}%` }}
              />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {stepSummaries.map((st, idx) => {
                const badge = stepBadgeMeta(st.statusKey);
                return (
                  <div
                    key={st.stepName}
                    className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                      st.statusKey === 'approved'
                        ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/35 dark:bg-[#11241d]'
                        : st.statusKey === 'review'
                          ? 'border-blue-200 bg-blue-50/40 dark:border-blue-500/35 dark:bg-[#132234]'
                          : st.statusKey === 'revision'
                            ? 'border-rose-200 bg-rose-50/40 dark:border-rose-500/35 dark:bg-[#26161b]'
                            : st.statusKey === 'in_progress'
                              ? 'border-amber-200 bg-amber-50/40 dark:border-amber-500/35 dark:bg-[#231d14]'
                              : 'border-[#e3e9ee] bg-[#fafbfc] dark:border-[#2a3b4c] dark:bg-[#14222f]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1b2936] text-[10px] font-bold text-white dark:bg-[#334a5e]">
                            {idx + 1}
                          </span>
                          <span className="text-[12.5px] font-bold text-[#16232e] dark:text-white">
                            {st.stepName}
                          </span>
                        </div>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      <div className="mt-2 text-[11px] font-semibold text-[#455c70] dark:text-[#cbd5e1]">
                        {st.subtitle}
                      </div>

                      {st.assigneeName && (
                        <div className="mt-0.5 text-[10.5px] text-[#738391] dark:text-[#94a3b8]">
                          Assigned: <strong className="text-[#334656] dark:text-[#e2e8f0]">{st.assigneeName}</strong>
                        </div>
                      )}
                      {st.reviewedByName && (
                        <div className="mt-0.5 text-[10.5px] text-emerald-700 dark:text-emerald-300">
                          Approved by <strong>{st.reviewedByName}</strong>
                          {st.reviewedAt ? ` · ${new Date(st.reviewedAt).toLocaleDateString('en-GB')}` : ''}
                        </div>
                      )}

                      {st.reelBadges.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1">
                          {st.reelBadges.map((rb) => {
                            const rCls =
                              rb.status === 'approved'
                                ? 'bg-emerald-600 text-white'
                                : rb.status === 'review'
                                  ? 'bg-blue-600 text-white'
                                  : rb.status === 'revision'
                                    ? 'bg-rose-600 text-white'
                                    : rb.status === 'in_progress'
                                      ? 'bg-amber-500 text-white'
                                      : 'bg-[#e2e8f0] text-[#475569] dark:bg-[#233240] dark:text-[#94a3b8]';
                            return (
                              <span
                                key={rb.id}
                                title={`${rb.label}: ${rb.title} (${rb.status.replace('_', ' ')})${rb.owner ? ` · ${rb.owner}` : ''}`}
                                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${rCls}`}
                              >
                                {rb.label}
                                {rb.status === 'approved' ? ' ✓' : rb.status === 'review' ? ' ⏳' : rb.status === 'revision' ? ' !' : ''}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all ${
                          st.statusKey === 'approved'
                            ? 'bg-emerald-500'
                            : st.statusKey === 'review'
                              ? 'bg-blue-500'
                              : st.statusKey === 'revision'
                                ? 'bg-rose-500'
                                : 'bg-amber-500'
                        }`}
                        style={{ width: `${st.pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="card-surface space-y-3 p-5 lg:col-span-2">
            <h3 className="text-sm font-bold text-[#16232e]">Project Description &amp; Brief</h3>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#455c70]">
              {project.description || 'No description provided for this project.'}
            </p>
            {project.manualCompletionAudit && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs">
                <div className="font-bold text-amber-900">Manual Completion Audit Record (Permanent)</div>
                <div className="mt-1.5 grid gap-1.5 text-amber-900/90 sm:grid-cols-2">
                  <div><strong>Completed By:</strong> {project.manualCompletionAudit.completedByName} ({project.manualCompletionAudit.completedByDesignation})</div>
                  <div><strong>Date &amp; Time:</strong> {new Date(project.manualCompletionAudit.completedAt).toLocaleString()}</div>
                  <div><strong>Reels Summary:</strong> {project.manualCompletionAudit.completedReels}/{project.manualCompletionAudit.totalRequiredReels} done · {project.manualCompletionAudit.pendingReels} pending preserved</div>
                  <div><strong>Status:</strong> {project.manualCompletionAudit.previousStatus} → {project.manualCompletionAudit.newStatus}</div>
                </div>
                <div className="mt-2 rounded-lg bg-white/70 p-2 font-semibold text-amber-950">
                  Reason: {project.manualCompletionAudit.combinedReason}
                </div>
              </div>
            )}
          </div>
          <div className="card-surface space-y-2.5 p-5 text-xs">
            <h3 className="text-sm font-bold text-[#16232e]">Key Milestones</h3>
            <div className="flex justify-between"><span>Project ID</span><strong className="font-mono">{project.id}</strong></div>
            <div className="flex justify-between"><span>Start Date</span><strong>{project.startDate}</strong></div>
            <div className="flex justify-between"><span>Duration</span><strong>{project.productionDurationDays} Days</strong></div>
            <div className="flex justify-between"><span>Production Deadline</span><strong>{project.productionDeadline}</strong></div>
            <div className="flex justify-between"><span>1st Publishing Date</span><strong className="text-[#157547]">{project.firstPublishingDate}</strong></div>
            <div className="flex justify-between"><span>Priority</span><strong className="uppercase">{project.priority}</strong></div>
            <div className="flex justify-between"><span>Created By</span><strong>{project.createdByName}</strong></div>
          </div>
        </div>
        </div>
        );
      })()}

      {/* TAB 2: TEAM MEMBERS */}
      {tab === 'team' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teamMembers.length === 0 ? (
            <div className="card-surface col-span-full p-8 text-center text-xs text-[#738391]">No team members assigned yet.</div>
          ) : (
            teamMembers.map((m) => (
              <div key={m.uid} className="card-surface flex items-center gap-3 p-4">
                <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-[#16232e]">{m.displayName}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <RoleBadge role={m.role} />
                    <span className="text-[10.5px] font-semibold text-[#4e6c87]">{m.assignmentLabel}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[10.5px] text-[#738391]">{m.email}</div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: TASKS */}
      {tab === 'tasks' && (
        <div className="card-surface overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e8edf1] px-5 py-3">
            <h3 className="text-xs font-bold text-[#16232e]">Linked Project Tasks ({tasks.length})</h3>
            {!isClosed && (
              <button type="button" onClick={() => onAssignTaskForProject(project.id)} className="btn-primary py-1 text-[11px]">
                <Plus className="h-3 w-3" /> Assign Task
              </button>
            )}
          </div>
          {tasks.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#738391]">No tasks linked to this project yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#fafbfc] text-[10.5px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-4 py-2.5">Task</th>
                    <th className="px-3 py-2.5">Reel</th>
                    <th className="px-3 py-2.5">Assigned To</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Deadline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {tasks.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5 font-semibold text-[#16232e]">
                        {t.title}
                        {t.additionalInstructions && <div className="text-[10.5px] font-normal text-[#738391]">{t.additionalInstructions}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        {t.reelNumbers && t.reelNumbers.length > 0
                          ? `Reel ${t.reelNumbers.map((n) => String(n).padStart(2, '0')).join(', ')}`
                          : t.reelNumber
                            ? `Reel ${String(t.reelNumber).padStart(2, '0')}`
                            : '—'}
                      </td>
                      <td className="px-3 py-2.5">{t.assigneeName || ROLE_META[t.assigneeRole].short}</td>
                      <td className="px-3 py-2.5">{t.taskCategory || 'General'}</td>
                      <td className="px-3 py-2.5 capitalize">{t.status.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-2.5">{t.dueDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: REEL PRODUCTION TRACKER */}
      {tab === 'reels' && (
        <div className="space-y-4">
          <ProductionSheetTracker
            project={project}
            reels={reels}
            canEdit={
              Boolean(
                user &&
                  (user.role === 'admin' ||
                    user.role === 'sr_pm' ||
                    user.role === 'jr_pm' ||
                    user.role === 'sr_dmm' ||
                    project.assignedDmmUid === user.uid ||
                    project.assignedSrPmUid === user.uid ||
                    project.assignedJrPmUid === user.uid)
              )
            }
            onSaved={() => {
              broadcastTaskSync();
              void load();
            }}
          />
          <div className="card-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8edf1] px-5 py-3 dark:border-[#2a3b4c]">
            <span className="text-xs font-bold text-[#16232e] dark:text-white">
              Reel-Wise Production Tracker ({reels.length} Reels · All 7 Processes Live)
            </span>
            <button
              type="button"
              disabled={exportingExcel || reels.length === 0}
              onClick={() => void handleDownloadExcel()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#157547] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#0f5d38] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingExcel ? 'Generating Excel…' : 'Download Excel (.xlsx)'}
            </button>
          </div>
          {/* Live Process Summary Strip (Graphic Designer merged into Editing / Designer) */}
          <div className="flex flex-wrap gap-1.5 border-b border-[#edf1f4] bg-[#f8fafc] px-5 py-2.5 dark:border-[#2a3b4c] dark:bg-[#13202c]">
            {(
              [
                { label: 'Floor Plan', cats: ['floor plan'] },
                { label: 'Scripting / Sub Content', cats: ['scripting'] },
                { label: 'Shooting', cats: ['shooting'] },
                { label: 'Editing / Designer', cats: ['editing', 'graphic design'] },
                { label: 'Review / QA', cats: ['review / qa'] },
                { label: 'Publishing / Upload', cats: ['publishing / upload'] },
              ] as const
            ).map(({ label, cats }) => {
              const isApproved = (s: string) => s === 'approved' || s === 'completed';
              const stepTasks = tasks.filter(
                (t) => cats.includes((t.taskCategory || '').trim().toLowerCase() as never) && t.status !== 'rejected'
              );
              const approvedCount =
                label === 'Floor Plan'
                  ? stepTasks.some((t) => isApproved(t.status))
                    ? 1
                    : 0
                  : reels.filter((r) => {
                      const taskOk = stepTasks.some(
                        (t) =>
                          isApproved(t.status) &&
                          ((t.reelIds || []).includes(r.id) ||
                            t.reelId === r.id ||
                            (t.reelNumbers || []).includes(r.reelNumber) ||
                            t.reelNumber === r.reelNumber)
                      );
                      if (taskOk) return true;
                      if (label === 'Publishing / Upload') return r.uploadStatus === 'Completed' && r.stage === 'completed';
                      if (label === 'Review / QA') return r.reviewStatus === 'Approved' || r.finalApprovalStatus === 'Approved';
                      if (label === 'Scripting / Sub Content') return r.scriptStatus === 'Completed';
                      if (label === 'Shooting') return r.shootingStatus === 'Completed';
                      if (label === 'Editing / Designer') return r.editingStatus === 'Completed';
                      return false;
                    }).length;
              const total = label === 'Floor Plan' ? 1 : reels.length;
              const allDone = total > 0 && approvedCount >= total;
              const inProgress = !allDone && stepTasks.length > 0;
              return (
                <span
                  key={label}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-bold ${
                    allDone
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : inProgress
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                        : 'bg-[#e8edf1] text-[#556776] dark:bg-[#233240] dark:text-[#94a3b8]'
                  }`}
                >
                  {allDone ? '✓' : inProgress ? '●' : '○'} {label}: {approvedCount}/{total}
                </span>
              );
            })}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1390px] border-collapse text-left text-[11.5px]">
              <thead>
                <tr className="bg-[#163052] text-[11px] font-bold text-white dark:bg-[#0f233d]">
                  <th className="border-r border-white/10 px-3 py-3 text-center">Type</th>
                  <th className="border-r border-white/10 px-3 py-3">Name</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Floor Plan</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Scripting /<br />Sub Content</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Shooting</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Editing /<br />Designer</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Review / QA</th>
                  <th className="border-r border-white/10 px-2.5 py-3 text-center">Publishing /<br />Upload</th>
                  <th className="border-r border-white/10 px-3 py-3 text-center">Assigned To</th>
                  <th className="border-r border-white/10 px-3 py-3 text-center">Deadline</th>
                  <th className="border-r border-white/10 px-3 py-3 text-center">Actions</th>
                  <th className="min-w-[190px] px-3 py-3">Reason / Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e3e9ee] bg-white dark:divide-[#243442] dark:bg-[#111c26]">
                {reels.map((r) => {
                  const done = r.uploadStatus === 'Completed' && r.stage === 'completed';
                  const delayed = r.stage === 'delayed';
                  const isPost = r.contentType === 'post';

                  const fmtDmyDash = (iso?: string | null): string => {
                    if (!iso) return '-';
                    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
                    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
                    const d = new Date(iso);
                    if (Number.isNaN(d.getTime())) return '-';
                    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
                  };

                  const resolveCell = (cats: string[], fallbackStatus?: string | null, fallbackDate?: string | null) => {
                    const normCats = cats.map((c) => c.toLowerCase());
                    const match = tasks.filter(
                      (t) =>
                        normCats.includes((t.taskCategory || '').trim().toLowerCase()) &&
                        t.status !== 'rejected' &&
                        (normCats.includes('floor plan') ||
                          (t.reelIds || []).includes(r.id) ||
                          t.reelId === r.id ||
                          (t.reelNumbers || []).includes(r.reelNumber) ||
                          t.reelNumber === r.reelNumber)
                    );
                    const approvedTask = match.find((t) => t.status === 'approved' || t.status === 'completed');
                    if (approvedTask) {
                      return {
                        label: normCats.includes('floor plan') || normCats.includes('review / qa') ? 'Approved' : 'Completed',
                        tone: 'done' as const,
                        date: fmtDmyDash(approvedTask.reviewedAt || approvedTask.completedAt || approvedTask.updatedAt),
                      };
                    }
                    const reviewTask = match.find((t) => t.status === 'completed_pending_review');
                    if (reviewTask) {
                      return {
                        label: 'Under Review',
                        tone: 'active' as const,
                        date: fmtDmyDash(reviewTask.completedAt || reviewTask.updatedAt),
                      };
                    }
                    const revTask = match.find((t) => t.status === 'revision_required');
                    if (revTask) {
                      return {
                        label: 'Revision',
                        tone: 'delayed' as const,
                        date: fmtDmyDash(revTask.updatedAt),
                      };
                    }
                    if (match.length > 0) {
                      return {
                        label: 'In Progress',
                        tone: 'active' as const,
                        date: fmtDmyDash(match[0].startDate || match[0].createdAt),
                      };
                    }
                    const fb = (fallbackStatus || '').trim();
                    if (/approved/i.test(fb)) return { label: 'Approved', tone: 'done' as const, date: fmtDmyDash(fallbackDate) };
                    if (/completed|uploaded/i.test(fb)) return { label: 'Completed', tone: 'done' as const, date: fmtDmyDash(fallbackDate) };
                    if (/delay/i.test(fb)) return { label: 'Delayed', tone: 'delayed' as const, date: fmtDmyDash(fallbackDate) };
                    if (/progress|review/i.test(fb)) return { label: 'In Progress', tone: 'active' as const, date: fmtDmyDash(fallbackDate) };
                    return { label: 'Pending', tone: 'pending' as const, date: '-' };
                  };

                  const isNamed = Boolean(r.title && !/^(reel|post)\s*\d+$/i.test(r.title.trim()));
                  const cFloor = resolveCell(['Floor Plan'], isNamed ? 'Approved' : 'Pending', project.startDate);
                  const rawSteps = [
                    { cell: resolveCell(['Scripting'], r.scriptStatus, r.updatedAt), doneLabel: 'Completed' },
                    { cell: resolveCell(['Shooting'], r.shootingStatus, r.updatedAt), doneLabel: 'Completed' },
                    { cell: resolveCell(['Editing', 'Graphic Design'], r.editingStatus, r.updatedAt), doneLabel: 'Completed' },
                    { cell: resolveCell(['Review / QA'], r.reviewStatus, r.updatedAt), doneLabel: 'Approved' },
                    {
                      cell: delayed && !done
                        ? { label: 'Delayed', tone: 'delayed' as const, date: '-' }
                        : done
                          ? { label: 'Completed', tone: 'done' as const, date: fmtDmyDash(r.uploadedAt || r.updatedAt) }
                          : resolveCell(['Publishing / Upload'], r.uploadStatus, r.scheduledUploadDate || r.uploadedAt),
                      doneLabel: 'Completed',
                    },
                  ];

                  // Enforce strict sequential display & auto-complete consistency:
                  // 1) Any stage BEFORE the furthest Completed/Approved stage automatically shows Completed/Approved (Green).
                  // 2) No future stage AFTER the first incomplete stage can ever show In Progress / Completed (stays Pending Grey).
                  let highestDoneIdx = -1;
                  rawSteps.forEach((s, i) => {
                    if (s.cell.tone === 'done') highestDoneIdx = i;
                  });
                  const cascaded = rawSteps.map((s, i) => {
                    if (i < highestDoneIdx && s.cell.tone !== 'done') {
                      const fillDate = s.cell.date !== '-' ? s.cell.date : rawSteps[highestDoneIdx].cell.date;
                      return { label: s.doneLabel, tone: 'done' as const, date: fillDate };
                    }
                    return s.cell;
                  });
                  const firstIncompleteIdx = cascaded.findIndex((c) => c.tone !== 'done');
                  const seqCells = cascaded.map((c, i) => {
                    if (firstIncompleteIdx !== -1 && i > firstIncompleteIdx) {
                      return { label: 'Pending', tone: 'pending' as const, date: '-' };
                    }
                    return c;
                  });
                  const [cScript, cShoot, cEditDesign, cReview, cPublish] = seqCells;

                  const renderStatusPill = (cell: { label: string; tone: 'done' | 'active' | 'delayed' | 'pending'; date: string }) => {
                    const cls =
                      cell.tone === 'done'
                        ? 'bg-[#e6f7ed] text-[#15803d] border-[#bbf7d0] dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/35'
                        : cell.tone === 'active'
                          ? 'bg-[#e8f0fe] text-[#1d4ed8] border-[#bfdbfe] dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/35'
                          : cell.tone === 'delayed'
                            ? 'bg-[#fdecec] text-[#b91c1c] border-[#fecaca] dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/35'
                            : 'bg-[#f1f5f9] text-[#475569] border-[#e2e8f0] dark:bg-[#1e2d3b] dark:text-[#94a3b8] dark:border-[#334155]';
                    const Icon = cell.tone === 'done' || cell.tone === 'active' ? CheckCircle2 : Clock;
                    return (
                      <div className={`inline-flex min-w-[92px] flex-col items-center rounded-xl border px-2 py-1.5 ${cls}`}>
                        <div className="flex items-center gap-1 text-[10.5px] font-bold leading-none">
                          <Icon className="h-3 w-3 shrink-0" />
                          <span className="whitespace-nowrap">{cell.label}</span>
                        </div>
                        <span className="mt-1 text-[9.5px] font-medium tabular-nums opacity-85">
                          {cell.date}
                        </span>
                      </div>
                    );
                  };

                  return (
                    <tr
                      key={r.id}
                      className="transition hover:bg-[#f8fbff] dark:hover:bg-[#162634]"
                    >
                      {/* Type */}
                      <td className="border-r border-[#edf1f4] px-2.5 py-3 text-center dark:border-[#223241]">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                            isPost
                              ? 'bg-[#efe8ff] text-[#6d28d9] dark:bg-purple-500/20 dark:text-purple-300'
                              : 'bg-[#e6f0ff] text-[#1d4ed8] dark:bg-blue-500/20 dark:text-blue-300'
                          }`}
                        >
                          {isPost ? 'Post' : 'Reel'}
                        </span>
                      </td>

                      {/* Name */}
                      <td className="min-w-[155px] border-r border-[#edf1f4] px-3 py-3 dark:border-[#223241]">
                        {isPost && (() => {
                          const gdApproved =
                            tasks.some(
                              (t) =>
                                (t.taskCategory || '').trim().toLowerCase() === 'graphic design' &&
                                (t.status === 'approved' || t.status === 'completed') &&
                                ((t.reelIds || []).includes(r.id) ||
                                  t.reelId === r.id ||
                                  (t.reelNumbers || []).includes(r.reelNumber) ||
                                  t.reelNumber === r.reelNumber)
                            ) || r.editingStatus === 'Completed';
                          return gdApproved ? (
                            <div className="mb-1 inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300">
                              <CheckCircle2 className="h-2.5 w-2.5 shrink-0" /> Graphic Complete
                            </div>
                          ) : null;
                        })()}
                        <div className="font-bold text-[#16232e] dark:text-white">
                          {isPost ? 'Post' : 'Reel'} {String(r.reelNumber).padStart(2, '0')}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[#475569] dark:text-[#cbd5e1]">
                          {r.title}
                        </div>
                        {r.scheduledUploadDate && (
                          <div className="mt-1 inline-flex items-center gap-1 rounded bg-[#f3e8fd] px-1.5 py-0.5 text-[9.5px] font-bold text-[#7627bb] dark:bg-purple-500/20 dark:text-purple-300">
                            Upload: {fmtDmyDash(r.scheduledUploadDate)}
                          </div>
                        )}
                      </td>

                      {/* 6 Process Columns (Graphic Designer merged into Editing / Designer) */}
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cFloor)}</td>
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cScript)}</td>
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cShoot)}</td>
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cEditDesign)}</td>
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cReview)}</td>
                      <td className="border-r border-[#edf1f4] px-1.5 py-3 text-center dark:border-[#223241]">{renderStatusPill(cPublish)}</td>

                      {/* Assigned To */}
                      <td className="border-r border-[#edf1f4] px-2.5 py-3 text-center dark:border-[#223241]">
                        {canManage ? (
                          <select
                            disabled={busyId === r.id}
                            value={r.assignedEmployeeUid || ''}
                            onChange={(e) => void handleReassignReel(r, e.target.value)}
                            className="max-w-[130px] rounded-lg border border-[#dce3e9] bg-white px-2 py-1 text-[11px] font-semibold text-[#16232e] dark:border-[#334a5e] dark:bg-[#0f1a24] dark:text-[#f1f5f9]"
                          >
                            <option value="">Unassigned</option>
                            {nonHrUsers.map((u) => (
                              <option key={u.uid} value={u.uid}>
                                {u.displayName} ({ROLE_META[u.role].short})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 font-semibold text-[#16232e] dark:text-[#f1f5f9]">
                            <UserAvatar name={r.assignedEmployeeName || 'U'} size="xs" />
                            <span className="max-w-[95px] truncate">{r.assignedEmployeeName || 'Unassigned'}</span>
                          </div>
                        )}
                      </td>

                      {/* Deadline (DD-MM-YYYY) */}
                      <td className="whitespace-nowrap border-r border-[#edf1f4] px-2.5 py-3 text-center dark:border-[#223241]">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tabular-nums text-[#16232e] dark:text-[#f1f5f9]">
                          <Calendar className="h-3.5 w-3.5 text-[#1e3a5f] dark:text-[#93c5fd]" />
                          <span>{fmtDmyDash(r.deadline)}</span>
                        </div>
                        {r.expectedCompletionDate && (
                          <div className="mt-0.5 text-[9.5px] font-bold text-rose-600 dark:text-rose-400">
                            Rev: {fmtDmyDash(r.expectedCompletionDate)}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="border-r border-[#edf1f4] px-2.5 py-3 text-center dark:border-[#223241]">
                        <div className="flex flex-col items-center gap-1.5">
                          <div className="flex items-center gap-1.5">
                            {done ? (
                              <span className="inline-flex min-w-[78px] items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Done
                              </span>
                            ) : (
                              canDmmDone && (
                                <button
                                  type="button"
                                  disabled={busyId === r.id}
                                  onClick={() => void handleUploadDone(r)}
                                  className="inline-flex min-w-[78px] items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:bg-emerald-500/20 dark:text-emerald-300"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Done
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => openEditReelModal(r)}
                              title={`Edit ${isPost ? 'Post' : 'Reel'} ${String(r.reelNumber).padStart(2, '0')}`}
                              aria-label={`Edit ${isPost ? 'Post' : 'Reel'} ${String(r.reelNumber).padStart(2, '0')}`}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#dce3e9] bg-white text-[#475569] transition hover:border-[#60a5fa] hover:bg-[#eff6ff] hover:text-[#1d4ed8] dark:border-[#334a5e] dark:bg-[#1b2936] dark:text-[#cbd5e1] dark:hover:border-[#60a5fa] dark:hover:text-[#93c5fd]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {!done && (
                            <button
                              type="button"
                              onClick={() => openDelayModal(r)}
                              className="inline-flex min-w-[108px] items-center justify-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/20 dark:text-rose-300"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" /> Report Delay
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Reason / Report */}
                      <td className="min-w-[190px] max-w-[260px] px-3 py-3 align-middle">
                        {(() => {
                          const fromBundle = (delays || [])
                            .filter((d) => d.reelId === r.id || d.reelNumber === r.reelNumber)
                            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                          const fromReel = [...(r.delayHistory || [])].sort((a, b) =>
                            (b.createdAt || '').localeCompare(a.createdAt || '')
                          );
                          const allDelays = fromBundle.length > 0 ? fromBundle : fromReel;
                          const latest = allDelays[0];
                          if (!latest) {
                            return <span className="text-[11px] text-[#94a3b8] dark:text-[#64748b]">—</span>;
                          }
                          const reasonText =
                            latest.combinedReason ||
                            [latest.reasonCategory, latest.reasonDetail].filter(Boolean).join(': ') ||
                            'Delay reported';
                          const isActive = latest.status === 'active';
                          return (
                            <button
                              type="button"
                              onClick={() => setTab('delays')}
                              title="Click to view full delay history"
                              className={`block w-full rounded-xl border px-2.5 py-1.5 text-left transition hover:opacity-90 ${
                                isActive
                                  ? 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/15 dark:text-rose-200'
                                  : 'border-[#dce3e9] bg-[#f8fafc] text-[#334155] dark:border-[#334a5e] dark:bg-[#1a2835] dark:text-[#cbd5e1]'
                              }`}
                            >
                              <div className="flex items-start gap-1 text-[10.5px] font-semibold leading-snug break-words">
                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>{reasonText}</span>
                              </div>
                              <div className="mt-1 text-[9.5px] font-medium opacity-80">
                                {latest.reportedByName} · {fmtDmyDash(latest.createdAt)}
                                {allDelays.length > 1 ? ` (+${allDelays.length - 1} more)` : ''}
                              </div>
                            </button>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* TAB 5: PRODUCTION TIMELINE (15-Day Visual Countdown) */}
      {tab === 'timeline' && (
        <div className="card-surface space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#16232e]">15-Day Production Timeline &amp; Day 16 Publishing Launch</h3>
              <p className="text-xs text-[#738391]">
                Start: {project.startDate} → Production Deadline: {project.productionDeadline} → First Publishing Date: {project.firstPublishingDate}
              </p>
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${project.stats.isOverdue ? 'bg-rose-100 text-rose-800' : 'bg-[#eef4ff] text-[#1967d2]'}`}>
              <Clock className="h-3.5 w-3.5" />
              {project.stats.isOverdue ? 'Past Deadline (Delayed)' : `Day ${project.stats.daysCompleted}/${project.stats.totalProductionDays} · ${project.stats.remainingDays} day(s) remaining`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-8">
            {Array.from({ length: Math.min(31, project.productionDurationDays) }, (_, i) => {
              const dayNum = i + 1;
              const isPast = dayNum < project.stats.daysCompleted;
              const isCurrent = dayNum === project.stats.daysCompleted;
              return (
                <div
                  key={dayNum}
                  className={`rounded-xl border p-2.5 text-center text-xs ${
                    isCurrent
                      ? 'border-[#1a73e8] bg-[#eef4ff] font-bold text-[#1967d2]'
                      : isPast
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-[#e3e9ee] bg-[#fafbfc] text-[#556776]'
                  }`}
                >
                  <div>Day {dayNum}</div>
                  <div className="mt-0.5 text-[10px] opacity-80">
                    {dayNum === project.productionDurationDays ? 'Deadline' : isCurrent ? 'Today' : isPast ? 'Done' : 'Pending'}
                  </div>
                </div>
              );
            })}
            <div className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-2.5 text-center text-xs font-extrabold text-emerald-800">
              <div>Day {project.productionDurationDays + 1}</div>
              <div className="mt-0.5 text-[10px]">1st Publish 🚀</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: DELAYED TASKS */}
      {tab === 'delays' && (
        <div className="card-surface overflow-hidden">
          <div className="border-b border-[#e8edf1] px-5 py-3 text-xs font-bold text-[#16232e]">
            Permanent Delay History ({delays.length} record(s) — never deleted)
          </div>
          {delays.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#738391]">No delays reported on this project.</div>
          ) : (
            <div className="divide-y divide-[#edf1f4]">
              {delays.map((d) => (
                <div key={d.id} className="p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-rose-700">
                      REEL DELAY ALERT — Reel {String(d.reelNumber).padStart(2, '0')}
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${d.status === 'active' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                      {d.status}
                    </span>
                  </div>
                  <div className="mt-1.5 grid gap-1 text-[#455c70] sm:grid-cols-3">
                    <div>Reported By: <strong>{d.reportedByName}</strong></div>
                    <div>Original Deadline: <strong>{d.originalDeadline}</strong></div>
                    <div>Expected Completion: <strong className="text-rose-700">{d.expectedCompletionDate}</strong></div>
                  </div>
                  <div className="mt-2 rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-900">
                    Reason: {d.combinedReason}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 7: UPLOAD TRACKING (DMM Done Queue) */}
      {tab === 'uploads' && (
        <div className="card-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8edf1] px-5 py-3">
            <h3 className="text-xs font-bold text-[#16232e]">
              DMM Upload Tracking ({project.stats.completedReels}/{project.stats.totalReels} Done)
            </h3>
            <span className="text-[11px] font-semibold text-[#738391]">
              Project auto-completes ONLY after all {project.stats.totalReels} reels are marked Done.
            </span>
          </div>
          <div className="divide-y divide-[#edf1f4]">
            {reels.map((r) => {
              const done = r.uploadStatus === 'Completed' && r.stage === 'completed';
              return (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div>
                    <div className="font-bold text-[#16232e]">{r.contentType === 'post' ? 'Post' : 'Reel'} {String(r.reelNumber).padStart(2, '0')} — {r.title}</div>
                    <div className="text-[10.5px] text-[#738391]">
                      Stage: <span className="capitalize">{r.stage.replace(/_/g, ' ')}</span>
                      {r.scheduledUploadDate && ` · Scheduled Upload: ${r.scheduledUploadDate}`}
                      {r.uploadedAt && ` · Uploaded ${new Date(r.uploadedAt).toLocaleString()} by ${r.uploadedByName}`}
                    </div>
                  </div>
                  {done ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Uploaded &amp; Done
                    </span>
                  ) : canDmmDone ? (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => void handleUploadDone(r)}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-4 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Done (Mark Uploaded)
                    </button>
                  ) : (
                    <span className="rounded-full bg-[#f1f4f7] px-3 py-1 text-[11px] font-semibold text-[#556776]">Pending DMM Upload</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 8: NOTIFICATIONS */}
      {tab === 'notifications' && (
        <div className="card-surface divide-y divide-[#edf1f4]">
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#738391]">No notifications for this project yet.</div>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[#16232e]">{n.title}</strong>
                  <span className="text-[10.5px] text-[#738391]">{new Date(n.createdAt).toLocaleString()}</span>
                </div>
                <p className="mt-1 text-[#455c70]">{n.message}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 9: ACTIVITY HISTORY */}
      {tab === 'activity' && (
        <div className="card-surface divide-y divide-[#edf1f4]">
          {activities.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#738391]">No project activity recorded yet.</div>
          ) : (
            activities.map((a) => (
              <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 p-4 text-xs">
                <div>
                  <div className="font-bold text-[#16232e]">{a.action}</div>
                  {a.details && <div className="mt-0.5 text-[#556776]">{a.details}</div>}
                  <div className="mt-0.5 text-[10.5px] text-[#738391]">By {a.actorName} ({ROLE_META[a.actorRole].short})</div>
                </div>
                <span className="text-[10.5px] text-[#738391]">{new Date(a.timestamp).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 10: REPORTS */}
      {tab === 'reports' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card-surface space-y-2 p-5 text-xs">
            <h3 className="text-sm font-bold text-[#16232e]">Production &amp; Upload Summary</h3>
            <div className="flex justify-between"><span>Total Required Reels</span><strong>{project.stats.totalReels}</strong></div>
            <div className="flex justify-between"><span>Production Ready Reels</span><strong>{project.stats.productionReadyReels} ({project.stats.productionProgressPct}%)</strong></div>
            <div className="flex justify-between"><span>Uploaded &amp; Done Reels</span><strong className="text-emerald-700">{project.stats.completedReels} ({project.stats.uploadProgressPct}%)</strong></div>
            <div className="flex justify-between"><span>Pending Reels</span><strong>{project.stats.pendingReels}</strong></div>
            <div className="flex justify-between"><span>Delayed Reels / Alerts</span><strong className="text-rose-700">{project.stats.delayedReels} / {delays.length}</strong></div>
            <div className="flex justify-between"><span>Completion Type</span><strong className="capitalize">{project.completionType || 'In Progress'}</strong></div>
          </div>
          <div className="card-surface space-y-2 p-5 text-xs">
            <h3 className="text-sm font-bold text-[#16232e]">Reel Stage Breakdown</h3>
            {stageCounts.length === 0 ? (
              <p className="text-[#738391]">No reel stage data.</p>
            ) : (
              stageCounts.map((s) => (
                <div key={s.key} className="flex items-center justify-between">
                  <span>{s.label}</span>
                  <span className="rounded-full bg-[#eef2f6] px-2 py-0.5 font-bold text-[#16232e]">{s.count}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* EDIT REEL / POST MODAL (Pencil Icon) */}
      {editingReel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/55 p-4"
          onClick={() => setEditingReel(null)}
        >
          <form
            onSubmit={handleSaveReelEdit}
            onClick={(e) => e.stopPropagation()}
            className="card-surface max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5"
          >
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5 dark:border-[#2a3b4c]">
              <div>
                <h3 className="text-sm font-bold text-[#16232e] dark:text-white">
                  Edit {editingReel.contentType === 'post' ? 'Post' : 'Reel'} {String(editingReel.reelNumber).padStart(2, '0')}
                </h3>
                <p className="text-[11px] text-[#738391] dark:text-[#94a3b8]">Update title, type, stage, assignee &amp; dates.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingReel(null)}
                aria-label="Close"
                className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9] dark:hover:bg-[#233240]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editError && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Type</label>
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value === 'post' ? 'post' : 'reel')}
                  className="field-input text-xs"
                >
                  <option value="reel">Reel</option>
                  <option value="post">Post</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Name / Topic *</label>
                <input
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Enter reel or post name..."
                  className="field-input text-xs"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Stage</label>
              <select
                value={editStage}
                onChange={(e) => setEditStage(e.target.value as ReelStage)}
                className="field-input cursor-pointer text-xs"
              >
                {REEL_PRODUCTION_STAGES.map((s) => {
                  const locked = s.key !== editingReel.stage && !canEditReelStage(s.key);
                  return (
                    <option key={s.key} value={s.key} disabled={locked}>
                      {s.label}{locked ? ' (Locked)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            {canManage && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Assigned To</label>
                <select
                  value={editAssignee}
                  onChange={(e) => setEditAssignee(e.target.value)}
                  className="field-input text-xs"
                >
                  <option value="">Unassigned</option>
                  {nonHrUsers.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({ROLE_META[u.role].short})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Deadline</label>
                <DateInputDMY
                  disabled={!canManage}
                  value={editDeadline}
                  onChange={setEditDeadline}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776] dark:text-[#cbd5e1]">Upload Date (Calendar)</label>
                <DateInputDMY
                  value={editUploadDate}
                  onChange={setEditUploadDate}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#edf1f4] pt-3 dark:border-[#2a3b4c]">
              <button type="button" onClick={() => setEditingReel(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={editSaving} className="btn-primary">
                {editSaving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REPORT DELAY MODAL (Mandatory Reason & Date) */}
      {delayReel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setDelayReel(null)}>
          <form onSubmit={handleDelaySubmit} className="card-surface max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-rose-700">Report Reel Delay</h3>
                <p className="text-[11px] text-[#738391]">{project.name} · Reel {String(delayReel.reelNumber).padStart(2, '0')}</p>
              </div>
              <button type="button" onClick={() => setDelayReel(null)}><X className="h-4 w-4 text-[#738391]" /></button>
            </div>
            {delayError && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {delayError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#fafbfc] p-3 text-xs">
              <div><span className="text-[#738391]">Employee:</span> <strong>{user?.displayName}</strong></div>
              <div><span className="text-[#738391]">Original Deadline:</span> <strong>{delayReel.deadline}</strong></div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Expected New Completion Date *</label>
              <input type="date" required value={delayDate} onChange={(e) => setDelayDate(e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Delay Reason (Mandatory) *</label>
              <select required value={delayCategory} onChange={(e) => setDelayCategory(e.target.value)} className="field-input text-xs">
                <option value="">— Select Delay Reason —</option>
                {DELAY_REASON_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">
                {delayCategory === 'Other' ? 'Detailed Explanation (Mandatory) *' : 'Additional Details (Optional)'}
              </label>
              <textarea
                rows={3}
                required={delayCategory === 'Other'}
                value={delayDetail}
                onChange={(e) => setDelayDetail(e.target.value)}
                placeholder="Describe why this reel is delayed..."
                className="field-input text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDelayReel(null)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={submittingDelay} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                {submittingDelay ? 'Reporting…' : 'Submit Delay Alert'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MANUAL PROJECT COMPLETION MODAL (Admin & Sr. PM ONLY) */}
      {showManualModal && canManage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setShowManualModal(false)}>
          <form onSubmit={handleManualCompleteSubmit} className="card-surface max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-amber-900">Manually Complete Project</h3>
                <p className="text-[11px] text-[#738391]">{project.name}</p>
              </div>
              <button type="button" onClick={() => setShowManualModal(false)}><X className="h-4 w-4 text-[#738391]" /></button>
            </div>
            {manualError && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {manualError}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#fafbfc] p-3 text-center text-xs">
              <div><div className="text-[#738391]">Total</div><strong className="text-sm">{project.stats.totalReels}</strong></div>
              <div><div className="text-emerald-700">Completed</div><strong className="text-sm text-emerald-700">{project.stats.completedReels}</strong></div>
              <div><div className="text-amber-800">Pending</div><strong className="text-sm text-amber-800">{project.stats.pendingReels}</strong></div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Completion Reason (Mandatory) *</label>
              <select required value={manualCategory} onChange={(e) => setManualCategory(e.target.value)} className="field-input text-xs">
                <option value="">— Select Completion Reason —</option>
                {MANUAL_COMPLETION_REASON_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">
                {manualCategory === 'Other' ? 'Detailed Explanation (Mandatory) *' : 'Additional Note (Optional)'}
              </label>
              <textarea
                rows={3}
                required={manualCategory === 'Other'}
                value={manualDetail}
                onChange={(e) => setManualDetail(e.target.value)}
                placeholder="Explain why this project is being closed early..."
                className="field-input text-xs"
              />
            </div>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <input type="checkbox" checked={manualConfirmed} onChange={(e) => setManualConfirmed(e.target.checked)} className="mt-0.5" />
              <span>I confirm closing this project manually. Pending reel records will remain preserved in history.</span>
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowManualModal(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={submittingManual} className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50">
                {submittingManual ? 'Closing…' : 'Confirm Manual Closure'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
