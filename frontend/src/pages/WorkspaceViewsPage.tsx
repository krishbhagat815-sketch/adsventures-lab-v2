import { Building2, ShieldCheck, Video } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api, type AnalyticsResponse } from '../api';
import { GoogleCalendarView } from '../components/GoogleCalendarView';
import type { PageKey } from '../components/Layout';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { ALL_MODULES, PERMISSION_LEVELS, ROLE_META, type WorkflowItem } from '../types';

export function ShootsPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.role === 'hr_manager') {
      setWorkflows([]);
      return;
    }
    api
      .workflows()
      .then((r) => setWorkflows(r.workflows))
      .catch((e) => setError(e.message));
  }, [user?.role]);

  const shootItems = useMemo(
    () =>
      workflows.filter((w) =>
        ['pm_requirements', 'production_coord', 'shooting', 'raw_footage_review'].includes(w.stage)
      ),
    [workflows]
  );

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">Shoots &amp; Raw Footage Pipeline</h2>
          <p className="text-xs text-[#738391]">
            Sr./Jr. Videographers capture and upload raw footage directly to <strong>Sr. Project Manager</strong>.
          </p>
        </div>
        <button type="button" onClick={() => onNavigate('workflow')} className="btn-primary">
          Open Full Workflow
        </button>
      </div>
      {error && <div className="card-surface p-4 text-xs text-rose-700">{error}</div>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {shootItems.length === 0 ? (
          <div className="card-surface col-span-full p-8 text-center text-sm text-[#738391]">
            No items currently queued for shooting or raw footage review.
          </div>
        ) : (
          shootItems.map((wf) => (
            <div key={wf.id} className="card-surface flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf4f5] text-[#28707d]">
                    <Video className="h-4 w-4" />
                  </span>
                  <RoleBadge role={wf.currentOwnerRole} />
                </div>
                <h3 className="mt-3 text-sm font-bold text-[#16232e]">{wf.title}</h3>
                <p className="mt-0.5 text-xs text-[#738391]">
                  {wf.clientName} · {wf.contentType} · {wf.platform}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[#edf1f4] pt-3 text-[11px] text-[#5c6e7e]">
                <span className="capitalize font-semibold">{wf.stage.replace(/_/g, ' ')}</span>
                <span>Due {wf.dueDate}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function CalendarPage() {
  return <GoogleCalendarView />;
}

export function ClientsPage({ onNavigate }: { onNavigate: (p: PageKey) => void }) {
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);

  useEffect(() => {
    if (user?.role === 'hr_manager') return;
    api.workflows().then((r) => setWorkflows(r.workflows)).catch(() => {});
  }, [user?.role]);

  const clients = useMemo(() => {
    const map = new Map<string, { name: string; total: number; awaiting: number; published: number }>();
    for (const w of workflows) {
      const c = map.get(w.clientName) || { name: w.clientName, total: 0, awaiting: 0, published: 0 };
      c.total += 1;
      if (w.stage === 'client_review') c.awaiting += 1;
      if (w.stage === 'published' || w.stage === 'reported') c.published += 1;
      map.set(w.clientName, c);
    }
    return Array.from(map.values());
  }, [workflows]);

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <h2 className="text-[15px] font-bold text-[#16232e]">Clients</h2>
        <p className="text-xs text-[#738391]">Live summary of active client accounts derived from project workflows.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {clients.length === 0 ? (
          <div className="card-surface col-span-full p-8 text-center text-sm text-[#738391]">No client records visible for this role.</div>
        ) : (
          clients.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => onNavigate('workflow')}
              className="card-surface p-5 text-left transition hover:border-[#c8d4de]"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#edf2f6] text-[#4e6c87]">
                <Building2 className="h-4 w-4" />
              </div>
              <h3 className="mt-3 text-sm font-bold text-[#16232e]">{c.name}</h3>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-lg bg-[#f6f8fa] py-2"><div className="font-bold text-[#16232e]">{c.total}</div><div className="text-[#738391]">Cycles</div></div>
                <div className="rounded-lg bg-[#fdf4df] py-2"><div className="font-bold text-[#9b6b12]">{c.awaiting}</div><div className="text-[#9b6b12]">Pending</div></div>
                <div className="rounded-lg bg-[#e6f4ec] py-2"><div className="font-bold text-[#177045]">{c.published}</div><div className="text-[#177045]">Published</div></div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function ActivityPage() {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  useEffect(() => {
    api.analytics().then(setData).catch(() => {});
  }, []);

  return (
    <div className="card-surface overflow-hidden">
      <div className="border-b border-[#e8edf1] px-5 py-4">
        <h2 className="text-[15px] font-bold text-[#16232e]">Security &amp; Workflow Activity Feed</h2>
        <p className="text-xs text-[#738391]">Real-time audit log of permission checks, HR firewall blocks, tasks, and workflow transitions.</p>
      </div>
      {!data || data.recentAudits.length === 0 ? (
        <div className="p-8 text-center text-sm text-[#738391]">No activity logs available.</div>
      ) : (
        <div className="divide-y divide-[#edf1f4]">
          {data.recentAudits.map((log) => (
            <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <RoleBadge role={log.actorRole} />
                <span className={log.category === 'security' ? 'font-semibold text-[#b43c3c]' : 'text-[#2c3f4e]'}>
                  {log.message}
                </span>
              </div>
              <span className="text-[11px] text-[#8393a1]">{new Date(log.timestamp).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfilePage() {
  const { user } = useAuth();
  if (!user) return null;
  const meta = ROLE_META[user.role];

  return (
    <div className="space-y-4">
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#253644] text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#16232e]">{user.displayName}</h2>
            <p className="text-xs text-[#738391]">{user.email} · {meta.departmentLabel}</p>
          </div>
        </div>
        <RoleBadge role={user.role} />
      </div>

      <div className="card-surface overflow-hidden">
        <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[13.5px] font-bold text-[#16232e]">
          Effective Module Permissions (8-Level Ceiling)
        </div>
        <div className="divide-y divide-[#edf1f4]">
          {ALL_MODULES.map((m) => {
            const lvl = user.permissions[m.key];
            const lvlInfo = PERMISSION_LEVELS[lvl] || PERMISSION_LEVELS[0];
            return (
              <div key={m.key} className="flex items-center justify-between px-5 py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-[#16232e]">{m.label}</div>
                  <div className="text-[11px] text-[#738391]">{m.description}</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    lvl === 0
                      ? 'bg-[#f1f4f7] text-[#7d8d9b]'
                      : lvl >= 6
                        ? 'bg-[#e6f4ec] text-[#177045]'
                        : 'bg-[#e8f0f6] text-[#3c566d]'
                  }`}
                >
                  L{lvl} · {lvlInfo.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
