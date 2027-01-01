import { Mail, MapPin, Phone } from 'lucide-react';
import React from 'react';
import type { PayrollSlipRecord } from '../types';

function formatMonthUpper(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym.toUpperCase();
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
}

function fmtInr(n: number): string {
  return Math.round(n || 0).toLocaleString('en-IN');
}

function fmtGenerated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function fmtJoinDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function SalarySlipLetterhead({
  slip,
  id,
}: {
  slip: PayrollSlipRecord;
  id?: string;
}) {
  const earnings: [string, number][] = [
    ['Basic Salary', slip.basicSalary],
    ['House Rent Allowance (HRA)', slip.hra],
    ['Medical Allowance', slip.medicalAllowance],
    ['City Compensatory Allowance', slip.cityCompensatoryAllowance],
    ['Tiffin Allowance', slip.tiffinAllowance],
    ['Assistant Allowance', slip.assistantAllowance],
    ['Dearness Allowance', slip.dearnessAllowance],
    ['Special Bonus', slip.specialBonus],
  ];

  const deductions: [string, string][] = [
    ['Provident Fund (PF)', fmtInr(slip.pf)],
    ['Professional Tax (PT)', fmtInr(slip.professionalTax)],
    ['Tax Deducted at Source (TDS)', fmtInr(slip.tds)],
    ['Employee State Insurance (ESIC)', fmtInr(slip.esic)],
    ['Security Deposit', fmtInr(slip.securityDeposit)],
    [`Leave Deduction (${slip.unpaidLeaveDays.toFixed(2)} days)`, fmtInr(slip.leaveDeduction)],
    ['-', '-'],
    ['-', '-'],
  ];

  return (
    <div
      id={id}
      className="avl-paper-doc relative mx-auto flex min-h-[1040px] w-full max-w-[794px] flex-col overflow-hidden border border-[#d6dde4] bg-white text-[#1e293b] shadow-lg"
      style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
    >
      {/* Top Letterhead Ribbon (Black left rounded + Orange right) */}
      <div className="flex h-6 w-full shrink-0">
        <div className="h-6 w-[56%] rounded-br-[22px] bg-[#0b0d10]" />
        <div className="h-3.5 w-[44%] bg-[#f47a20]" />
      </div>

      {/* Letterhead Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-8 py-5">
        <div className="flex items-center">
          <img
            src="/brand/adsventureslab.png"
            alt="AdsVentures Lab"
            className="h-12 w-auto object-contain"
          />
        </div>
        <div className="border-l-2 border-[#1e293b] pl-4 text-[11px] leading-[1.55] text-[#1e293b]">
          <div>
            <strong>Phone:</strong> +91 91736 96078
          </div>
          <div>
            <strong>Mail:</strong> hr.hogdigital@gmail.com
          </div>
          <div>
            <strong>ADD:</strong> 604, Cyber City, Mota Varaccha, Surat.
          </div>
        </div>
      </div>

      {/* Thin Horizontal Divider Line */}
      <div className="h-[2px] w-full bg-[#1b2936]" />

      {/* Faint Center Watermark */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
        <img
          src="/brand/adsventureslab.png"
          alt=""
          aria-hidden="true"
          className="w-[62%] max-w-[460px] select-none opacity-[0.065]"
        />
      </div>

      {/* Salary Slip Content */}
      <div className="relative z-10 flex-1 space-y-3.5 px-7 py-5 text-[11px]">
        {/* Centered Title Banner */}
        <div className="rounded border border-[#cbd5e1] bg-[#eef4fb]/90 py-2 text-center text-[13px] font-extrabold tracking-wider text-[#1e3a8a]">
          SALARY SLIP FOR {formatMonthUpper(slip.month)}
        </div>

        {/* Section 1: EMPLOYEE INFORMATION */}
        <div className="overflow-hidden border border-[#cbd5e1] bg-white/80">
          <div className="border-b border-[#cbd5e1] bg-[#eaf1fa] px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide text-[#1e3a8a]">
            EMPLOYEE INFORMATION
          </div>
          <table className="w-full border-collapse text-[10.5px]">
            <tbody>
              <tr className="border-b border-[#e2e8f0]">
                <td className="w-[21%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Employee Name</td>
                <td className="w-[29%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-extrabold uppercase text-[#1e3a8a]">{slip.employeeName}</td>
                <td className="w-[22%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Employee Code</td>
                <td className="w-[28%] px-2.5 py-1.5 text-[#0f172a]">{slip.employeeCode || '—'}</td>
              </tr>
              <tr className="border-b border-[#e2e8f0]">
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Designation</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">{slip.designation || '—'}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Bank Account Number</td>
                <td className="px-2.5 py-1.5 text-[#0f172a]">{slip.bankAccountNumber || '—'}</td>
              </tr>
              <tr className="border-b border-[#e2e8f0]">
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Date of Joining</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">{fmtJoinDate(slip.dateOfJoining)}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Bank Name</td>
                <td className="px-2.5 py-1.5 text-[#0f172a]">{slip.bankName || '—'}</td>
              </tr>
              <tr>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Email</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">{slip.email}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">IFSC Code</td>
                <td className="px-2.5 py-1.5 uppercase text-[#0f172a]">{slip.ifscCode || '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 2: ATTENDANCE & LEAVE SUMMARY */}
        <div className="overflow-hidden border border-[#cbd5e1] bg-white/80">
          <div className="border-b border-[#cbd5e1] bg-[#eaf1fa] px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide text-[#1e3a8a]">
            ATTENDANCE &amp; LEAVE SUMMARY
          </div>
          <table className="w-full border-collapse text-[10.5px]">
            <tbody>
              <tr className="border-b border-[#e2e8f0]">
                <td className="w-[21%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Total Working Days</td>
                <td className="w-[29%] border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">{slip.totalWorkingDays}</td>
                <td className="w-[22%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Attended Working Days</td>
                <td className="w-[28%] px-2.5 py-1.5 text-[#0f172a]">{slip.attendedWorkingDays}</td>
              </tr>
              <tr className="border-b border-[#e2e8f0]">
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Casual Leave (Paid)</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">{slip.casualLeavePaid.toFixed(2)}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Unpaid Leave Days</td>
                <td className="px-2.5 py-1.5 text-[#0f172a]">{slip.unpaidLeaveDays.toFixed(2)}</td>
              </tr>
              <tr>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Per Day Salary</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">Rs. {fmtInr(slip.perDaySalary)}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Total Leave Days</td>
                <td className="px-2.5 py-1.5 text-[#0f172a]">{slip.totalLeaveDays}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 3: SALARY BREAKDOWN */}
        <div className="overflow-hidden border border-[#cbd5e1] bg-white/80">
          <div className="border-b border-[#cbd5e1] bg-[#eaf1fa] px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide text-[#1e3a8a]">
            SALARY BREAKDOWN
          </div>
          <table className="w-full border-collapse text-[10.5px]">
            <thead>
              <tr className="border-b border-[#cbd5e1] bg-[#f4f8fd] text-[10px] font-extrabold uppercase text-[#1e3a8a]">
                <th className="w-[34%] border-r border-[#e2e8f0] px-2.5 py-1.5 text-left">EARNINGS</th>
                <th className="w-[16%] border-r border-[#cbd5e1] px-2.5 py-1.5 text-right">AMOUNT (Rs.)</th>
                <th className="w-[34%] border-r border-[#e2e8f0] px-2.5 py-1.5 text-left">DEDUCTIONS</th>
                <th className="w-[16%] px-2.5 py-1.5 text-right">AMOUNT (Rs.)</th>
              </tr>
            </thead>
            <tbody>
              {earnings.map(([eLabel, eAmt], i) => (
                <tr key={eLabel} className="border-b border-[#e2e8f0]">
                  <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#1e293b]">{eLabel}</td>
                  <td className="border-r border-[#cbd5e1] px-2.5 py-1.5 text-right font-semibold text-[#0f172a]">
                    {fmtInr(eAmt)}
                  </td>
                  <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#1e293b]">{deductions[i][0]}</td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-[#0f172a]">
                    {deductions[i][1]}
                  </td>
                </tr>
              ))}
              <tr className="border-b border-[#cbd5e1] bg-[#f8fafc] font-extrabold text-[#0f172a]">
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5">GROSS EARNINGS</td>
                <td className="border-r border-[#cbd5e1] px-2.5 py-1.5 text-right">{fmtInr(slip.grossEarnings)}</td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5">TOTAL DEDUCTIONS</td>
                <td className="px-2.5 py-1.5 text-right">{fmtInr(slip.totalDeductions)}</td>
              </tr>
            </tbody>
          </table>

          {/* Highlighted Net Salary Bar */}
          <div className="flex items-center justify-between bg-[#eef4fb] px-3 py-2">
            <span className="text-[11px] font-extrabold text-[#1e3a8a]">NET SALARY (Take Home Salary)</span>
            <span className="text-[14px] font-black text-[#0f172a]">
              Rs.{fmtInr(slip.netSalary)}.00/-
            </span>
          </div>
        </div>

        {/* Section 4: PAYMENT INFORMATION */}
        <div className="overflow-hidden border border-[#cbd5e1] bg-white/80">
          <div className="border-b border-[#cbd5e1] bg-[#eaf1fa] px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide text-[#1e3a8a]">
            PAYMENT INFORMATION
          </div>
          <table className="w-full border-collapse text-[10.5px]">
            <tbody>
              <tr className="border-b border-[#e2e8f0]">
                <td className="w-[21%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Payment Date</td>
                <td className="w-[29%] border-r border-[#e2e8f0] px-2.5 py-1.5 text-[#0f172a]">
                  {slip.paymentDate ? fmtJoinDate(slip.paymentDate) : 'Not Paid Yet'}
                </td>
                <td className="w-[22%] border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Payment Method</td>
                <td className="w-[28%] px-2.5 py-1.5 uppercase text-[#0f172a]">{slip.paymentMethod}</td>
              </tr>
              <tr>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Payment Status</td>
                <td className={`border-r border-[#e2e8f0] px-2.5 py-1.5 font-bold uppercase ${slip.paymentStatus === 'PAID' ? 'text-[#157547]' : 'text-[#9b6b12]'}`}>
                  {slip.paymentStatus}
                </td>
                <td className="border-r border-[#e2e8f0] px-2.5 py-1.5 font-semibold text-[#334155]">Slip Generated On</td>
                <td className="px-2.5 py-1.5 text-[#0f172a]">{fmtGenerated(slip.generatedAt)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Signatures */}
        <div className="grid grid-cols-2 gap-10 px-3 pt-12 text-center text-[10.5px]">
          <div className="border-t border-[#475569] pt-2">
            <div className="font-bold text-[#0f172a]">Employee Signature</div>
            <div className="mt-0.5 text-[#64748b]">{slip.employeeName}</div>
          </div>
          <div className="border-t border-[#475569] pt-2">
            <div className="font-bold text-[#0f172a]">Authorized Signatory</div>
            <div className="mt-0.5 text-[#64748b]">HR &amp; Finance Department</div>
          </div>
        </div>
      </div>

      {/* Letterhead Footer Contact Strip */}
      <div className="relative z-10 mt-auto flex flex-wrap items-center justify-between gap-3 px-8 pb-4 pt-3 text-[10.5px] text-[#1e293b]">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#1e293b]">
            <MapPin className="h-3 w-3" />
          </span>
          <span>604, Cyber City, Mota Varaccha, Surat.</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#1e293b]">
            <Phone className="h-3 w-3" />
          </span>
          <span>+91 9510422694</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#1e293b]">
            <Mail className="h-3 w-3" />
          </span>
          <span>hr.hogdigital@gmail.com</span>
        </div>
      </div>

      {/* Bottom Letterhead Ribbon (Orange left + Black rounded right) */}
      <div className="flex h-6 w-full shrink-0 items-end">
        <div className="h-3.5 w-[34%] bg-[#f47a20]" />
        <div className="h-6 w-[66%] rounded-tl-[22px] bg-[#0b0d10]" />
      </div>
    </div>
  );
}

/**
 * Opens a clean standalone A4 print window with the AdsVentures Lab letterhead & salary slip
 * so users can Print or Save as PDF cleanly with exact colors and zero UI chrome.
 */
export function printSalarySlipElement(elementId: string, filenameTitle: string): void {
  const el = document.getElementById(elementId);
  if (!el) return;
  const win = window.open('', '_blank', 'width=900,height=1080');
  if (!win) {
    window.print();
    return;
  }
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((node) => node.outerHTML)
    .join('\n');

  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${filenameTitle}</title>
  ${styles}
  <style>
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    .print-wrap { width: 210mm; min-height: 297mm; margin: 0 auto; }
    .print-wrap > div { border: none !important; box-shadow: none !important; max-width: 100% !important; min-height: 297mm !important; }
  </style>
</head>
<body>
  <div class="print-wrap">${el.outerHTML}</div>
  <script>
    window.addEventListener('load', () => {
      setTimeout(() => { window.print(); }, 250);
    });
  </script>
</body>
</html>`);
  win.document.close();
}
