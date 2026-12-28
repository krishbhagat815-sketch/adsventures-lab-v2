import { ROLE_META, type Department, type Role } from '../types';

const DEPT_STYLES: Record<Department, string> = {
  executive: 'bg-slate-900 text-white border-slate-900',
  digital_marketing: 'bg-blue-50 text-blue-800 border-blue-200',
  project_management: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  creative_production: 'bg-teal-50 text-teal-800 border-teal-200',
  hr: 'bg-rose-50 text-rose-800 border-rose-200',
  client: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

export function RoleBadge({ role }: { role: Role }) {
  const meta = ROLE_META[role];
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${DEPT_STYLES[meta.department]}`}>
      {meta.short}
    </span>
  );
}

export function DeptBadge({ department }: { department: Department }) {
  const label = department.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${DEPT_STYLES[department]}`}>
      {label}
    </span>
  );
}
