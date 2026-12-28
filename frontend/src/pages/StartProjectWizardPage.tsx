import { AlertCircle, CheckCircle2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { PageKey } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type ClientRecord, type WorkflowItem } from '../types';

const STEPS = [
  { num: 1, label: 'Client' },
  { num: 2, label: 'Cycle details' },
  { num: 3, label: 'Review & create' },
  { num: 4, label: 'First task' },
];

export function StartProjectWizardPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  const { users } = useAuth();
  const [step, setStep] = useState(1);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [selectedClient, setSelectedClient] = useState('');
  const [title, setTitle] = useState('');
  const [contentType, setContentType] = useState<WorkflowItem['contentType']>('Reel');
  const [platform, setPlatform] = useState<WorkflowItem['platform']>('Instagram');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [strategyNotes, setStrategyNotes] = useState('');
  const [createdWf, setCreatedWf] = useState<WorkflowItem | null>(null);
  const [taskTitle, setTaskTitle] = useState('Floor Plan & Hook Script');
  const [assigneeUid, setAssigneeUid] = useState('u_jr_dmm');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    api
      .clients()
      .then((r) => setClients(r.clients.filter((c) => c.status === 'Active')))
      .catch(() => {});
  }, []);

  const handleCreateCycle = async () => {
    setError('');
    try {
      const res = await api.createWorkflow({
        title: title.trim() || `${selectedClient} Monthly Cycle`,
        clientName: selectedClient,
        contentType,
        platform,
        strategyNotes: strategyNotes.trim(),
        dueDate,
      });
      setCreatedWf(res.workflow);
      setStep(4);
      setSuccess(`Project cycle "${res.workflow.title}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create project cycle.');
    }
  };

  const handleCreateFirstTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createTask({
        title: taskTitle.trim(),
        description: `Initial task for ${selectedClient} (${createdWf?.title || title})`,
        assigneeUid,
        priority: 'high',
        dueDate,
        workflowId: createdWf?.id || null,
      });
      setSuccess('First task assigned! Opening Project Progress…');
      setTimeout(() => onNavigate('workflow'), 800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Task assignment blocked.');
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

      {/* 4 Step Pills matching screenshot */}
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
                className={`flex h-4.5 w-4.5 h-[18px] w-[18px] items-center justify-center rounded-full text-[10px] font-bold ${
                  active ? 'bg-[#334e66] text-white' : done ? 'bg-[#177045] text-white' : 'bg-[#e3e9ee] text-[#6d7f8e]'
                }`}
              >
                {s.num}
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
            <p className="text-[11.5px] text-[#738391]">
              New client?{' '}
              <button type="button" onClick={() => onNavigate('clients')} className="font-semibold text-[#334e66] underline">
                Add a client
              </button>{' '}
              — it opens the usual client form; then return here to start the cycle.
            </p>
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
            <h3 className="text-[14.5px] font-bold text-[#16232e]">2. Cycle details</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Cycle / Deliverable Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`e.g., ${selectedClient} — Q1 Launch Reels`}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Content Type</label>
                <select value={contentType} onChange={(e) => setContentType(e.target.value as WorkflowItem['contentType'])} className="field-input">
                  <option value="Reel">Reel</option>
                  <option value="Poster">Poster</option>
                  <option value="Carousel">Carousel</option>
                  <option value="Promo Video">Promo Video</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Platform</label>
                <select value={platform} onChange={(e) => setPlatform(e.target.value as WorkflowItem['platform'])} className="field-input">
                  <option value="Instagram">Instagram</option>
                  <option value="Facebook">Facebook</option>
                  <option value="YouTube">YouTube</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Target Due Date</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Strategy Notes</label>
                <input value={strategyNotes} onChange={(e) => setStrategyNotes(e.target.value)} placeholder="Monthly deliverables / hooks" className="field-input" />
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="btn-secondary">← Back</button>
              <button type="button" onClick={() => setStep(3)} className="btn-primary">Review &amp; create →</button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">3. Review &amp; create</h3>
            <div className="rounded-xl border border-[#e8edf1] bg-[#fafbfc] p-4 text-[12.5px] space-y-1.5">
              <div><strong className="text-[#556776]">Client:</strong> {selectedClient}</div>
              <div><strong className="text-[#556776]">Title:</strong> {title || `${selectedClient} Monthly Cycle`}</div>
              <div><strong className="text-[#556776]">Format:</strong> {contentType} · {platform}</div>
              <div><strong className="text-[#556776]">Target Due:</strong> {dueDate}</div>
              {strategyNotes && <div><strong className="text-[#556776]">Notes:</strong> {strategyNotes}</div>}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(2)} className="btn-secondary">← Edit details</button>
              <button type="button" onClick={handleCreateCycle} className="btn-success">Create Project Cycle</button>
            </div>
          </div>
        )}

        {step === 4 && (
          <form onSubmit={handleCreateFirstTask} className="space-y-4">
            <h3 className="text-[14.5px] font-bold text-[#16232e]">4. Assign the first task</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Task Title</label>
                <input required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Assign To</label>
                <select value={assigneeUid} onChange={(e) => setAssigneeUid(e.target.value)} className="field-input">
                  {users.filter((u) => u.role !== 'client' && u.department !== 'hr').map((u) => (
                    <option key={u.uid} value={u.uid}>{ROLE_META[u.role].short} — {u.displayName}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => onNavigate('workflow')} className="btn-secondary">Skip to Project Progress</button>
              <button type="submit" className="btn-primary">Assign First Task</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
