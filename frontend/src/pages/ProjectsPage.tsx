import {
  AlertCircle,
  Calendar,
  Edit3,
  Eye,
  Film,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { useAuth } from '../context/AuthContext';
import {
  type ClientRecord,
  type ProjectsDashboardCounts,
  type ProjectStatus,
  type ProjectSummaryView,
  type TaskPriority,
} from '../types';
import { ProjectDetailsPage, PROJECT_STATUS_META, type ProjectDetailTab } from './ProjectDetailsPage';

function addDaysLocal(dateKey: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function ProjectsPage({
  onAssignTaskForProject,
}: {
  onAssignTaskForProject: (projectId: string) => void;
}) {
  const { user, users } = useAuth();
  const [projects, setProjects] = useState<ProjectSummaryView[]>([]);
  const [counts, setCounts] = useState<ProjectsDashboardCounts | null>(null);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');

  const [selectedProject, setSelectedProject] = useState<{ id: string; tab: ProjectDetailTab } | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProj, setEditingProj] = useState<ProjectSummaryView | null>(null);
  const [name, setName] = useState('');
  const [clientName, setClientName] = useState('');
  const [customClientMode, setCustomClientMode] = useState(false);
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationDaysStr, setDurationDaysStr] = useState('15');
  const [totalReelsStr, setTotalReelsStr] = useState('9');
  const [totalPostsStr, setTotalPostsStr] = useState('0');
  const [srPmUid, setSrPmUid] = useState('');
  const [jrPmUid, setJrPmUid] = useState('');
  const [dmmUid, setDmmUid] = useState('');
  const [veUid, setVeUid] = useState('');
  const [gdUid, setGdUid] = useState('');
  const [vgUid, setVgUid] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const canCreateOrEdit = user?.role === 'admin' || user?.role === 'sr_pm' || user?.role === 'jr_pm';
  const canEditProject = (p: ProjectSummaryView) =>
    user?.role === 'admin' ||
    user?.role === 'sr_pm' ||
    (user?.role === 'jr_pm' && (p.createdByUid === user.uid || p.assignedJrPmUid === user.uid));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([
        api.projects.list(),
        api.clients().catch(() => ({ clients: [] as ClientRecord[] })),
      ]);
      setProjects(pRes.projects);
      setCounts(pRes.counts);
      setClients(cRes.clients.filter((c) => c.status === 'Active'));
      setError('');
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : 'Unable to load projects.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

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

  const roleUsers = useMemo(() => {
    const active = users.filter((u) => u.active && u.role !== 'client' && u.role !== 'admin' && u.role !== 'hr_manager' && u.department !== 'hr' && u.departmentSlug !== 'hr');
    const slugOf = (u: { departmentSlug?: string; department?: string }) => (u.departmentSlug || u.department || '').toLowerCase();
    const desigOf = (u: { designation?: string }) => (u.designation || '').toLowerCase();
    return {
      all: active,
      srPm: active.filter((u) => u.role === 'sr_pm'),
      jrPm: active.filter((u) => u.role === 'jr_pm'),
      dmm: active.filter((u) => u.role === 'sr_dmm' || u.role === 'jr_dmm' || slugOf(u).includes('marketing') || slugOf(u).includes('dmm')),
      ve: active.filter((u) => u.role === 'sr_ve' || u.role === 'jr_ve' || slugOf(u).includes('video_edit') || slugOf(u).includes('editor') || desigOf(u).includes('editor')),
      gd: active.filter((u) => u.role === 'sr_gd' || u.role === 'jr_gd' || slugOf(u).includes('graphic') || slugOf(u).includes('design') || desigOf(u).includes('design')),
      vg: active.filter((u) => u.role === 'sr_vg' || u.role === 'jr_vg' || slugOf(u).includes('videograph') || slugOf(u).includes('shoot') || desigOf(u).includes('videograph')),
    };
  }, [users]);

  const parsedDuration = Math.floor(Number(durationDaysStr));
  const validDuration = durationDaysStr.trim() !== '' && Number.isFinite(parsedDuration) && parsedDuration >= 1 ? Math.min(365, parsedDuration) : 0;
  const autoDeadline = validDuration >= 1 ? addDaysLocal(startDate, validDuration - 1) : '';
  const autoFirstPublish = autoDeadline ? addDaysLocal(autoDeadline, 1) : '';

  const clientOptions = useMemo(() => {
    const names = new Set(clients.map((c) => c.name.trim()).filter(Boolean));
    if (editingProj?.clientName?.trim()) names.add(editingProj.clientName.trim());
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [clients, editingProj]);

  const openCreateModal = () => {
    setEditingProj(null);
    setName('');
    setClientName('');
    setCustomClientMode(false);
    setDescription('');
    setStartDate(new Date().toISOString().slice(0, 10));
    setDurationDaysStr('15');
    setTotalReelsStr('9');
    setTotalPostsStr('0');
    setSrPmUid('');
    setJrPmUid('');
    setDmmUid('');
    setVeUid('');
    setGdUid('');
    setVgUid('');
    setPriority('medium');
    setStatus('active');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (p: ProjectSummaryView) => {
    setEditingProj(p);
    setName(p.name);
    setClientName(p.clientName);
    setCustomClientMode(false);
    setDescription(p.description || '');
    setStartDate(p.startDate);
    setDurationDaysStr(String(p.productionDurationDays));
    setTotalReelsStr(String(p.reelCount !== undefined ? p.reelCount : p.totalReels));
    setTotalPostsStr(String(p.postCount ?? 0));
    setSrPmUid(p.assignedSrPmUid || '');
    setJrPmUid(p.assignedJrPmUid || '');
    setDmmUid(p.assignedDmmUid || '');
    setVeUid(p.assignedVeUid || '');
    setGdUid(p.assignedGdUid || '');
    setVgUid(p.assignedVgUid || '');
    setPriority(p.priority);
    setStatus(['completed', 'manually_completed'].includes(p.status) ? 'active' : p.status);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim() || !clientName.trim()) {
      setFormError('Project Name and Client Name are required.');
      return;
    }
    const durVal = Math.floor(Number(durationDaysStr));
    const reelsVal = totalReelsStr.trim() === '' ? 0 : Math.floor(Number(totalReelsStr));
    const postsVal = totalPostsStr.trim() === '' ? 0 : Math.floor(Number(totalPostsStr));
    const totalDeliverables = reelsVal + postsVal;
    if (!Number.isFinite(durVal) || durVal < 1 || durVal > 365) {
      setFormError('Production Duration must be between 1 and 365 days.');
      return;
    }
    if (!Number.isFinite(reelsVal) || reelsVal < 0 || !Number.isFinite(postsVal) || postsVal < 0) {
      setFormError('Reels and Posts cannot be negative.');
      return;
    }
    if (totalDeliverables < 1 || totalDeliverables > 100) {
      setFormError('Total Reels + Posts must be between 1 and 100.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        clientName: clientName.trim(),
        description: description.trim(),
        startDate,
        productionDurationDays: durVal,
        totalReels: totalDeliverables,
        reelCount: reelsVal,
        postCount: postsVal,
        assignedSrPmUid: editingProj ? srPmUid || null : null,
        assignedJrPmUid: editingProj ? jrPmUid || null : null,
        assignedDmmUid: editingProj ? dmmUid || null : null,
        assignedVeUid: editingProj ? veUid || null : null,
        assignedGdUid: editingProj ? gdUid || null : null,
        assignedVgUid: editingProj ? vgUid || null : null,
        priority: editingProj ? priority : ('medium' as TaskPriority),
        status: editingProj ? status : ('active' as ProjectStatus),
      };
      if (editingProj) {
        await api.projects.update(editingProj.id, payload);
      } else {
        await api.projects.create(payload);
      }
      setModalOpen(false);
      broadcastTaskSync();
      await load(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProject = async (p: ProjectSummaryView) => {
    if (!canEditProject(p)) return;
    const confirmed = window.confirm(
      `Delete project "${p.name}" (${p.id})?\n\nThis will remove the project and its reel/post tracking entries (and clear its scheduled upload dates from Calendar). Existing employee tasks stay preserved.`
    );
    if (!confirmed) return;
    setDeletingId(p.id);
    setError('');
    try {
      await api.projects.remove(p.id);
      setProjects((prev) => prev.filter((x) => x.id !== p.id));
      broadcastTaskSync();
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.');
    } finally {
      setDeletingId(null);
    }
  };

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !p.name.toLowerCase().includes(q) &&
          !p.clientName.toLowerCase().includes(q) &&
          !p.id.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [projects, statusFilter, search]);

  if (selectedProject) {
    return (
      <ProjectDetailsPage
        projectId={selectedProject.id}
        initialTab={selectedProject.tab}
        onBack={() => {
          setSelectedProject(null);
          void load(true);
        }}
        onAssignTaskForProject={onAssignTaskForProject}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + + Create New Project Button */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-[16px] font-bold text-[#16232e]">Projects &amp; 15-Day Production Tracker</h2>
          <p className="mt-0.5 text-xs text-[#738391]">
            Standard 15-day production cycle with reel-wise tracking, mandatory delay alerts, DMM upload Done, and automatic/manual closure.
          </p>
        </div>
        {canCreateOrEdit && (
          <button type="button" onClick={openCreateModal} className="btn-primary text-xs font-bold">
            <Plus className="h-4 w-4" /> + Create New Project
          </button>
        )}
      </div>

      {/* 8 Summary Cards */}
      {counts && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {([
            ['Total Projects', counts.totalProjects, 'text-[#16232e]', 'all'],
            ['Active', counts.activeProjects, 'text-[#1967d2]', 'active'],
            ['In Production', counts.inProduction, 'text-[#2e5a88]', 'in_production'],
            ['Prod. Ready', counts.productionReady, 'text-[#0f766e]', 'production_ready'],
            ['Publishing', counts.publishing, 'text-[#7627bb]', 'publishing'],
            ['Completed', counts.completed, 'text-emerald-700', 'completed'],
            ['Manually Closed', counts.manuallyCompleted, 'text-amber-800', 'manually_completed'],
            ['Delayed', counts.delayedProjects, 'text-rose-700', 'delayed'],
          ] as const).map(([label, val, cls, filterKey]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatusFilter(filterKey as 'all' | ProjectStatus)}
              className={`card-surface p-3.5 text-left transition hover:border-[#4e6c87] ${
                statusFilter === filterKey ? 'ring-2 ring-[#4e6c87]/35' : ''
              }`}
            >
              <div className={`text-xl font-black ${cls}`}>{val}</div>
              <div className="mt-1 text-[10.5px] font-semibold text-[#6d7f8e]">{label}</div>
            </button>
          ))}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8797a5]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by project name, client, or Project ID..."
            className="field-input pl-8 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All Statuses</option>
          {Object.entries(PROJECT_STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {/* Project Cards Grid */}
      {loading ? (
        <div className="card-surface p-10 text-center text-xs text-[#738391]">Loading projects…</div>
      ) : filtered.length === 0 ? (
        <div className="card-surface p-10 text-center text-xs text-[#738391]">
          No projects found. {canCreateOrEdit && 'Click "+ Create New Project" to start your first 15-day production cycle.'}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((p) => {
            const st = PROJECT_STATUS_META[p.status];
            const isClosed = p.status === 'completed' || p.status === 'manually_completed';
            return (
              <div key={p.id} className="card-surface flex flex-col justify-between p-5">
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-[15px] font-bold text-[#16232e]">{p.name}</h3>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[#738391]">
                        {p.clientName} · <span className="font-mono font-semibold text-[#4e6c87]">{p.id}</span>
                      </div>
                    </div>
                    <span className="rounded-md bg-[#eef2f6] px-2 py-0.5 text-[10px] font-bold uppercase text-[#334656]">
                      {p.priority}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[#fafbfc] p-3 text-[11px] sm:grid-cols-4">
                    <div><span className="block text-[#738391]">Start Date</span><strong>{p.startDate}</strong></div>
                    <div><span className="block text-[#738391]">Prod. Deadline</span><strong className={p.stats.isOverdue ? 'text-rose-700' : ''}>{p.productionDeadline}</strong></div>
                    <div><span className="block text-[#738391]">1st Publish</span><strong className="text-[#157547]">{p.firstPublishingDate}</strong></div>
                    <div><span className="block text-[#738391]">Assigned PM</span><strong className="truncate block">{p.assignedSrPmName || 'Unassigned'}</strong></div>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-2 text-center text-[11px]">
                    <div className="rounded-lg bg-[#f4f7f9] py-1.5">
                      <div className="text-[10px] text-[#738391]">Total</div>
                      <strong>{p.stats.totalReels}</strong>
                      {p.postCount ? (
                        <div className="text-[9.5px] font-semibold text-[#556776]">
                          {p.reelCount ?? Math.max(0, p.totalReels - p.postCount)}R + {p.postCount}P
                        </div>
                      ) : null}
                    </div>
                    <div className="rounded-lg bg-emerald-50 py-1.5"><div className="text-[10px] text-emerald-700">Done</div><strong className="text-emerald-800">{p.stats.completedReels}</strong></div>
                    <div className="rounded-lg bg-amber-50 py-1.5"><div className="text-[10px] text-amber-800">Pending</div><strong className="text-amber-900">{p.stats.pendingReels}</strong></div>
                    <div className="rounded-lg bg-rose-50 py-1.5"><div className="text-[10px] text-rose-700">Delayed</div><strong className="text-rose-800">{p.stats.delayedReels}</strong></div>
                  </div>

                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[10.5px] font-semibold text-[#556776]">
                      <span>Progress: {p.stats.productionProgressPct}% Ready · {p.stats.uploadProgressPct}% Uploaded</span>
                      <span>{isClosed ? 'Closed' : `${p.stats.remainingDays}d left`}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#e8edf1]">
                      <div
                        className={`h-full rounded-full ${p.status === 'delayed' ? 'bg-rose-500' : isClosed ? 'bg-emerald-500' : 'bg-[#1a73e8]'}`}
                        style={{ width: `${Math.max(p.stats.uploadProgressPct, p.stats.productionProgressPct)}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Exact 5 Project Card Buttons */}
                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#edf1f4] pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedProject({ id: p.id, tab: 'overview' })}
                    className="btn-primary py-1.5 text-[11px]"
                  >
                    <Eye className="h-3 w-3" /> View Details
                  </button>
                  {canEditProject(p) && (
                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      className="btn-secondary py-1.5 text-[11px]"
                    >
                      <Edit3 className="h-3 w-3" /> Edit Project
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedProject({ id: p.id, tab: 'reels' })}
                    className="btn-secondary py-1.5 text-[11px]"
                  >
                    <Film className="h-3 w-3" /> View Production
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedProject({ id: p.id, tab: 'timeline' })}
                    className="btn-secondary py-1.5 text-[11px]"
                  >
                    <Calendar className="h-3 w-3" /> View Timeline
                  </button>
                  {canEditProject(p) && (
                    <button
                      type="button"
                      disabled={deletingId === p.id}
                      onClick={() => void handleDeleteProject(p)}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      {deletingId === p.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT PROJECT MODAL */}
      {modalOpen && canCreateOrEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4" onClick={() => setModalOpen(false)}>
          <form
            onSubmit={handleSave}
            className="card-surface max-h-[92vh] w-full max-w-2xl space-y-3 overflow-y-auto p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="text-[15px] font-bold text-[#16232e]">
                  {editingProj ? `Edit Project (${editingProj.id})` : 'Create New Project'}
                </h3>
                <p className="text-[11px] text-[#738391]">
                  {editingProj
                    ? 'Update project details, timeline, or assigned team members.'
                    : 'Standard 15-day production cycle with auto-calculated dates & reel tracker. Assign team members & tasks after creating the project.'}
                </p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)}><X className="h-4 w-4 text-[#738391]" /></button>
            </div>

            {formError && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {formError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Project Name *</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., ABC Client Project" className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Client Name *</label>
                {!customClientMode ? (
                  <select
                    required
                    value={clientName}
                    onChange={(e) => {
                      if (e.target.value === '__other__') {
                        setCustomClientMode(true);
                        setClientName('');
                      } else {
                        setClientName(e.target.value);
                      }
                    }}
                    className="field-input text-xs"
                  >
                    <option value="">-- Select Client --</option>
                    {clientOptions.map((cName) => (
                      <option key={cName} value={cName}>{cName}</option>
                    ))}
                    <option value="__other__">+ Other / New Client...</option>
                  </select>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      required
                      autoFocus
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Enter new client name"
                      className="field-input text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCustomClientMode(false);
                        setClientName('');
                      }}
                      className="btn-secondary shrink-0 px-2.5 text-[11px]"
                    >
                      List
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Project Description</label>
              <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Brief, goals, deliverables..." className="field-input text-xs" />
            </div>

            <div className="grid gap-3 rounded-xl border border-[#e3e9ee] bg-[#fafbfc] p-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Project Start Date *</label>
                <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Production Duration (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  placeholder="15"
                  value={durationDaysStr}
                  onChange={(e) => setDurationDaysStr(e.target.value.replace(/^0+(?=\d)/, ''))}
                  className="field-input text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Total Reels / Videos</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="9"
                  value={totalReelsStr}
                  onChange={(e) => setTotalReelsStr(e.target.value.replace(/^0+(?=\d)/, ''))}
                  className="field-input text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Total Posts</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="0"
                  value={totalPostsStr}
                  onChange={(e) => setTotalPostsStr(e.target.value.replace(/^0+(?=\d)/, ''))}
                  className="field-input text-xs"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] font-semibold text-[#334656]">
                <span>Production Deadline (Auto): <strong className="text-[#1967d2]">{autoDeadline || '—'}</strong></span>
                <span>First Publishing Date (Auto): <strong className="text-[#157547]">{autoFirstPublish || '—'}</strong></span>
                <span>
                  Total:{' '}
                  <strong className="text-[#16232e]">
                    {Math.max(0, Math.floor(Number(totalReelsStr) || 0)) + Math.max(0, Math.floor(Number(totalPostsStr) || 0))}
                  </strong>{' '}
                  <span className="text-[#738391]">
                    ({Math.max(0, Math.floor(Number(totalReelsStr) || 0))} Reels + {Math.max(0, Math.floor(Number(totalPostsStr) || 0))} Posts)
                  </span>
                </span>
              </div>
            </div>

            {editingProj && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Sr. PM</label>
                <select value={srPmUid} onChange={(e) => setSrPmUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.srPm.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Jr. PM</label>
                <select value={jrPmUid} onChange={(e) => setJrPmUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.jrPm.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Digital Marketing Mgr</label>
                <select value={dmmUid} onChange={(e) => setDmmUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.dmm.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Video Editor</label>
                <select value={veUid} onChange={(e) => setVeUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.ve.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                  {roleUsers.ve.length === 0 && (
                    <optgroup label="All Team Members">
                      {roleUsers.all.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Graphic Designer</label>
                <select value={gdUid} onChange={(e) => setGdUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.gd.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                  {roleUsers.gd.length === 0 && (
                    <optgroup label="All Team Members">
                      {roleUsers.all.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Assigned Videographer</label>
                <select value={vgUid} onChange={(e) => setVgUid(e.target.value)} className="field-input text-xs">
                  <option value="">None</option>
                  {roleUsers.vg.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                  {roleUsers.vg.length === 0 && (
                    <optgroup label="All Team Members">
                      {roleUsers.all.map((u) => <option key={u.uid} value={u.uid}>{u.displayName}</option>)}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>
            )}

            {editingProj && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Priority</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className="field-input text-xs">
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Project Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus)} className="field-input text-xs">
                  <option value="planning">Planning</option>
                  <option value="active">Active</option>
                  <option value="in_production">In Production</option>
                  <option value="production_ready">Production Ready</option>
                  <option value="publishing">Publishing</option>
                  <option value="delayed">Delayed</option>
                </select>
              </div>
            </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[#edf1f4] pt-3">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving…' : editingProj ? 'Save Changes' : 'Create Project'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
