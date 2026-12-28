import { ArrowDown, ShieldOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RoleBadge } from '../components/RoleBadge';

export function OrgHierarchyPage() {
  const { users } = useAuth();
  const byRole = (role: string) => users.find((u) => u.role === role);

  const creativePairs = [
    { sr: 'sr_gd', jr: 'jr_gd', scope: 'Posters · Carousels · Thumbnails' },
    { sr: 'sr_ve', jr: 'jr_ve', scope: 'Raw Edit · Reels · Subtitles' },
    { sr: 'sr_vg', jr: 'jr_vg', scope: 'Shoots · Lighting · Raw Upload' },
  ];

  return (
    <div className="space-y-6">
      <div className="card-surface p-6 text-center">
        <div className="mx-auto max-w-md rounded-2xl bg-slate-950 p-5 text-white shadow-lg">
          <div className="text-[11px] font-bold uppercase tracking-widest text-blue-400">Executive Control</div>
          <div className="mt-1 text-xl font-extrabold">Admin / Super Admin</div>
          <div className="mt-1 text-xs text-slate-300">Full Operational &amp; Permission Access Across All Departments</div>
        </div>

        <div className="my-4 flex justify-center">
          <ArrowDown className="h-5 w-5 text-slate-400" />
        </div>

        <div className="grid gap-4 text-left md:grid-cols-2 xl:grid-cols-4">
          {/* 1. Digital Marketing */}
          <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/70 p-4">
            <div className="mb-3 rounded-lg bg-blue-700 px-3 py-1.5 text-center text-xs font-extrabold uppercase text-white">
              1. Digital Marketing
            </div>
            <div className="rounded-xl border border-blue-200 bg-white p-3">
              <div className="flex items-center justify-between"><RoleBadge role="sr_dmm" /><span className="text-[10px] font-bold text-blue-700">Senior</span></div>
              <div className="mt-1.5 text-sm font-bold">{byRole('sr_dmm')?.displayName || 'Sr. DMM'}</div>
              <p className="mt-1 text-[11px] text-slate-500">Assigns tasks &amp; controls Jr. DMM access.</p>
            </div>
            <div className="my-2 flex items-center justify-center gap-1 text-[10px] font-bold text-blue-700">
              <ArrowDown className="h-3.5 w-3.5" /> Reports, Tasks &amp; Access
            </div>
            <div className="rounded-xl border border-blue-200 bg-white p-3">
              <div className="flex items-center justify-between"><RoleBadge role="jr_dmm" /><span className="text-[10px] font-bold text-slate-500">Junior</span></div>
              <div className="mt-1.5 text-sm font-bold">{byRole('jr_dmm')?.displayName || 'Jr. DMM'}</div>
              <p className="mt-1 text-[11px] text-slate-500">Scripts, review, locked publishing &amp; reports.</p>
            </div>
          </div>

          {/* 2. Project Management */}
          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/70 p-4">
            <div className="mb-3 rounded-lg bg-indigo-700 px-3 py-1.5 text-center text-xs font-extrabold uppercase text-white">
              2. Project Management
            </div>
            <div className="rounded-xl border border-indigo-200 bg-white p-3">
              <div className="flex items-center justify-between"><RoleBadge role="sr_pm" /><span className="text-[10px] font-bold text-indigo-700">Senior</span></div>
              <div className="mt-1.5 text-sm font-bold">{byRole('sr_pm')?.displayName || 'Sr. PM'}</div>
              <p className="mt-1 text-[11px] text-slate-500">Assigns ALL non-HR tasks &amp; 2nd-Level QA.</p>
            </div>
            <div className="my-2 flex items-center justify-center gap-1 text-[10px] font-bold text-indigo-700">
              <ArrowDown className="h-3.5 w-3.5" /> Reports, Tasks &amp; Access
            </div>
            <div className="rounded-xl border border-indigo-200 bg-white p-3">
              <div className="flex items-center justify-between"><RoleBadge role="jr_pm" /><span className="text-[10px] font-bold text-slate-500">Junior</span></div>
              <div className="mt-1.5 text-sm font-bold">{byRole('jr_pm')?.displayName || 'Jr. PM'}</div>
              <p className="mt-1 text-[11px] text-slate-500">
                1st-Level QA. Assigns prod. tasks: <strong>{byRole('jr_pm')?.jrPmCanAssignProduction ? 'Authorized' : 'Locked'}</strong> (Only Sr. PM / Admin assigns <strong>to</strong> Jr. PM)
              </p>
            </div>
          </div>

          {/* 3. Creative Production (Sr. -> Jr.) */}
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50/70 p-4">
            <div className="mb-3 rounded-lg bg-teal-700 px-3 py-1.5 text-center text-xs font-extrabold uppercase text-white">
              3. Creative (Sr. &rarr; Jr.)
            </div>
            <div className="space-y-2.5">
              {creativePairs.map((p) => (
                <div key={p.sr} className="rounded-xl border border-teal-200 bg-white p-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <RoleBadge role={p.sr as 'sr_gd'} />
                    <span className="text-[10px] font-bold text-teal-700">&rarr;</span>
                    <RoleBadge role={p.jr as 'jr_gd'} />
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">{p.scope}</div>
                </div>
              ))}
            </div>
          </div>

          {/* 4. HR Isolated */}
          <div className="rounded-2xl border-2 border-dashed border-rose-300 bg-rose-50/70 p-4">
            <div className="mb-3 rounded-lg bg-rose-700 px-3 py-1.5 text-center text-xs font-extrabold uppercase text-white">
              4. HR (Independent)
            </div>
            <div className="rounded-xl border border-rose-200 bg-white p-3">
              <RoleBadge role="hr_manager" />
              <div className="mt-1.5 text-sm font-bold">{byRole('hr_manager')?.displayName || 'HR Manager'}</div>
              <p className="mt-1 text-[11px] text-slate-600">
                12 HR modules: Hiring, Onboarding, Attendance, Leave, Payroll, Records, Performance, Engagement, Conflict, Training, Policies, Exit.
              </p>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-100 p-2.5 text-[11px] font-bold text-rose-800">
              <ShieldOff className="h-4 w-4 shrink-0" />
              Blocked from Sr. PM task assignment &amp; record access.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
