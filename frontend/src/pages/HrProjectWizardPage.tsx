import {
  AlertCircle,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  FileText,
  GraduationCap,
  HeartHandshake,
  LogOut,
  Plus,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync } from '../components/liveSync';
import { MonthPicker } from '../components/MonthPicker';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type TaskItem, type TaskPriority } from '../types';

interface HrTemplate {
  key: string;
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
  defaultTitle: string;
  defaultChecklist: string[];
}

const HR_TEMPLATES: HrTemplate[] = [
  {
    key: 'recruitment',
    title: 'Recruitment / Hiring',
    subtitle: 'Job posts, screening, interviews & offers',
    Icon: Users,
    defaultTitle: 'Hiring Drive',
    defaultChecklist: [
      'Finalize job description & salary range',
      'Publish job post & collect applications',
      'Shortlist candidates & schedule interviews',
      'Send offer letter & collect acceptance',
    ],
  },
  {
    key: 'onboarding',
    title: 'Employee Onboarding',
    subtitle: 'Docs, portal account, policies & welcome',
    Icon: Briefcase,
    defaultTitle: 'New Joiner Onboarding',
    defaultChecklist: [
      'Collect KYC & joining documents',
      'Create AdsVentures Lab portal login & email',
      'Share company policies & handbook',
      'Schedule welcome & department intro',
    ],
  },
  {
    key: 'payroll',
    title: 'Payroll & Compliance',
    subtitle: 'Attendance audit, leaves & salary cycle',
    Icon: DollarSign,
    defaultTitle: 'Monthly Payroll & Attendance Audit',
    defaultChecklist: [
      'Reconcile IN/OUT attendance & regularizations',
      'Verify approved leaves & comp-offs',
      'Prepare salary sheet & deductions',
      'Release payroll & send payslips',
    ],
  },
  {
    key: 'appraisal',
    title: 'Performance Review',
    subtitle: 'Appraisals, KPIs & feedback cycle',
    Icon: Award,
    defaultTitle: 'Performance Appraisal Cycle',
    defaultChecklist: [
      'Share self-assessment forms with staff',
      'Collect manager feedback & task reports',
      'Hold review meetings & finalize ratings',
      'Document increments / growth plan',
    ],
  },
  {
    key: 'training',
    title: 'Training & Workshop',
    subtitle: 'Skill sessions & policy refreshers',
    Icon: GraduationCap,
    defaultTitle: 'Team Training Session',
    defaultChecklist: [
      'Define topic, trainer & attendee list',
      'Schedule calendar slot & send invite',
      'Share training material / checklist',
      'Collect feedback after session',
    ],
  },
  {
    key: 'engagement',
    title: 'Engagement & Events',
    subtitle: 'Surveys, team activities & celebrations',
    Icon: HeartHandshake,
    defaultTitle: 'Employee Engagement Activity',
    defaultChecklist: [
      'Finalize event plan & budget',
      'Announce details in Team Chat',
      'Coordinate participation & logistics',
    ],
  },
  {
    key: 'policy',
    title: 'Policy & Documentation',
    subtitle: 'SOPs, handbook updates & notices',
    Icon: FileText,
    defaultTitle: 'HR Policy Update',
    defaultChecklist: [
      'Draft / revise policy document',
      'Get Admin approval on final copy',
      'Publish notice & collect acknowledgements',
    ],
  },
  {
    key: 'offboarding',
    title: 'Exit & Offboarding',
    subtitle: 'Handover, clearance & FnF settlement',
    Icon: LogOut,
    defaultTitle: 'Employee Offboarding',
    defaultChecklist: [
      'Collect work handover & asset checklist',
      'Revoke portal / account access on last day',
      'Complete exit interview',
      'Process FnF settlement & relieving letter',
    ],
  },
];

const STEPS = [
  { num: 1, label: 'HR Type' },
  { num: 2, label: 'Details & Dates' },
  { num: 3, label: 'Assign & Create' },
];

function currentYm(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthBounds(ym: string): { start: string; end: string } {
  const [y, m] = ym.split('-').map(Number);
  const s = new Date(y, m - 1, 1);
  const e = new Date(y, m, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { start: fmt(s), end: fmt(e) };
}

function formatMonthLong(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function HrProjectWizardPage({
  onOpenHrTasks,
  onOpenPayroll,
}: {
  onOpenHrTasks: () => void;
  onOpenPayroll?: () => void;
}) {
  const { user, users } = useAuth();
  const [step, setStep] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string>('recruitment');
  const [hrTasks, setHrTasks] = useState<TaskItem[]>([]);

  const initYm = useMemo(() => currentYm(), []);
  const initBounds = useMemo(() => monthBounds(initYm), [initYm]);
  const [month, setMonth] = useState(initYm);
  const [title, setTitle] = useState(`Hiring Drive — ${formatMonthLong(initYm)}`);
  const [scope, setScope] = useState('All Employees');
  const [startDate, setStartDate] = useState(initBounds.start);
  const [dueDate, setDueDate] = useState(initBounds.end);
  const [priority, setPriority] = useState<TaskPriority>('high');
  const [notes, setNotes] = useState('');

  // Checklist sub-tasks (created as HR tasks inside HR Department)
  const [checklist, setChecklist] = useState<string[]>(HR_TEMPLATES[0].defaultChecklist);
  const [newItem, setNewItem] = useState('');
  const [assigneeUid, setAssigneeUid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [createdCount, setCreatedCount] = useState(0);

  // Strictly HR employees (HR Juniors FIRST, then HR Manager self fallback!)
  const hrJuniors = useMemo(
    () =>
      users.filter(
        (u) =>
          u.active &&
          u.role !== 'admin' &&
          u.role !== 'client' &&
          u.uid !== user?.uid &&
          (u.role === 'hr_manager' || u.department === 'hr' || u.departmentSlug === 'hr')
      ),
    [users, user?.uid]
  );

  const hrAssignees = useMemo(() => {
    if (user && (user.role === 'hr_manager' || user.role === 'admin')) {
      return [...hrJuniors, user];
    }
    return hrJuniors;
  }, [hrJuniors, user]);

  useEffect(() => {
    if (hrAssignees.length > 0 && !hrAssignees.some((u) => u.uid === assigneeUid)) {
      // Auto-select the first HR Junior whenever available!
      setAssigneeUid(hrJuniors.length > 0 ? hrJuniors[0].uid : hrAssignees[0].uid);
    }
  }, [hrAssignees, hrJuniors, assigneeUid]);

  useEffect(() => {
    api
      .tasks()
      .then((res) => setHrTasks(res.tasks.filter((t) => t.department === 'hr').slice(0, 5)))
      .catch(() => {});
  }, []);

  const selectedTemplate = HR_TEMPLATES.find((t) => t.key === selectedKey) || HR_TEMPLATES[0];

  const handleSelectTemplate = (tpl: HrTemplate) => {
    setSelectedKey(tpl.key);
    setTitle(`${tpl.defaultTitle} — ${formatMonthLong(month)}`);
    setChecklist(tpl.defaultChecklist);
  };

  const handleMonthChange = (nextYm: string) => {
    setMonth(nextYm);
    if (!nextYm) return;
    const bounds = monthBounds(nextYm);
    setStartDate(bounds.start);
    setDueDate(bounds.end);
    setTitle(`${selectedTemplate.defaultTitle} — ${formatMonthLong(nextYm)}`);
  };

  const addChecklistItem = () => {
    const trimmed = newItem.trim();
    if (!trimmed) return;
    setChecklist((prev) => [...prev, trimmed]);
    setNewItem('');
  };

  const removeChecklistItem = (idx: number) => {
    setChecklist((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreate = async () => {
    setError('');
    setSuccess('');
    if (!title.trim()) {
      setError('Please enter an HR project title.');
      return;
    }
    if (!assigneeUid) {
      setError('Please select an HR team member to assign.');
      return;
    }
    if (dueDate < startDate) {
      setError('Target deadline cannot be before start date.');
      return;
    }
    setBusy(true);
    try {
      const itemsToCreate = checklist.length > 0 ? checklist : [title.trim()];
      const baseDesc = [
        `HR Initiative: ${selectedTemplate.title}`,
        `Scope: ${scope}`,
        `Period: ${startDate} → ${dueDate}`,
        notes.trim() ? `Notes: ${notes.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      if (checklist.length === 0) {
        await api.createTask({
          title: title.trim(),
          description: baseDesc,
          assigneeUid,
          priority,
          dueDate,
          workflowId: null,
        });
      } else {
        for (const item of itemsToCreate) {
          await api.createTask({
            title: `[${selectedTemplate.title}] ${item}`,
            description: `Project: ${title.trim()} | ${baseDesc}`,
            assigneeUid,
            priority,
            dueDate,
            workflowId: null,
          });
        }
      }
      setCreatedCount(itemsToCreate.length);
      setSuccess(
        `HR Project "${title.trim()}" created with ${itemsToCreate.length} task${itemsToCreate.length === 1 ? '' : 's'} assigned inside HR Tasks.`
      );
      broadcastTaskSync();
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create HR project.');
    } finally {
      setBusy(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setNotes('');
    setError('');
    setSuccess('');
    setCreatedCount(0);
    setChecklist(selectedTemplate.defaultChecklist);
  };

  const assigneeUser = hrAssignees.find((u) => u.uid === assigneeUid);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">Start HR Project / Initiative</h2>
          <p className="text-[11.5px] text-[#738391]">
            Confidential HR workspace — plan hiring, onboarding, payroll, appraisals &amp; HR tasks (isolated from client workflows).
          </p>
        </div>
        <button type="button" onClick={onOpenHrTasks} className="btn-secondary py-1.5 text-xs">
          <ClipboardList className="h-3.5 w-3.5" /> View HR Tasks
        </button>
      </div>

      {/* Step Pills */}
      {step <= 3 && (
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
      )}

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

      <div className="card-surface p-6">
        {/* Step 1: Pick HR Initiative Type */}
        {step === 1 && (
          <div className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">1. Choose HR project type</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {HR_TEMPLATES.map((tpl) => {
                const Icon = tpl.Icon;
                const active = selectedKey === tpl.key;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[#2d4a63] bg-[#f4f8fb] ring-2 ring-[#2d4a63]/15'
                        : 'border-[#e3e9ee] bg-white hover:border-[#b9cad8] hover:bg-[#fafbfc]'
                    }`}
                  >
                    <div
                      className={`mb-2.5 inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                        active ? 'bg-[#1b2936] text-[#f3a878]' : 'bg-[#eef3f6] text-[#4e6c87]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="text-[13px] font-bold text-[#16232e]">{tpl.title}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#6d7f8e]">{tpl.subtitle}</div>
                  </button>
                );
              })}
            </div>

            {hrTasks.length > 0 && (
              <div className="rounded-xl border border-[#e3e9ee] bg-[#f8fafc] p-4">
                <div className="mb-2 text-[11.5px] font-semibold text-[#556776]">
                  Recent HR Tasks ({hrTasks.length})
                </div>
                <div className="space-y-1.5">
                  {hrTasks.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3f5263]">
                      <span className="font-semibold text-[#16232e]">{t.title}</span>
                      <span className="text-[11px] text-[#738391]">Due {t.dueDate} · {t.status.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1">
              <button type="button" onClick={() => setStep(2)} className="btn-primary px-5 py-2 text-[12.5px]">
                Continue to details →
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Details & Timeline */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-bold text-[#16232e]">
                  2. {selectedTemplate.title} details
                </h3>
                <p className="mt-0.5 text-[11.5px] text-[#738391]">
                  Define the title, target month, dates, priority, and scope for this HR initiative.
                </p>
              </div>
              {selectedKey === 'payroll' && onOpenPayroll && (
                <button type="button" onClick={onOpenPayroll} className="btn-primary py-1.5 text-xs">
                  <DollarSign className="h-3.5 w-3.5" /> Generate &amp; Send Salary Slips →
                </button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  HR Project Title <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Q1 Hiring Drive — Graphic Designer"
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Target Month <span className="text-rose-500">*</span>
                </label>
                <MonthPicker value={month} onChange={handleMonthChange} ariaLabel="HR project month" />
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Start Date <span className="text-rose-500">*</span>
                </label>
                <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Target Deadline <span className="text-rose-500">*</span>
                </label>
                <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="field-input" />
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Applies To / Scope
                </label>
                <select value={scope} onChange={(e) => setScope(e.target.value)} className="field-input">
                  <option value="All Employees">All Employees</option>
                  <option value="Human Resource">Human Resource Only</option>
                  <option value="Social Media Marketing">Social Media / Digital Marketing</option>
                  <option value="Graphic Design">Graphic Design</option>
                  <option value="Video Editing">Video Editing</option>
                  <option value="Videography">Videography</option>
                  <option value="Project Management">Project Management</option>
                  <option value="New Joiners / Candidates">New Joiners / Candidates</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                  Priority
                </label>
                <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className="field-input">
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                Objective / Notes
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add hiring count, compliance reminders, budget notes, or key milestones..."
                className="field-input"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button type="button" onClick={() => setStep(1)} className="btn-secondary">
                ← Back
              </button>
              <button type="button" onClick={() => setStep(3)} className="btn-primary px-5 py-2 text-[12.5px]">
                Review &amp; assign →
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Review, Checklist & Assign inside HR */}
        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">3. Review &amp; assign HR checklist</h3>

            <div className="grid gap-3 rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-4 text-[12.5px] sm:grid-cols-2">
              <div><strong className="text-[#556776]">Type:</strong> {selectedTemplate.title}</div>
              <div><strong className="text-[#556776]">Month:</strong> {formatMonthLong(month)}</div>
              <div><strong className="text-[#556776]">Title:</strong> {title}</div>
              <div><strong className="text-[#556776]">Scope:</strong> {scope}</div>
              <div><strong className="text-[#556776]">Window:</strong> {startDate} → {dueDate}</div>
              <div><strong className="text-[#556776]">Priority:</strong> <span className="uppercase font-bold">{priority}</span></div>
              {notes.trim() && (
                <div className="sm:col-span-2"><strong className="text-[#556776]">Notes:</strong> {notes}</div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-semibold text-[#3f5263]">
                Assign To (HR Juniors &amp; HR Team Only) <span className="text-rose-500">*</span>
              </label>
              <select value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} className="field-input max-w-md">
                {hrAssignees.map((u) => {
                  const isSelf = u.uid === user?.uid;
                  return (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} — {u.designation || ROLE_META[u.role].short}
                      {isSelf ? ' (Self)' : ' (HR Junior / Team)'}
                    </option>
                  );
                })}
              </select>
              {hrJuniors.length === 0 && (
                <p className="mt-2 max-w-xl rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11.5px] font-medium text-amber-900">
                  No HR Junior added yet. Go to <strong>Employees → + Add Employee → Department: Human Resource</strong> (e.g., Designation: <em>Jr. HR Executive</em>) — after adding, they will appear right here to assign tasks!
                </p>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-[#e3e9ee] bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#16232e]">
                  HR Action Checklist ({checklist.length} task{checklist.length === 1 ? '' : 's'})
                </span>
                <span className="text-[11px] text-[#738391]">Each item becomes a trackable HR Task</span>
              </div>
              <div className="space-y-1.5">
                {checklist.map((item, idx) => (
                  <div key={`${item}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-[#edf1f4] bg-[#fafbfc] px-3 py-1.5 text-xs text-[#2c3f4e]">
                    <span>{idx + 1}. {item}</span>
                    <button
                      type="button"
                      aria-label="Remove task"
                      onClick={() => removeChecklistItem(idx)}
                      className="rounded p-0.5 text-[#8c9aa6] hover:bg-rose-50 hover:text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addChecklistItem();
                    }
                  }}
                  placeholder="Add another HR task item..."
                  className="field-input text-xs"
                />
                <button type="button" onClick={addChecklistItem} className="btn-secondary shrink-0 px-3 text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={() => setStep(2)} className="btn-secondary">
                ← Edit details
              </button>
              <button type="button" disabled={busy || !assigneeUid} onClick={handleCreate} className="btn-success disabled:opacity-50">
                {busy ? 'Creating HR Tasks…' : `Create HR Project (${checklist.length || 1} Task${(checklist.length || 1) === 1 ? '' : 's'})`}
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Done */}
        {step === 4 && (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h3 className="text-base font-bold text-[#16232e]">HR Project Created!</h3>
            <p className="mx-auto max-w-md text-xs text-[#5e707f]">
              <strong>{title}</strong> ({createdCount} task{createdCount === 1 ? '' : 's'}) has been assigned to{' '}
              <strong>{assigneeUser?.displayName || 'HR Team'}</strong> inside the confidential HR Tasks workspace.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button type="button" onClick={onOpenHrTasks} className="btn-primary text-xs">
                Open HR Tasks →
              </button>
              <button type="button" onClick={resetWizard} className="btn-secondary text-xs">
                Create Another HR Project
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
