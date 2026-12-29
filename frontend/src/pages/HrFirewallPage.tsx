import { Lock, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api, type HrOverviewResponse } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { HrApprovalsPage } from './PersonalHrSection';

export function HrFirewallPage() {
  const { user } = useAuth();
  const [data, setData] = useState<HrOverviewResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    api
      .hrOverview()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Access Denied (403)');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const grouped = useMemo(() => {
    const map = new Map<string, HrOverviewResponse['pillars']>();
    for (const p of data?.pillars || []) {
      const list = map.get(p.group) || [];
      list.push(p);
      map.set(p.group, list);
    }
    return Array.from(map.entries());
  }, [data]);

  if (loading) {
    return <div className="card-surface p-8 text-center text-sm text-slate-500">Checking HR Firewall clearance...</div>;
  }

  if (error || !data) {
    return (
      <div className="card-surface mx-auto max-w-2xl border-rose-300 bg-rose-50/70 p-8 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-600 text-white shadow-sm">
          <ShieldAlert className="h-8 w-8" />
        </div>
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-white px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-rose-700">
          <Lock className="h-3.5 w-3.5" /> HTTP 403 — Strict HR Firewall Blocked
        </div>
        <h2 className="mt-3 text-xl font-extrabold text-rose-950">Confidential HR Department</h2>
        <p className="mt-2 text-sm text-rose-900/90">
          {error || 'Only HR Manager and Admin / Super Admin can access confidential HR records.'}
        </p>
        <div className="mt-4 flex items-center justify-center gap-2 text-xs text-rose-800">
          <span>Your active role:</span>
          {user && <RoleBadge role={user.role} />}
        </div>
        <p className="mt-4 rounded-xl border border-rose-200 bg-white/80 p-3 text-xs text-rose-800">
          Per Diagram 6: HR is strictly independent from Project Management. Sr. PM cannot assign tasks to HR employees or
          inspect payroll, conflict cases, employee records, or exit files. This attempt has been logged in the security audit trail.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 border-rose-200 bg-rose-50/40 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">HR Department — Isolated Firewall Active (Diagram 6)</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              All 12 HR pillars are accessible strictly to <strong>HR Manager</strong> and <strong>Admin / Super Admin</strong>.
              All non-HR roles (including Sr. PM) receive HTTP 403 and a security audit log entry.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2.5">
          <Users className="h-4 w-4 text-rose-600" />
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Staff</div>
            <div className="text-lg font-extrabold leading-tight text-slate-900">{data.headcount}</div>
          </div>
        </div>
      </div>

      {/* Live Leave / Regularization / Comp-Off Approvals Queue */}
      <HrApprovalsPage />

      {grouped.map(([groupName, pillars]) => (
        <section key={groupName} className="space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">{groupName}</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {pillars.map((pillar) => {
              const isConf = pillar.status === 'Confidential';
              return (
                <div key={pillar.id} className="card-surface flex flex-col justify-between p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                      #{pillar.id}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isConf ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {isConf && <Lock className="h-2.5 w-2.5" />}
                      {pillar.status}
                    </span>
                  </div>
                  <div className="mt-3 text-sm font-bold text-slate-900">{pillar.title}</div>
                  <div className="mt-1 text-[11px] text-slate-500">Isolated HR pillar — PM blocked</div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
