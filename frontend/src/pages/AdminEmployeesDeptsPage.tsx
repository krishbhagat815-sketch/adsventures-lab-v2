import { AlertCircle, CheckCircle2, Clock, History, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, type DynamicDepartmentSummary } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type CustomRoleRecord, type Role, type UserProfile } from '../types';

const ALL_ROLES: Role[] = [
  'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client', 'admin',
];

const NOTICE_DAY_PRESETS = [7, 15, 30, 45, 60, 90];

function calcEndDateIso(startDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(days) || days < 1) return '';
  const [y, m, d] = startDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.floor(days));
  return dt.toISOString().slice(0, 10);
}

function fmtShortDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function allowedBaseRolesForDept(deptSlug: string, isHrMode: boolean): Role[] {
  if (isHrMode || deptSlug === 'hr') return ['hr_manager', 'jr_dmm'];
  switch (deptSlug) {
    case 'social_media_marketing':
    case 'digital_marketing':
    case 'seo':
    case 'content_writing':
      return ['sr_dmm', 'jr_dmm'];
    case 'project_management':
      return ['sr_pm', 'jr_pm'];
    case 'graphic_design':
      return ['sr_gd', 'jr_gd'];
    case 'video_editing':
      return ['sr_ve', 'jr_ve'];
    case 'videography':
      return ['sr_vg', 'jr_vg'];
    case 'client_portal':
      return ['client'];
    default:
      return ALL_ROLES.filter((r) => r !== 'admin' && r !== 'hr_manager' && r !== 'client');
  }
}

export function AdminEmployeesPage({ mode = 'admin' }: { mode?: 'admin' | 'hr' }) {
  const { user, adminUser } = useAuth();
  const isHrMode = mode === 'hr';
  const isRealAdmin = !isHrMode && (adminUser?.role === 'admin' || user?.role === 'admin');
  const empApi = isHrMode ? api.hr : api.admin;
  const rolePortal = isHrMode ? 'user' : 'admin';
  const availableRoles = isHrMode ? ALL_ROLES.filter((r) => r !== 'admin') : ALL_ROLES;

  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [departments, setDepartments] = useState<DynamicDepartmentSummary[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRoleRecord[]>([]);
  const [showRolesModal, setShowRolesModal] = useState(false);
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [newRoleShort, setNewRoleShort] = useState('');
  const [newRoleDept, setNewRoleDept] = useState<string>(isHrMode ? 'hr' : 'social_media_marketing');
  const [newRoleBase, setNewRoleBase] = useState<Role>(isHrMode ? 'hr_manager' : 'sr_dmm');
  const [roleBusy, setRoleBusy] = useState(false);
  const [customRoleId, setCustomRoleId] = useState<string>('');
  const [customRoleLabel, setCustomRoleLabel] = useState<string>('');
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [noticeModalOpen, setNoticeModalOpen] = useState(false);
  const [noticeSelectedUid, setNoticeSelectedUid] = useState<string>('');
  const [noticeDays, setNoticeDays] = useState<number>(30);
  const [noticeStartDate, setNoticeStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [noticeReason, setNoticeReason] = useState<string>('');
  const [noticeBusy, setNoticeBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Form state
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [departmentSlug, setDepartmentSlug] = useState('graphic_design');
  const [designation, setDesignation] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [dateOfJoining, setDateOfJoining] = useState(() => new Date().toISOString().slice(0, 10));
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [emergencyContactNumber, setEmergencyContactNumber] = useState('');
  const [address, setAddress] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [isProbation, setIsProbation] = useState(false);
  const [autoSecurityDeposit, setAutoSecurityDeposit] = useState(true);
  const [salary, setSalary] = useState({
    basicSalary: 0,
    hra: 0,
    medicalAllowance: 0,
    cityCompensatoryAllowance: 0,
    tiffinAllowance: 0,
    assistantAllowance: 0,
    dearnessAllowance: 0,
    specialBonus: 0,
    pf: 0,
    professionalTax: 0,
    tds: 0,
    esic: 0,
    securityDeposit: 0,
  });
  const [role, setRole] = useState<Role>('jr_gd');
  const [seniorUid, setSeniorUid] = useState<string>('');
  const [allowedDepts, setAllowedDepts] = useState<string[]>([]);
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    try {
      const [e, d, cr] = await Promise.all([
        empApi.employees(),
        empApi.departments(),
        api.customRoles.list(rolePortal).catch(() => ({ roles: [] })),
      ]);
      setEmployees(e.employees);
      setDepartments(d.departments);
      setCustomRoles(cr.roles);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load employees.');
    }
  }, [empApi, rolePortal]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setDisplayName('');
    setEmail('');
    setPassword('');
    setDepartmentSlug(departments[0]?.slug || 'graphic_design');
    setDesignation('');
    setEmployeeCode('');
    setDateOfJoining(new Date().toISOString().slice(0, 10));
    setDateOfBirth('');
    setContactNumber('');
    setEmergencyContactNumber('');
    setAddress('');
    setBankName('');
    setBankAccountNumber('');
    setIfscCode('');
    setIsProbation(false);
    setAutoSecurityDeposit(true);
    setSalary({
      basicSalary: 0,
      hra: 0,
      medicalAllowance: 0,
      cityCompensatoryAllowance: 0,
      tiffinAllowance: 0,
      assistantAllowance: 0,
      dearnessAllowance: 0,
      specialBonus: 0,
      pf: 0,
      professionalTax: 0,
      tds: 0,
      esic: 0,
      securityDeposit: 0,
    });
    setRole('jr_gd');
    setCustomRoleId('');
    setCustomRoleLabel('');
    setSeniorUid('u_sr_pm');
    setAllowedDepts([]);
    setActive(true);
    setErr('');
    setMsg('');
    setShowCreate(true);
  };

  const openEdit = (emp: UserProfile) => {
    setEditing(emp);
    setDisplayName(emp.displayName);
    setEmail(emp.email);
    setDepartmentSlug(emp.departmentSlug || 'project_management');
    setDesignation(emp.designation || ROLE_META[emp.role].label);
    setEmployeeCode(emp.employeeCode || '');
    setDateOfJoining(emp.dateOfJoining || emp.createdAt.slice(0, 10));
    setDateOfBirth(emp.dateOfBirth || '');
    setContactNumber(emp.contactNumber || '');
    setEmergencyContactNumber(emp.emergencyContactNumber || '');
    setAddress(emp.address || '');
    setBankName(emp.bankName || '');
    setBankAccountNumber(emp.bankAccountNumber || '');
    setIfscCode(emp.ifscCode || '');
    setIsProbation(Boolean(emp.isProbation));
    const basicVal = emp.salaryStructure?.basicSalary ?? 0;
    const savedSec = emp.salaryStructure?.securityDeposit ?? 0;
    const shouldAuto =
      emp.salaryStructure?.autoSecurityDeposit !== undefined
        ? emp.salaryStructure.autoSecurityDeposit
        : savedSec === Math.round(basicVal * 0.1);
    setAutoSecurityDeposit(shouldAuto);
    setSalary({
      basicSalary: basicVal,
      hra: emp.salaryStructure?.hra ?? 0,
      medicalAllowance: emp.salaryStructure?.medicalAllowance ?? 0,
      cityCompensatoryAllowance: emp.salaryStructure?.cityCompensatoryAllowance ?? 0,
      tiffinAllowance: emp.salaryStructure?.tiffinAllowance ?? 0,
      assistantAllowance: emp.salaryStructure?.assistantAllowance ?? 0,
      dearnessAllowance: emp.salaryStructure?.dearnessAllowance ?? 0,
      specialBonus: emp.salaryStructure?.specialBonus ?? 0,
      pf: emp.salaryStructure?.pf ?? 0,
      professionalTax: emp.salaryStructure?.professionalTax ?? 0,
      tds: emp.salaryStructure?.tds ?? 0,
      esic: emp.salaryStructure?.esic ?? 0,
      securityDeposit: shouldAuto ? Math.round(basicVal * 0.1) : savedSec,
    });
    setRole(emp.role);
    setCustomRoleId(emp.customRoleId || '');
    setCustomRoleLabel(emp.customRoleLabel || '');
    setSeniorUid(emp.seniorUid || '');
    setAllowedDepts(emp.allowedDepartments || [emp.departmentSlug || 'project_management']);
    setActive(emp.active);
    setErr('');
    setMsg('');
    setShowCreate(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      if (editing) {
        const nextEmailTrim = email.trim().toLowerCase();
        const basePatch = {
          displayName: displayName.trim(),
          departmentSlug,
          designation: designation.trim(),
          employeeCode: employeeCode.trim(),
          dateOfJoining: dateOfJoining.trim(),
          dateOfBirth: dateOfBirth.trim(),
          contactNumber: contactNumber.trim(),
          emergencyContactNumber: emergencyContactNumber.trim(),
          address: address.trim(),
          bankName: bankName.trim(),
          bankAccountNumber: bankAccountNumber.trim(),
          ifscCode: ifscCode.trim().toUpperCase(),
          isProbation,
          salaryStructure: {
            ...salary,
            securityDeposit: autoSecurityDeposit ? Math.round(salary.basicSalary * 0.1) : salary.securityDeposit,
            autoSecurityDeposit,
          },
          role,
          customRoleId: customRoleId || null,
          customRoleLabel: customRoleLabel || null,
          seniorUid: seniorUid || null,
          allowedDepartments: Array.from(new Set([departmentSlug, ...allowedDepts])),
          active,
        };
        if (!isHrMode && isRealAdmin && nextEmailTrim && nextEmailTrim !== editing.email.toLowerCase()) {
          await api.admin.updateEmployee(editing.uid, { ...basePatch, email: nextEmailTrim });
        } else {
          await empApi.updateEmployee(editing.uid, basePatch);
        }
        setMsg(`Updated "${displayName}". If department changed, old department access is revoked and history is preserved.`);
      } else {
        await empApi.createEmployee({
          displayName: displayName.trim(),
          email: email.trim(),
          password: password || undefined,
          departmentSlug,
          designation: designation.trim() || undefined,
          employeeCode: employeeCode.trim() || undefined,
          dateOfJoining: dateOfJoining.trim() || undefined,
          dateOfBirth: dateOfBirth.trim() || undefined,
          contactNumber: contactNumber.trim() || undefined,
          emergencyContactNumber: emergencyContactNumber.trim() || undefined,
          address: address.trim() || undefined,
          bankName: bankName.trim() || undefined,
          bankAccountNumber: bankAccountNumber.trim() || undefined,
          ifscCode: ifscCode.trim().toUpperCase() || undefined,
          isProbation,
          salaryStructure: {
            ...salary,
            securityDeposit: autoSecurityDeposit ? Math.round(salary.basicSalary * 0.1) : salary.securityDeposit,
            autoSecurityDeposit,
          },
          role,
          customRoleId: customRoleId || null,
          customRoleLabel: customRoleLabel || null,
          seniorUid: seniorUid || null,
          allowedDepartments: Array.from(new Set([departmentSlug, ...allowedDepts])),
          active,
        });
        setMsg(`Created "${displayName}" assigned to ${departmentSlug}. They will auto-redirect to /user/dept/${departmentSlug} on login.`);
      }
      setShowCreate(false);
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Save failed.');
    }
  };

  const noticeEligibleEmployees = employees.filter((e) => e.role !== 'admin' && e.role !== 'client');
  const noticeTarget = noticeEligibleEmployees.find((e) => e.uid === noticeSelectedUid) || null;
  const onNoticeCount = employees.filter((e) => e.noticePeriod?.active).length;

  const openNoticeModal = (emp?: UserProfile) => {
    setErr('');
    setMsg('');
    if (emp) {
      setNoticeSelectedUid(emp.uid);
      setNoticeDays(emp.noticePeriod?.active ? emp.noticePeriod.days : 30);
      setNoticeStartDate(emp.noticePeriod?.active ? emp.noticePeriod.startDate : new Date().toISOString().slice(0, 10));
      setNoticeReason(emp.noticePeriod?.active ? emp.noticePeriod.reason || '' : '');
    } else {
      setNoticeSelectedUid('');
      setNoticeDays(30);
      setNoticeStartDate(new Date().toISOString().slice(0, 10));
      setNoticeReason('');
    }
    setNoticeModalOpen(true);
  };

  const handleNoticeEmployeeChange = (uid: string) => {
    setNoticeSelectedUid(uid);
    const emp = noticeEligibleEmployees.find((e) => e.uid === uid);
    setNoticeDays(emp?.noticePeriod?.active ? emp.noticePeriod.days : 30);
    setNoticeStartDate(emp?.noticePeriod?.active ? emp.noticePeriod.startDate : new Date().toISOString().slice(0, 10));
    setNoticeReason(emp?.noticePeriod?.active ? emp.noticePeriod.reason || '' : '');
  };

  const handleSaveNoticePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeTarget) {
      setErr('Please select an employee to put on notice period.');
      return;
    }
    const daysNum = Math.floor(Number(noticeDays));
    if (!Number.isFinite(daysNum) || daysNum < 1 || daysNum > 365) {
      setErr('Notice period must be between 1 and 365 days.');
      return;
    }
    setNoticeBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await empApi.setNoticePeriod(noticeTarget.uid, {
        days: daysNum,
        startDate: noticeStartDate,
        reason: noticeReason.trim() || undefined,
      });
      const np = res.employee.noticePeriod;
      setMsg(
        `Notice period set for "${noticeTarget.displayName}": ${daysNum} day(s)` +
          (np?.endDate ? ` (Last working day: ${fmtShortDate(np.endDate)}).` : '.')
      );
      setNoticeModalOpen(false);
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not update notice period.');
    } finally {
      setNoticeBusy(false);
    }
  };

  const handleClearNoticePeriod = async () => {
    if (!noticeTarget) return;
    setNoticeBusy(true);
    setErr('');
    setMsg('');
    try {
      await empApi.clearNoticePeriod(noticeTarget.uid);
      setMsg(`Removed active notice period for "${noticeTarget.displayName}".`);
      setNoticeModalOpen(false);
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not remove notice period.');
    } finally {
      setNoticeBusy(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleLabel.trim()) return;
    setRoleBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await api.customRoles.create(
        {
          label: newRoleLabel.trim(),
          short: newRoleShort.trim() || undefined,
          baseRole: newRoleBase,
          departmentSlug: isHrMode ? 'hr' : newRoleDept,
        },
        rolePortal
      );
      setCustomRoles((prev) => [res.role, ...prev]);
      setNewRoleLabel('');
      setNewRoleShort('');
      setMsg(`Custom role "${res.role.label}" created! It is now available in the Role dropdown.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not create custom role.');
    } finally {
      setRoleBusy(false);
    }
  };

  const handleDeleteCustomRole = async (cr: CustomRoleRecord) => {
    if (!window.confirm(`Delete custom role "${cr.label}"? All existing employees & history will be preserved.`)) return;
    setRoleBusy(true);
    setErr('');
    setMsg('');
    try {
      await api.customRoles.remove(cr.id, rolePortal);
      setCustomRoles((prev) => prev.filter((r) => r.id !== cr.id));
      if (customRoleId === cr.id) {
        setCustomRoleId('');
        setCustomRoleLabel('');
      }
      setMsg(`Removed custom role "${cr.label}". Existing employees are safe.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not remove custom role.');
    } finally {
      setRoleBusy(false);
    }
  };

  const deptMap = new Map(departments.map((d) => [d.slug, d.name]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">Employee Management</h2>
          <p className="text-[11.5px] text-[#738391]">
            Assign department, designation, role &amp; reporting manager. Reassigning a department automatically updates login redirect.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setErr('');
              setMsg('');
              const startDept = isHrMode ? 'hr' : departments[0]?.slug || 'social_media_marketing';
              setNewRoleDept(startDept);
              const matching = allowedBaseRolesForDept(startDept, isHrMode);
              setNewRoleBase(matching[0] || (isHrMode ? 'hr_manager' : 'jr_dmm'));
              setShowRolesModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#dce3e9] bg-white px-3.5 py-2 text-xs font-bold text-[#16232e] transition hover:bg-[#f4f7f9]"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#4e6c87]" />
            Manage Roles{customRoles.length > 0 ? ` (${customRoles.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => openNoticeModal()}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-100"
          >
            <Clock className="h-3.5 w-3.5" />
            Notice Period{onNoticeCount > 0 ? ` (${onNoticeCount})` : ''}
          </button>
          <button type="button" onClick={openCreate} className="btn-primary py-2 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Employee
          </button>
        </div>
      </div>

      {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
      {msg && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e8edf1] bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
              <tr>
                <th className="px-5 py-3">Employee</th>
                <th className="px-3 py-3">Department</th>
                <th className="px-3 py-3">Designation</th>
                <th className="px-3 py-3">Role</th>
                <th className="px-3 py-3">Auto Redirect</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf1f4]">
              {employees.map((emp) => {
                const slug = emp.departmentSlug || 'project_management';
                const histCount = emp.previousDepartmentHistory?.length || 0;
                return (
                  <tr key={emp.uid} className="hover:bg-[#f8fafb]">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-[#16232e]">{emp.displayName}</div>
                      <div className="text-[11px] text-[#7c8c99]">{emp.email}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#2c3f4e]">{deptMap.get(slug) || slug}</div>
                      {histCount > 0 && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-[#8393a1]">
                          <History className="h-3 w-3" /> {histCount} transfer(s) preserved
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[#4c5e6d]">{emp.designation || ROLE_META[emp.role].label}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <RoleBadge role={emp.role} />
                        {emp.customRoleLabel && (
                          <span className="inline-flex rounded-full border border-[#d2e3fc] bg-[#eef4ff] px-2 py-0.5 text-[9.5px] font-bold text-[#1d4ed8]">
                            {emp.customRoleLabel}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <code className="rounded bg-[#eef3f7] px-2 py-0.5 text-[10.5px] text-[#334e66]">
                        {emp.role === 'admin' ? '/admin/dashboard' : `/user/dept/${slug}`}
                      </code>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        {!emp.active ? (
                          <span className="inline-flex rounded-full bg-[#fbeaea] px-2.5 py-0.5 text-[11px] font-semibold text-[#b43c3c]">
                            Inactive
                          </span>
                        ) : emp.role === 'client' ? (
                          <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045]">
                            Active
                          </span>
                        ) : emp.noticePeriod?.active ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openNoticeModal(emp)}
                              title={`Notice period: ${emp.noticePeriod.startDate} to ${emp.noticePeriod.endDate}${emp.noticePeriod.reason ? ` — ${emp.noticePeriod.reason}` : ''}. Click to edit or remove.`}
                              className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 transition hover:bg-amber-200 whitespace-nowrap"
                            >
                              <Clock className="h-3 w-3" /> Notice Period
                            </button>
                            <span className="text-[10px] font-semibold text-amber-800 whitespace-nowrap">
                              {emp.noticePeriod.days} days · till {fmtShortDate(emp.noticePeriod.endDate)}
                            </span>
                          </>
                        ) : emp.role === 'admin' ? (
                          <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045]">
                            Working
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openNoticeModal(emp)}
                            title="Currently Working. Click to manually place on Notice Period."
                            className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[11px] font-semibold text-[#177045] transition hover:bg-[#d1ebd9]"
                          >
                            Working
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      {!(isHrMode && emp.role === 'admin') ? (
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <button type="button" onClick={() => openEdit(emp)} className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]">
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          {emp.role !== 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextActive = !emp.active;
                                  if (
                                    !nextActive &&
                                    !window.confirm(
                                      `Deactivate "${emp.displayName}"?\n\nThey will not be able to log in until reactivated. All history and data stay safe.`
                                    )
                                  ) {
                                    return;
                                  }
                                  setErr('');
                                  setMsg('');
                                  try {
                                    await empApi.updateEmployee(emp.uid, { active: nextActive });
                                    setMsg(
                                      nextActive
                                        ? `"${emp.displayName}" is now ACTIVE and can log in.`
                                        : `"${emp.displayName}" is now INACTIVE (login blocked, data preserved).`
                                    );
                                    load();
                                  } catch (error) {
                                    setErr(error instanceof Error ? error.message : 'Could not update status.');
                                  }
                                }}
                                title={emp.active ? 'Click to deactivate login' : 'Click to reactivate login'}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  emp.active
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                              >
                                {emp.active ? 'Active' : 'Inactive'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!window.confirm(`Delete employee "${emp.displayName}"? Historical tasks and audit records will be preserved.`)) return;
                                  setErr('');
                                  setMsg('');
                                  try {
                                    await empApi.deleteEmployee(emp.uid);
                                    setMsg(`Deleted employee "${emp.displayName}".`);
                                    load();
                                  } catch (error) {
                                    setErr(error instanceof Error ? error.message : 'Could not delete employee.');
                                  }
                                }}
                                aria-label={`Delete ${emp.displayName}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3 w-3" /> Delete
                              </button>
                              {emp.noticePeriod?.active && (
                                <button
                                  type="button"
                                  onClick={() => openNoticeModal(emp)}
                                  aria-label={`Manage Notice Period for ${emp.displayName}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:bg-amber-200"
                                >
                                  <Clock className="h-3 w-3" />
                                  Notice ({emp.noticePeriod.days}d)
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#7c8c99]">Admin Protected</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/55 p-4">
          <form onSubmit={handleSave} className="card-surface max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-3">
              <h3 className="text-[15px] font-bold text-[#16232e]">
                {editing ? `Edit Employee — ${editing.displayName}` : 'Create New Employee'}
              </h3>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Employee Name</label>
                <input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="field-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">
                  Email Address {editing && !isRealAdmin && <span className="text-[10px] font-medium text-[#7c8c99]">(Admin only)</span>}
                </label>
                <input
                  required
                  type="email"
                  autoComplete="off"
                  disabled={Boolean(editing) && !isRealAdmin}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field-input disabled:bg-[#f4f7f9]"
                />
              </div>
              {!editing && (
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Initial Login Password (min 6 chars)</label>
                  <input required type="password" autoComplete="new-password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set secure initial password" className="field-input" />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Primary Department (Auto-Redirect)</label>
                <select value={departmentSlug} onChange={(e) => setDepartmentSlug(e.target.value)} className="field-input">
                  {departments.map((d) => (
                    <option key={d.slug} value={d.slug}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Designation</label>
                <input value={designation} onChange={(e) => setDesignation(e.target.value)} placeholder="e.g., Graphic Designer" className="field-input" />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#556776]">Role</label>
                  <button
                    type="button"
                    onClick={() => {
                      const startDept = isHrMode ? 'hr' : departmentSlug;
                      setNewRoleDept(startDept);
                      const matching = allowedBaseRolesForDept(startDept, isHrMode);
                      setNewRoleBase(matching[0] || (isHrMode ? 'hr_manager' : 'jr_dmm'));
                      setShowRolesModal(true);
                    }}
                    className="text-[10.5px] font-bold text-[#4e6c87] hover:underline"
                  >
                    + Add Role
                  </button>
                </div>
                <select
                  value={customRoleId ? `custom:${customRoleId}` : role}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('custom:')) {
                      const id = val.slice(7);
                      const cr = customRoles.find((c) => c.id === id);
                      if (cr) {
                        setRole(cr.baseRole);
                        setCustomRoleId(cr.id);
                        setCustomRoleLabel(cr.label);
                        if (!editing) {
                          setDepartmentSlug(cr.departmentSlug);
                          if (!designation.trim()) setDesignation(cr.label);
                        }
                      }
                    } else {
                      setRole(val as Role);
                      setCustomRoleId('');
                      setCustomRoleLabel('');
                    }
                  }}
                  className="field-input"
                >
                  <optgroup label="Built-in System Roles (Protected)">
                    {availableRoles.map((r) => (
                      <option key={r} value={r}>{ROLE_META[r].label}</option>
                    ))}
                  </optgroup>
                  {customRoles.length > 0 && (
                    <optgroup label="Custom Roles">
                      {customRoles.map((cr) => (
                        <option key={cr.id} value={`custom:${cr.id}`}>
                          {cr.label} ({cr.short})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Reporting Manager</label>
                <select value={seniorUid} onChange={(e) => setSeniorUid(e.target.value)} className="field-input">
                  <option value="">None / Executive</option>
                  {employees.filter((e) => e.uid !== editing?.uid).map((e) => (
                    <option key={e.uid} value={e.uid}>{e.displayName} ({ROLE_META[e.role].short})</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Personal & Contact Details */}
            <div className="space-y-3 rounded-xl border border-[#e3e9ee] bg-[#fafbfc] p-3.5">
              <div className="text-[11.5px] font-bold uppercase tracking-wider text-[#334656]">
                Personal &amp; Contact Details
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Birthdate</label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Contact Number</label>
                  <input
                    type="tel"
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                    placeholder="e.g., +91 9876543210"
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Emergency Contact No.</label>
                  <input
                    type="tel"
                    value={emergencyContactNumber}
                    onChange={(e) => setEmergencyContactNumber(e.target.value)}
                    placeholder="e.g., +91 9876501234"
                    className="field-input text-xs"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Address</label>
                  <textarea
                    rows={3}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Enter full residential address (House/Flat No., Street, Area, City, State, PIN Code)…"
                    className="field-input text-xs leading-relaxed"
                  />
                </div>
              </div>
            </div>

            {/* Payroll & Bank Details (auto-fetched into Payroll & Salary Slips!) */}
            <div className="space-y-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff]/60 p-3.5">
              <div className="text-[11.5px] font-bold uppercase tracking-wider text-[#1b2936]">
                Payroll &amp; Bank Details (Auto-fetched in Salary Slip)
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Employee Code</label>
                  <input
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="e.g., AVL/EMP/0027"
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Date of Joining</label>
                  <input
                    type="date"
                    value={dateOfJoining}
                    onChange={(e) => setDateOfJoining(e.target.value)}
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Bank Name</label>
                  <input
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g., IDBI Bank Ltd."
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Bank Account No.</label>
                  <input
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    placeholder="Enter account number"
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">IFSC Code</label>
                  <input
                    value={ifscCode}
                    onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                    placeholder="e.g., IBKL0000282"
                    className="field-input text-xs uppercase"
                  />
                </div>
                <label className="mt-5 flex items-center gap-2 text-xs font-semibold text-[#9b6b12]">
                  <input
                    type="checkbox"
                    checked={isProbation}
                    onChange={(e) => setIsProbation(e.target.checked)}
                  />
                  <span>On Probation (0 Paid Leave / month)</span>
                </label>
              </div>
            </div>

            {/* Monthly Salary Structure (Auto-fetched into Payroll & Salary Slips!) */}
            <div className="space-y-3 rounded-xl border border-[#cde6d8] bg-[#f4fbf7] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11.5px] font-bold uppercase tracking-wider text-[#157547]">
                  Monthly Salary Structure (Auto-fetched in Payroll)
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#157547] border border-[#cde6d8]">
                  Est. Net: Rs.
                  {(
                    salary.basicSalary +
                    salary.hra +
                    salary.medicalAllowance +
                    salary.cityCompensatoryAllowance +
                    salary.tiffinAllowance +
                    salary.assistantAllowance +
                    salary.dearnessAllowance +
                    salary.specialBonus -
                    (salary.pf + salary.professionalTax + salary.tds + salary.esic + salary.securityDeposit)
                  ).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(
                  [
                    ['basicSalary', 'Basic Salary'],
                    ['hra', 'HRA'],
                    ['medicalAllowance', 'Medical'],
                    ['cityCompensatoryAllowance', 'City Comp.'],
                    ['tiffinAllowance', 'Tiffin'],
                    ['assistantAllowance', 'Assistant'],
                    ['dearnessAllowance', 'Dearness'],
                    ['specialBonus', 'Special Bonus'],
                  ] as [keyof typeof salary, string][]
                ).map(([k, lbl]) => (
                  <div key={k}>
                    <label className="mb-0.5 block text-[10.5px] font-semibold text-[#556776]">{lbl}</label>
                    <input
                      type="number"
                      min={0}
                      placeholder="0"
                      value={salary[k] === 0 ? '' : salary[k]}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/^0+(?=\d)/, '');
                        const val = clean === '' ? 0 : Math.max(0, Number(clean) || 0);
                        setSalary((p) => ({
                          ...p,
                          [k]: val,
                          ...(k === 'basicSalary' && autoSecurityDeposit
                            ? { securityDeposit: Math.round(val * 0.1) }
                            : {}),
                        }));
                      }}
                      className="field-input py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
              <div className="border-t border-[#d8eee1] pt-2.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#a93b3b]">
                    Default Monthly Deductions (Rs.)
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#cde6d8] bg-white px-2.5 py-0.5 text-[10.5px] font-bold text-[#157547]">
                    <input
                      type="checkbox"
                      checked={autoSecurityDeposit}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAutoSecurityDeposit(checked);
                        setSalary((p) => ({
                          ...p,
                          securityDeposit: checked ? Math.round(p.basicSalary * 0.1) : 0,
                        }));
                      }}
                    />
                    <span>Sec. Deposit: Auto 10% of Basic (Rs.{Math.round(salary.basicSalary * 0.1).toLocaleString('en-IN')})</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {(
                    [
                      ['pf', 'PF'],
                      ['professionalTax', 'PT'],
                      ['tds', 'TDS'],
                      ['esic', 'ESIC'],
                      ['securityDeposit', 'Sec. Deposit'],
                    ] as [keyof typeof salary, string][]
                  ).map(([k, lbl]) => {
                    const isAutoSec = k === 'securityDeposit' && autoSecurityDeposit;
                    return (
                      <div key={k}>
                        <label className="mb-0.5 block text-[10.5px] font-semibold text-[#556776]">
                          {lbl}{isAutoSec ? ' (10%)' : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          disabled={isAutoSec}
                          placeholder="0"
                          value={salary[k] === 0 ? '' : salary[k]}
                          onChange={(e) => {
                            const clean = e.target.value.replace(/^0+(?=\d)/, '');
                            setSalary((p) => ({ ...p, [k]: clean === '' ? 0 : Math.max(0, Number(clean) || 0) }));
                          }}
                          className={`field-input py-1.5 text-xs ${isAutoSec ? 'bg-[#eef6f1] font-bold text-[#157547]' : ''}`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">
                Additional Authorised Departments (e.g., for Sr. Project Manager)
              </label>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#e3e9ee] bg-[#fafbfc] p-3 text-xs">
                {departments.map((d) => {
                  const locked = d.slug === departmentSlug;
                  const disabledHr = d.slug === 'hr' && role !== 'admin' && role !== 'hr_manager';
                  return (
                    <label key={d.slug} className={`flex items-center gap-2 ${disabledHr ? 'opacity-45' : ''}`}>
                      <input
                        type="checkbox"
                        checked={locked || allowedDepts.includes(d.slug)}
                        disabled={locked || disabledHr}
                        onChange={(e) =>
                          setAllowedDepts((prev) =>
                            e.target.checked ? [...prev, d.slug] : prev.filter((s) => s !== d.slug)
                          )
                        }
                      />
                      <span>{d.name} {locked ? '(Primary)' : ''}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-[#16232e]">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Account Active
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">{editing ? 'Save Changes' : 'Create Employee'}</button>
            </div>
          </form>
        </div>
      )}

      {showRolesModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#16232e]/55 p-4" onClick={() => setShowRolesModal(false)}>
          <div
            className="card-surface max-h-[90vh] w-full max-w-xl overflow-y-auto p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-[15px] font-bold text-[#16232e]">
                  <ShieldCheck className="h-4 w-4 text-[#4e6c87]" />
                  Manage Roles (Dynamic Custom Roles)
                </h3>
                <p className="mt-0.5 text-[11px] text-[#6d7f8e]">
                  Add new custom roles anytime. All 13 built-in system roles stay safely preserved and cannot be deleted.
                </p>
              </div>
              <button type="button" onClick={() => setShowRolesModal(false)} className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomRole} className="space-y-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff]/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#1b2936]">
                + Create New Custom Role
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Role Name *</label>
                  <input
                    required
                    minLength={2}
                    maxLength={60}
                    value={newRoleLabel}
                    onChange={(e) => setNewRoleLabel(e.target.value)}
                    placeholder={isHrMode ? 'e.g., Jr. HR Executive' : 'e.g., Accountant, SEO Lead'}
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Short Badge (Optional)</label>
                  <input
                    maxLength={16}
                    value={newRoleShort}
                    onChange={(e) => setNewRoleShort(e.target.value)}
                    placeholder={isHrMode ? 'e.g., Jr. HR' : 'e.g., ACCT'}
                    className="field-input text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Default Department</label>
                  <select
                    disabled={isHrMode}
                    value={isHrMode ? 'hr' : newRoleDept}
                    onChange={(e) => {
                      const nextDept = e.target.value;
                      setNewRoleDept(nextDept);
                      const matching = allowedBaseRolesForDept(nextDept, isHrMode);
                      if (matching.length > 0 && !matching.includes(newRoleBase)) {
                        setNewRoleBase(matching[0]);
                      }
                    }}
                    className="field-input text-xs disabled:opacity-70"
                  >
                    {departments.map((d) => (
                      <option key={d.slug} value={d.slug}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Permission Level (Base Role)</label>
                  <select
                    value={
                      allowedBaseRolesForDept(isHrMode ? 'hr' : newRoleDept, isHrMode).includes(newRoleBase)
                        ? newRoleBase
                        : allowedBaseRolesForDept(isHrMode ? 'hr' : newRoleDept, isHrMode)[0] || 'jr_dmm'
                    }
                    onChange={(e) => setNewRoleBase(e.target.value as Role)}
                    className="field-input text-xs"
                  >
                    {allowedBaseRolesForDept(isHrMode ? 'hr' : newRoleDept, isHrMode).map((r) => (
                      <option key={r} value={r}>
                        {isHrMode && r === 'jr_dmm' ? 'Jr. HR Level (HR Only)' : ROLE_META[r].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={roleBusy} className="btn-primary py-1.5 text-xs">
                  <Plus className="h-3.5 w-3.5" /> {roleBusy ? 'Adding…' : 'Add Custom Role'}
                </button>
              </div>
            </form>

            <div>
              <div className="mb-2 text-[11.5px] font-bold text-[#16232e]">
                Custom Roles ({customRoles.length})
              </div>
              {customRoles.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#dce3e9] p-4 text-center text-xs text-[#738391]">
                  No custom roles added yet. Create one above!
                </div>
              ) : (
                <div className="divide-y divide-[#edf1f4] rounded-xl border border-[#e8edf1]">
                  {customRoles.map((cr) => (
                    <div key={cr.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#16232e]">{cr.label}</span>
                          <span className="rounded-full bg-[#eef4ff] px-2 py-0.5 text-[10px] font-bold text-[#1d4ed8]">{cr.short}</span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-[#738391]">
                          Dept: {deptMap.get(cr.departmentSlug) || cr.departmentSlug} · Inherits: {ROLE_META[cr.baseRole].label}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={roleBusy}
                        onClick={() => void handleDeleteCustomRole(cr)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 text-[11.5px] font-bold text-[#16232e]">
                Built-in System Roles ({availableRoles.length}) — Protected
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableRoles.map((r) => (
                  <span
                    key={r}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e9ee] bg-[#fafbfc] px-2.5 py-1 text-[11px] font-semibold text-[#4c5e6d]"
                  >
                    {ROLE_META[r].label}
                    <span className="rounded bg-[#e8edf1] px-1.5 py-0.5 text-[9px] font-bold text-[#6d7f8e]">System</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {noticeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/55 p-4">
          <form onSubmit={handleSaveNoticePeriod} className="card-surface w-full max-w-md space-y-4 p-5">
            <div className="flex items-start justify-between border-b border-[#edf1f4] pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-[15px] font-bold text-[#16232e]">
                  <Clock className="h-4 w-4 text-amber-600" />
                  Assign Notice Period
                </h3>
                <p className="mt-0.5 text-[11.5px] text-[#6d7f8e]">
                  Manually select only the employee you want to place on notice period.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNoticeModalOpen(false)}
                className="rounded-lg p-1 text-[#738391] hover:bg-[#f1f5f9]"
                aria-label="Close notice period dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">
                Select Employee <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={noticeSelectedUid}
                onChange={(e) => handleNoticeEmployeeChange(e.target.value)}
                className="field-input text-xs"
              >
                <option value="">-- Choose an employee --</option>
                {noticeEligibleEmployees.map((emp) => (
                  <option key={emp.uid} value={emp.uid}>
                    {emp.displayName} ({ROLE_META[emp.role].short})
                    {emp.noticePeriod?.active ? ` — On Notice (${emp.noticePeriod.days}d)` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#556776]">
                Quick Select Duration (Days)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {NOTICE_DAY_PRESETS.map((d) => {
                  const selected = Number(noticeDays) === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setNoticeDays(d)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                        selected
                          ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                          : 'border-[#dce3e9] bg-white text-[#334656] hover:border-amber-300 hover:bg-amber-50'
                      }`}
                    >
                      {d} Days
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Custom Days (1–365)</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={365}
                  placeholder="e.g., 30"
                  value={noticeDays === 0 ? '' : noticeDays}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/^0+(?=\d)/, '');
                    setNoticeDays(clean === '' ? 0 : Math.max(0, Math.floor(Number(clean) || 0)));
                  }}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Start Date</label>
                <input
                  type="date"
                  required
                  value={noticeStartDate}
                  onChange={(e) => setNoticeStartDate(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            {calcEndDateIso(noticeStartDate, noticeDays) && (
              <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
                <span className="text-[11.5px] font-semibold text-amber-900">Last Working Day</span>
                <span className="text-xs font-extrabold text-amber-950">
                  {fmtShortDate(calcEndDateIso(noticeStartDate, noticeDays))} ({noticeDays} days)
                </span>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#556776]">Note / Reason (Optional)</label>
              <input
                value={noticeReason}
                onChange={(e) => setNoticeReason(e.target.value)}
                maxLength={300}
                placeholder="e.g., Resignation submitted, handover in progress..."
                className="field-input text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1f4] pt-3">
              <div>
                {noticeTarget?.noticePeriod?.active && (
                  <button
                    type="button"
                    disabled={noticeBusy}
                    onClick={handleClearNoticePeriod}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    Remove Notice
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={noticeBusy}
                  onClick={() => setNoticeModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={noticeBusy || !noticeTarget}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                >
                  {noticeBusy ? 'Saving...' : 'Save Notice Period'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function AdminDepartmentsPage() {
  const [departments, setDepartments] = useState<DynamicDepartmentSummary[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [menusCsv, setMenusCsv] = useState('Assigned Tasks, Projects, Submissions, Review & Revisions');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.admin.departments();
      setDepartments(res.departments);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load departments.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const customMenus = menusCsv.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await api.admin.createDepartment({
        name: name.trim(),
        code: code.trim() || undefined,
        description: description.trim(),
        customMenus,
      });
      setMsg(`Created department "${res.department.name}" → route /user/dept/${res.department.slug}`);
      setName('');
      setCode('');
      setDescription('');
      setShowAdd(false);
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not create department.');
    }
  };

  const handleDeleteDept = async (d: DynamicDepartmentSummary) => {
    setErr('');
    setMsg('');
    const note =
      d.members > 0
        ? `Delete "${d.name}"? Its ${d.members} assigned employee(s) will be automatically moved to another active department (all tasks & history preserved).`
        : `Delete department "${d.name}"?`;
    if (!window.confirm(note)) return;
    try {
      const res = await api.admin.deleteDepartment(d.slug);
      setMsg(
        res.reassignedCount && res.reassignedCount > 0
          ? `Deleted "${d.name}". Safely moved ${res.reassignedCount} employee(s) to "${res.fallbackSlug}".`
          : `Deleted department "${d.name}".`
      );
      load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not delete department.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">Dynamic Departments ({departments.length})</h2>
          <p className="text-[11.5px] text-[#738391]">
            Create or delete departments with tailored employee sidebars and automatic login dashboards.
          </p>
        </div>
        <button type="button" onClick={() => setShowAdd(true)} className="btn-primary py-2 text-xs">
          <Plus className="h-3.5 w-3.5" /> Create Department
        </button>
      </div>

      {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
      {msg && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {departments.map((d) => (
          <div key={d.slug} className="card-surface flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e6eef1] text-[10.5px] font-bold text-[#2f4d5e]">
                    {d.code}
                  </span>
                  <div>
                    <h3 className="text-[13.5px] font-bold text-[#16232e]">{d.name}</h3>
                    <code className="text-[10px] text-[#738391]">/user/dept/{d.slug}</code>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteDept(d)}
                  title={`Delete ${d.name}`}
                  aria-label={`Delete ${d.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 transition hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-2.5 text-[11.5px] text-[#6d7f8e]">{d.description || 'Dynamic department workspace'}</p>
              <div className="mt-2.5 flex flex-wrap gap-1">
                {d.menuItems.slice(0, 5).map((m) => (
                  <span key={m.key} className="rounded bg-[#f3f6f8] px-2 py-0.5 text-[10px] font-medium text-[#4c5e6d]">
                    {m.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#f1f4f7] pt-3">
              <div><div className="text-[15px] font-bold text-[#16232e]">{d.members}</div><div className="text-[10px] text-[#7c8c99]">Members</div></div>
              <div><div className="text-[15px] font-bold text-[#16232e]">{d.tasks}</div><div className="text-[10px] text-[#7c8c99]">Tasks</div></div>
              <div><div className="text-[15px] font-bold text-[#16232e]">{d.open}</div><div className="text-[10px] text-[#7c8c99]">Open</div></div>
            </div>
          </div>
        ))}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16232e]/55 p-4">
          <form onSubmit={handleCreate} className="card-surface w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between border-b border-[#edf1f4] pb-2.5">
              <h3 className="text-sm font-bold text-[#16232e]">Create New Department</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="rounded p-1 text-[#738391] hover:bg-[#f1f5f9]"><X className="h-4 w-4" /></button>
            </div>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Department name (e.g., Brand Strategy)" className="field-input" />
            <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} placeholder="Short code (e.g., BS)" className="field-input" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" className="field-input" />
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Sidebar Menus (comma-separated)</label>
              <input value={menusCsv} onChange={(e) => setMenusCsv(e.target.value)} className="field-input text-xs" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary">Cancel</button>
              <button type="submit" className="btn-primary">Create Department</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
