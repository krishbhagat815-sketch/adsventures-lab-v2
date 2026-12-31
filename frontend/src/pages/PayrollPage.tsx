import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Printer,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { broadcastTaskSync, subscribeTaskSync } from '../components/liveSync';
import { MonthPicker } from '../components/MonthPicker';
import { printSalarySlipElement, SalarySlipLetterhead } from '../components/SalarySlipLetterhead';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, type EmployeeLeaveMonthSummary, type PayrollSlipRecord, type UserProfile } from '../types';

function currentYm(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

interface FormState {
  id?: string;
  month: string;
  employeeUid: string;
  employeeCode: string;
  designation: string;
  dateOfJoining: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  totalWorkingDays: number;
  attendedWorkingDays: number;
  casualLeavePaid: number;
  totalLeaveDays: number;
  unpaidLeaveDays: number;
  basicSalary: number;
  hra: number;
  medicalAllowance: number;
  cityCompensatoryAllowance: number;
  tiffinAllowance: number;
  assistantAllowance: number;
  dearnessAllowance: number;
  specialBonus: number;
  pf: number;
  professionalTax: number;
  tds: number;
  esic: number;
  securityDeposit: number;
  leaveDeductionManual: string;
  paymentDate: string;
  paymentMethod: PayrollSlipRecord['paymentMethod'];
  paymentStatus: PayrollSlipRecord['paymentStatus'];
}

function defaultForm(month = currentYm()): FormState {
  return {
    month,
    employeeUid: '',
    employeeCode: '',
    designation: '',
    dateOfJoining: '',
    bankAccountNumber: '',
    bankName: '',
    ifscCode: '',
    totalWorkingDays: 30,
    attendedWorkingDays: 30,
    casualLeavePaid: 0,
    totalLeaveDays: 0,
    unpaidLeaveDays: 0,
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
    leaveDeductionManual: '',
    paymentDate: '',
    paymentMethod: 'BANK TRANSFER',
    paymentStatus: 'PENDING',
  };
}

export function PayrollPage({ mode }: { mode: 'manage' | 'personal' }) {
  const { user } = useAuth();
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [slips, setSlips] = useState<PayrollSlipRecord[]>([]);
  const [form, setForm] = useState<FormState>(() => defaultForm());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [previewModalSlip, setPreviewModalSlip] = useState<PayrollSlipRecord | null>(null);
  const [attSummary, setAttSummary] = useState<EmployeeLeaveMonthSummary | null>(null);
  const [fetchingAtt, setFetchingAtt] = useState(false);
  const [autoSecurityDeposit, setAutoSecurityDeposit] = useState(true);

  const fetchAttendanceIntoPayroll = useCallback(async (uid: string, month: string) => {
    if (!uid || !/^\d{4}-\d{2}$/.test(month)) return;
    setFetchingAtt(true);
    try {
      const res = await api.attendanceSummary(uid, month);
      const s = res.summary;
      setAttSummary(s);
      setForm((prev) => ({
        ...prev,
        dateOfJoining: prev.id ? prev.dateOfJoining : s.dateOfJoining,
        totalWorkingDays: s.totalWorkingDays,
        attendedWorkingDays: s.attendedWorkingDays,
        casualLeavePaid: s.paidLeaveUsed,
        totalLeaveDays: s.leavesTakenThisMonth,
        unpaidLeaveDays: s.unpaidLeaveDays,
        leaveDeductionManual: '',
      }));
    } catch {
      setAttSummary(null);
    } finally {
      setFetchingAtt(false);
    }
  }, []);

  // Automatically fetch Attendance & Paid Leave balance whenever Employee or Month changes!
  useEffect(() => {
    if (mode === 'manage' && form.employeeUid && !form.id) {
      void fetchAttendanceIntoPayroll(form.employeeUid, form.month);
    }
  }, [mode, form.employeeUid, form.month, form.id, fetchAttendanceIntoPayroll]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      if (mode === 'manage') {
        const [empRes, slipRes] = await Promise.all([api.payroll.employees(), api.payroll.list()]);
        setEmployees(empRes.employees);
        setSlips(slipRes.slips);
        setForm((prev) => {
          if (prev.employeeUid || empRes.employees.length === 0) return prev;
          const first = empRes.employees[0];
          const firstBasic = first.salaryStructure?.basicSalary ?? 0;
          const firstSavedSec = first.salaryStructure?.securityDeposit ?? 0;
          const firstAuto =
            first.salaryStructure?.autoSecurityDeposit !== undefined
              ? first.salaryStructure.autoSecurityDeposit
              : firstSavedSec === Math.round(firstBasic * 0.1);
          window.setTimeout(() => setAutoSecurityDeposit(firstAuto), 0);
          return {
            ...prev,
            employeeUid: first.uid,
            employeeCode: first.employeeCode || `AVL/EMP/${first.uid.slice(-4).toUpperCase()}`,
            designation: first.designation || ROLE_META[first.role].label,
            dateOfJoining: first.dateOfJoining || first.createdAt.slice(0, 10),
            bankName: first.bankName || '',
            bankAccountNumber: first.bankAccountNumber || '',
            ifscCode: first.ifscCode || '',
            basicSalary: firstBasic,
            hra: first.salaryStructure?.hra ?? 0,
            medicalAllowance: first.salaryStructure?.medicalAllowance ?? 0,
            cityCompensatoryAllowance: first.salaryStructure?.cityCompensatoryAllowance ?? 0,
            tiffinAllowance: first.salaryStructure?.tiffinAllowance ?? 0,
            assistantAllowance: first.salaryStructure?.assistantAllowance ?? 0,
            dearnessAllowance: first.salaryStructure?.dearnessAllowance ?? 0,
            specialBonus: first.salaryStructure?.specialBonus ?? 0,
            pf: first.salaryStructure?.pf ?? 0,
            professionalTax: first.salaryStructure?.professionalTax ?? 0,
            tds: first.salaryStructure?.tds ?? 0,
            esic: first.salaryStructure?.esic ?? 0,
            securityDeposit: firstAuto ? Math.round(firstBasic * 0.1) : firstSavedSec,
          };
        });
      } else {
        const res = await api.payroll.me();
        setSlips(res.slips);
      }
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load payroll slips.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load(false);
    const unsub = subscribeTaskSync(() => void load(true));
    return () => unsub();
  }, [load]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.uid === form.employeeUid) || null,
    [employees, form.employeeUid]
  );

  const handleEmployeePick = (uid: string) => {
    const emp = employees.find((e) => e.uid === uid);
    const basicVal = emp?.salaryStructure?.basicSalary ?? 0;
    const savedSec = emp?.salaryStructure?.securityDeposit ?? 0;
    const shouldAuto =
      emp?.salaryStructure?.autoSecurityDeposit !== undefined
        ? emp.salaryStructure.autoSecurityDeposit
        : savedSec === Math.round(basicVal * 0.1);
    setAutoSecurityDeposit(shouldAuto);
    setForm((prev) => ({
      ...prev,
      id: undefined,
      employeeUid: uid,
      employeeCode: emp ? emp.employeeCode || `AVL/EMP/${emp.uid.slice(-4).toUpperCase()}` : '',
      designation: emp ? emp.designation || ROLE_META[emp.role].label : '',
      dateOfJoining: emp ? emp.dateOfJoining || emp.createdAt.slice(0, 10) : '',
      bankName: emp?.bankName || '',
      bankAccountNumber: emp?.bankAccountNumber || '',
      ifscCode: emp?.ifscCode || '',
      basicSalary: basicVal,
      hra: emp?.salaryStructure?.hra ?? 0,
      medicalAllowance: emp?.salaryStructure?.medicalAllowance ?? 0,
      cityCompensatoryAllowance: emp?.salaryStructure?.cityCompensatoryAllowance ?? 0,
      tiffinAllowance: emp?.salaryStructure?.tiffinAllowance ?? 0,
      assistantAllowance: emp?.salaryStructure?.assistantAllowance ?? 0,
      dearnessAllowance: emp?.salaryStructure?.dearnessAllowance ?? 0,
      specialBonus: emp?.salaryStructure?.specialBonus ?? 0,
      pf: emp?.salaryStructure?.pf ?? 0,
      professionalTax: emp?.salaryStructure?.professionalTax ?? 0,
      tds: emp?.salaryStructure?.tds ?? 0,
      esic: emp?.salaryStructure?.esic ?? 0,
      securityDeposit: shouldAuto ? Math.round(basicVal * 0.1) : savedSec,
    }));
  };

  // Live preview record matching server calculations exactly
  const previewSlip: PayrollSlipRecord = useMemo(() => {
    const perDaySalary = form.totalWorkingDays > 0 ? Math.round(form.basicSalary / form.totalWorkingDays) : 0;
    const leaveDeduction =
      form.leaveDeductionManual !== ''
        ? Math.max(0, Math.round(Number(form.leaveDeductionManual) || 0))
        : Math.round(form.unpaidLeaveDays * perDaySalary);
    const grossEarnings = Math.round(
      form.basicSalary +
        form.hra +
        form.medicalAllowance +
        form.cityCompensatoryAllowance +
        form.tiffinAllowance +
        form.assistantAllowance +
        form.dearnessAllowance +
        form.specialBonus
    );
    const totalDeductions = Math.round(
      form.pf + form.professionalTax + form.tds + form.esic + form.securityDeposit + leaveDeduction
    );
    const netSalary = Math.round(grossEarnings - totalDeductions);
    return {
      id: form.id || 'preview',
      month: form.month,
      employeeUid: form.employeeUid,
      employeeName: selectedEmployee?.displayName || 'Employee Name',
      employeeCode: form.employeeCode,
      designation: form.designation,
      departmentSlug: selectedEmployee?.departmentSlug || '',
      dateOfJoining: form.dateOfJoining,
      email: selectedEmployee?.email || 'employee@adsventureslab.com',
      bankAccountNumber: form.bankAccountNumber,
      bankName: form.bankName,
      ifscCode: form.ifscCode,
      totalWorkingDays: form.totalWorkingDays,
      attendedWorkingDays: form.attendedWorkingDays,
      casualLeavePaid: form.casualLeavePaid,
      totalLeaveDays: form.totalLeaveDays,
      unpaidLeaveDays: form.unpaidLeaveDays,
      perDaySalary,
      basicSalary: form.basicSalary,
      hra: form.hra,
      medicalAllowance: form.medicalAllowance,
      cityCompensatoryAllowance: form.cityCompensatoryAllowance,
      tiffinAllowance: form.tiffinAllowance,
      assistantAllowance: form.assistantAllowance,
      dearnessAllowance: form.dearnessAllowance,
      specialBonus: form.specialBonus,
      pf: form.pf,
      professionalTax: form.professionalTax,
      tds: form.tds,
      esic: form.esic,
      securityDeposit: form.securityDeposit,
      leaveDeduction,
      grossEarnings,
      totalDeductions,
      netSalary,
      paymentDate: form.paymentDate,
      paymentMethod: form.paymentMethod,
      paymentStatus: form.paymentStatus,
      sentToEmployee: false,
      generatedByUid: user?.uid || '',
      generatedByName: user?.displayName || 'HR Department',
      generatedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [form, selectedEmployee, user]);

  const setNum = (key: keyof FormState, val: string) => {
    const clean = val.replace(/^0+(?=\d)/, '');
    const numVal = clean === '' ? 0 : Math.max(0, Number(clean) || 0);
    setForm((prev) => ({
      ...prev,
      [key]: numVal,
      ...(key === 'basicSalary' && autoSecurityDeposit
        ? { securityDeposit: Math.round(numVal * 0.1) }
        : {}),
    }));
  };

  const validateAllRequired = (): string[] => {
    const missing: string[] = [];
    if (!form.employeeUid) missing.push('Employee');
    if (!/^\d{4}-\d{2}$/.test(form.month)) missing.push('Salary Month');
    if (!form.employeeCode.trim()) missing.push('Employee Code');
    if (!form.designation.trim()) missing.push('Designation');
    if (!form.dateOfJoining.trim()) missing.push('Date of Joining');
    if (!form.bankName.trim()) missing.push('Bank Name');
    if (!form.bankAccountNumber.trim()) missing.push('Bank Account No.');
    if (!form.ifscCode.trim()) missing.push('IFSC Code');
    if (!form.totalWorkingDays || form.totalWorkingDays <= 0) missing.push('Working Days (> 0)');
    if (form.attendedWorkingDays < 0 || form.attendedWorkingDays > form.totalWorkingDays) {
      missing.push('Valid Attended Days');
    }
    if (!form.basicSalary || form.basicSalary <= 0) missing.push('Basic Salary (> 0)');
    if (!form.paymentDate.trim()) missing.push('Payment Date');
    if (!form.paymentMethod) missing.push('Payment Method');
    if (!form.paymentStatus) missing.push('Payment Status');
    return missing;
  };

  const handleSave = async (sendNow: boolean) => {
    const missing = validateAllRequired();
    if (missing.length > 0) {
      setMsg('');
      setErr(`Please fill all compulsory fields before continuing: ${missing.join(', ')}.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const payload = {
        id: form.id,
        month: form.month,
        employeeUid: form.employeeUid,
        employeeCode: form.employeeCode,
        designation: form.designation,
        dateOfJoining: form.dateOfJoining,
        bankAccountNumber: form.bankAccountNumber,
        bankName: form.bankName,
        ifscCode: form.ifscCode,
        totalWorkingDays: form.totalWorkingDays,
        attendedWorkingDays: form.attendedWorkingDays,
        casualLeavePaid: form.casualLeavePaid,
        totalLeaveDays: form.totalLeaveDays,
        unpaidLeaveDays: form.unpaidLeaveDays,
        basicSalary: form.basicSalary,
        hra: form.hra,
        medicalAllowance: form.medicalAllowance,
        cityCompensatoryAllowance: form.cityCompensatoryAllowance,
        tiffinAllowance: form.tiffinAllowance,
        assistantAllowance: form.assistantAllowance,
        dearnessAllowance: form.dearnessAllowance,
        specialBonus: form.specialBonus,
        pf: form.pf,
        professionalTax: form.professionalTax,
        tds: form.tds,
        esic: form.esic,
        securityDeposit: form.securityDeposit,
        leaveDeduction: form.leaveDeductionManual !== '' ? Math.max(0, Number(form.leaveDeductionManual) || 0) : undefined,
        paymentDate: form.paymentDate,
        paymentMethod: form.paymentMethod,
        paymentStatus: form.paymentStatus,
        sendNow,
      };
      const res = await api.payroll.save(payload);
      setForm((prev) => ({ ...prev, id: res.slip.id }));
      setMsg(
        sendNow
          ? `Salary slip sent to ${res.slip.employeeName} (${monthLabel(res.slip.month)})! They have been notified.`
          : `Draft salary slip saved for ${res.slip.employeeName} (${monthLabel(res.slip.month)}).`
      );
      broadcastTaskSync();
      await load(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save payroll slip.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendExisting = async (slip: PayrollSlipRecord) => {
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const res = await api.payroll.send(slip.id);
      setMsg(res.message);
      broadcastTaskSync();
      await load(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to send salary slip.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (slip: PayrollSlipRecord) => {
    if (!window.confirm(`Delete salary slip for ${slip.employeeName} (${monthLabel(slip.month)})?`)) return;
    setBusy(true);
    try {
      await api.payroll.remove(slip.id);
      setMsg('Salary slip deleted.');
      await load(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to delete salary slip.');
    } finally {
      setBusy(false);
    }
  };

  const loadSlipIntoForm = (slip: PayrollSlipRecord) => {
    setForm({
      id: slip.id,
      month: slip.month,
      employeeUid: slip.employeeUid,
      employeeCode: slip.employeeCode,
      designation: slip.designation,
      dateOfJoining: slip.dateOfJoining,
      bankAccountNumber: slip.bankAccountNumber,
      bankName: slip.bankName,
      ifscCode: slip.ifscCode,
      totalWorkingDays: slip.totalWorkingDays,
      attendedWorkingDays: slip.attendedWorkingDays,
      casualLeavePaid: slip.casualLeavePaid,
      totalLeaveDays: slip.totalLeaveDays,
      unpaidLeaveDays: slip.unpaidLeaveDays,
      basicSalary: slip.basicSalary,
      hra: slip.hra,
      medicalAllowance: slip.medicalAllowance,
      cityCompensatoryAllowance: slip.cityCompensatoryAllowance,
      tiffinAllowance: slip.tiffinAllowance,
      assistantAllowance: slip.assistantAllowance,
      dearnessAllowance: slip.dearnessAllowance,
      specialBonus: slip.specialBonus,
      pf: slip.pf,
      professionalTax: slip.professionalTax,
      tds: slip.tds,
      esic: slip.esic,
      securityDeposit: slip.securityDeposit,
      leaveDeductionManual: String(slip.leaveDeduction),
      paymentDate: slip.paymentDate,
      paymentMethod: slip.paymentMethod,
      paymentStatus: slip.paymentStatus,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // =========================================================================
  // PERSONAL VIEW (Every Employee sees ONLY their own sent salary slips)
  // =========================================================================
  if (mode === 'personal') {
    return (
      <div className="space-y-4">
        <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="text-[15px] font-bold text-[#16232e]">My Salary Slips</h2>
            <p className="mt-0.5 text-xs text-[#738391]">
              View &amp; download your official AdsVentures Lab letterhead salary slips sent by HR.
            </p>
          </div>
          <button type="button" onClick={() => void load(false)} className="btn-secondary py-1.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}

        <div className="card-surface overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#738391]">Loading salary slips…</div>
          ) : slips.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="mx-auto mb-2 h-7 w-7 text-[#b8c4ce]" />
              <p className="text-sm font-semibold text-[#5e707f]">No salary slips received yet.</p>
              <p className="mt-0.5 text-xs text-[#8ea3b5]">When HR sends your monthly payroll slip, it will appear here.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                  <tr>
                    <th className="px-5 py-3">Month</th>
                    <th className="px-3 py-3">Gross Earnings</th>
                    <th className="px-3 py-3">Deductions</th>
                    <th className="px-3 py-3">Net Salary</th>
                    <th className="px-3 py-3">Payment Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf1f4]">
                  {slips.map((s) => (
                    <tr key={s.id} className="hover:bg-[#f8fafb]">
                      <td className="px-5 py-3 font-bold text-[#16232e]">{monthLabel(s.month)}</td>
                      <td className="px-3 py-3 text-[#2c3f4e]">Rs.{s.grossEarnings.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-3 text-[#b43c3c]">Rs.{s.totalDeductions.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-3 font-extrabold text-[#157547]">Rs.{s.netSalary.toLocaleString('en-IN')}.00/-</td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${s.paymentStatus === 'PAID' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                          {s.paymentStatus}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button type="button" onClick={() => setPreviewModalSlip(s)} className="btn-primary py-1 text-[11px]">
                          <Eye className="h-3 w-3" /> View / Download PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Letterhead Modal */}
        {previewModalSlip && (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#16232e]/60 p-3 sm:p-6" onClick={() => setPreviewModalSlip(null)}>
            <div className="w-full max-w-[840px] space-y-3" onClick={(e) => e.stopPropagation()}>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-4 py-3 shadow-lg">
                <div className="text-sm font-bold text-[#16232e]">
                  Salary Slip — {monthLabel(previewModalSlip.month)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      printSalarySlipElement(
                        'modal-salary-slip',
                        `Salary_Slip_${previewModalSlip.employeeName.replace(/\s+/g, '_')}_${previewModalSlip.month}`
                      )
                    }
                    className="btn-primary py-1.5 text-xs"
                  >
                    <Printer className="h-3.5 w-3.5" /> Print / Download PDF
                  </button>
                  <button type="button" onClick={() => setPreviewModalSlip(null)} className="rounded-lg p-1.5 text-[#556776] hover:bg-[#f1f5f9]">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <SalarySlipLetterhead slip={previewModalSlip} id="modal-salary-slip" />
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // HR / ADMIN MANAGEMENT VIEW
  // =========================================================================
  return (
    <div className="space-y-5">
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-[15px] font-bold text-[#16232e]">Payroll &amp; Salary Slips (AdsVentures Lab Letterhead)</h2>
          <p className="mt-0.5 text-xs text-[#738391]">
            Generate official letterhead salary slips, preview live, download PDF, and send directly to any employee.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setForm(defaultForm(form.month))}
            className="btn-secondary py-1.5 text-xs"
          >
            New Blank Slip
          </button>
          <button
            type="button"
            onClick={() =>
              printSalarySlipElement(
                'live-salary-slip-preview',
                `Salary_Slip_${previewSlip.employeeName.replace(/\s+/g, '_')}_${previewSlip.month}`
              )
            }
            className="btn-primary py-1.5 text-xs"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Download PDF
          </button>
        </div>
      </div>

      {err && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800"><AlertCircle className="h-4 w-4" />{err}</div>}
      {msg && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />{msg}</div>}

      {/* Form + Live Letterhead Preview */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* Form Column */}
        <div className="card-surface space-y-4 p-5 xl:col-span-5">
          <h3 className="border-b border-[#edf1f4] pb-2 text-[13.5px] font-bold text-[#16232e]">
            1. Employee &amp; Month
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Employee <span className="text-rose-500">*</span></label>
              <select required value={form.employeeUid} onChange={(e) => handleEmployeePick(e.target.value)} className="field-input text-xs">
                {employees.map((e) => (
                  <option key={e.uid} value={e.uid}>
                    {e.displayName} ({ROLE_META[e.role].short})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Salary Month <span className="text-rose-500">*</span></label>
              <MonthPicker
                value={form.month}
                allowClear={false}
                onChange={(ym) => setForm((p) => ({ ...p, month: ym }))}
                className="field-input text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Employee Code <span className="text-rose-500">*</span></label>
              <input required value={form.employeeCode} onChange={(e) => setForm((p) => ({ ...p, employeeCode: e.target.value }))} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Designation <span className="text-rose-500">*</span></label>
              <input required value={form.designation} onChange={(e) => setForm((p) => ({ ...p, designation: e.target.value }))} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Date of Joining <span className="text-rose-500">*</span></label>
              <input required type="date" value={form.dateOfJoining} onChange={(e) => setForm((p) => ({ ...p, dateOfJoining: e.target.value }))} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Bank Name <span className="text-rose-500">*</span></label>
              <input required value={form.bankName} onChange={(e) => setForm((p) => ({ ...p, bankName: e.target.value }))} placeholder="e.g., IDBI Bank Ltd." className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Bank Account No. <span className="text-rose-500">*</span></label>
              <input required value={form.bankAccountNumber} onChange={(e) => setForm((p) => ({ ...p, bankAccountNumber: e.target.value }))} placeholder="Enter account number" className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">IFSC Code <span className="text-rose-500">*</span></label>
              <input required value={form.ifscCode} onChange={(e) => setForm((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))} placeholder="e.g., IBKL0000282" className="field-input text-xs uppercase" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf1f4] pb-2 pt-1">
            <h3 className="text-[13.5px] font-bold text-[#16232e]">
              2. Attendance &amp; Leave Summary
            </h3>
            {form.employeeUid && (
              <button
                type="button"
                disabled={fetchingAtt}
                onClick={() => void fetchAttendanceIntoPayroll(form.employeeUid, form.month)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#d2e3fc] bg-[#eef4ff] px-2.5 py-1 text-[10.5px] font-bold text-[#1967d2] hover:bg-[#dbeafe] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${fetchingAtt ? 'animate-spin' : ''}`} />
                {fetchingAtt ? 'Syncing…' : 'Fetch from Attendance'}
              </button>
            )}
          </div>
          {attSummary && (
            <div className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${attSummary.isProbation ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
              <strong>Auto-fetched from Attendance Sheet ({monthLabel(attSummary.month)}):</strong>{' '}
              {attSummary.isProbation ? (
                <span>Probation Employee — <strong>0 Paid Leave/mo</strong> · Unpaid: <strong>{attSummary.unpaidLeaveDays}</strong></span>
              ) : (
                <span>
                  Carry In: <strong>{attSummary.carryForwardIn}</strong> · Earned: <strong>+{attSummary.earnedThisMonth}</strong> · Paid Used: <strong>{attSummary.paidLeaveUsed}</strong> · Paid Left: <strong>{attSummary.paidLeaveRemaining}</strong> · Unpaid: <strong>{attSummary.unpaidLeaveDays}</strong>
                </span>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Working Days <span className="text-rose-500">*</span></label>
              <input required type="number" min={1} max={31} placeholder="0" value={form.totalWorkingDays === 0 ? '' : form.totalWorkingDays} onChange={(e) => setNum('totalWorkingDays', e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Attended Days <span className="text-rose-500">*</span></label>
              <input required type="number" min={0} max={31} placeholder="0" value={form.attendedWorkingDays === 0 ? '' : form.attendedWorkingDays} onChange={(e) => setNum('attendedWorkingDays', e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Paid Leave <span className="text-rose-500">*</span></label>
              <input type="number" min={0} step="0.5" placeholder="0" value={form.casualLeavePaid === 0 ? '' : form.casualLeavePaid} onChange={(e) => setNum('casualLeavePaid', e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Total Leaves <span className="text-rose-500">*</span></label>
              <input type="number" min={0} step="0.5" placeholder="0" value={form.totalLeaveDays === 0 ? '' : form.totalLeaveDays} onChange={(e) => setNum('totalLeaveDays', e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Unpaid Leaves <span className="text-rose-500">*</span></label>
              <input type="number" min={0} step="0.5" placeholder="0" value={form.unpaidLeaveDays === 0 ? '' : form.unpaidLeaveDays} onChange={(e) => setNum('unpaidLeaveDays', e.target.value)} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Per Day (auto)</label>
              <div className="field-input bg-[#f4f7f9] text-xs font-bold text-[#16232e]">Rs. {previewSlip.perDaySalary}</div>
            </div>
          </div>

          <h3 className="border-b border-[#edf1f4] pb-2 pt-1 text-[13.5px] font-bold text-[#16232e]">
            3. Earnings (Rs.)
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                ['basicSalary', 'Basic Salary'],
                ['hra', 'HRA'],
                ['medicalAllowance', 'Medical Allowance'],
                ['cityCompensatoryAllowance', 'City Compensatory'],
                ['tiffinAllowance', 'Tiffin Allowance'],
                ['assistantAllowance', 'Assistant Allowance'],
                ['dearnessAllowance', 'Dearness Allowance'],
                ['specialBonus', 'Special Bonus'],
              ] as [keyof FormState, string][]
            ).map(([k, lbl]) => (
              <div key={k}>
                <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">
                  {lbl} {k === 'basicSalary' && <span className="text-rose-500">*</span>}
                </label>
                <input
                  required={k === 'basicSalary'}
                  type="number"
                  min={k === 'basicSalary' ? 1 : 0}
                  placeholder="0"
                  value={(form[k] as number) === 0 ? '' : (form[k] as number)}
                  onChange={(e) => setNum(k, e.target.value)}
                  className="field-input text-xs"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edf1f4] pb-2 pt-1">
            <h3 className="text-[13.5px] font-bold text-[#16232e]">
              4. Deductions (Rs.)
            </h3>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#cde6d8] bg-[#f4fbf7] px-2.5 py-0.5 text-[10.5px] font-bold text-[#157547]">
              <input
                type="checkbox"
                checked={autoSecurityDeposit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setAutoSecurityDeposit(checked);
                  setForm((prev) => ({
                    ...prev,
                    securityDeposit: checked ? Math.round(prev.basicSalary * 0.1) : 0,
                  }));
                }}
              />
              <span>Sec. Deposit: Auto 10% (Rs.{Math.round(form.basicSalary * 0.1).toLocaleString('en-IN')})</span>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                ['pf', 'Provident Fund (PF)'],
                ['professionalTax', 'Professional Tax (PT)'],
                ['tds', 'TDS'],
                ['esic', 'ESIC'],
                ['securityDeposit', 'Security Deposit'],
              ] as [keyof FormState, string][]
            ).map(([k, lbl]) => {
              const isAutoSec = k === 'securityDeposit' && autoSecurityDeposit;
              return (
                <div key={k}>
                  <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">
                    {lbl}{isAutoSec ? ' (10% of Basic)' : ''}
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={isAutoSec}
                    placeholder="0"
                    value={(form[k] as number) === 0 ? '' : (form[k] as number)}
                    onChange={(e) => setNum(k, e.target.value)}
                    className={`field-input text-xs ${isAutoSec ? 'bg-[#eef6f1] font-bold text-[#157547]' : ''}`}
                  />
                </div>
              );
            })}
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Leave Deduction (blank=auto)</label>
              <input
                type="number"
                min={0}
                placeholder={String(Math.round(form.unpaidLeaveDays * previewSlip.perDaySalary))}
                value={form.leaveDeductionManual}
                onChange={(e) => setForm((p) => ({ ...p, leaveDeductionManual: e.target.value.replace(/^0+(?=\d)/, '') }))}
                className="field-input text-xs"
              />
            </div>
          </div>

          <h3 className="border-b border-[#edf1f4] pb-2 pt-1 text-[13.5px] font-bold text-[#16232e]">
            5. Payment Information
          </h3>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Payment Date <span className="text-rose-500">*</span></label>
              <input required type="date" value={form.paymentDate} onChange={(e) => setForm((p) => ({ ...p, paymentDate: e.target.value }))} className="field-input text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Method <span className="text-rose-500">*</span></label>
              <select required value={form.paymentMethod} onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value as PayrollSlipRecord['paymentMethod'] }))} className="field-input text-xs">
                <option value="BANK TRANSFER">BANK TRANSFER</option>
                <option value="UPI">UPI</option>
                <option value="CASH">CASH</option>
                <option value="CHEQUE">CHEQUE</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Status <span className="text-rose-500">*</span></label>
              <select required value={form.paymentStatus} onChange={(e) => setForm((p) => ({ ...p, paymentStatus: e.target.value as PayrollSlipRecord['paymentStatus'] }))} className="field-input text-xs">
                <option value="PENDING">PENDING</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-[#d2e3fc] bg-[#eef4ff] px-4 py-2.5 text-xs">
            <div className="flex justify-between"><span>Gross Earnings</span><strong>Rs.{previewSlip.grossEarnings.toLocaleString('en-IN')}</strong></div>
            <div className="flex justify-between text-rose-700"><span>Total Deductions</span><strong>- Rs.{previewSlip.totalDeductions.toLocaleString('en-IN')}</strong></div>
            <div className="mt-1 flex justify-between border-t border-[#cbd5e1] pt-1 text-sm font-black text-[#1e3a8a]">
              <span>Net Salary</span><span>Rs.{previewSlip.netSalary.toLocaleString('en-IN')}.00/-</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={busy || !form.employeeUid} onClick={() => handleSave(false)} className="btn-secondary flex-1 justify-center text-xs">
              Save Draft
            </button>
            <button type="button" disabled={busy || !form.employeeUid} onClick={() => handleSave(true)} className="btn-success flex-1 justify-center text-xs">
              <Send className="h-3.5 w-3.5" /> {busy ? 'Sending…' : 'Send Slip to Employee'}
            </button>
          </div>
        </div>

        {/* Live Letterhead Preview Column */}
        <div className="xl:col-span-7 overflow-x-auto">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#5e707f]">
            <span>Live A4 Letterhead Preview</span>
            <span>AdsVentures Lab Official Format</span>
          </div>
          <SalarySlipLetterhead slip={previewSlip} id="live-salary-slip-preview" />
        </div>
      </div>

      {/* Saved / Sent Payroll Slips History */}
      <div className="card-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e8edf1] px-5 py-3.5">
          <h3 className="text-[14px] font-bold text-[#16232e]">Generated Salary Slips ({slips.length})</h3>
          <button type="button" onClick={() => void load(false)} className="btn-secondary py-1 text-xs">
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
        </div>
        {loading ? (
          <div className="p-8 text-center text-xs text-[#738391]">Loading slips…</div>
        ) : slips.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#738391]">No salary slips generated yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[#fafbfc] text-[11px] font-semibold text-[#6d7f8e]">
                <tr>
                  <th className="px-5 py-3">Employee</th>
                  <th className="px-3 py-3">Month</th>
                  <th className="px-3 py-3">Net Salary</th>
                  <th className="px-3 py-3">Payment</th>
                  <th className="px-3 py-3">Delivery</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1f4]">
                {slips.map((s) => (
                  <tr key={s.id} className="hover:bg-[#f8fafb]">
                    <td className="px-5 py-3">
                      <div className="font-bold text-[#16232e]">{s.employeeName}</div>
                      <div className="text-[10.5px] text-[#738391]">{s.designation} · {s.employeeCode}</div>
                    </td>
                    <td className="px-3 py-3 text-[#2c3f4e]">{monthLabel(s.month)}</td>
                    <td className="px-3 py-3 font-extrabold text-[#157547]">Rs.{s.netSalary.toLocaleString('en-IN')}.00/-</td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${s.paymentStatus === 'PAID' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                        {s.paymentStatus}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${s.sentToEmployee ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                        {s.sentToEmployee ? 'Sent' : 'Draft'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button type="button" onClick={() => setPreviewModalSlip(s)} className="btn-secondary py-1 text-[11px]">
                          <Eye className="h-3 w-3" /> View
                        </button>
                        <button type="button" onClick={() => loadSlipIntoForm(s)} className="btn-secondary py-1 text-[11px]">
                          Edit
                        </button>
                        {!s.sentToEmployee && (
                          <button type="button" disabled={busy} onClick={() => handleSendExisting(s)} className="btn-success py-1 text-[11px]">
                            <Send className="h-3 w-3" /> Send
                          </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => handleDelete(s)} className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Preview */}
      {previewModalSlip && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#16232e]/60 p-3 sm:p-6" onClick={() => setPreviewModalSlip(null)}>
          <div className="w-full max-w-[840px] space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-4 py-3 shadow-lg">
              <div className="text-sm font-bold text-[#16232e]">
                {previewModalSlip.employeeName} — {monthLabel(previewModalSlip.month)}
              </div>
              <div className="flex items-center gap-2">
                {!previewModalSlip.sentToEmployee && (
                  <button type="button" disabled={busy} onClick={() => handleSendExisting(previewModalSlip)} className="btn-success py-1.5 text-xs">
                    <Send className="h-3.5 w-3.5" /> Send to Employee
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    printSalarySlipElement(
                      'hr-modal-salary-slip',
                      `Salary_Slip_${previewModalSlip.employeeName.replace(/\s+/g, '_')}_${previewModalSlip.month}`
                    )
                  }
                  className="btn-primary py-1.5 text-xs"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / Download PDF
                </button>
                <button type="button" onClick={() => setPreviewModalSlip(null)} className="rounded-lg p-1.5 text-[#556776] hover:bg-[#f1f5f9]">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <SalarySlipLetterhead slip={previewModalSlip} id="hr-modal-salary-slip" />
          </div>
        </div>
      )}
    </div>
  );
}
