import {
  AlertCircle,
  CheckCircle2,
  FolderKanban,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import type { WorkflowItem } from '../types';

const STAGE_PROGRESS: Record<string, number> = {
  strategy_brief: 10,
  pm_requirements: 20,
  production_coord: 30,
  shooting: 40,
  raw_footage_review: 50,
  editing: 60,
  internal_review: 70,
  client_review: 80,
  ready_to_publish: 90,
  published: 95,
  reported: 100,
};

export function AdminProductionProgressPage({
  onAssignNewTask,
}: {
  onAssignNewTask: () => void;
}) {
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [clientFilter, setClientFilter] = useState('all');
  const [stageFilter, setStageFilter] = useState('all');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const canDelete = Boolean(user && ['admin', 'sr_pm', 'jr_pm'].includes(user.role));

  const flash = (kind: 'ok' | 'err', text: string) => {
    setBanner({ kind, text });
    window.setTimeout(() => setBanner((cur) => (cur?.text === text ? null : cur)), 3800);
  };

  const load = useCallback(async (showSpin = false) => {
    if (showSpin) setLoading(true);
    try {
      const res = await api.workflows();
      setWorkflows(res.workflows);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to load production progress items.');
    } finally {
      if (showSpin) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const unsub = subscribeTaskSync(() => void load(false));
    return () => unsub();
  }, [load]);

  const clients = useMemo(
    () => Array.from(new Set(workflows.map((w) => w.clientName))).sort((a, b) => a.localeCompare(b)),
    [workflows]
  );

  const stages = useMemo(
    () => Array.from(new Set(workflows.map((w) => w.stage))).sort((a, b) => a.localeCompare(b)),
    [workflows]
  );

  const filtered = useMemo(() => {
    return workflows.filter((w) => {
      if (clientFilter !== 'all' && w.clientName !== clientFilter) return false;
      if (stageFilter !== 'all' && w.stage !== stageFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !w.title.toLowerCase().includes(q) &&
          !w.clientName.toLowerCase().includes(q) &&
          !w.contentType.toLowerCase().includes(q) &&
          !w.platform.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [workflows, clientFilter, stageFilter, search]);

  const handleDelete = async (wf: WorkflowItem) => {
    if (!canDelete) return;
    const ok = window.confirm(
      `Delete "${wf.clientName}: ${wf.title}"?\n\nThis will permanently remove this Production Progress item from Admin, Sr. PM, Jr. PM, and Calendar.`
    );
    if (!ok) return;
    setBusyId(wf.id);
    try {
      await api.deleteWorkflow(wf.id);
      setWorkflows((prev) => prev.filter((item) => item.id !== wf.id));
      broadcastTaskSync();
      flash('ok', `Deleted "${wf.clientName}: ${wf.title}".`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to delete item.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f3e8fd] text-[#7627bb]">
            <FolderKanban className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[16px] font-bold text-[#16232e]">Production Progress</h2>
            <p className="text-xs text-[#687a89]">
              Track active client content &amp; production cycles across all stages. Admin, Sr. PM, and Jr. PM can delete items here.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void load(true)} className="btn-secondary py-2 text-xs">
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

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 max-w-[300px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8c9aa6]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client, title, type…"
            className="w-full rounded-xl border border-[#dce3e9] bg-white py-2 pl-8 pr-3 text-xs text-[#16232e] placeholder:text-[#8c9aa6] focus:border-[#4e6c87] focus:outline-none"
          />
        </div>
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All clients</option>
          {clients.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="rounded-xl border border-[#dce3e9] bg-white px-3 py-2 text-xs font-medium text-[#2c3f4e]"
        >
          <option value="all">All stages</option>
          {stages.map((s) => (
            <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <span className="ml-auto text-xs font-semibold text-[#687a89]">
          Showing {filtered.length} of {workflows.length} item(s)
        </span>
      </div>

      {/* Cards Grid */}
      {loading ? (
        <div className="card-surface p-10 text-center text-xs font-semibold text-[#687a89]">
          Loading production progress…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card-surface p-12 text-center text-xs text-[#738391]">
          No production progress items found.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const pct = STAGE_PROGRESS[p.stage] ?? 35;
            const busy = busyId === p.id;
            return (
              <div key={p.id} className="card-surface flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#4e6c87]">
                      {p.contentType} · {p.platform}
                    </span>
                    <RoleBadge role={p.currentOwnerRole} />
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-[#16232e]">{p.title}</h3>
                  <p className="mt-0.5 text-xs text-[#738391]">
                    {p.clientName} · Due {p.dueDate}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-[#455c70]">
                    <span className="capitalize">{p.stage.replace(/_/g, ' ')}</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e3e9ee]">
                    <div className="h-full rounded-full bg-[#4e6c87]" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#edf1f4] pt-3 text-[11px] text-[#687a89]">
                  <span>{p.assets.length} asset(s) · Rev {p.revisionCount}</span>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDelete(p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" /> {busy ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
