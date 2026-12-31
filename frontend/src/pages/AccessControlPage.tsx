import { AlertCircle, CheckCircle2, CheckSquare, Save, Search, ShieldAlert, ShieldCheck, Square, User, Users } from 'lucide-react';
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
  const [selectMode, setSelectMode] = useState<'single' | 'multi'>('single');
  const [selectedUid, setSelectedUid] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [empSearch, setEmpSearch] = useState('');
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
  const activeTargets: UserProfile[] = useMemo(() => {
    if (selectMode === 'multi' && user?.role === 'admin') {
      return manageableTargets.filter((t) => selectedUids.includes(t.uid));
    }
    return target ? [target] : [];
  }, [selectMode, user?.role, manageableTargets, selectedUids, target]);

  const filteredMultiTargets = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return manageableTargets;
    return manageableTargets.filter(
      (t) =>
        t.displayName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        ROLE_META[t.role].short.toLowerCase().includes(q)
    );
  }, [manageableTargets, empSearch]);

  const availableItems = useMemo(() => {
    if (selectMode === 'multi' && user?.role === 'admin') {
      const hasHrTarget = activeTargets.some((t) => t.role === 'hr_manager');
      return SIDEBAR_ACCESS_ITEMS.filter((item) => {
        if (item.hrOnly && !hasHrTarget) return false;
        return true;
      });
    }
    return visibleItemsForTarget(target, user?.role || '');
  }, [selectMode, user?.role, activeTargets, target]);

  const toggleTargetUid = (uid: string) => {
    setMessage('');
    setError('');
    setSelectedUids((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));
  };

  const toggleKey = (key: string) => {
    setMessage('');
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleToggleAdminPortal = async (enable: boolean) => {
    if (user?.role !== 'admin') return;
    const targets = (selectMode === 'multi' ? activeTargets : target ? [target] : []).filter(
      (t) => t.role !== 'admin'
    );
    if (targets.length === 0) {
      setError('Select at least one employee first.');
      return;
    }
    setTogglingPortal(true);
    setMessage('');
    setError('');
    try {
      const results = await Promise.allSettled(
        targets.map(async (t) => {
          const currentPortals: PortalType[] = t.portalAccess?.length
            ? t.portalAccess
            : ['user'];
          const nextPortals: PortalType[] = enable
            ? Array.from(new Set<PortalType>([...currentPortals, 'admin']))
            : currentPortals.filter((p) => p !== 'admin');
          const finalPortals: PortalType[] = nextPortals.length > 0 ? nextPortals : ['user'];
          await api.admin.updatePortalAccess(t.uid, finalPortals, enable);
          return t.displayName;
        })
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.length - okCount;
      if (targets.length === 1 && okCount === 1) {
        setMessage(
          enable
            ? `Admin Portal login ENABLED for ${targets[0].displayName}. Remember to check the specific Admin pages below and click Save Sidebar Access.`
            : `Admin Portal login DISABLED for ${targets[0].displayName}.`
        );
      } else if (okCount > 0) {
        setMessage(
          enable
            ? `Admin Portal login ENABLED for ${okCount} employee(s). Check the Admin pages below and click Save Sidebar Access.`
            : `Admin Portal login DISABLED for ${okCount} employee(s).`
        );
      }
      if (failCount > 0) {
        setError(`Could not update ${failCount} employee(s).`);
      }
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Admin Portal access.');
    } finally {
      setTogglingPortal(false);
    }
  };

  const handleSave = async () => {
    const targets = selectMode === 'multi' && user?.role === 'admin' ? activeTargets : target ? [target] : [];
    if (targets.length === 0) {
      setError('Select at least one employee to save access control.');
      return;
    }
    setSaving(true);
    setMessage('');
    setError('');
    try {
      if (targets.length === 1 && selectMode === 'single') {
        const res = await api.updatePermissions(
          targets[0].uid,
          {},
          undefined,
          undefined,
          selectedKeys
        );
        setSelectedKeys(res.user.allowedSidebarKeys ?? selectedKeys);
        setMessage(`Sidebar access saved for ${targets[0].displayName} (${selectedKeys.length} items enabled).`);
      } else {
        const results = await Promise.allSettled(
          targets.map((t) => {
            const allowedForThisTarget = visibleItemsForTarget(t, user?.role || '').map((i) => i.key);
            const filteredKeys = selectedKeys.filter((k) => allowedForThisTarget.includes(k));
            return api.updatePermissions(t.uid, {}, undefined, undefined, filteredKeys);
          })
        );
        const okCount = results.filter((r) => r.status === 'fulfilled').length;
        const failCount = results.length - okCount;
        if (okCount > 0) {
          setMessage(`Sidebar access saved for ${okCount} employee(s) (${selectedKeys.length} items applied).`);
        }
        if (failCount > 0) {
          const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
          setError(
            `${failCount} employee(s) could not be updated${firstErr?.reason instanceof Error ? `: ${firstErr.reason.message}` : '.'}`
          );
        }
      }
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
            {/* Mode Switcher (Admin can toggle Single vs Multiple Employees) */}
            {user.role === 'admin' && (
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectMode('single');
                    setMessage('');
                    setError('');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    selectMode === 'single'
                      ? 'border-[#1b2936] bg-[#1b2936] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <User className="h-3.5 w-3.5" /> Single Employee
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectMode('multi');
                    setMessage('');
                    setError('');
                    if (selectedUids.length === 0 && selectedUid) {
                      setSelectedUids([selectedUid]);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    selectMode === 'multi'
                      ? 'border-[#1b2936] bg-[#1b2936] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" /> Multiple Employees
                  {selectedUids.length > 0 && (
                    <span className="rounded-full bg-[#e07b39] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {selectedUids.length}
                    </span>
                  )}
                </button>
              </div>
            )}

            {/* Employee Picker + Quick Buttons */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              {selectMode === 'single' || user.role !== 'admin' ? (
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
              ) : (
                <div className="flex-1 min-w-[260px] space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase text-slate-600">Select Employees:</span>
                      <span className="rounded-full bg-[#1b2936] px-2 py-0.5 text-[10.5px] font-bold text-white">
                        {activeTargets.length} selected
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedUids(manageableTargets.map((t) => t.uid))}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#1967d2] hover:bg-[#e8f0fe]"
                      >
                        Select All ({manageableTargets.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedUids([])}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={empSearch}
                      onChange={(e) => setEmpSearch(e.target.value)}
                      placeholder="Search employees by name, role, or email…"
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#2d4a63] focus:outline-none"
                    />
                  </div>
                  <div className="grid max-h-52 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredMultiTargets.map((t) => {
                      const isSel = selectedUids.includes(t.uid);
                      const hasAdm = Boolean(t.role === 'admin' || (t.portalAccess?.includes('admin') && t.isAdminAuthorized));
                      return (
                        <label
                          key={t.uid}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                            isSel
                              ? 'border-[#1b2936] bg-white shadow-sm'
                              : 'border-slate-200 bg-white/60 hover:border-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => toggleTargetUid(t.uid)}
                            className="h-3.5 w-3.5 rounded accent-[#1b2936]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-bold text-[#16232e]">{t.displayName}</div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                              <span className="truncate">{ROLE_META[t.role].short}</span>
                              {hasAdm && (
                                <span className="shrink-0 rounded bg-emerald-100 px-1 py-0.2 font-bold text-emerald-700">
                                  ADMIN
                                </span>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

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
            {user.role === 'admin' && activeTargets.length > 0 && (() => {
              const isMulti = selectMode === 'multi';
              const nonAdminTargets = activeTargets.filter((t) => t.role !== 'admin');
              const enabledCount = activeTargets.filter(
                (t) => t.role === 'admin' || (t.portalAccess?.includes('admin') && t.isAdminAuthorized)
              ).length;
              const hasAdminAccess = !isMulti && enabledCount === 1;
              const selectedAdminCount = selectedKeys.filter((k) => k.startsWith('admin_')).length;
              return (
                <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${enabledCount > 0 ? 'border-[#d2e3fc] bg-[#f4f8ff]' : 'border-slate-200 bg-[#fafbfc]'}`}>
                  <div className="flex items-start gap-3">
                    <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${enabledCount > 0 ? 'bg-[#1b2936] text-[#f3a878]' : 'bg-slate-200 text-slate-500'}`}>
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-bold text-[#16232e]">Admin Portal Login Access</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${enabledCount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                          {isMulti
                            ? `${enabledCount} / ${activeTargets.length} ENABLED`
                            : hasAdminAccess
                              ? 'ENABLED'
                              : 'USER PORTAL ONLY'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-[#5e707f]">
                        {isMulti ? (
                          <>
                            Allow or revoke <code>/admin/login</code> access for all <strong>{nonAdminTargets.length} selected employee(s)</strong> at once.
                          </>
                        ) : (
                          <>
                            Enable this to let <strong>{activeTargets[0].displayName}</strong> sign in at <code>/admin/login</code> and open the Admin Portal pages you check below.
                          </>
                        )}
                        {!hasAdminAccess && !isMulti && selectedAdminCount > 0 && (
                          <span className="ml-1 font-semibold text-amber-700">
                            ({selectedAdminCount} Admin page(s) checked — enable login to activate.)
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  {nonAdminTargets.length > 0 && (
                    isMulti ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={togglingPortal}
                          onClick={() => handleToggleAdminPortal(true)}
                          className="rounded-xl bg-[#1b2936] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#2a3f52] disabled:opacity-60"
                        >
                          {togglingPortal ? 'Updating…' : `Allow Admin Login (${nonAdminTargets.length})`}
                        </button>
                        <button
                          type="button"
                          disabled={togglingPortal}
                          onClick={() => handleToggleAdminPortal(false)}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                        >
                          {togglingPortal ? 'Updating…' : `Revoke (${nonAdminTargets.length})`}
                        </button>
                      </div>
                    ) : (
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
                    )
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
                {selectMode === 'multi' && user.role === 'admin' && ` · ${activeTargets.length} employee(s) selected`}
              </span>
              <button
                type="button"
                disabled={saving || (selectMode === 'multi' && activeTargets.length === 0)}
                onClick={handleSave}
                className="btn-primary disabled:opacity-60"
              >
                <Save className="h-4 w-4" />{' '}
                {saving
                  ? 'Saving…'
                  : selectMode === 'multi' && user.role === 'admin'
                    ? `Save Access for ${activeTargets.length} Employee${activeTargets.length === 1 ? '' : 's'}`
                    : 'Save Sidebar Access'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
