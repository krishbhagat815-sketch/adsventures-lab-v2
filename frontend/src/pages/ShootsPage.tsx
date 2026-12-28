import { X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import type { WorkflowItem } from '../types';

type ShootTab =
  | 'upcoming'
  | 'completed'
  | 'partial'
  | 'reels_left'
  | 'rescheduled'
  | 'carry'
  | 'raw_pending'
  | 'raw_confirm'
  | 'all';

export function ShootsPage() {
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [tab, setTab] = useState<ShootTab>('upcoming');
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newClient, setNewClient] = useState('Lumina Skincare');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));

  const load = useCallback(async () => {
    if (user?.role === 'hr_manager') return;
    api.workflows().then((r) => setWorkflows(r.workflows)).catch(() => {});
  }, [user?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const upcoming = workflows.filter((w) => ['production_coord', 'shooting', 'pm_requirements'].includes(w.stage)).length;
    const rawPending = workflows.filter((w) => w.stage === 'raw_footage_review').length;
    const completed = workflows.filter((w) => ['published', 'reported', 'client_review', 'second_review'].includes(w.stage)).length;
    return {
      upcoming,
      completed,
      partial: 0,
      reels_left: upcoming * 2,
      rescheduled: 0,
      carry: 0,
      raw_pending: rawPending,
      raw_confirm: 0,
      all: workflows.length,
    };
  }, [workflows]);

  const cards: { key: ShootTab; label: string; value: number; accent?: string }[] = [
    { key: 'upcoming', label: 'Upcoming', value: counts.upcoming },
    { key: 'completed', label: 'Completed', value: counts.completed, accent: 'border-l-[#157547]' },
    { key: 'partial', label: 'Partially Completed', value: counts.partial, accent: 'border-l-[#d9a63c]' },
    { key: 'reels_left', label: 'Reels Still to Shoot', value: counts.reels_left, accent: 'border-l-[#d9a63c]' },
    { key: 'rescheduled', label: 'Rescheduled', value: counts.rescheduled, accent: 'border-l-[#4e6c87]' },
    { key: 'carry', label: 'Carry-forward', value: counts.carry },
    { key: 'raw_pending', label: 'Raw Data Pending', value: counts.raw_pending, accent: 'border-l-[#cf5a5a]' },
    { key: 'raw_confirm', label: 'Raw Data To Confirm', value: counts.raw_confirm, accent: 'border-l-[#d9a63c]' },
    { key: 'all', label: 'All Shoots', value: counts.all },
  ];

  const rows = useMemo(() => {
    if (tab === 'upcoming' || tab === 'reels_left') {
      return workflows.filter((w) => ['production_coord', 'shooting', 'pm_requirements'].includes(w.stage));
    }
    if (tab === 'raw_pending') return workflows.filter((w) => w.stage === 'raw_footage_review');
    if (tab === 'completed') return workflows.filter((w) => ['published', 'reported', 'client_review', 'second_review'].includes(w.stage));
    if (tab === 'all') return workflows;
    return [];
  }, [workflows, tab]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.createWorkflow({
      title: newTitle.trim(),
      clientName: newClient.trim(),
      contentType: 'Reel',
      platform: 'Instagram',
      strategyNotes: 'Scheduled via Shoots view',
      dueDate: newDate,
    });
    setNewTitle('');
    setShowAdd(false);
    load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Shoots</h2>
        <button type="button" onClick={() => setShowAdd(true)} className="btn-secondary py-1.5 text-[11.5px]">
          + Schedule shoot
        </button>
      </div>

      {/* 9 Clickable KPI Strip matching screenshot */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-9">
        {cards.map((c) => {
          const active = tab === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setTab(c.key)}
              className={`rounded-xl border border-l-[3px] bg-white px-3 py-2.5 text-left transition ${
                c.accent || 'border-l-[#4e6c87]'
              } ${active ? 'border-[#334e66] ring-1 ring-[#334e66]/20 shadow-sm' : 'border-[#e3e9ee] hover:border-[#c8d4de]'}`}
            >
              <div className={`text-[20px] font-bold leading-none ${c.key === 'reels_left' && c.value > 0 ? 'text-[#b7791f]' : 'text-[#16232e]'}`}>
                {c.value}
              </div>
              <div className="mt-1.5 text-[10.5px] font-medium leading-tight text-[#5c6e7e]">{c.label}</div>
            </button>
          );
        })}
      </div>

      {/* Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[13.5px] font-bold text-[#16232e]">{cards.find((c) => c.key === tab)?.label}</h3>
          <span className="text-[11px] text-[#738391]">Raw footage routes directly to Sr. Project Manager</span>
        </div>

        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-5 py-3">Client / Cycle</th>
                  <th className="px-3 py-3">Videographer</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Planned</th>
                  <th className="px-3 py-3">Shot</th>
                  <th className="px-3 py-3">Remaining</th>
                  <th className="px-3 py-3">Raw data</th>
                  <th className="px-5 py-3">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {rows.length === 0 ? (
                  <tr><td colSpan={9} className="p-8 text-center text-xs text-[#738391]">No shoots in this filter.</td></tr>
                ) : (
                  rows.map((w) => {
                    const shotDone = !['production_coord', 'shooting', 'pm_requirements'].includes(w.stage);
                    return (
                      <tr key={w.id} className="hover:bg-[#f8fafb]">
                        <td className="px-5 py-3 font-medium text-[#16232e]">{w.clientName} / {w.title}</td>
                        <td className="px-3 py-3 text-[#4c5e6d]">Sr. / Jr. Videographer</td>
                        <td className="px-3 py-3 text-[#4c5e6d]">{w.dueDate}</td>
                        <td className="px-3 py-3">
                          <span className="inline-flex rounded-full bg-[#e8f1fa] px-2.5 py-0.5 text-[11px] font-semibold text-[#2d5f9a]">
                            {shotDone ? 'Completed' : 'Upcoming'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-[#2c3f4e]">1</td>
                        <td className="px-3 py-3 text-[#2c3f4e]">{shotDone ? '1' : '0'}</td>
                        <td className="px-3 py-3 font-semibold text-[#b7791f]">{shotDone ? '0' : '1'}</td>
                        <td className="px-3 py-3 text-[#5c6e7e]">{w.assets.some((a) => a.kind === 'raw_footage') ? 'Uploaded' : '—'}</td>
                        <td className="px-5 py-3 text-[11.5px] text-[#738391]">{w.stage.replace(/_/g, ' ')}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleSchedule} className="card-surface w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <h3 className="text-sm font-bold text-[#16232e]">Schedule Shoot</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]"><X className="h-4 w-4" /></button>
            </div>
            <input required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Shoot title" className="field-input" />
            <input required value={newClient} onChange={(e) => setNewClient(e.target.value)} placeholder="Client name" className="field-input" />
            <input type="date" required value={newDate} onChange={(e) => setNewDate(e.target.value)} className="field-input" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">Save Shoot</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
