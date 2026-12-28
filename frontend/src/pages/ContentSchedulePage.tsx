import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import type { WorkflowItem } from '../types';

export function ContentSchedulePage() {
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [clientFilter, setClientFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');

  useEffect(() => {
    if (user?.role === 'hr_manager') return;
    api.workflows().then((r) => setWorkflows(r.workflows)).catch(() => {});
  }, [user?.role]);

  const clients = useMemo(() => Array.from(new Set(workflows.map((w) => w.clientName))), [workflows]);
  const months = useMemo(() => Array.from(new Set(workflows.map((w) => w.dueDate.slice(0, 7)))), [workflows]);

  const rows = useMemo(
    () =>
      workflows
        .filter((w) => (clientFilter === 'all' ? true : w.clientName === clientFilter))
        .filter((w) => (monthFilter === 'all' ? true : w.dueDate.startsWith(monthFilter)))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [workflows, clientFilter, monthFilter]
  );

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Content schedule</h2>
        <span className="text-[11.5px] text-[#738391]">Planned publishing dates from approved floor plans</span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All clients</option>
          {clients.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-[12px] font-medium text-[#2c3f4e]">
          <option value="all">All months</option>
          {months.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="px-5 py-3">Publish date</th>
                <th className="px-3 py-3">Client</th>
                <th className="px-3 py-3">Cycle</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3">Item</th>
                <th className="px-3 py-3">Floor plan</th>
                <th className="px-5 py-3">Content status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {rows.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-xs text-[#738391]">No scheduled content found.</td></tr>
              ) : (
                rows.map((w, idx) => (
                  <tr key={w.id} className="hover:bg-[#f8fafb]">
                    <td className="px-5 py-3 font-medium text-[#2c3f4e]">
                      {new Date(w.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{w.clientName}</td>
                    <td className="px-3 py-3 text-[#4c5e6d]">{w.platform} Cycle</td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{w.contentType}</td>
                    <td className="px-3 py-3 font-medium text-[#16232e]">{w.contentType.toUpperCase()} - {idx + 1} · {w.title}</td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          w.clientApproved ? 'bg-[#e4f3ea] text-[#177045]' : 'bg-[#edf2f6] text-[#455c70]'
                        }`}
                      >
                        {w.clientApproved ? 'Client Approved' : 'In Pipeline'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-[#5c6e7e]">
                      {w.stage === 'published' || w.stage === 'reported'
                        ? 'Published'
                        : `In production (${w.stage.replace(/_/g, ' ')})`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[11px] text-[#738391]">
        Dates are set on each floor-plan item. {rows.length} scheduled, 0 not yet scheduled.
      </p>
    </div>
  );
}
