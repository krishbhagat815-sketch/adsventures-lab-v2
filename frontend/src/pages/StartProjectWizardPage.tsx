import { AlertCircle, Check, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { A4NoteSheetModal, A4NoteTrigger } from '../components/A4NoteSheetModal';
import { DateInputDMY } from '../components/DateInputDMY';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import type { PageKey } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  type ClientRecord,
  type TaskItem,
  type TaskPriority,
  type WorkflowItem,
} from '../types';

const PROCESS_CATEGORIES = [
  'Floor Plan',
  'Scripting',
  'Shooting',
  'Editing',
  'Graphic Design',
  'Review / QA',
  'Publishing / Upload',
] as const;

const STEPS = [
  { num: 1, label: 'Client' },
  { num: 2, label: 'Assign New Task' },
];

function fmtSlug(slug: string): string {
  if (slug === 'social_media_marketing') return 'Digital Marketing';
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function defaultDeadline(): string {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function StartProjectWizardPage({
  onNavigate,
  hrMode = false,
  initialProjectId = null,
}: {
  onNavigate: (p: PageKey) => void;
  hrMode?: boolean;
  initialProjectId?: string | null;
}) {
  const { user, users } = useAuth();
  const [step, setStep] = useState<1 | 2>(hrMode || initialProjectId ? 2 : 1);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [allTasks, setAllTasks] = useState<TaskItem[]>([]);
  const [selectedClient, setSelectedClient] = useState('');
  const [projectOptions, setProjectOptions] = useState<
    {
      id: string;
      name: string;
      clientName: string;
      startDate: string;
      productionDeadline: string;
      firstPublishingDate: string;
      totalReels: number;
      reels: { id: string; reelNumber: number; title: string; contentType?: 'reel' | 'post'; stage: string; deadline: string }[];
    }[]
  >([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectId || '');
  const [selectedReelIds, setSelectedReelIds] = useState<string[]>([]);
  const [taskCategory, setTaskCategory] = useState<string>('Floor Plan');
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [referenceFilesText, setReferenceFilesText] = useState<string>('');
  const [additionalInstructions, setAdditionalInstructions] = useState<string>('');

  // Step 2: Assign New Task fields (exact layout matching reference design)
  const [taskMode, setTaskMode] = useState<'project' | 'extra'>('project');
  const [modalDept, setModalDept] = useState<string>(hrMode ? 'hr' : 'all');
  const [assigneeUid, setAssigneeUid] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [a4NoteOpen, setA4NoteOpen] = useState(false);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState<string>(() => defaultDeadline());
  const [previewTab, setPreviewTab] = useState<'match' | 'by_date' | 'by_dept'>('match');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    api
      .clients()
      .then((r) => setClients(r.clients.filter((c) => c.status === 'Active')))
      .catch(() => {});
    api
      .tasks()
      .then((r) => setAllTasks(r.tasks))
      .catch(() => {});
    if (user?.role !== 'hr_manager') {
      api
        .workflows()
        .then((r) => setWorkflows(r.workflows))
        .catch(() => {});
      api.projects
        .options()
        .then((r) => {
          setProjectOptions(r.projects);
          if (initialProjectId) {
            const match = r.projects.find((p) => p.id === initialProjectId);
            if (match) {
              setSelectedProjectId(match.id);
              setSelectedClient(match.clientName);
              setStep(2);
            }
          }
        })
        .catch(() => {});
    }
  }, [user?.role, initialProjectId]);

  useEffect(() => {
    void loadData();
    const unsub = subscribeTaskSync(() => void loadData());
    return () => unsub();
  }, [loadData]);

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

  const taskDeptSlugOf = useCallback(
    (t: TaskItem) => {
      if (t.assigneeDepartmentSlug) return t.assigneeDepartmentSlug;
      const found = users.find((u) => u.uid === t.assigneeUid);
      if (found) return deptSlugOf(found);
      return deptSlugOf({ role: t.assigneeRole, department: t.department });
    },
    [users, deptSlugOf]
  );

  // Strict RBAC target list (never allows Self, Admin, or HR for non-Admin employees)
  const assignableTargets = useMemo(() => {
    if (!user) return [];
    const myDept = deptSlugOf(user);
    return users.filter((u) => {
      if (!u.active || u.role === 'client') return false;
      if (user.role === 'admin') return true;
      if (u.role === 'admin') return false;
      if (u.uid === user.uid && user.role !== 'hr_manager') return false;
      if (u.role === 'hr_manager' || u.department === 'hr' || u.departmentSlug === 'hr') {
        return user.role === 'hr_manager';
      }
      if (user.role === 'hr_manager') return false;
      if (u.role === 'jr_pm' && user.role !== 'sr_pm') return false;
      if (user.role === 'sr_pm' || user.role === 'jr_pm' || user.role === 'sr_dmm' || user.role === 'jr_dmm') return true;
      return deptSlugOf(u) === myDept;
    });
  }, [users, user, deptSlugOf]);

  const deptOptions = useMemo(() => {
    const slugs = new Set<string>();
    assignableTargets.forEach((u) => slugs.add(deptSlugOf(u)));
    return Array.from(slugs).sort();
  }, [assignableTargets, deptSlugOf]);

  const filteredAssignees = useMemo(() => {
    const list =
      modalDept === 'all'
        ? assignableTargets
        : assignableTargets.filter((u) => deptSlugOf(u) === modalDept);
    if (user?.role === 'hr_manager') {
      return [...list].sort((a, b) => (a.uid === user.uid ? 1 : b.uid === user.uid ? -1 : 0));
    }
    return list;
  }, [assignableTargets, modalDept, deptSlugOf, user?.role, user?.uid]);

  useEffect(() => {
    if (filteredAssignees.length > 0 && !filteredAssignees.some((u) => u.uid === assigneeUid)) {
      setAssigneeUid(filteredAssignees[0].uid);
    }
  }, [filteredAssignees, assigneeUid]);

  const selectedClientRecord = useMemo(
    () => clients.find((c) => c.name === selectedClient) || null,
    [clients, selectedClient]
  );

  const clientWorkflows = useMemo(() => {
    if (!selectedClient) return [];
    const q = selectedClient.toLowerCase();
    return workflows.filter((w) => w.clientName.toLowerCase() === q);
  }, [workflows, selectedClient]);

  // Right-side Date & Department live task lists
  const byDateTasks = useMemo(
    () => allTasks.filter((t) => !dueDate || t.dueDate === dueDate),
    [allTasks, dueDate]
  );
  const byDeptTasks = useMemo(
    () => allTasks.filter((t) => modalDept === 'all' || taskDeptSlugOf(t) === modalDept),
    [allTasks, modalDept, taskDeptSlugOf]
  );
  const exactMatchTasks = useMemo(
    () =>
      allTasks.filter((t) => {
        const dOk = !dueDate || t.dueDate === dueDate;
        const depOk = modalDept === 'all' || taskDeptSlugOf(t) === modalDept;
        return dOk && depOk;
      }),
    [allTasks, dueDate, modalDept, taskDeptSlugOf]
  );

  const visiblePreviewTasks =
    previewTab === 'match' ? exactMatchTasks : previewTab === 'by_date' ? byDateTasks : byDeptTasks;

  // Track which process categories & reels are ALREADY assigned/submitted/completed (not rejected)
  // for the currently selected project so duplicate tasks cannot be created!
  const activeProjectForLock = useMemo(
    () => projectOptions.find((p) => p.id === selectedProjectId) || null,
    [projectOptions, selectedProjectId]
  );

  const getProcessLockInfo = useCallback(
    (projectId: string, category: string) => {
      const normCat = category.trim().toLowerCase();
      const proj = projectOptions.find((p) => p.id === projectId);
      const matchingTasks = allTasks.filter(
        (t) =>
          t.projectId === projectId &&
          t.status !== 'rejected' &&
          (t.taskCategory || '').trim().toLowerCase() === normCat
      );
      if (normCat === 'floor plan') {
        const t = matchingTasks[0];
        const submitted = Boolean(
          t &&
            (t.status === 'completed' ||
              t.status === 'approved' ||
              t.status === 'completed_pending_review')
        );
        return {
          fullyLocked: matchingTasks.length > 0,
          statusLabel: submitted ? 'Already Submitted' : matchingTasks.length > 0 ? 'Already Assigned' : '',
          lockedReelIds: new Set<string>(),
          lockedReelNumbers: new Set<number>(),
          reelStatusById: new Map<string, string>(),
        };
      }
      const lockedReelIds = new Set<string>();
      const lockedReelNumbers = new Set<number>();
      const reelStatusById = new Map<string, string>();
      const isSubmittedStatus = (s: string) =>
        s === 'completed' || s === 'approved' || s === 'completed_pending_review';
      for (const t of matchingTasks) {
        const lbl = isSubmittedStatus(t.status) ? 'Submitted' : 'Assigned';
        for (const rid of t.reelIds || []) {
          lockedReelIds.add(rid);
          reelStatusById.set(rid, lbl);
        }
        if (t.reelId) {
          lockedReelIds.add(t.reelId);
          reelStatusById.set(t.reelId, lbl);
        }
        for (const num of t.reelNumbers || []) lockedReelNumbers.add(num);
        if (typeof t.reelNumber === 'number') lockedReelNumbers.add(t.reelNumber);
      }
      const projReels = proj?.reels || [];
      const hasProjectWide = matchingTasks.some(
        (t) => (!t.reelIds || t.reelIds.length === 0) && !t.reelId && !t.reelNumber
      );
      const allReelsLocked =
        projReels.length > 0 &&
        projReels.every((r) => lockedReelIds.has(r.id) || lockedReelNumbers.has(r.reelNumber));
      const fullyLocked = projReels.length > 0 ? allReelsLocked : hasProjectWide;
      const allSubmitted =
        matchingTasks.length > 0 && matchingTasks.every((t) => isSubmittedStatus(t.status));
      return {
        fullyLocked,
        statusLabel: fullyLocked ? (allSubmitted ? 'All Submitted' : 'All Assigned') : '',
        lockedReelIds,
        lockedReelNumbers,
        reelStatusById,
      };
    },
    [allTasks, projectOptions]
  );

  // Auto-advance category away from an already-locked process when switching projects or after assigning
  useEffect(() => {
    if (hrMode || taskMode === 'extra' || !selectedProjectId) return;
    const curLock = getProcessLockInfo(selectedProjectId, taskCategory);
    if (curLock.fullyLocked) {
      const nextOpen = PROCESS_CATEGORIES.find(
        (cat) => !getProcessLockInfo(selectedProjectId, cat).fullyLocked
      );
      if (nextOpen && nextOpen !== taskCategory) {
        setTaskCategory(nextOpen);
        setSelectedReelIds([]);
      }
    }
  }, [hrMode, taskMode, selectedProjectId, taskCategory, getProcessLockInfo]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hrMode && !selectedClient) {
      setError('Please select a client first.');
      setStep(1);
      return;
    }
    if (!title.trim()) {
      setError('Please enter a task title.');
      return;
    }
    if (!assigneeUid) {
      setError('Please select an employee.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      let linkedWorkflowId: string | null = null;

      // Auto-create a project record for non-HR Regular / Project tasks
      if (!hrMode && taskMode === 'project' && user?.role !== 'hr_manager') {
        const canStartWf =
          user?.role === 'admin' || user?.role === 'sr_pm' || user?.role === 'sr_dmm';
        if (canStartWf) {
          try {
            const wfRes = await api.createWorkflow({
              title: `${selectedClient} — ${title.trim()}`,
              description: description.trim() || undefined,
              clientName: selectedClient,
              contentType: 'Reel',
              platform: 'Instagram',
              strategyNotes: description.trim() || `Project started for ${selectedClient}`,
              dueDate,
            });
            linkedWorkflowId = wfRes.workflow.id;
            setWorkflows((prev) => [wfRes.workflow, ...prev]);
          } catch {
            // Non-blocking: still create the assigned task cleanly
          }
        }
      }

      const finalDescription = [
        !hrMode && selectedClient ? `Client: ${selectedClient}` : '',
        description.trim(),
      ]
        .filter(Boolean)
        .join('\n\n');

      const selectedProjObj = projectOptions.find((p) => p.id === selectedProjectId) || null;
      const selectedReelObjs =
        taskCategory === 'Floor Plan' || !selectedProjObj
          ? []
          : selectedProjObj.reels
              .filter((r) => selectedReelIds.includes(r.id))
              .sort((a, b) => a.reelNumber - b.reelNumber);
      const refList = referenceFilesText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);

      await api.createTask({
        title: title.trim(),
        description: finalDescription,
        assigneeUid,
        priority,
        startDate: startDate || null,
        dueDate,
        workflowId: taskMode === 'extra' || hrMode ? null : linkedWorkflowId,
        projectId: !hrMode && taskMode !== 'extra' && selectedProjObj ? selectedProjObj.id : null,
        reelId: !hrMode && taskMode !== 'extra' && selectedReelObjs[0] ? selectedReelObjs[0].id : null,
        reelNumber: !hrMode && taskMode !== 'extra' && selectedReelObjs[0] ? selectedReelObjs[0].reelNumber : null,
        reelIds: !hrMode && taskMode !== 'extra' ? selectedReelObjs.map((r) => r.id) : [],
        reelNumbers: !hrMode && taskMode !== 'extra' ? selectedReelObjs.map((r) => r.reelNumber) : [],
        source: 'assign_new_task',
        taskCategory: hrMode ? 'HR Task' : taskMode === 'extra' ? 'Extra Task' : taskCategory,
        referenceFiles: refList,
        additionalInstructions: additionalInstructions.trim() || null,
      });

      broadcastTaskSync();
      await loadData();
      const targetName = users.find((u) => u.uid === assigneeUid)?.displayName || 'employee';
      const reelSummary =
        taskMode !== 'extra' && selectedReelObjs.length > 0
          ? ` · Reels: ${selectedReelObjs.map((r) => `#${String(r.reelNumber).padStart(2, '0')}`).join(', ')}`
          : '';
      setSuccess(
        `${taskMode === 'extra' ? 'Extra task' : 'Task'} "${title.trim()}" assigned to ${targetName}${taskMode !== 'extra' && selectedProjObj ? ` · Project: ${selectedProjObj.name}` : !hrMode && selectedClient ? ` for ${selectedClient}` : ''}${reelSummary}!`
      );
      setTitle('');
      setDescription('');
      setSelectedReelIds([]);
      setReferenceFilesText('');
      setAdditionalInstructions('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign task.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Assign New Task</h2>
        <p className="text-[11.5px] text-[#738391]">
          {hrMode
            ? 'Assign HR tasks confidentially to HR Juniors & HR Team with full A4 note'
            : 'First select the client, then assign the task with full A4 note, priority & deadline'}
        </p>
      </div>

      {/* Step Pills (hidden for HR since HR goes straight to Assign New Task) */}
      {!hrMode && (
        <div className="flex flex-wrap items-center gap-2">
        {STEPS.map((s) => {
          const active = step === s.num;
          const done = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => {
                if (s.num === 1 || selectedClient) setStep(s.num as 1 | 2);
              }}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[12px] font-semibold transition ${
                active
                  ? 'border-[#334e66] bg-white text-[#16232e] shadow-sm'
                  : done
                    ? 'border-[#cde6d8] bg-[#e9f5ee] text-[#177045]'
                    : 'border-[#e3e9ee] bg-[#fafbfc] text-[#8393a1]'
              }`}
            >
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded-full text-[10px] font-bold ${
                  active ? 'bg-[#334e66] text-white' : done ? 'bg-[#177045] text-white' : 'bg-[#e3e9ee] text-[#6d7f8e]'
                }`}
              >
                {done ? <Check className="h-3 w-3" /> : s.num}
              </span>
              {s.label}
            </button>
          );
        })}
      </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {success}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('tasks')}
            className="rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
          >
            View in Tasks →
          </button>
        </div>
      )}

      {/* STEP 1: Select Client */}
      {step === 1 && (
        <div className="card-surface p-6 space-y-4">
          <h3 className="text-[14.5px] font-bold text-[#16232e]">1. Select the client</h3>
          <div>
            <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
              Client <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedClient}
              onChange={(e) => {
                const nextClient = e.target.value;
                setSelectedClient(nextClient);
                const curProj = projectOptions.find((p) => p.id === selectedProjectId);
                if (
                  curProj &&
                  curProj.clientName.trim().toLowerCase() !== nextClient.trim().toLowerCase()
                ) {
                  setSelectedProjectId('');
                  setSelectedReelIds([]);
                }
              }}
              className="field-input"
            >
              <option value="">Choose a client...</option>
              {clients.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>

          {selectedClientRecord && (
            <div className="rounded-xl border border-[#e3e9ee] bg-[#f8fafc] p-4 space-y-2">
              <div className="text-[13.5px] font-bold text-[#16232e]">
                {selectedClientRecord.name}
                {selectedClientRecord.city ? ` · ${selectedClientRecord.city}` : ''}
              </div>
              <div className="text-[11.5px] text-[#5e707f]">
                {[
                  selectedClientRecord.industry ? `Industry: ${selectedClientRecord.industry}` : '',
                  selectedClientRecord.pointOfContact ? `Contact: ${selectedClientRecord.pointOfContact}` : '',
                  selectedClientRecord.phone ? selectedClientRecord.phone : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Active client'}
              </div>
              {clientWorkflows.length > 0 && (
                <div className="border-t border-[#e8edf1] pt-2 text-[11px] text-[#6d7f8e]">
                  {clientWorkflows.length} existing project(s) for {selectedClientRecord.name}
                </div>
              )}
            </div>
          )}

          <div className="pt-1">
            <button
              type="button"
              disabled={!selectedClient}
              onClick={() => {
                setError('');
                setSuccess('');
                setStep(2);
              }}
              className="btn-primary px-5 py-2 text-[12.5px] disabled:opacity-50"
            >
              Continue to Assign New Task →
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Exact Assign New Task + Right-side Date & Department Tasks Panel */}
      {step === 2 && (
        <div className="card-surface grid overflow-hidden lg:grid-cols-12">
          {/* Left: Assign New Task Form */}
          <form onSubmit={handleAssign} className="p-5 sm:p-6 lg:col-span-6 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#16232e]">
                  Assign New Task
                </h3>
                <p className="text-[11px] text-[#6d7f8e]">
                  {hrMode ? (
                    'HR Department (Confidential)'
                  ) : (
                    <>Client: <strong className="text-[#16232e]">{selectedClient}</strong></>
                  )}
                </p>
              </div>
              {!hrMode && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                >
                  ← Change Client
                </button>
              )}
            </div>

            {/* Project Task vs Extra Task toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#f1f5f9] p-1">
              <button
                type="button"
                onClick={() => setTaskMode('project')}
                className={`rounded-lg py-1.5 text-xs font-bold transition ${
                  taskMode === 'project' ? 'bg-white text-[#16232e] shadow-sm' : 'text-[#556776] hover:text-[#16232e]'
                }`}
              >
                {hrMode ? 'Regular HR Task' : 'Regular / Project Task'}
              </button>
              <button
                type="button"
                onClick={() => setTaskMode('extra')}
                className={`rounded-lg py-1.5 text-xs font-bold transition ${
                  taskMode === 'extra' ? 'bg-amber-500 text-white shadow-sm' : 'text-[#556776] hover:text-[#16232e]'
                }`}
              >
                Extra Task
              </button>
            </div>

            {!hrMode && taskMode !== 'extra' && projectOptions.length > 0 && (() => {
              const normClient = selectedClient.trim().toLowerCase();
              const filteredProjects = normClient
                ? projectOptions.filter((p) => p.clientName.trim().toLowerCase() === normClient)
                : projectOptions;
              const activeProj = filteredProjects.find((p) => p.id === selectedProjectId) || null;
              const projReels = activeProj?.reels || [];
              const toggleReel = (reelId: string) => {
                setSelectedReelIds((prev) => {
                  const next = prev.includes(reelId) ? prev.filter((id) => id !== reelId) : [...prev, reelId];
                  const nextDeadlines = projReels
                    .filter((r) => next.includes(r.id) && r.deadline)
                    .map((r) => r.deadline)
                    .sort();
                  if (nextDeadlines[0] && !prev.includes(reelId)) {
                    setDueDate(nextDeadlines[0]);
                  }
                  return next;
                });
              };
              return (
              <div className="grid gap-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff] p-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#1967d2]">
                    Select Project{selectedClient ? ` — ${selectedClient}` : ''} (Connect Task to Project ID)
                  </label>
                  <select
                    value={activeProj ? selectedProjectId : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedProjectId(val);
                      setSelectedReelIds([]);
                      const p = projectOptions.find((x) => x.id === val);
                      if (p && !selectedClient) setSelectedClient(p.clientName);
                    }}
                    className="field-input bg-white text-xs"
                  >
                    <option value="">
                      {filteredProjects.length === 0 && selectedClient
                        ? `— No active projects for ${selectedClient} —`
                        : '— No Project Linked (General Task) —'}
                    </option>
                    {filteredProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.id}) · {p.clientName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Task Category</label>
                  <select
                    value={taskCategory}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTaskCategory(val);
                      if (val === 'Floor Plan') setSelectedReelIds([]);
                    }}
                    className="field-input bg-white text-xs"
                  >
                    {PROCESS_CATEGORIES.map((cat) => {
                      const lock = activeProj ? getProcessLockInfo(activeProj.id, cat) : null;
                      return (
                        <option key={cat} value={cat} disabled={Boolean(lock?.fullyLocked)}>
                          {cat}
                          {lock?.fullyLocked ? ` — ✓ ${lock.statusLabel}` : ''}
                        </option>
                      );
                    })}
                  </select>
                  {activeProj && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {PROCESS_CATEGORIES.map((cat) => {
                        const lock = getProcessLockInfo(activeProj.id, cat);
                        if (!lock.fullyLocked && lock.lockedReelIds.size === 0 && lock.lockedReelNumbers.size === 0) return null;
                        return (
                          <span
                            key={cat}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              lock.fullyLocked
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            }`}
                          >
                            {lock.fullyLocked ? `✓ ${cat} (${lock.statusLabel})` : `⏳ ${cat}: ${Math.max(lock.lockedReelIds.size, lock.lockedReelNumbers.size)}/${projReels.length}`}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {activeProj && getProcessLockInfo(activeProj.id, taskCategory).fullyLocked && (
                    <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
                      ✓ All process tasks for this project are already submitted/assigned.
                    </div>
                  )}
                </div>
                {taskCategory !== 'Floor Plan' && (() => {
                  const catLock = activeProj ? getProcessLockInfo(activeProj.id, taskCategory) : null;
                  const availableReels = activeProj && catLock
                    ? projReels.filter((r) => !catLock.lockedReelIds.has(r.id) && !catLock.lockedReelNumbers.has(r.reelNumber))
                    : projReels;
                  return (
                  <div className="sm:col-span-2">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-[#556776]">
                        Select Reel(s) / Post(s) {selectedReelIds.length > 0 && (
                          <span className="ml-1 rounded-full bg-[#1967d2] px-2 py-0.5 text-[10px] font-bold text-white">
                            {selectedReelIds.length} selected
                          </span>
                        )}
                      </label>
                      {activeProj && availableReels.length > 0 && (
                        <div className="flex items-center gap-2 text-[10.5px] font-bold">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReelIds(availableReels.map((r) => r.id));
                              const earliest = availableReels.map((r) => r.deadline).filter(Boolean).sort()[0];
                              if (earliest) setDueDate(earliest);
                            }}
                            className="text-[#1967d2] hover:underline"
                          >
                            Select All ({availableReels.length})
                          </button>
                          {selectedReelIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedReelIds([])}
                              className="text-[#738391] hover:text-rose-600 hover:underline"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {!activeProj ? (
                      <div className="rounded-lg border border-dashed border-[#c5d4e6] bg-white px-3 py-2.5 text-[11px] text-[#738391]">
                        Select a project above to choose one or multiple reels/posts.
                      </div>
                    ) : projReels.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#c5d4e6] bg-white px-3 py-2.5 text-[11px] text-[#738391]">
                        No reels/posts found in this project.
                      </div>
                    ) : (
                      <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-[#dce6f2] bg-white p-2">
                        {projReels.map((r) => {
                          const isLockedReel = Boolean(
                            catLock &&
                              (catLock.lockedReelIds.has(r.id) || catLock.lockedReelNumbers.has(r.reelNumber))
                          );
                          const lockWord = catLock?.reelStatusById.get(r.id) || 'Assigned/Submitted';
                          const checked = !isLockedReel && selectedReelIds.includes(r.id);
                          const typeLabel = r.contentType === 'post' ? 'Post' : 'Reel';
                          return (
                            <label
                              key={r.id}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] transition ${
                                isLockedReel
                                  ? 'cursor-not-allowed border-emerald-100 bg-emerald-50/60 text-[#738391] opacity-75 dark:border-emerald-500/20 dark:bg-emerald-950/20'
                                  : checked
                                    ? 'cursor-pointer border-[#1967d2] bg-[#e8f0fe] text-[#16232e]'
                                    : 'cursor-pointer border-transparent hover:bg-[#f4f7f9] text-[#2c3f4e]'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <input
                                  type="checkbox"
                                  disabled={isLockedReel}
                                  checked={checked}
                                  onChange={() => !isLockedReel && toggleReel(r.id)}
                                  className="h-3.5 w-3.5 shrink-0 accent-[#1967d2] disabled:cursor-not-allowed"
                                />
                                <span className={`shrink-0 font-bold ${isLockedReel ? 'text-emerald-700' : 'text-[#1967d2]'}`}>
                                  {typeLabel} {String(r.reelNumber).padStart(2, '0')}
                                </span>
                                <span className="truncate font-medium">{r.title}</span>
                              </span>
                              {isLockedReel ? (
                                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  ✓ {lockWord}
                                </span>
                              ) : (
                                <span className="shrink-0 text-[10px] font-semibold text-[#738391]">
                                  Due {r.deadline}
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  );
                })()}
              </div>
              );
            })()}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Department</label>
              <select value={modalDept} onChange={(e) => setModalDept(e.target.value)} className="field-input">
                <option value="all">All Departments</option>
                {deptOptions.map((slug) => (
                  <option key={slug} value={slug}>
                    {fmtSlug(slug)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Select Employee</label>
              <select value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} className="field-input">
                {filteredAssignees.length === 0 ? (
                  <option value="">No assignable employees</option>
                ) : (
                  filteredAssignees.map((u) => (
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
                placeholder="Edit Instagram Reel"
                className="field-input"
              />
            </div>

            <A4NoteTrigger
              label="Task Description"
              value={description}
              placeholder="Edit the raw footage, add subtitles, transitions and background music."
              onOpen={() => setA4NoteOpen(true)}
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
                        name="start-project-priority"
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

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Start Date</label>
                <DateInputDMY value={startDate} onChange={setStartDate} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Deadline</label>
                <DateInputDMY required value={dueDate} onChange={setDueDate} />
              </div>
            </div>

            {!hrMode && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Reference Files (URLs, optional)</label>
                  <input
                    value={referenceFilesText}
                    onChange={(e) => setReferenceFilesText(e.target.value)}
                    placeholder="https://drive.google.com/..., https://..."
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Additional Instructions (optional)</label>
                  <input
                    value={additionalInstructions}
                    onChange={(e) => setAdditionalInstructions(e.target.value)}
                    placeholder="Font, music cue, CTA notes..."
                    className="field-input text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {!hrMode && (
                <button type="button" onClick={() => setStep(1)} className="btn-secondary">
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={
                  busy ||
                  !assigneeUid ||
                  Boolean(
                    !hrMode &&
                      taskMode !== 'extra' &&
                      activeProjectForLock &&
                      getProcessLockInfo(activeProjectForLock.id, taskCategory).fullyLocked
                  )
                }
                className={
                  taskMode === 'extra'
                    ? 'inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50'
                    : 'btn-primary px-5 py-2'
                }
              >
                <Plus className="h-3.5 w-3.5" />
                {busy ? 'Assigning…' : taskMode === 'extra' ? 'Assign Extra Task' : 'Assign Task'}
              </button>
            </div>
          </form>

          {/* Right: Live Date & Department Tasks Panel */}
          <div className="flex flex-col border-t border-[#e8edf1] bg-[#f8fafc] lg:col-span-6 lg:border-l lg:border-t-0">
            <div className="border-b border-[#e8edf1] px-5 py-4">
              <h4 className="text-[13.5px] font-bold text-[#16232e]">
                Date &amp; Department Tasks
              </h4>
              <p className="text-[11px] text-[#6d7f8e]">
                {dueDate || 'All dates'} · {modalDept === 'all' ? 'All Departments' : fmtSlug(modalDept)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {([
                  ['match', `Selected (${exactMatchTasks.length})`],
                  ['by_date', `By Date (${byDateTasks.length})`],
                  ['by_dept', `By Department (${byDeptTasks.length})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreviewTab(key)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                      previewTab === key
                        ? 'border-[#16232e] bg-[#16232e] text-white dark:border-white dark:bg-white dark:text-[#162230]'
                        : 'border-[#dce3e9] bg-white text-[#4c5e6d] hover:bg-[#eef3f7]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {visiblePreviewTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#dce3e9] bg-white p-8 text-center text-xs text-[#6d7f8e]">
                  <p>
                    No tasks scheduled on <strong className="text-[#16232e]">{dueDate}</strong> in{' '}
                    <strong className="text-[#16232e]">
                      {modalDept === 'all' ? 'All Departments' : fmtSlug(modalDept)}
                    </strong>.
                  </p>
                  <div className="mt-2 flex items-center justify-center gap-2 text-[11.5px] font-semibold text-[#1d63dc]">
                    <button type="button" onClick={() => setPreviewTab('by_date')} className="hover:underline">
                      View by date
                    </button>
                    <span>·</span>
                    <button type="button" onClick={() => setPreviewTab('by_dept')} className="hover:underline">
                      View by department
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {visiblePreviewTasks.map((t) => {
                    const canDelete = Boolean(user && (user.role === 'admin' || t.assignedByUid === user.uid));
                    return (
                      <div
                        key={t.id}
                        className="rounded-xl border border-[#e3e9ee] bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-[#16232e]">{t.title}</div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded-full bg-[#eef3f7] px-2 py-0.5 text-[10px] font-bold uppercase text-[#334e66]">
                              {t.priority}
                            </span>
                            {canDelete && (
                              <button
                                type="button"
                                title={user?.role === 'admin' ? 'Delete task (Admin)' : 'Delete task you assigned'}
                                onClick={async () => {
                                  const ok = window.confirm(
                                    `Delete "${t.title}"?\n\nThis will remove it from Department Tasks, Calendar, and the assignee's page.`
                                  );
                                  if (!ok) return;
                                  try {
                                    await api.deleteTask(t.id);
                                    setAllTasks((prev) => prev.filter((item) => item.id !== t.id));
                                    broadcastTaskSync();
                                    setSuccess(`Deleted "${t.title}".`);
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Unable to delete task.');
                                  }
                                }}
                                className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-[#6d7f8e]">
                          <span>To: <strong className="text-[#2c3f4e]">{t.assigneeName || ROLE_META[t.assigneeRole].short}</strong></span>
                          <span>·</span>
                          <span>{fmtSlug(taskDeptSlugOf(t))}</span>
                          <span>·</span>
                          <span>Due {t.dueDate}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <A4NoteSheetModal
        open={a4NoteOpen}
        title={title.trim() ? `Note — ${title.trim()}` : `Task Description — ${selectedClient || 'New Project'}`}
        subtitle="Write full instructions, brief, script, or references · Saves to Task Description"
        value={description}
        onChange={setDescription}
        onClose={() => setA4NoteOpen(false)}
        placeholder="Edit the raw footage, add subtitles, transitions and background music…"
      />
    </div>
  );
}
