import { AlertCircle, CheckCircle2, History, Pencil, Plus, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api, type DynamicDepartmentSummary } from '../api';
import { RoleBadge } from '../components/RoleBadge';
import { ROLE_META, type Role, type UserProfile } from '../types';

const ALL_ROLES: Role[] = [
  'sr_dmm', 'jr_dmm', 'sr_pm', 'jr_pm', 'sr_gd', 'jr_gd', 'sr_ve', 'jr_ve', 'sr_vg', 'jr_vg', 'hr_manager', 'client', 'admin',
];

export function AdminEmployeesPage({ mode = 'admin' }: { mode?: 'admin' | 'hr' }) {
  const isHrMode = mode === 'hr';
  const empApi = isHrMode ? api.hr : api.admin;
  const availableRoles = isHrMode ? ALL_ROLES.filter((r) => r !== 'admin') : ALL_ROLES;

  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [departments, setDepartments] = useState<DynamicDepartmentSummary[]>([]);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Form state
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [departmentSlug, setDepartmentSlug] = useState('graphic_design');
  const [designation, setDesignation] = useState('');
  const [role, setRole] = useState<Role>('jr_gd');
  const [seniorUid, setSeniorUid] = useState<string>('');
  const [allowedDepts, setAllowedDepts] = useState<string[]>([]);
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    try {
      const [e, d] = await Promise.all([empApi.employees(), empApi.departments()]);
      setEmployees(e.employees);
      setDepartments(d.departments);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load employees.');
    }
  }, [empApi]);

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
    setRole('jr_gd');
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
    setRole(emp.role);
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
        await empApi.updateEmployee(editing.uid, {
          displayName: displayName.trim(),
          departmentSlug,
          designation: designation.trim(),
          role,
          seniorUid: seniorUid || null,
          allowedDepartments: Array.from(new Set([departmentSlug, ...allowedDepts])),
          active,
        });
        setMsg(`Updated "${displayName}". If department changed, old department access is revoked and history is preserved.`);
      } else {
        await empApi.createEmployee({
          displayName: displayName.trim(),
          email: email.trim(),
          password: password || undefined,
          departmentSlug,
          designation: designation.trim() || undefined,
          role,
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
        <button type="button" onClick={openCreate} className="btn-primary py-2 text-xs">
          <Plus className="h-3.5 w-3.5" /> Add Employee
        </button>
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
                    <td className="px-3 py-3"><RoleBadge role={emp.role} /></td>
                    <td className="px-3 py-3">
                      <code className="rounded bg-[#eef3f7] px-2 py-0.5 text-[10.5px] text-[#334e66]">
                        {emp.role === 'admin' ? '/admin/dashboard' : `/user/dept/${slug}`}
                      </code>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${emp.active ? 'bg-[#e4f3ea] text-[#177045]' : 'bg-[#fbeaea] text-[#b43c3c]'}`}>
                        {emp.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {!(isHrMode && emp.role === 'admin') ? (
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => openEdit(emp)} className="inline-flex items-center gap-1 rounded-lg border border-[#dce3e9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#334656] hover:bg-[#f4f7f9]">
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          {emp.role !== 'admin' && (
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
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Email Address</label>
                <input required type="email" disabled={Boolean(editing)} value={email} onChange={(e) => setEmail(e.target.value)} className="field-input disabled:bg-[#f4f7f9]" />
              </div>
              {!editing && (
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#556776]">Initial Login Password (min 6 chars)</label>
                  <input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Set secure initial password" className="field-input" />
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
                <label className="mb-1 block text-xs font-semibold text-[#556776]">Role</label>
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="field-input">
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>{ROLE_META[r].label}</option>
                  ))}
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
