import { AlertCircle, CheckCircle2, Mail, Pencil, Phone, Plus, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import type { ClientRecord, TaskItem, WorkflowItem } from '../types';

const COUNTRY_CODES = ['+91', '+1', '+44', '+971', '+61', '+65'] as const;

function parsePhoneParts(raw?: string): { countryCode: string; digits: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { countryCode: '+91', digits: '' };
  const match = trimmed.match(/^(\+\d{1,4})\s*(.*)$/);
  if (match) {
    const code = match[1];
    const rest = match[2].replace(/\D/g, '').slice(0, 10);
    return { countryCode: code, digits: rest };
  }
  return { countryCode: '+91', digits: trimmed.replace(/\D/g, '').slice(0, 10) };
}

const EMPTY_FORM = {
  name: '',
  industry: '',
  city: 'Surat',
  pointOfContact: '',
  countryCode: '+91',
  phoneDigits: '',
  email: '',
};

export function ClientsSectionPage({ mode }: { mode: 'active' | 'history' }) {
  const { user, adminUser } = useAuth();
  const isAdmin = (adminUser?.role || user?.role) === 'admin';
  const canManageClient = ['admin', 'sr_pm', 'sr_dmm'].includes(adminUser?.role || user?.role || '');
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [historyTab, setHistoryTab] = useState<'archived' | 'deleted'>('archived');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    if (user?.role === 'hr_manager') return;
    try {
      const [cl, wf, tk] = await Promise.all([
        api.clients(),
        api.workflows().catch(() => ({ workflows: [] })),
        api.tasks().catch(() => ({ tasks: [] })),
      ]);
      setClients(cl.clients);
      setWorkflows(wf.workflows);
      setTasks(tk.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load clients.');
    }
  }, [user?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const activeClients = useMemo(() => clients.filter((c) => c.status === 'Active'), [clients]);
  const archivedClients = useMemo(
    () =>
      clients
        .filter((c) => c.status === 'Archived')
        .filter((c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase())),
    [clients, search]
  );

  const openAdd = () => {
    setEditingClient(null);
    setForm(EMPTY_FORM);
    setError('');
    setSuccess('');
    setShowModal(true);
  };

  const openEdit = (c: ClientRecord) => {
    const parsedPhone = parsePhoneParts(c.phone);
    setEditingClient(c);
    setForm({
      name: c.name || '',
      industry: c.industry || '',
      city: c.city || '',
      pointOfContact: c.pointOfContact || '',
      countryCode: parsedPhone.countryCode,
      phoneDigits: parsedPhone.digits,
      email: c.email || '',
    });
    setError('');
    setSuccess('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = form.phoneDigits.replace(/\D/g, '');
    if (digits.length > 0 && digits.length !== 10) {
      setError('Phone number must be exactly 10 digits after the country code.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        name: form.name.trim(),
        industry: form.industry.trim(),
        city: form.city.trim(),
        pointOfContact: form.pointOfContact.trim(),
        phone: digits ? `${form.countryCode} ${digits}` : '',
        email: form.email.trim(),
      };
      if (editingClient) {
        await api.updateClient(editingClient.id, payload);
        setSuccess(`Client "${payload.name}" updated.`);
      } else {
        await api.createClient(payload);
        setSuccess(`Client "${payload.name}" added.`);
      }
      setShowModal(false);
      setEditingClient(null);
      setForm(EMPTY_FORM);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save client.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (id: string) => {
    setError('');
    setSuccess('');
    try {
      await api.restoreClient(id);
      setSuccess('Client restored to active list.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const handleRemove = async (client: ClientRecord) => {
    if (!window.confirm(`Remove client "${client.name}"? This will delete the client record.`)) return;
    setError('');
    setSuccess('');
    setRemovingId(client.id);
    try {
      await api.deleteClient(client.id);
      setSuccess(`Client "${client.name}" removed.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove client.');
    } finally {
      setRemovingId(null);
    }
  };

  if (mode === 'history') {
    return (
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[#16232e]">Client History</h2>
          <span className="text-[11.5px] text-[#738391]">
            Archived clients and deleted or cancelled tasks — read-only; a client can be restored
          </span>
        </div>

        {error && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800"><AlertCircle className="h-4 w-4" />{error}</div>}
        {success && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4" />{success}</div>}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHistoryTab('archived')}
            className={`rounded-lg border px-3 py-1 text-[12px] font-semibold ${
              historyTab === 'archived' ? 'border-[#334e66] bg-white text-[#16232e]' : 'border-[#e3e9ee] bg-[#fafbfc] text-[#5c6e7e]'
            }`}
          >
            Archived clients ({archivedClients.length})
          </button>
          <button
            type="button"
            onClick={() => setHistoryTab('deleted')}
            className={`rounded-lg border px-3 py-1 text-[12px] font-semibold ${
              historyTab === 'deleted' ? 'border-[#334e66] bg-white text-[#16232e]' : 'border-[#e3e9ee] bg-[#fafbfc] text-[#5c6e7e]'
            }`}
          >
            Deleted &amp; cancelled tasks (0)
          </button>
        </div>

        {historyTab === 'archived' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by client..."
                className="w-56 rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-[12px]"
              />
              <select className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-[12px]">
                <option>All reasons</option>
                <option>Contract ended</option>
                <option>Test client</option>
              </select>
              <select className="rounded-xl border border-[#dce3e9] bg-white px-3 py-1.5 text-[12px]">
                <option>Archived by anyone</option>
              </select>
            </div>

            <div className="card-surface overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                    <tr>
                      <th className="px-5 py-3">Client</th>
                      <th className="px-3 py-3">Archived</th>
                      <th className="px-3 py-3">Archived by</th>
                      <th className="px-3 py-3">Reason</th>
                      <th className="px-3 py-3">Previous status</th>
                      <th className="px-3 py-3">Project cycles</th>
                      <th className="px-3 py-3">Tasks</th>
                      <th className="px-5 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf1f4]">
                    {archivedClients.length === 0 ? (
                      <tr><td colSpan={8} className="p-8 text-center text-xs text-[#738391]">No archived clients.</td></tr>
                    ) : (
                      archivedClients.map((c) => (
                        <tr key={c.id} className="hover:bg-[#f8fafb]">
                          <td className="px-5 py-3">
                            <div className="font-bold text-[#16232e]">{c.name}</div>
                            <div className="text-[11px] text-[#7c8c99]">{c.city}</div>
                          </td>
                          <td className="px-3 py-3 text-[#4c5e6d]">{c.archivedAt ? new Date(c.archivedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td>
                          <td className="px-3 py-3 text-[#4c5e6d]">{c.archivedBy || 'Admin'}</td>
                          <td className="px-3 py-3 text-[#4c5e6d]">{c.archiveReason || '—'}</td>
                          <td className="px-3 py-3 text-[#4c5e6d]">{c.previousStatus || 'Active'}</td>
                          <td className="px-3 py-3 text-[#2c3f4e]">{c.cycleCount}</td>
                          <td className="px-3 py-3 text-[#2c3f4e]">{c.taskCount}</td>
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-2">
                              <button type="button" onClick={() => handleRestore(c.id)} className="rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#16232e] hover:bg-[#f4f7f9]">
                                Restore
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  disabled={removingId === c.id}
                                  onClick={() => handleRemove(c)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {removingId === c.id ? 'Removing…' : 'Remove'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <div className="card-surface p-8 text-center text-xs text-[#738391]">
            No deleted or cancelled tasks recorded.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">Clients</h2>
        {canManageClient && (
          <button type="button" onClick={openAdd} className="btn-primary py-1.5 text-[11.5px]">
            <Plus className="h-3.5 w-3.5" /> Add Client
          </button>
        )}
      </div>

      {error && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800"><AlertCircle className="h-4 w-4" />{error}</div>}
      {success && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4" />{success}</div>}

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="px-5 py-3">Client / Brand</th>
                <th className="px-3 py-3">City</th>
                <th className="px-3 py-3">Contact Details</th>
                <th className="px-3 py-3">Active cycles</th>
                <th className="px-3 py-3">Open tasks</th>
                <th className="px-3 py-3">Status</th>
                {canManageClient && <th className="px-5 py-3">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {activeClients.length === 0 ? (
                <tr><td colSpan={canManageClient ? 7 : 6} className="p-8 text-center text-xs text-[#738391]">No active clients found.</td></tr>
              ) : (
                activeClients.map((c) => {
                  const clientWfs = workflows.filter((w) => w.clientName === c.name);
                  const openTasks = tasks.filter((t) => t.status !== 'completed' && clientWfs.some((w) => w.id === t.workflowId)).length;
                  return (
                    <tr key={c.id} className="hover:bg-[#f8fafb]">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#16232e]">{c.name}</div>
                        {c.industry && <div className="mt-0.5 text-[11px] text-[#738391]">{c.industry}</div>}
                      </td>
                      <td className="px-3 py-3.5 text-[#4c5e6d]">{c.city || '—'}</td>
                      <td className="px-3 py-3.5">
                        <div className="font-medium text-[#2c3f4e]">{c.pointOfContact || '—'}</div>
                        <div className="mt-0.5 flex flex-col gap-0.5 text-[11px] text-[#738391]">
                          {c.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone}</span>}
                          {c.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" />{c.email}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-[#2c3f4e]">{clientWfs.length}</td>
                      <td className="px-3 py-3.5 text-[#2c3f4e]">{openTasks}</td>
                      <td className="px-3 py-3.5">
                        <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045]">
                          {c.status}
                        </span>
                      </td>
                      {canManageClient && (
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={removingId === c.id}
                                onClick={() => handleRemove(c)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                {removingId === c.id ? 'Removing…' : 'Remove'}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/50 p-4">
          <form onSubmit={handleSave} className="card-surface max-h-[90vh] w-full max-w-xl overflow-y-auto p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#16232e]">{editingClient ? 'Edit Client Details' : 'Add Client'}</h3>
                <p className="text-[11px] text-[#738391]">Enter brand, category &amp; contact details.</p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]"><X className="h-4 w-4" /></button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Client / Brand Name *</label>
                <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g., Lumina Skincare" className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Industry / Category</label>
                <input value={form.industry} onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))} placeholder="e.g., Beauty & Skincare" className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Point of Contact</label>
                <input value={form.pointOfContact} onChange={(e) => setForm((f) => ({ ...f, pointOfContact: e.target.value }))} placeholder="Contact person name" className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Phone / WhatsApp (10 digits)</label>
                <div className="flex gap-1.5">
                  <select
                    aria-label="Country code"
                    value={form.countryCode}
                    onChange={(e) => setForm((f) => ({ ...f, countryCode: e.target.value }))}
                    className="w-20 shrink-0 rounded-xl border border-[#dce3e9] bg-white px-2 py-2 text-xs font-semibold text-[#16232e]"
                  >
                    {COUNTRY_CODES.map((code) => (
                      <option key={code} value={code}>{code}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="\d{10}"
                    value={form.phoneDigits}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, phoneDigits: e.target.value.replace(/\D/g, '').slice(0, 10) }))
                    }
                    placeholder="9876543210"
                    className="field-input flex-1 text-xs"
                  />
                </div>
                {form.phoneDigits.length > 0 && form.phoneDigits.length !== 10 && (
                  <p className="mt-1 text-[10.5px] font-semibold text-rose-700">
                    Enter exact 10 digits ({form.phoneDigits.length}/10)
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Email Address</label>
                <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="contact@brand.com" className="field-input text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">City</label>
                <input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} placeholder="Surat" className="field-input text-xs" />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2 border-t border-[#edf1f4] pt-3">
              <button type="button" onClick={() => setShowModal(false)} className="btn-secondary">Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving…' : editingClient ? 'Update Client' : 'Save Client'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
