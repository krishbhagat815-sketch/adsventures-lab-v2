import { AlertCircle, Check, CheckCircle2, Plus, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { A4NoteSheetModal, A4NoteTrigger } from '../components/A4NoteSheetModal';
import type { PageKey } from '../components/Layout';
import { MonthPicker } from '../components/MonthPicker';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type ClientRecord, type WorkflowItem } from '../types';

const STEPS = [
  { num: 1, label: 'Client' },
  { num: 2, label: 'Cycle details' },
  { num: 3, label: 'Review & create' },
  { num: 4, label: 'First task' },
];

type CycleStatus = 'Planning' | 'In Production' | 'Ready to Upload' | 'Live / Active' | 'Completed';

interface CustomContentType {
  id: string;
  label: string;
  count: number;
}

function monthLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function suggestedWindowsForMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const uploadStart = new Date(y, m - 1, 1);
  const uploadEnd = new Date(y, m, 0);
  const projectEnd = new Date(y, m - 1, 0); // last day of previous month
  const projectStart = new Date(projectEnd);
  projectStart.setDate(projectEnd.getDate() - 14);
  return {
    projectStart: toIsoDate(projectStart),
    projectEnd: toIsoDate(projectEnd),
    uploadStart: toIsoDate(uploadStart),
    uploadEnd: toIsoDate(uploadEnd),
  };
}

function defaultNextMonth(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function StartProjectWizardPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  const { user, users } = useAuth();
  const [step, setStep] = useState(1);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [selectedClient, setSelectedClient] = useState('');

  // Step 2: Project Cycle Details
  const initialMonth = useMemo(() => defaultNextMonth(), []);
  const initialWin = useMemo(() => suggestedWindowsForMonth(initialMonth), [initialMonth]);
  const [month, setMonth] = useState(initialMonth);
  const [cycleName, setCycleName] = useState(() => monthLabel(initialMonth));
  const [projectStart, setProjectStart] = useState(initialWin.projectStart);
  const [projectEnd, setProjectEnd] = useState(initialWin.projectEnd);
  const [uploadStart, setUploadStart] = useState(initialWin.uploadStart);
  const [uploadEnd, setUploadEnd] = useState(initialWin.uploadEnd);
  const [plannedReels, setPlannedReels] = useState(8);
  const [plannedPosts, setPlannedPosts] = useState(4);
  const [customTypes, setCustomTypes] = useState<CustomContentType[]>([]);
  const [responsibleManagerUid, setResponsibleManagerUid] = useState('');
  const [cycleStatus, setCycleStatus] = useState<CycleStatus>('Planning');
  const [cycleNote, setCycleNote] = useState('');
  const [a4NoteOpen, setA4NoteOpen] = useState(false);
  const [a4ReviewNoteOpen, setA4ReviewNoteOpen] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState('');

  // Optional format/platform used for the underlying workflow record
  const [contentType] = useState<WorkflowItem['contentType']>('Reel');
  const [platform] = useState<WorkflowItem['platform']>('Instagram');

  // Step 4: First task
  const [createdWf, setCreatedWf] = useState<WorkflowItem | null>(null);
  const [taskTitle, setTaskTitle] = useState('Floor Plan & Hook Script');
  const [assigneeUid, setAssigneeUid] = useState('u_jr_dmm');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const managerOptions = useMemo(
    () => users.filter((u) => u.active && u.role !== 'client' && u.role !== 'hr_manager'),
    [users]
  );

  useEffect(() => {
    if (!responsibleManagerUid && managerOptions.length > 0) {
      const preferred =
        (user && managerOptions.find((u) => u.uid === user.uid)) ||
        managerOptions.find((u) => u.role === 'sr_pm') ||
        managerOptions[0];
      setResponsibleManagerUid(preferred.uid);
    }
  }, [managerOptions, responsibleManagerUid, user]);

  useEffect(() => {
    api
      .clients()
      .then((r) => setClients(r.clients.filter((c) => c.status === 'Active')))
      .catch(() => {});
    if (user?.role !== 'hr_manager') {
      api
        .workflows()
        .then((r) => setWorkflows(r.workflows))
        .catch(() => {});
    }
  }, [user?.role]);

  const selectedClientRecord = useMemo(
    () => clients.find((c) => c.name === selectedClient) || null,
    [clients, selectedClient]
  );

  const existingCycles = useMemo(() => {
    if (!selectedClient) return [];
    return workflows.filter(
      (w) => w.clientName.trim().toLowerCase() === selectedClient.trim().toLowerCase()
    );
  }, [workflows, selectedClient]);

  const cycleMetaForCard = (wf: WorkflowItem) => {
    const notes = wf.strategyNotes || '';
    const statusMatch = notes.match(/Status:\s*([^|]+)/i);
    const projMatch = notes.match(/Project Window:\s*([^|]+)/i);
    const uploadMatch = notes.match(/Upload Window:\s*([^|]+)/i);
    const totalMatch = notes.match(/Total:\s*(\d+)/i);
    const rawStage = wf.stage.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const badgeLabel =
      statusMatch?.[1]?.trim() ||
      (wf.stage === 'strategy'
        ? 'Floor Plan Pending'
        : wf.stage === 'reported'
          ? 'Completed'
          : wf.stage === 'client_review'
            ? 'Client Review'
            : rawStage);
    const badgeCls =
      /pending|review/i.test(badgeLabel)
        ? 'bg-[#fdf4d8] text-[#8a6108]'
        : /completed|published|live/i.test(badgeLabel)
          ? 'bg-[#e4f3ea] text-[#157547]'
          : 'bg-[#edf2f6] text-[#455c70]';
    const parts: string[] = [];
    if (projMatch) parts.push(`production ${projMatch[1].trim()}`);
    if (uploadMatch) parts.push(`upload ${uploadMatch[1].trim()}`);
    if (totalMatch) parts.push(`${totalMatch[1]} planned`);
    if (parts.length === 0) {
      parts.push(`${wf.contentType} · ${wf.platform}`);
      if (wf.dueDate) parts.push(`Due ${wf.dueDate}`);
    }
    const cleanTitle = wf.title.includes('—')
      ? wf.title.split('—').slice(1).join('—').trim()
      : wf.title;
    return { badgeLabel, badgeCls, summary: parts.join(' · '), cleanTitle };
  };

  const totalPlannedContent = useMemo(() => {
    const customSum = customTypes.reduce((sum, c) => sum + Math.max(0, Number(c.count) || 0), 0);
    return Math.max(0, Number(plannedReels) || 0) + Math.max(0, Number(plannedPosts) || 0) + customSum;
  }, [plannedReels, plannedPosts, customTypes]);

  const handleMonthChange = (nextYm: string) => {
    setMonth(nextYm);
    if (!nextYm) return;
    setCycleName(monthLabel(nextYm));
    const win = suggestedWindowsForMonth(nextYm);
    setProjectStart(win.projectStart);
    setProjectEnd(win.projectEnd);
    setUploadStart(win.uploadStart);
    setUploadEnd(win.uploadEnd);
  };

  const addCustomType = () => {
    setCustomTypes((prev) => [
      ...prev,
      { id: `ct_${Date.now()}_${prev.length}`, label: '', count: 2 },
    ]);
  };

  const updateCustomType = (id: string, patch: Partial<CustomContentType>) => {
    setCustomTypes((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCustomType = (id: string) => {
    setCustomTypes((prev) => prev.filter((c) => c.id !== id));
  };

  const responsibleManager = managerOptions.find((u) => u.uid === responsibleManagerUid) || null;

  const canAdvanceStep2 =
    Boolean(cycleName.trim()) &&
    Boolean(month) &&
    Boolean(projectStart) &&
    Boolean(projectEnd) &&
    Boolean(uploadStart) &&
    Boolean(uploadEnd);

  const handleGoReview = () => {
    setError('');
    if (!canAdvanceStep2) {
      setError('Please fill all required cycle fields and dates.');
      return;
    }
    if (projectEnd < projectStart) {
      setError('Project end date cannot be before project start date.');
      return;
    }
    if (uploadEnd < uploadStart) {
      setError('Upload end date cannot be before upload start date.');
      return;
    }
    setStep(3);
  };

  const handleCreateCycle = async () => {
    setError('');
    setBusy(true);
    try {
      const extras = customTypes
        .filter((c) => c.label.trim())
        .map((c) => `${c.label.trim()}: ${Math.max(0, Number(c.count) || 0)}`);
      const summaryNotes = [
        `Month: ${monthLabel(month)}`,
        `Status: ${cycleStatus}`,
        `Project Window: ${projectStart} → ${projectEnd}`,
        `Upload Window: ${uploadStart} → ${uploadEnd}`,
        `Planned: ${plannedReels} Reels, ${plannedPosts} Posts${extras.length ? `, ${extras.join(', ')}` : ''} (Total: ${totalPlannedContent})`,
        responsibleManager ? `Responsible Manager: ${responsibleManager.displayName} (${ROLE_META[responsibleManager.role].short})` : '',
        cycleNote.trim() ? `Note: ${cycleNote.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const res = await api.createWorkflow({
        title: `${selectedClient} — ${cycleName.trim() || monthLabel(month)}`,
        description: cycleNote.trim() || undefined,
        clientName: selectedClient,
        contentType,
        platform,
        strategyNotes: summaryNotes,
        dueDate: uploadEnd || projectEnd,
      });
      setCreatedWf(res.workflow);
      setStep(4);
      setSuccess(`Project cycle "${res.workflow.title}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create project cycle.');
    } finally {
      setBusy(false);
    }
  };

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
  const deptLabel = (slug: string) =>
    slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const assignableTaskTargets = useMemo(() => {
    if (!user) return [];
    const myDept = deptOf(user);
    return users.filter((u) => {
      if (!u.active || u.role === 'client') return false;
      if (user.role === 'admin') return true;
      // Employees cannot assign tasks to themselves, Admin, or HR
      if (u.uid === user.uid || u.role === 'admin') return false;
      if (u.role === 'hr_manager' || u.department === 'hr' || u.departmentSlug === 'hr') return false;
      if (u.role === 'jr_pm' && user.role !== 'sr_pm') return false;
      if (user.role === 'sr_pm' || user.role === 'sr_dmm' || user.role === 'jr_dmm') return true;
      return deptOf(u) === myDept;
    });
  }, [users, user]);

  const departmentOptions = useMemo(() => {
    const slugs = new Set<string>();
    assignableTaskTargets.forEach((u) => slugs.add(deptOf(u)));
    return Array.from(slugs).sort();
  }, [assignableTaskTargets]);

  useEffect(() => {
    if (departmentOptions.length > 0 && (!selectedDepartment || !departmentOptions.includes(selectedDepartment))) {
      setSelectedDepartment(departmentOptions[0]);
    }
  }, [departmentOptions, selectedDepartment]);

  const filteredAssignees = useMemo(() => {
    if (!selectedDepartment) return assignableTaskTargets;
    return assignableTaskTargets.filter((u) => deptOf(u) === selectedDepartment);
  }, [assignableTaskTargets, selectedDepartment]);

  useEffect(() => {
    if (filteredAssignees.length > 0 && !filteredAssignees.some((u) => u.uid === assigneeUid)) {
      setAssigneeUid(filteredAssignees[0].uid);
    }
  }, [filteredAssignees, assigneeUid]);

  const handleCreateFirstTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.createTask({
        title: taskTitle.trim(),
        description: [
          `Initial task for ${selectedClient} (${cycleName.trim() || monthLabel(month)})`,
          cycleNote.trim() ? `Note: ${cycleNote.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        assigneeUid,
        priority: 'high',
        dueDate: projectEnd || uploadEnd,
        workflowId: createdWf?.id || null,
      });
      setSuccess('First task assigned! Opening Tasks…');
      setTimeout(() => onNavigate('tasks'), 800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Task assignment blocked.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Start New Project</h2>
        <p className="text-[11.5px] text-[#738391]">
          Start a project for a client: create its project cycle, then assign the first task
        </p>
      </div>

      {/* 4 Step Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {STEPS.map((s) => {
          const active = step === s.num;
          const done = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => s.num < step && setStep(s.num)}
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

      {/* Wizard Card */}
      <div className="card-surface p-6">
        {step === 1 && (
          <div className="space-y-3">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">1. Select the client</h3>
            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                Client <span className="text-rose-500">*</span>
              </label>
              <select
                value={selectedClient}
                onChange={(e) => setSelectedClient(e.target.value)}
                className="field-input"
              >
                <option value="">Choose a client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            {/* Client Summary & Existing Project Cycles Card */}
            {selectedClientRecord && (
              <div className="mt-2 rounded-xl border border-[#e3e9ee] bg-[#f8fafc] p-4 space-y-2.5">
                <div>
                  <div className="text-[13.5px] font-bold text-[#16232e]">
                    {selectedClientRecord.name}
                    {selectedClientRecord.city ? ` · ${selectedClientRecord.city}` : ''}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-[#5e707f]">
                    {[
                      selectedClientRecord.industry ? `Industry: ${selectedClientRecord.industry}` : '',
                      selectedClientRecord.pointOfContact ? `Contact: ${selectedClientRecord.pointOfContact}` : '',
                      selectedClientRecord.phone ? selectedClientRecord.phone : '',
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Active client'}
                  </div>
                </div>

                <div className="border-t border-[#e8edf1] pt-2.5 space-y-2">
                  <div className="text-[11.5px] font-medium text-[#5e707f]">
                    Existing project cycles ({existingCycles.length}) — they stay as they are; the new cycle may overlap them:
                  </div>
                  {existingCycles.length === 0 ? (
                    <div className="text-[11.5px] italic text-[#8ea3b5]">
                      No existing cycles yet for {selectedClientRecord.name}.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {existingCycles.slice(0, 6).map((wf) => {
                        const meta = cycleMetaForCard(wf);
                        return (
                          <div
                            key={wf.id}
                            className="flex flex-wrap items-center gap-2 text-[12px] text-[#455c70]"
                          >
                            <span className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${meta.badgeCls}`}>
                              {meta.badgeLabel}
                            </span>
                            <strong className="text-[#16232e]">{meta.cleanTitle}</strong>
                            <span className="text-[11.5px] text-[#6d7f8e]">{meta.summary}</span>
                          </div>
                        );
                      })}
                      {existingCycles.length > 6 && (
                        <div className="text-[11px] font-medium text-[#738391]">
                          + {existingCycles.length - 6} more cycle(s)
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="pt-2">
              <button
                type="button"
                disabled={!selectedClient}
                onClick={() => setStep(2)}
                className="rounded-xl bg-[#b4c2ce] px-5 py-2 text-[12.5px] font-semibold text-white transition enabled:bg-[#4e6c87] enabled:hover:bg-[#3f586e] disabled:cursor-not-allowed"
              >
                Continue to cycle details →
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h3 className="text-[15.5px] font-bold text-[#16232e]">
                2. Project cycle details — {selectedClient}
              </h3>
              <p className="mt-1 text-[11.5px] text-[#738391]">
                Production (project) dates and upload dates are separate and fully editable; nothing is fixed to a number of days. Planned reels and posts start from the client&apos;s monthly plan.
              </p>
            </div>

            {/* Row 1: Cycle name & Month */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Cycle name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={cycleName}
                  onChange={(e) => setCycleName(e.target.value)}
                  placeholder="e.g., January 2027"
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Month <span className="text-rose-500">*</span>
                </label>
                <MonthPicker
                  value={month}
                  onChange={handleMonthChange}
                  ariaLabel="Project cycle month"
                />
              </div>
            </div>

            <p className="text-[11px] text-[#738391]">
              Production and upload windows are separate and cycles may overlap. The suggested dates are only a starting point — every date is editable.
            </p>

            {/* Row 2: Project start & end dates */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Project start date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={projectStart}
                  onChange={(e) => setProjectStart(e.target.value)}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Project end date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={projectEnd}
                  onChange={(e) => setProjectEnd(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            {/* Row 3: Upload start & end dates */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Upload start date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={uploadStart}
                  onChange={(e) => setUploadStart(e.target.value)}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Upload end date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={uploadEnd}
                  onChange={(e) => setUploadEnd(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            {/* Row 4: Planned reels & posts */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Planned reels
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={plannedReels === 0 ? '' : plannedReels}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/^0+(?=\d)/, '');
                    setPlannedReels(clean === '' ? 0 : Math.max(0, Number(clean) || 0));
                  }}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Planned posts
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={plannedPosts === 0 ? '' : plannedPosts}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/^0+(?=\d)/, '');
                    setPlannedPosts(clean === '' ? 0 : Math.max(0, Number(clean) || 0));
                  }}
                  className="field-input"
                />
              </div>
            </div>

            {/* Custom content type rows */}
            {customTypes.length > 0 && (
              <div className="space-y-2.5">
                {customTypes.map((ct) => (
                  <div key={ct.id} className="grid items-end gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-7">
                      <label className="mb-1 block text-[11px] font-semibold text-[#556776]">
                        Content type name
                      </label>
                      <input
                        value={ct.label}
                        onChange={(e) => updateCustomType(ct.id, { label: e.target.value })}
                        placeholder="e.g., Carousels, Stories, YouTube Shorts"
                        className="field-input"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="mb-1 block text-[11px] font-semibold text-[#556776]">
                        Planned count
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder="0"
                        value={ct.count === 0 ? '' : ct.count}
                        onChange={(e) => {
                          const clean = e.target.value.replace(/^0+(?=\d)/, '');
                          updateCustomType(ct.id, { count: clean === '' ? 0 : Math.max(0, Number(clean) || 0) });
                        }}
                        className="field-input"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <button
                        type="button"
                        aria-label="Remove content type"
                        onClick={() => removeCustomType(ct.id)}
                        className="flex h-[38px] w-full items-center justify-center rounded-xl border border-[#e3e9ee] bg-white text-[#738391] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={addCustomType}
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#2f4b63] hover:text-[#16232e]"
              >
                <Plus className="h-3.5 w-3.5" /> Add another content type
              </button>
              <div className="text-[11.5px] font-medium text-[#5e707f]">
                Total planned content: <strong className="text-[#16232e]">{totalPlannedContent}</strong>
              </div>
            </div>

            {/* Row 5: Responsible manager & Status */}
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Responsible manager
                </label>
                <select
                  value={responsibleManagerUid}
                  onChange={(e) => setResponsibleManagerUid(e.target.value)}
                  className="field-input"
                >
                  {managerOptions.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({ROLE_META[u.role].short})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Status
                </label>
                <select
                  value={cycleStatus}
                  onChange={(e) => setCycleStatus(e.target.value as CycleStatus)}
                  className="field-input"
                >
                  <option value="Planning">Planning</option>
                  <option value="In Production">In Production</option>
                  <option value="Ready to Upload">Ready to Upload</option>
                  <option value="Live / Active">Live / Active</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
            </div>

            {/* Row 6: Optional Project Note (opens full A4 Note Sheet on click!) */}
            <A4NoteTrigger
              label="Note"
              optionalHint="(Optional — shared with the assigned team)"
              value={cycleNote}
              placeholder="Click to open A4 Note sheet & add instructions, brief, references, or important notes…"
              onOpen={() => setA4NoteOpen(true)}
            />

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 rounded-xl px-4 py-2 text-[12.5px] font-semibold text-[#4c5e6d] transition hover:bg-[#f1f5f9] hover:text-[#16232e]"
              >
                ← Back
              </button>
              <button
                type="button"
                disabled={!canAdvanceStep2}
                onClick={handleGoReview}
                className="btn-primary px-5 py-2 text-[12.5px] disabled:opacity-50"
              >
                Review →
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">3. Review &amp; create</h3>
            <div className="grid gap-3 rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-4 text-[12.5px] sm:grid-cols-2">
              <div><strong className="text-[#556776]">Client:</strong> {selectedClient}</div>
              <div><strong className="text-[#556776]">Cycle Name:</strong> {cycleName}</div>
              <div><strong className="text-[#556776]">Month:</strong> {monthLabel(month)}</div>
              <div><strong className="text-[#556776]">Status:</strong> {cycleStatus}</div>
              <div><strong className="text-[#556776]">Project Dates:</strong> {projectStart} → {projectEnd}</div>
              <div><strong className="text-[#556776]">Upload Dates:</strong> {uploadStart} → {uploadEnd}</div>
              <div className="sm:col-span-2">
                <strong className="text-[#556776]">Planned Content:</strong> {plannedReels} Reels · {plannedPosts} Posts
                {customTypes
                  .filter((c) => c.label.trim())
                  .map((c) => ` · ${c.count} ${c.label.trim()}`)
                  .join('')}
                {' '}<span className="font-bold text-[#16232e]">(Total: {totalPlannedContent})</span>
              </div>
              <div className="sm:col-span-2">
                <strong className="text-[#556776]">Responsible Manager:</strong>{' '}
                {responsibleManager
                  ? `${responsibleManager.displayName} (${ROLE_META[responsibleManager.role].short})`
                  : '—'}
              </div>
              {cycleNote.trim() && (
                <button
                  type="button"
                  onClick={() => setA4ReviewNoteOpen(true)}
                  className="sm:col-span-2 rounded-lg border border-[#e3e9ee] bg-white px-3 py-2 text-left text-xs text-[#2c3f4e] transition hover:border-[#4e6c87]"
                >
                  <div className="mb-0.5 flex items-center justify-between">
                    <strong className="text-[#556776]">Note</strong>
                    <span className="text-[10.5px] font-semibold text-[#4e6c87] dark:text-[#9ec5ea]">Click to open A4 Note</span>
                  </div>
                  <span className="line-clamp-3 whitespace-pre-wrap break-words">{cycleNote.trim()}</span>
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(2)} className="btn-secondary">← Edit details</button>
              <button type="button" disabled={busy} onClick={handleCreateCycle} className="btn-success disabled:opacity-50">
                {busy ? 'Creating…' : 'Create Project Cycle'}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <form onSubmit={handleCreateFirstTask} className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">4. Assign the first task</h3>
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Task Title</label>
                <input required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Department</label>
                <select value={selectedDepartment} onChange={(e) => setSelectedDepartment(e.target.value)} className="field-input">
                  {departmentOptions.map((slug) => (
                    <option key={slug} value={slug}>{deptLabel(slug)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Assign To</label>
                <select value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} className="field-input">
                  {filteredAssignees.map((u) => (
                    <option key={u.uid} value={u.uid}>{ROLE_META[u.role].short} — {u.displayName}</option>
                  ))}
                </select>
              </div>
            </div>
            <A4NoteTrigger
              label="Task Description / Note"
              optionalHint="(Optional — click to open A4 note sheet)"
              value={cycleNote}
              placeholder="Click to open A4 note sheet & write task instructions, brief, or references…"
              onOpen={() => setA4NoteOpen(true)}
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => onNavigate('tasks')} className="btn-secondary">Skip to Tasks</button>
              <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">
                {busy ? 'Assigning…' : 'Assign First Task'}
              </button>
            </div>
          </form>
        )}
      </div>
      <A4NoteSheetModal
        open={a4NoteOpen}
        title={cycleName.trim() ? `Project Note — ${cycleName.trim()}` : 'Project Cycle Note (A4 Sheet)'}
        subtitle={`${selectedClient || 'Client'} · Write full brief, deliverables, references, or instructions`}
        value={cycleNote}
        onChange={setCycleNote}
        onClose={() => setA4NoteOpen(false)}
        maxLength={5000}
      />

      <A4NoteSheetModal
        open={a4ReviewNoteOpen}
        title={cycleName.trim() ? `Project Note — ${cycleName.trim()}` : 'Project Cycle Note'}
        subtitle={`${selectedClient || 'Client'} · A4 Read View`}
        value={cycleNote}
        readOnly
        onClose={() => setA4ReviewNoteOpen(false)}
      />
    </div>
  );
}
