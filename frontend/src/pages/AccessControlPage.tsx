import { AlertCircle, CheckCircle2, CheckSquare, Save, ShieldAlert, Square } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  SIDEBAR_ACCESS_ITEMS,
  type SidebarAccessItem,
  type UserProfile,
} from '../types';

const GROUPS: SidebarAccessItem['group'][] = [
  'Main / Department',
  'Projects & Workspace',
  'HR & Attendance',
  'Personal',
];

function visibleItemsForTarget(target: UserProfile | undefined, actorRole: string): SidebarAccessItem[] {
  if (!target) return [];
  return SIDEBAR_ACCESS_ITEMS.filter((item) => {
    if (item.hrOnly && target.role !== 'hr_manager' && actorRole !== 'admin') return false;
    if (item.hrOnly && target.role !== 'hr_manager') return false;
    return true;
  });
}

export function AccessControlPage() {
  const { user, users, refreshData } = useAuth();
  const [selectedUid, setSelectedUid] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const manageableTargets = useMemo(() => {
    if (!user) return [];
    return users.filter((t) => {
      if (t.uid === user.uid) return false;
      if (user.role === 'admin') return true;
      if (user.role === 'hr_manager' || t.role === 'hr_manager') return false;
      return ROLE_META[user.role].juniorRole === t.role && user.permissions.access_management >= 4;
    });
  }, [user, users]);

  useEffect(() => {
    if (!manageableTargets.length) {
      setSelectedUid('');
      setSelectedKeys([]);
      return;
    }
    const stillValid = manageableTargets.find((t) => t.uid === selectedUid);
    const chosen = stillValid || manageableTargets[0];
    if (chosen.uid !== selectedUid) {
      setSelectedUid(chosen.uid);
    }
    const available = visibleItemsForTarget(chosen, user?.role || '').map((i) => i.key);
    setSelectedKeys(
      Array.isArray(chosen.allowedSidebarKeys)
        ? chosen.allowedSidebarKeys.filter((k) => available.includes(k))
        : available
    );
  }, [manageableTargets, selectedUid, user?.role]);

  const target: UserProfile | undefined = manageableTargets.find((t) => t.uid === selectedUid);
  const availableItems = useMemo(
    () => visibleItemsForTarget(target, user?.role || ''),
    [target, user?.role]
  );

  const toggleKey = (key: string) => {
    setMessage('');
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSave = async () => {
    if (!target) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await api.updatePermissions(
        target.uid,
        {},
        undefined,
        undefined,
        selectedKeys
      );
      setSelectedKeys(res.user.allowedSidebarKeys ?? selectedKeys);
      setMessage(`Sidebar access saved for ${target.displayName} (${selectedKeys.length} items enabled).`);
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save sidebar access.');
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <div className="space-y-5">
      <div className="card-surface p-5">
        <h2 className="text-base font-extrabold text-slate-900">Sidebar Access Control</h2>
        <p className="mt-1 text-xs text-slate-500">
          Select which sidebar pages this employee can see and open. Unchecked items are immediately hidden from their sidebar.
        </p>

        {manageableTargets.length === 0 ? (
          <div className="mt-5 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-900">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
            Your role ({ROLE_META[user.role].short}) does not manage another employee&apos;s access.
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Employee Picker + Quick Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="target-emp" className="text-xs font-bold uppercase text-slate-500">
                  Select Employee:
                </label>
                <select
                  id="target-emp"
                  value={selectedUid}
                  onChange={(e) => {
                    setSelectedUid(e.target.value);
                    setMessage('');
                    setError('');
                  }}
                  className="field-input max-w-xs"
                >
                  {manageableTargets.map((t) => (
                    <option key={t.uid} value={t.uid}>
                      {ROLE_META[t.role].short} — {t.displayName}
                    </option>
                  ))}
                </select>
                {target && <RoleBadge role={target.role} />}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedKeys(availableItems.map((i) => i.key))}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <CheckSquare className="h-3.5 w-3.5" /> Select All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(['personal_profile'])}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Square className="h-3.5 w-3.5" /> Minimal Only
                </button>
              </div>
            </div>

            {/* Grouped Sidebar Checklist */}
            <div className="grid gap-4 md:grid-cols-2">
              {GROUPS.map((group) => {
                const itemsInGroup = availableItems.filter((i) => i.group === group);
                if (itemsInGroup.length === 0) return null;
                return (
                  <div key={group} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">{group}</h3>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-500 border border-slate-200">
                        {itemsInGroup.filter((i) => selectedKeys.includes(i.key)).length} / {itemsInGroup.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {itemsInGroup.map((item) => {
                        const checked = selectedKeys.includes(item.key);
                        return (
                          <label
                            key={item.key}
                            className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                              checked
                                ? 'border-[#2d4a63] bg-white text-[#16232e] shadow-sm'
                                : 'border-slate-200 bg-white/60 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleKey(item.key)}
                                className="h-4 w-4 rounded accent-[#2d4a63]"
                              />
                              <span>{item.label}</span>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                checked
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              {checked ? 'ON' : 'OFF'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {message && (
              <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{message}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <span className="text-xs font-medium text-slate-500">
                {selectedKeys.length} of {availableItems.length} sidebar items enabled
              </span>
              <button type="button" disabled={saving} onClick={handleSave} className="btn-primary disabled:opacity-60">
                <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save Sidebar Access'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
