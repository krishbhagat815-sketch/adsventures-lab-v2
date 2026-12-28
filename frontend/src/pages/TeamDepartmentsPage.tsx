import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type Department, type TaskItem } from '../types';

const DEPT_LABELS: Record<Department, string> = {
  executive: 'Executive',
  digital_marketing: 'Social Media',
  project_management: 'Project Management',
  creative_production: 'Creative Production',
  hr: 'Human Resource',
  client: 'Client',
};

export function TeamPage() {
  const { users } = useAuth();
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  useEffect(() => {
    api.tasks().then((r) => setTasks(r.tasks)).catch(() => {});
  }, []);

  const internalUsers = useMemo(() => users.filter((u) => u.role !== 'client'), [users]);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Team members</h2>
        <span className="text-[11.5px] text-[#738391]">{internalUsers.length} active internal accounts</span>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-3 py-3">Department</th>
                <th className="px-3 py-3">Position</th>
                <th className="px-3 py-3">Assigned</th>
                <th className="px-3 py-3">In progress</th>
                <th className="px-3 py-3">Review</th>
                <th className="px-3 py-3">Overdue</th>
                <th className="px-3 py-3">Login / access</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {internalUsers.map((u) => {
                const mine = tasks.filter((t) => t.assigneeUid === u.uid);
                const assigned = mine.filter((t) => t.status === 'assigned').length;
                const inProg = mine.filter((t) => t.status === 'in_progress').length;
                const review = mine.filter((t) => t.status === 'under_review').length;
                const overdue = mine.filter((t) => t.status !== 'completed' && t.dueDate < today).length;
                return (
                  <tr key={u.uid} className="hover:bg-[#f8fafb]">
                    <td className="px-5 py-3 font-medium text-[#16232e]">{u.displayName}</td>
                    <td className="px-3 py-3 text-[#4c5e6d]">{DEPT_LABELS[u.department]}</td>
                    <td className="px-3 py-3 text-[#4c5e6d]">{ROLE_META[u.role].label}</td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{assigned}</td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{inProg}</td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{review}</td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{overdue}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045]">
                        {ROLE_META[u.role].short}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045]">
                        {u.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DepartmentsPage() {
  const { users } = useAuth();
  const [tasks, setTasks] = useState<TaskItem[]>([]);

  useEffect(() => {
    api.tasks().then((r) => setTasks(r.tasks)).catch(() => {});
  }, []);

  const cards = useMemo(() => {
    const defs = [
      { code: 'GD', name: 'Graphic Designing', roles: ['sr_gd', 'jr_gd'], dept: 'creative_production' as Department },
      { code: 'VE', name: 'Video Editing', roles: ['sr_ve', 'jr_ve'], dept: 'creative_production' as Department },
      { code: 'SM', name: 'Social Media', roles: ['sr_dmm', 'jr_dmm'], dept: 'digital_marketing' as Department },
      { code: 'HR', name: 'Human Resource', roles: ['hr_manager'], dept: 'hr' as Department },
      { code: 'V', name: 'Videography', roles: ['sr_vg', 'jr_vg'], dept: 'creative_production' as Department },
      { code: 'PM', name: 'Project Management', roles: ['sr_pm', 'jr_pm'], dept: 'project_management' as Department },
    ];
    return defs.map((d) => {
      const members = users.filter((u) => d.roles.includes(u.role));
      const memberIds = new Set(members.map((m) => m.uid));
      const deptTasks = tasks.filter((t) => memberIds.has(t.assigneeUid));
      return {
        ...d,
        members: members.length,
        tasks: deptTasks.length,
        open: deptTasks.filter((t) => t.status !== 'completed').length,
      };
    });
  }, [users, tasks]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Departments</h2>
        <span className="text-[11.5px] text-[#738391]">6 core agency departments (HR isolated)</span>
      </div>

      {/* 6-Card Grid matching exact screenshot */}
      <div className="grid gap-3.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <div key={c.code} className="card-surface flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#e6eef1] text-[10.5px] font-bold text-[#2f4d5e]">
                  {c.code}
                </span>
                <h3 className="truncate text-[12.5px] font-bold text-[#16232e]">{c.name}</h3>
              </div>
              <p className="mt-2.5 text-[11px] text-[#8797a5]">
                {c.code === 'HR' ? 'Independent firewall' : 'No description'}
              </p>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#f1f4f7] pt-3">
              <div>
                <div className="text-[15px] font-bold leading-none text-[#16232e]">{c.members}</div>
                <div className="mt-1 text-[10px] text-[#7c8c99]">Members</div>
              </div>
              <div>
                <div className="text-[15px] font-bold leading-none text-[#16232e]">{c.tasks}</div>
                <div className="mt-1 text-[10px] text-[#7c8c99]">Tasks</div>
              </div>
              <div>
                <div className="text-[15px] font-bold leading-none text-[#16232e]">{c.open}</div>
                <div className="mt-1 text-[10px] text-[#7c8c99]">Open</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
