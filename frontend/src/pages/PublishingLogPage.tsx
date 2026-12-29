import { AlertCircle, BarChart3, CheckCircle2, ExternalLink, ShieldAlert } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import type { WorkflowItem } from '../types';

export function PublishingLogPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<WorkflowItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [metricsInput, setMetricsInput] = useState<
    Record<string, { reach: number; likes: number; leads: number; conversions: number }>
  >({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.workflows();
      setItems(res.workflows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load publishing log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const publishedItems = useMemo(
    () => items.filter((w) => w.stage === 'published' || w.stage === 'reported'),
    [items]
  );

  const chartData = useMemo(
    () =>
      publishedItems
        .filter((w) => w.metrics)
        .map((w) => ({
          name: w.title.length > 18 ? `${w.title.slice(0, 18)}…` : w.title,
          Reach: w.metrics?.reach || 0,
          Likes: w.metrics?.likes || 0,
          Leads: w.metrics?.leads || 0,
          Conversions: w.metrics?.conversions || 0,
        })),
    [publishedItems]
  );

  if (user?.role === 'hr_manager') {
    return (
      <div className="card-surface p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Independent HR Workspace</h2>
        <p className="mt-1 text-sm text-slate-600">
          Publishing logs belong to Digital Marketing and Project Management.
        </p>
      </div>
    );
  }

  const handleGenerateReport = async (wf: WorkflowItem) => {
    setError('');
    setSuccess('');
    const m = metricsInput[wf.id] || { reach: 14200, likes: 1120, leads: 41, conversions: 11 };
    try {
      const res = await api.workflowAction(wf.id, { action: 'generate_report', metrics: m });
      setItems((prev) => prev.map((x) => (x.id === wf.id ? res.workflow : x)));
      setSuccess(`Performance report saved for "${wf.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate report.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="card-surface p-5">
        <h2 className="text-base font-extrabold text-slate-900">Publishing Log & Performance Reports</h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Only content that cleared Internal QA, Client Approval, Sr. PM → Sr. DMM, and Sr. DMM → Jr. DMM handoffs appears here.
        </p>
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

      {/* Recharts Comparison */}
      <div className="card-surface p-5">
        <div className="mb-4 flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-extrabold text-slate-900">Published Content Metrics (Recharts)</h3>
        </div>
        {chartData.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No performance reports generated yet. Publish an item and click "Generate Report".
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Reach" fill="#2563eb" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Likes" fill="#0d9488" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Leads" fill="#6366f1" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Conversions" fill="#10b981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="card-surface overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-extrabold text-slate-900">
            Published Items ({publishedItems.length})
          </h3>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading publishing log...</div>
        ) : publishedItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No items published yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Content</th>
                  <th className="px-4 py-3">Platform</th>
                  <th className="px-4 py-3">Live URL</th>
                  <th className="px-4 py-3">Metrics</th>
                  <th className="px-5 py-3">Report Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {publishedItems.map((wf) => {
                  const m = metricsInput[wf.id] || { reach: 14200, likes: 1120, leads: 41, conversions: 11 };
                  return (
                    <tr key={wf.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{wf.title}</div>
                        <div className="text-xs text-slate-500">{wf.clientName} · {wf.contentType}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-slate-700">{wf.platform}</td>
                      <td className="px-4 py-3.5 text-xs">
                        {wf.publishedUrl ? (
                          <a
                            href={wf.publishedUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                          >
                            View Post <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {wf.metrics ? (
                          <div className="flex flex-wrap gap-2">
                            <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">
                              Reach {wf.metrics.reach.toLocaleString()}
                            </span>
                            <span className="rounded bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                              Likes {wf.metrics.likes.toLocaleString()}
                            </span>
                            <span className="rounded bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-800">
                              Leads {wf.metrics.leads}
                            </span>
                            <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                              Conv {wf.metrics.conversions}
                            </span>
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-1.5 min-w-[200px]">
                            <input
                              type="number"
                              min={0}
                              aria-label="Reach"
                              value={m.reach === 0 ? '' : m.reach}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                setMetricsInput((p) => ({ ...p, [wf.id]: { ...m, reach: clean === '' ? 0 : Math.max(0, Number(clean) || 0) } }));
                              }}
                              className="field-input py-1 text-[11px]"
                              placeholder="Reach"
                            />
                            <input
                              type="number"
                              min={0}
                              aria-label="Likes"
                              value={m.likes === 0 ? '' : m.likes}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                setMetricsInput((p) => ({ ...p, [wf.id]: { ...m, likes: clean === '' ? 0 : Math.max(0, Number(clean) || 0) } }));
                              }}
                              className="field-input py-1 text-[11px]"
                              placeholder="Likes"
                            />
                            <input
                              type="number"
                              min={0}
                              aria-label="Leads"
                              value={m.leads === 0 ? '' : m.leads}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                setMetricsInput((p) => ({ ...p, [wf.id]: { ...m, leads: clean === '' ? 0 : Math.max(0, Number(clean) || 0) } }));
                              }}
                              className="field-input py-1 text-[11px]"
                              placeholder="Leads"
                            />
                            <input
                              type="number"
                              min={0}
                              aria-label="Conversions"
                              value={m.conversions === 0 ? '' : m.conversions}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/^0+(?=\d)/, '');
                                setMetricsInput((p) => ({ ...p, [wf.id]: { ...m, conversions: clean === '' ? 0 : Math.max(0, Number(clean) || 0) } }));
                              }}
                              className="field-input py-1 text-[11px]"
                              placeholder="Conv"
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {wf.stage === 'reported' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Reported
                          </span>
                        ) : (
                          <button type="button" onClick={() => handleGenerateReport(wf)} className="btn-primary py-1.5 text-xs">
                            Generate Report
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
