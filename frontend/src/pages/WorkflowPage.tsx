import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Lock,
  Maximize2,
  Plus,
  Send,
  ShieldAlert,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type WorkflowItem } from '../types';

type WorkflowQueueTab = 'my_queue' | 'sent' | 'completed' | 'all';

function isWorkflowOwnedByUser(wf: WorkflowItem, user: { uid: string; role: string } | null): boolean {
  if (!user || wf.stage === 'reported') return false;
  if (user.role === 'admin') return true;
  // If explicitly assigned to a specific user UID, strictly show ONLY to that user
  if (wf.assignedJuniorUid) {
    return wf.assignedJuniorUid === user.uid;
  }
  if (wf.currentOwnerRole === user.role) return true;
  if (wf.stage === 'creative_production' && wf.assignedCreativeJunior && user.role === wf.assignedCreativeJunior) {
    return true;
  }
  if (wf.stage === 'shooting' && user.role === 'jr_vg') {
    return true;
  }
  return false;
}

export function WorkflowPage() {
  const { user, users } = useAuth();
  const [items, setItems] = useState<WorkflowItem[]>([]);
  const userNameMap = new Map(users.map((u) => [u.uid, u.displayName]));
  const nameOf = (uid?: string, role?: WorkflowItem['currentOwnerRole']) =>
    (uid && userNameMap.get(uid)) || (role ? ROLE_META[role].label : 'Unknown');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  // Create form
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newClient, setNewClient] = useState('Lumina Skincare');
  const [newType, setNewType] = useState<WorkflowItem['contentType']>('Reel');
  const [newPlatform, setNewPlatform] = useState<WorkflowItem['platform']>('Instagram');
  const [newNotes, setNewNotes] = useState('');
  const [newDue, setNewDue] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  });

  // Per-card local action state
  const [comments, setComments] = useState<Record<string, string>>({});
  const [scripts, setScripts] = useState<Record<string, string>>({});
  const [creativeLeads, setCreativeLeads] = useState<Record<string, 'sr_ve' | 'sr_gd'>>({});
  const [creativeJuniors, setCreativeJuniors] = useState<Record<string, '' | 'jr_ve' | 'jr_gd'>>({});
  const [jrAssignees, setJrAssignees] = useState<Record<string, string>>({});
  const [publishUrls, setPublishUrls] = useState<Record<string, string>>({});
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [noteSheetId, setNoteSheetId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!noteSheetId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNoteSheetId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteSheetId]);
  const [queueTab, setQueueTab] = useState<WorkflowQueueTab>(() =>
    user?.role === 'admin' ? 'all' : 'my_queue'
  );

  useEffect(() => {
    if (user?.role === 'admin') {
      setQueueTab((prev) => (prev === 'my_queue' ? 'all' : prev));
    }
  }, [user?.role]);

  const loadWorkflows = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await api.workflows();
      setItems(res.workflows);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load workflows.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkflows();
    const unsub = subscribeTaskSync(() => {
      void loadWorkflows(true);
    });
    return () => {
      unsub();
    };
  }, [loadWorkflows]);

  const dmmOptions = useMemo(() => {
    return users
      .filter((u) => u.active && u.role !== 'client' && u.role !== 'hr_manager' && u.role !== 'admin')
      .sort((a, b) => {
        if (a.role === 'sr_dmm' && b.role !== 'sr_dmm') return -1;
        if (b.role === 'sr_dmm' && a.role !== 'sr_dmm') return 1;
        if (a.role === 'jr_dmm' && b.role !== 'jr_dmm') return -1;
        if (b.role === 'jr_dmm' && a.role !== 'jr_dmm') return 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [users]);

  const juniorOptions = useMemo(() => {
    const jrRoles = new Set(['jr_dmm', 'jr_gd', 'jr_ve', 'jr_vg']);
    const canCrossDept =
      user?.role === 'admin' || user?.role === 'sr_pm' || user?.role === 'sr_dmm' || user?.role === 'jr_dmm';
    const myDept = user?.departmentSlug || user?.department || '';
    const deptOf = (u: { role: string; departmentSlug?: string; department: string }) => {
      if (u.departmentSlug) return u.departmentSlug;
      if (u.role === 'sr_dmm' || u.role === 'jr_dmm') return 'social_media_marketing';
      if (u.role === 'sr_gd' || u.role === 'jr_gd') return 'graphic_design';
      if (u.role === 'sr_ve' || u.role === 'jr_ve') return 'video_editing';
      if (u.role === 'sr_vg' || u.role === 'jr_vg') return 'videography';
      return u.department;
    };
    const resolvedMyDept = user ? deptOf(user) : myDept;
    return users
      .filter((u) => {
        if (!u.active || !jrRoles.has(u.role)) return false;
        if (canCrossDept) return true;
        return deptOf(u) === resolvedMyDept;
      })
      .sort((a, b) => {
        if (a.role === 'jr_dmm' && b.role !== 'jr_dmm') return -1;
        if (b.role === 'jr_dmm' && a.role !== 'jr_dmm') return 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [users, user]);

  const myQueueItems = useMemo(
    () => items.filter((w) => isWorkflowOwnedByUser(w, user)),
    [items, user]
  );
  const sentItems = useMemo(
    () => items.filter((w) => w.stage !== 'reported' && !isWorkflowOwnedByUser(w, user)),
    [items, user]
  );
  const completedItems = useMemo(
    () => items.filter((w) => w.stage === 'reported'),
    [items]
  );
  const visibleItems = useMemo(() => {
    if (user?.role !== 'admin') return myQueueItems;
    if (queueTab === 'my_queue') return myQueueItems;
    if (queueTab === 'sent') return sentItems;
    if (queueTab === 'completed') return completedItems;
    return items;
  }, [user?.role, queueTab, myQueueItems, sentItems, completedItems, items]);

  if (user?.role === 'hr_manager') {
    return (
      <div className="card-surface p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Independent HR Workspace</h2>
        <p className="mt-1 text-sm text-slate-600">
          HR is separated from client content production workflows. Open <strong>HR (Isolated)</strong> to manage HR pillars.
        </p>
      </div>
    );
  }

  const runAction = async (id: string, payload: Record<string, unknown>, msg: string) => {
    setError('');
    setSuccess('');
    setBusyId(id);
    try {
      const res = await api.workflowAction(id, payload);
      setItems((prev) => prev.map((w) => (w.id === id ? res.workflow : w)));
      setComments((prev) => ({ ...prev, [id]: '' }));
      setSuccess(msg);
      broadcastTaskSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action blocked by workflow gate.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createWorkflow({
        title: newTitle.trim(),
        description: newDescription.trim(),
        clientName: newClient.trim(),
        contentType: newType,
        platform: newPlatform,
        strategyNotes: newNotes.trim(),
        dueDate: newDue,
      });
      setNewTitle('');
      setNewDescription('');
      setNewNotes('');
      setShowCreate(false);
      setSuccess('New workflow started at Stage 1 (Content Strategy — Sr. DMM).');
      await loadWorkflows(true);
      broadcastTaskSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workflow.');
    }
  };

  const canCreate = user && ['admin', 'sr_dmm', 'sr_pm'].includes(user.role);

  return (
    <div className="space-y-6">
      {/* Header & Rule Recap */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">
            15-Stage Content Production & Approval Workflow (Diagram 5)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Raw Footage → <strong>Sr. PM</strong> → Sr. VE / Sr. GD (Sr.→Jr.) · Client <strong>NO</strong> → Sr. PM · Client{' '}
            <strong>YES</strong> → Sr. PM → Sr. DMM → Jr. DMM · Publish is <strong>hard-locked</strong> until all 4 gates unlock.
          </p>
        </div>
        {canCreate && (
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary">
            <Plus className="h-4 w-4" />
            New Content Workflow
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Create Modal / Inline Form */}
      {showCreate && (
        <form onSubmit={handleCreateWorkflow} className="card-surface border-blue-200 bg-blue-50/40 p-5">
          <h3 className="mb-3 text-sm font-extrabold text-slate-900">Start New Content Workflow</h3>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="lg:col-span-2">
              <label htmlFor="wf-title" className="mb-1 block text-xs font-semibold text-slate-600">
                Deliverable Title
              </label>
              <input
                id="wf-title"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Monsoon Hydration Reel"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="wf-client" className="mb-1 block text-xs font-semibold text-slate-600">
                Client Name
              </label>
              <input
                id="wf-client"
                required
                value={newClient}
                onChange={(e) => setNewClient(e.target.value)}
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor="wf-due" className="mb-1 block text-xs font-semibold text-slate-600">
                Due Date
              </label>
              <input id="wf-due" type="date" required value={newDue} onChange={(e) => setNewDue(e.target.value)} className="field-input" />
            </div>
            <div>
              <label htmlFor="wf-type" className="mb-1 block text-xs font-semibold text-slate-600">
                Content Type
              </label>
              <select id="wf-type" value={newType} onChange={(e) => setNewType(e.target.value as WorkflowItem['contentType'])} className="field-input">
                <option value="Reel">Reel</option>
                <option value="Poster">Poster</option>
                <option value="Carousel">Carousel</option>
                <option value="Promo Video">Promo Video</option>
              </select>
            </div>
            <div>
              <label htmlFor="wf-platform" className="mb-1 block text-xs font-semibold text-slate-600">
                Platform
              </label>
              <select id="wf-platform" value={newPlatform} onChange={(e) => setNewPlatform(e.target.value as WorkflowItem['platform'])} className="field-input">
                <option value="Instagram">Instagram</option>
                <option value="Facebook">Facebook</option>
                <option value="YouTube">YouTube</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="wf-notes" className="mb-1 block text-xs font-semibold text-slate-600">
                Strategy Notes (Sr. DMM)
              </label>
              <input
                id="wf-notes"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Target audience, hook angle, CTA..."
                className="field-input"
              />
            </div>
            <div className="md:col-span-2 lg:col-span-4">
              <label htmlFor="wf-description" className="mb-1 block text-xs font-semibold text-slate-600">
                Description
              </label>
              <textarea
                id="wf-description"
                rows={2}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Describe deliverable requirements, references, goals, and key notes..."
                className="field-input"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Workflow
            </button>
          </div>
        </form>
      )}

      {/* Queue Header: non-Admin sees ONLY tasks assigned to them; Admin gets full oversight tabs */}
      {user?.role === 'admin' ? (
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'my_queue', label: 'My Queue (Action Needed)', count: myQueueItems.length },
              { key: 'sent', label: 'Sent / With Others', count: sentItems.length },
              { key: 'completed', label: 'Completed', count: completedItems.length },
              { key: 'all', label: 'All Workflows', count: items.length },
            ] as { key: WorkflowQueueTab; label: string; count: number }[]
          ).map((tab) => {
            const active = queueTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setQueueTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'border-[#2d4a63] bg-[#2d4a63] text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#2d4a63] bg-[#2d4a63] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm">
            <span>Assigned to Me</span>
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
              {myQueueItems.length}
            </span>
          </span>
        </div>
      )}

      {/* Workflow Cards */}
      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">Loading content pipeline...</div>
      ) : visibleItems.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm text-slate-500">
          {user?.role !== 'admin' || queueTab === 'my_queue'
            ? 'No tasks assigned to you right now. Tasks assigned to you will appear here automatically.'
            : queueTab === 'sent'
              ? 'No workflows currently waiting with other teams.'
              : queueTab === 'completed'
                ? 'No completed workflows yet.'
                : 'No workflows found.'}
        </div>
      ) : (
        <div className="space-y-5">
          {visibleItems.map((wf) => {
            const isMyTurn = isWorkflowOwnedByUser(wf, user);
            const selectedJrUid =
              jrAssignees[wf.id] ||
              wf.assignedJuniorUid ||
              juniorOptions[0]?.uid ||
              '';
            const selectedJrUser = juniorOptions.find((u) => u.uid === selectedJrUid) || null;
            const selectedDmmUid =
              jrAssignees[`dmm_${wf.id}`] ||
              dmmOptions[0]?.uid ||
              '';
            const selectedDmmUser = dmmOptions.find((u) => u.uid === selectedDmmUid) || null;
            const canActOnStage = user?.role === 'admin' || isMyTurn;
            const canDirectSubmitToPm = Boolean(
              user &&
                user.role !== 'client' &&
                user.role !== 'hr_manager' &&
                user.role !== 'sr_pm' &&
                wf.stage !== 'reported' &&
                wf.currentOwnerRole !== 'sr_pm' &&
                canActOnStage
            );
            const allLocksOpen =
              wf.internalApproved &&
              wf.clientApproved &&
              wf.pmPostClientAssigned &&
              wf.dmmPostClientAssigned;
            const comment = comments[wf.id] || '';
            const selectedLead = creativeLeads[wf.id] || wf.assignedCreativeLead || 'sr_ve';
            const selectedJr = creativeJuniors[wf.id] ?? wf.assignedCreativeJunior ?? '';

            return (
              <article key={wf.id} className="card-surface overflow-hidden">
                {/* Top Summary Row */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-slate-900">{wf.title}</h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        {wf.contentType} · {wf.platform}
                      </span>
                      {wf.revisionCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          Revisions: {wf.revisionCount}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span>Client: <strong className="text-slate-700">{wf.clientName}</strong></span>
                      <span>· Due: {wf.dueDate}</span>
                      <span>· Current Owner: <strong className="text-slate-700">{ROLE_META[wf.currentOwnerRole].label}</strong></span>
                      {wf.assignedJuniorName && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Assigned to: <strong>{wf.assignedJuniorName}</strong>
                        </span>
                      )}
                      {wf.history.length > 0 && (() => {
                        const firstEvt = wf.history[0];
                        const lastEvt = wf.history[wf.history.length - 1];
                        return (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#d6e2ec] bg-[#f4f8fb] px-2 py-0.5 text-[11px] font-semibold text-[#2d4a63]">
                              {(() => {
                                const actorName = nameOf(lastEvt.actorUid, lastEvt.actorRole);
                                const shortLabel = ROLE_META[lastEvt.actorRole].short;
                                const suffix = actorName.toLowerCase().includes(`(${shortLabel.toLowerCase()})`)
                                  ? ''
                                  : ` (${shortLabel})`;
                                return <>Assigned by: <strong>{actorName}</strong>{suffix}</>;
                              })()}
                            </span>
                            {firstEvt.actorUid !== lastEvt.actorUid && (
                              <span className="text-[11px] text-slate-400">
                                · Created by: {nameOf(firstEvt.actorUid, firstEvt.actorRole)}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RoleBadge role={wf.currentOwnerRole} />
                    <button
                      type="button"
                      onClick={() => setExpandedHistory((p) => ({ ...p, [wf.id]: !p[wf.id] }))}
                      className="btn-secondary py-1 text-xs"
                    >
                      <History className="h-3.5 w-3.5" />
                      History ({wf.history.length})
                    </button>
                  </div>
                </div>

                {/* Body Content */}
                {(() => {
                  const hasLeftContext = Boolean(wf.strategyNotes || wf.scriptText || wf.clientFeedback);
                  return (
                <div className={hasLeftContext ? 'grid gap-4 p-5 lg:grid-cols-3' : 'flex justify-end p-5'}>
                  {/* Left: Context */}
                  {hasLeftContext && (
                    <div className="space-y-3 lg:col-span-2">
                      {wf.strategyNotes && (
                        <div className="rounded-xl bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950">
                          <strong className="font-bold">Strategy:</strong> {wf.strategyNotes}
                        </div>
                      )}
                      {wf.scriptText && (
                        <div className="rounded-xl bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-950">
                          <strong className="font-bold">Script:</strong> {wf.scriptText}
                        </div>
                      )}
                      {wf.clientFeedback && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                          <strong className="font-bold">Latest Client Feedback (routed to Sr. PM):</strong> {wf.clientFeedback}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Stage Actions (centered when no left context) */}
                  <div className={`space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 ${hasLeftContext ? '' : 'w-full max-w-xl'}`}>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Stage Action Panel</div>

                    {!canActOnStage && wf.stage !== 'reported' ? (
                      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                        <div className="flex items-center gap-1.5 font-bold">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                          <span>With {ROLE_META[wf.currentOwnerRole].label}</span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-900/90">
                          This item has been submitted/handed off and is awaiting action from{' '}
                          <strong>{ROLE_META[wf.currentOwnerRole].label}</strong>. It is no longer in your pending queue.
                        </p>
                      </div>
                    ) : (
                      <>
                    <div className="relative">
                      <textarea
                        rows={2}
                        readOnly
                        value={comment}
                        onClick={() => setNoteSheetId(wf.id)}
                        onFocus={() => setNoteSheetId(wf.id)}
                        placeholder="Review comment / handoff note (click to open full sheet)..."
                        className="field-input cursor-text pr-9 text-xs transition hover:border-[#4e6c87]"
                      />
                      <button
                        type="button"
                        aria-label="Open full note sheet"
                        title="Open full note sheet"
                        onClick={() => setNoteSheetId(wf.id)}
                        className="absolute right-2 top-2 rounded-md p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-[#2d4a63]"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                      {comment.trim() && (
                        <button
                          type="button"
                          onClick={() => setNoteSheetId(wf.id)}
                          className="mt-1 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#4e6c87] hover:underline"
                        >
                          <FileText className="h-3 w-3" /> Edit full note sheet ({comment.trim().split(/\s+/).filter(Boolean).length} words)
                        </button>
                      )}
                    </div>

                    {/* Stage-specific controls */}
                    {wf.stage === 'strategy' && (
                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Select Junior to Assign
                        </label>
                        <select
                          value={selectedJrUid}
                          onChange={(e) => setJrAssignees((p) => ({ ...p, [wf.id]: e.target.value }))}
                          className="field-input text-xs"
                        >
                          {juniorOptions.length === 0 ? (
                            <option value="">No active Junior employees found</option>
                          ) : (
                            juniorOptions.map((jr) => (
                              <option key={jr.uid} value={jr.uid}>
                                {jr.displayName} ({ROLE_META[jr.role].short})
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={busyId === wf.id || (juniorOptions.length > 0 && !selectedJrUid)}
                          onClick={() =>
                            runAction(
                              wf.id,
                              {
                                action: 'assign_strategy_to_jr_dmm',
                                assigneeUid: selectedJrUid || undefined,
                                comment,
                              },
                              `Strategy assigned to ${selectedJrUser?.displayName || 'Jr. DMM'} — moved out of your queue.`
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          <Send className="h-3.5 w-3.5" /> Sr. DMM → Assign to{' '}
                          {selectedJrUser ? `${selectedJrUser.displayName} (${ROLE_META[selectedJrUser.role].short})` : 'Jr. DMM'}
                        </button>
                      </div>
                    )}

                    {wf.stage === 'scripting' && (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={scripts[wf.id] ?? wf.scriptText ?? ''}
                          onChange={(e) => setScripts((p) => ({ ...p, [wf.id]: e.target.value }))}
                          placeholder="Paste script & caption copy..."
                          className="field-input text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() =>
                            runAction(
                              wf.id,
                              { action: 'submit_script', scriptText: scripts[wf.id] ?? wf.scriptText, comment },
                              'Script submitted to Sr. PM.'
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          Submit Script to Sr. PM
                        </button>
                      </div>
                    )}

                    {wf.stage === 'pm_requirements' && (
                      <button
                        type="button"
                        disabled={busyId === wf.id}
                        onClick={() => runAction(wf.id, { action: 'approve_requirements', comment }, 'Production requirements approved → Jr. PM.')}
                        className="btn-primary w-full text-xs"
                      >
                        Approve Requirements → Jr. PM
                      </button>
                    )}

                    {wf.stage === 'production_coord' && (
                      <button
                        type="button"
                        disabled={busyId === wf.id}
                        onClick={() => runAction(wf.id, { action: 'start_shoot', comment }, 'Shoot assigned to Sr./Jr. Videographer.')}
                        className="btn-primary w-full text-xs"
                      >
                        Dispatch Shoot (Videographer)
                      </button>
                    )}

                    {wf.stage === 'shooting' && (
                      <button
                        type="button"
                        disabled={busyId === wf.id}
                        onClick={() => runAction(wf.id, { action: 'upload_raw_to_sr_pm', comment }, 'Raw footage sent to Sr. Project Manager.')}
                        className="btn-primary w-full text-xs"
                      >
                        Send Raw Footage → Sr. PM
                      </button>
                    )}

                    {wf.stage === 'raw_footage_review' && (
                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-600">Select Creative Lead (Sr. PM)</label>
                        <select
                          value={selectedLead}
                          onChange={(e) => setCreativeLeads((p) => ({ ...p, [wf.id]: e.target.value as 'sr_ve' | 'sr_gd' }))}
                          className="field-input text-xs"
                        >
                          <option value="sr_ve">Sr. Video Editor</option>
                          <option value="sr_gd">Sr. Graphic Designer</option>
                        </select>
                        <select
                          value={selectedJr}
                          onChange={(e) => setCreativeJuniors((p) => ({ ...p, [wf.id]: e.target.value as '' | 'jr_ve' | 'jr_gd' }))}
                          className="field-input text-xs"
                        >
                          <option value="">No Junior Delegation</option>
                          <option value="jr_ve">Delegate to Jr. Video Editor</option>
                          <option value="jr_gd">Delegate to Jr. Graphic Designer</option>
                        </select>
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() =>
                            runAction(
                              wf.id,
                              {
                                action: 'assign_creative_lead',
                                creativeLead: selectedLead,
                                creativeJunior: selectedJr || null,
                                comment,
                              },
                              'Assigned to Creative Lead for production/rework.'
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          Assign to Sr. VE / Sr. GD
                        </button>
                      </div>
                    )}

                    {wf.stage === 'creative_production' && (
                      <button
                        type="button"
                        disabled={busyId === wf.id}
                        onClick={() => runAction(wf.id, { action: 'submit_creative_draft', comment }, 'Draft sent for 1st-Level Review (Jr. PM).')}
                        className="btn-primary w-full text-xs"
                      >
                        Submit Draft → 1st Review (Jr. PM)
                      </button>
                    )}

                    {wf.stage === 'first_review' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'first_review_approve', comment }, '1st Review approved → Sr. PM.')}
                          className="btn-success text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> YES
                        </button>
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'first_review_reject', comment }, 'Returned to Creative Team for revision.')}
                          className="btn-danger text-xs"
                        >
                          <XCircle className="h-3.5 w-3.5" /> NO (Revise)
                        </button>
                      </div>
                    )}

                    {wf.stage === 'second_review' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'second_review_approve', comment }, '2nd Review approved → Sent to Client.')}
                          className="btn-success text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> YES (Client)
                        </button>
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'second_review_reject', comment }, 'Returned to Creative Team for revision.')}
                          className="btn-danger text-xs"
                        >
                          <XCircle className="h-3.5 w-3.5" /> NO (Revise)
                        </button>
                      </div>
                    )}

                    {wf.stage === 'client_review' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'client_approve', comment }, 'Client approved → Routed to Sr. PM!')}
                          className="btn-success text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() => runAction(wf.id, { action: 'client_reject', comment }, 'Client revisions → Routed to Sr. PM!')}
                          className="btn-danger text-xs"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Revise (Sr.PM)
                        </button>
                      </div>
                    )}

                    {wf.stage === 'post_client_pm_handoff' && (
                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Select Employee to Assign
                        </label>
                        <select
                          value={selectedDmmUid}
                          onChange={(e) => setJrAssignees((p) => ({ ...p, [`dmm_${wf.id}`]: e.target.value }))}
                          className="field-input text-xs"
                        >
                          {dmmOptions.length === 0 ? (
                            <option value="">No active employees found</option>
                          ) : (
                            dmmOptions.map((u) => (
                              <option key={u.uid} value={u.uid}>
                                {u.displayName} ({ROLE_META[u.role].short})
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={busyId === wf.id || (dmmOptions.length > 0 && !selectedDmmUid)}
                          onClick={() =>
                            runAction(
                              wf.id,
                              {
                                action: 'pm_assign_to_sr_dmm',
                                assigneeUid: selectedDmmUid || undefined,
                                comment,
                              },
                              `Sr. PM assigned approved item to ${selectedDmmUser?.displayName || 'Sr. DMM'} — moved out of your queue.`
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          <Send className="h-3.5 w-3.5" /> Sr. PM → Assign to{' '}
                          {selectedDmmUser ? `${selectedDmmUser.displayName} (${ROLE_META[selectedDmmUser.role].short})` : 'Sr. DMM'}
                        </button>
                      </div>
                    )}

                    {wf.stage === 'post_client_dmm_handoff' && (
                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Select Junior to Assign
                        </label>
                        <select
                          value={selectedJrUid}
                          onChange={(e) => setJrAssignees((p) => ({ ...p, [wf.id]: e.target.value }))}
                          className="field-input text-xs"
                        >
                          {juniorOptions.length === 0 ? (
                            <option value="">No active Junior employees found</option>
                          ) : (
                            juniorOptions.map((jr) => (
                              <option key={jr.uid} value={jr.uid}>
                                {jr.displayName} ({ROLE_META[jr.role].short})
                              </option>
                            ))
                          )}
                        </select>
                        <button
                          type="button"
                          disabled={busyId === wf.id || (juniorOptions.length > 0 && !selectedJrUid)}
                          onClick={() =>
                            runAction(
                              wf.id,
                              {
                                action: 'dmm_assign_to_jr_dmm',
                                assigneeUid: selectedJrUid || undefined,
                                comment,
                              },
                              `Assigned publishing task to ${selectedJrUser?.displayName || 'Jr. DMM'} — Lock Open!`
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          <Send className="h-3.5 w-3.5" /> Sr. DMM → Assign to{' '}
                          {selectedJrUser ? `${selectedJrUser.displayName} (${ROLE_META[selectedJrUser.role].short})` : 'Jr. DMM'}
                        </button>
                      </div>
                    )}

                    {wf.stage === 'ready_to_publish' && (
                      <div className="space-y-2">
                        <input
                          type="url"
                          value={publishUrls[wf.id] || ''}
                          onChange={(e) => setPublishUrls((p) => ({ ...p, [wf.id]: e.target.value }))}
                          placeholder="https://instagram.com/reel/..."
                          className="field-input text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyId === wf.id || !allLocksOpen}
                          onClick={() =>
                            runAction(
                              wf.id,
                              { action: 'publish_content', publishedUrl: publishUrls[wf.id] || '' },
                              'Published & logged successfully!'
                            )
                          }
                          className="btn-success w-full text-xs"
                        >
                          {allLocksOpen ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                          {allLocksOpen ? 'Publish Approved Content' : 'Publish Locked'}
                        </button>
                      </div>
                    )}

                    {wf.stage === 'published' && (
                      <div className="space-y-2">
                        <div className="truncate text-xs text-emerald-700 font-semibold">
                          Live: {wf.publishedUrl}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === wf.id}
                          onClick={() =>
                            runAction(
                              wf.id,
                              { action: 'generate_report', comment },
                              'Performance Report generated — Workflow complete!'
                            )
                          }
                          className="btn-primary w-full text-xs"
                        >
                          Generate Performance Report
                        </button>
                      </div>
                    )}

                    {wf.stage === 'reported' && (
                      <div className="rounded-lg bg-emerald-50 p-2.5 text-center text-xs font-bold text-emerald-800">
                        Workflow Complete (END)
                      </div>
                    )}

                    {/* Direct Employee Quick Actions: Submit to PM (all internal), Approve -> PM (PM / Admin ONLY) */}
                    {canDirectSubmitToPm && (() => {
                      const canApproveToPm = Boolean(user && ['sr_pm', 'jr_pm', 'admin'].includes(user.role));
                      return (
                        <div className="space-y-2 border-t border-slate-200 pt-3">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Direct to Project Manager
                          </div>
                          <div className={canApproveToPm ? 'grid grid-cols-2 gap-2' : ''}>
                            <button
                              type="button"
                              disabled={busyId === wf.id}
                              onClick={() =>
                                runAction(
                                  wf.id,
                                  { action: 'employee_submit_to_pm', comment },
                                  'Submitted to Sr. Project Manager — moved out of your queue.'
                                )
                              }
                              className={`btn-secondary justify-center px-2.5 py-1.5 text-[11px] ${canApproveToPm ? '' : 'w-full'}`}
                            >
                              <Send className="h-3 w-3" /> Submit to PM
                            </button>
                            {canApproveToPm && (
                              <button
                                type="button"
                                disabled={busyId === wf.id}
                                onClick={() =>
                                  runAction(
                                    wf.id,
                                    { action: 'employee_self_approve', comment },
                                    'Approved & sent to Sr. Project Manager — moved out of your queue.'
                                  )
                                }
                                className="btn-success justify-center px-2.5 py-1.5 text-[11px]"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Approve → PM
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                      </>
                    )}
                  </div>
                </div>
                  );
                })()}

                {/* Expandable Event History */}
                {expandedHistory[wf.id] && (
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3">
                    <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Audit Event Timeline</div>
                    <ol className="space-y-1.5 text-xs">
                      {wf.history.map((evt) => (
                        <li key={evt.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-1.5 border border-slate-200/70">
                          <RoleBadge role={evt.actorRole} />
                          <span className="font-bold text-[#2d4a63]">{nameOf(evt.actorUid, evt.actorRole)}</span>
                          <span className="text-slate-400">—</span>
                          <span className="font-semibold text-slate-800">{evt.action}</span>
                          {evt.decision && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                evt.decision === 'YES' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {evt.decision}
                            </span>
                          )}
                          {evt.comment && <span className="italic text-slate-500">"{evt.comment}"</span>}
                          <span className="ml-auto text-[10px] text-slate-400">
                            {new Date(evt.timestamp).toLocaleString()}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Full-Page Document Sheet Modal for Review Comment / Handoff Note */}
      {noteSheetId && (() => {
        const sheetWf = items.find((w) => w.id === noteSheetId);
        if (!sheetWf) return null;
        const sheetText = comments[sheetWf.id] || '';
        const wordCount = sheetText.trim() ? sheetText.trim().split(/\s+/).length : 0;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-[2px] sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Review comment note sheet"
            onClick={(e) => {
              if (e.target === e.currentTarget) setNoteSheetId(null);
            }}
          >
            <div className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
              {/* Sheet Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-[#fafbfc] px-6 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e8f0f6] text-[#2d4a63]">
                    <FileText className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-bold text-[#16232e]">
                      {sheetWf.title} — Note Sheet
                    </h3>
                    <p className="truncate text-[11.5px] text-slate-500">
                      {sheetWf.clientName} · {sheetWf.contentType} · {sheetWf.platform} · Review comment / handoff note
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close note sheet"
                  onClick={() => setNoteSheetId(null)}
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Paper Sheet Writing Area */}
              <div className="flex-1 overflow-y-auto bg-[#f1f5f9] p-4 sm:p-7">
                <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col rounded-xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-9">
                  <div className="mb-4 border-b border-dashed border-slate-200 pb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Review Comment / Handoff Note
                  </div>
                  <textarea
                    autoFocus
                    value={sheetText}
                    onChange={(e) => setComments((p) => ({ ...p, [sheetWf.id]: e.target.value }))}
                    placeholder="Write your detailed review comment, script notes, revision instructions, or handoff note here..."
                    className="min-h-[380px] w-full flex-1 resize-none border-0 bg-transparent text-[14.5px] leading-[1.75] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-0"
                  />
                </div>
              </div>

              {/* Sheet Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3">
                <div className="text-[11.5px] font-medium text-slate-500">
                  {wordCount} {wordCount === 1 ? 'word' : 'words'} · {sheetText.length} characters · Auto-saved to panel
                </div>
                <div className="flex items-center gap-2">
                  {sheetText && (
                    <button
                      type="button"
                      onClick={() => setComments((p) => ({ ...p, [sheetWf.id]: '' }))}
                      className="btn-secondary px-3 py-1.5 text-xs text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNoteSheetId(null)}
                    className="btn-primary px-4 py-1.5 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Save &amp; Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
