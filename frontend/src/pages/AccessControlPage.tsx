import { AlertCircle, CheckCircle2, CheckSquare, Save, ShieldAlert, ShieldCheck, Square } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import {
  ROLE_META,
  SIDEBAR_ACCESS_ITEMS,
  type PortalType,
  type SidebarAccessItem,
  type UserProfile,
} from '../types';

const GROUPS: SidebarAccessItem['group'][] = [
  'Main / Department',
  'Projects & Workspace',
  'HR & Attendance',
  'Personal',
  'Admin Portal Pages',
];

function visibleItemsForTarget(target: UserProfile | undefined, actorRole: string): SidebarAccessItem[] {
  if (!target) return [];
  return SIDEBAR_ACCESS_ITEMS.filter((item) => {
    if (item.adminOnly && actorRole !== 'admin') return false;
    if (item.hrOnly && target.role !== 'hr_manager') return false;
    return true;
  });
}

export function AccessControlPage() {
  const { user, users, refreshData } = useAuth();
  const [selectedUid, setSelectedUid] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [togglingPortal, setTogglingPortal] = useState(false);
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
    const allTargetItems = visibleItemsForTarget(chosen, user?.role || '');
    const defaultUserKeys = allTargetItems.filter((i) => !i.adminOnly).map((i) => i.key);
    const available = allTargetItems.map((i) => i.key);
    setSelectedKeys(
      Array.isArray(chosen.allowedSidebarKeys)
        ? chosen.allowedSidebarKeys.filter((k) => available.includes(k))
        : defaultUserKeys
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

  const handleToggleAdminPortal = async (enable: boolean) => {
    if (!target || user?.role !== 'admin') return;
    setTogglingPortal(true);
    setMessage('');
    setError('');
    try {
      const currentPortals: PortalType[] = target.portalAccess?.length
        ? target.portalAccess
        : target.role === 'admin'
          ? ['admin']
          : ['user'];
      const nextPortals: PortalType[] = enable
        ? Array.from(new Set<PortalType>([...currentPortals, 'admin']))
        : currentPortals.filter((p) => p !== 'admin');
      const finalPortals: PortalType[] = nextPortals.length > 0 ? nextPortals : ['user'];
      await api.admin.updatePortalAccess(target.uid, finalPortals, enable);
      setMessage(
        enable
          ? `Admin Portal login ENABLED for ${target.displayName}. Remember to check the specific Admin pages below and click Save Sidebar Access.`
          : `Admin Portal login DISABLED for ${target.displayName}.`
      );
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Admin Portal access.');
    } finally {
      setTogglingPortal(false);
    }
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
                  onClick={() =>
                    setSelectedKeys((prev) =>
                      Array.from(
                        new Set([
                          ...availableItems.filter((i) => !i.adminOnly).map((i) => i.key),
                          ...prev.filter((k) => k.startsWith('admin_')),
                        ])
                      )
                    )
                  }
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

            {/* Admin Portal Delegation Switch (Strictly visible to Admin) */}
            {user.role === 'admin' && target && (() => {
              const hasAdminAccess = Boolean(
                target.role === 'admin' ||
                  (target.portalAccess?.includes('admin') && target.isAdminAuthorized)
              );
              const selectedAdminCount = selectedKeys.filter((k) => k.startsWith('admin_')).length;
              return (
                <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${hasAdminAccess ? 'border-[#d2e3fc] bg-[#f4f8ff]' : 'border-slate-200 bg-[#fafbfc]'}`}>
                  <div className="flex items-start gap-3">
                    <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${hasAdminAccess ? 'bg-[#1b2936] text-[#f3a878]' : 'bg-slate-200 text-slate-500'}`}>
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-bold text-[#16232e]">Admin Portal Login Access</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${hasAdminAccess ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                          {hasAdminAccess ? 'ENABLED' : 'USER PORTAL ONLY'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-[#5e707f]">
                        Enable this to let <strong>{target.displayName}</strong> sign in at <code>/admin/login</code> and open the Admin Portal pages you check below.
                        {!hasAdminAccess && selectedAdminCount > 0 && (
                          <span className="ml-1 font-semibold text-amber-700">
                            ({selectedAdminCount} Admin page(s) checked — enable login to activate.)
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {target.role !== 'admin' && (
                    <button
                      type="button"
                      disabled={togglingPortal}
                      onClick={() => handleToggleAdminPortal(!hasAdminAccess)}
                      className={`rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-60 ${
                        hasAdminAccess
                          ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                          : 'bg-[#1b2936] text-white hover:bg-[#2a3f52]'
                      }`}
                    >
                      {togglingPortal
                        ? 'Updating…'
                        : hasAdminAccess
                          ? 'Revoke Admin Login'
                          : 'Allow Admin Login'}
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Grouped Sidebar Checklist */}
            <div className="grid gap-4 md:grid-cols-2">
              {GROUPS.map((group) => {
                const itemsInGroup = availableItems.filter((i) => i.group === group);
                if (itemsInGroup.length === 0) return null;
                const isAdminGroup = group === 'Admin Portal Pages';
                return (
                  <div
                    key={group}
                    className={`rounded-xl border p-4 ${
                      isAdminGroup
                        ? 'border-[#d2e3fc] bg-[#f4f8ff]/60 md:col-span-2'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className={`text-xs font-bold uppercase tracking-wider ${isAdminGroup ? 'text-[#1b2936]' : 'text-slate-600'}`}>
                          {group}
                        </h3>
                        <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-500">
                          {itemsInGroup.filter((i) => selectedKeys.includes(i.key)).length} / {itemsInGroup.length}
                        </span>
                      </div>
                      {isAdminGroup && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedKeys((prev) =>
                                Array.from(new Set([...prev, ...itemsInGroup.map((i) => i.key)]))
                              )
                            }
                            className="rounded-lg border border-[#b9d2f5] bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#1967d2] hover:bg-[#e8f0fe]"
                          >
                            Grant All Admin Pages
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedKeys((prev) => prev.filter((k) => !k.startsWith('admin_')))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100"
                          >
                            Clear Admin Pages
                          </button>
                        </div>
                      )}
                    </div>
                    <div className={isAdminGroup ? 'grid gap-2 sm:grid-cols-2 lg:grid-cols-3' : 'space-y-2'}>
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
