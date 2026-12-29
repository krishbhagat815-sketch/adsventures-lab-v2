import { AlertCircle, CheckCircle2, KeyRound, Settings, ShieldCheck } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { ROLE_META, type AuditLog, type PortalType, type SystemSettings, type UserProfile } from '../types';
import { AccessControlPage } from './AccessControlPage';
import { EnhancedProfilePage } from './EnhancedProfilePage';
import { HrFirewallPage } from './HrFirewallPage';
import { HrApprovalsPage } from './PersonalHrSection';

export function AdminSettingsPage() {
  const [tab, setTab] = useState<'portal' | 'profile' | 'permissions' | 'hr' | 'approvals' | 'audit'>('portal');
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [audits, setAudits] = useState<AuditLog[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, e, a] = await Promise.all([api.admin.settings(), api.admin.employees(), api.admin.audit()]);
      setSettings(s.settings);
      setEmployees(e.employees);
      setAudits(a.logs);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not load admin settings.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const togglePortal = async (emp: UserProfile, portal: PortalType) => {
    setMsg('');
    setErr('');
    const current = emp.portalAccess || (emp.role === 'admin' ? ['admin'] : ['user']);
    const next = current.includes(portal)
      ? current.filter((p) => p !== portal)
      : [...current, portal];
    if (next.length === 0) {
      setErr('An account must retain at least one portal assignment.');
      return;
    }
    try {
      await api.admin.updatePortalAccess(emp.uid, next, next.includes('admin'));
      setMsg(`Updated portal access for ${emp.displayName} → [${next.join(', ')}]`);
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Update failed.');
    }
  };

  const saveSettings = async (patch: Partial<SystemSettings>) => {
    setMsg('');
    setErr('');
    try {
      const res = await api.admin.updateSettings(patch);
      setSettings(res.settings);
      setMsg('Global security settings saved.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not save settings.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'portal', label: 'Portal Access & Security', icon: ShieldCheck },
          { key: 'profile', label: 'My Profile, Photo & Ringtones', icon: Settings },
          { key: 'permissions', label: '8-Level Module Permissions', icon: KeyRound },
          { key: 'hr', label: 'HR Firewall (Isolated)', icon: Settings },
          { key: 'approvals', label: 'HR & Attendance Approvals', icon: ShieldCheck },
          { key: 'audit', label: 'Security Audit Log', icon: Settings },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-semibold transition ${
                tab === t.key
                  ? 'border-[#1b2936] bg-[#1b2936] text-white'
                  : 'border-[#dce3e9] bg-white text-[#4c5e6d] hover:bg-[#f4f7f9]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {err && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4" /> {err}
        </div>
      )}
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> {msg}
        </div>
      )}

      {tab === 'portal' && (
        <div className="space-y-4">
          {settings && (
            <div className="card-surface p-5 space-y-3">
              <h2 className="text-[14.5px] font-bold text-[#16232e]">Global Security Settings</h2>
              <div className="grid gap-3 md:grid-cols-3 text-xs">
                <label className="flex items-center justify-between rounded-xl border border-[#e3e9ee] bg-[#fafbfc] px-3.5 py-2.5">
                  <span className="font-semibold text-[#16232e]">Strict Portal Separation</span>
                  <input
                    type="checkbox"
                    checked={settings.strictPortalSeparation}
                    onChange={(e) => saveSettings({ strictPortalSeparation: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-[#e3e9ee] bg-[#fafbfc] px-3.5 py-2.5">
                  <span className="font-semibold text-[#16232e]">Enforce HR Firewall</span>
                  <input
                    type="checkbox"
                    checked={settings.enforceHrFirewall}
                    onChange={(e) => saveSettings({ enforceHrFirewall: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-[#e3e9ee] bg-[#fafbfc] px-3.5 py-2.5">
                  <span className="font-semibold text-[#16232e]">Client Approval Publish Lock</span>
                  <input
                    type="checkbox"
                    checked={settings.requireClientApprovalBeforePublish}
                    onChange={(e) => saveSettings({ requireClientApprovalBeforePublish: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="card-surface overflow-hidden">
            <div className="border-b border-[#e8edf1] px-5 py-3.5">
              <h3 className="text-[14px] font-bold text-[#16232e]">Explicit Portal Authorization Matrix</h3>
              <p className="text-[11.5px] text-[#738391]">
                Admin accounts default strictly to <strong>Admin Portal</strong> only; employees, juniors, HR, and Sr. PM
                default strictly to <strong>User Portal</strong> only.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-5 py-3">User</th>
                    <th className="px-3 py-3">Role</th>
                    <th className="px-3 py-3 text-center">Admin Portal</th>
                    <th className="px-5 py-3 text-center">User Portal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {employees.map((emp) => {
                    const portals = emp.portalAccess || (emp.role === 'admin' ? ['admin'] : ['user']);
                    return (
                      <tr key={emp.uid}>
                        <td className="px-5 py-2.5">
                          <div className="font-semibold text-[#16232e]">{emp.displayName}</div>
                          <div className="text-[11px] text-[#7c8c99]">{emp.email}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <RoleBadge role={emp.role} />
                          <span className="ml-2 text-[11px] text-[#738391]">{ROLE_META[emp.role].departmentLabel}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Allow Admin Portal for ${emp.displayName}`}
                            checked={portals.includes('admin')}
                            onChange={() => togglePortal(emp, 'admin')}
                          />
                        </td>
                        <td className="px-5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Allow User Portal for ${emp.displayName}`}
                            checked={portals.includes('user')}
                            onChange={() => togglePortal(emp, 'user')}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'profile' && <EnhancedProfilePage departmentName="Administration" />}
      {tab === 'permissions' && <AccessControlPage />}
      {tab === 'hr' && <HrFirewallPage />}
      {tab === 'approvals' && <HrApprovalsPage />}
      {tab === 'audit' && (
        <div className="card-surface overflow-hidden">
          <div className="border-b border-[#e8edf1] px-5 py-3.5 text-[14px] font-bold text-[#16232e]">
            Security &amp; Portal Access Audit Log ({audits.length})
          </div>
          <div className="divide-y divide-[#edf1f4]">
            {audits.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <RoleBadge role={log.actorRole} />
                  <span className={log.category === 'security' ? 'font-semibold text-[#b43c3c]' : 'text-[#2c3f4e]'}>
                    {log.message}
                  </span>
                </div>
                <span className="text-[11px] text-[#8393a1]">{new Date(log.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
