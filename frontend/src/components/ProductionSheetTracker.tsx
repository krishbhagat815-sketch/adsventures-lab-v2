import { CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { DateInputDMY } from './DateInputDMY';
import type { ProductionSheetRow, ProjectRecord, ProjectReelItem } from '../types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function dayNumFromIso(iso?: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return Number(iso.split('-')[2]);
}

function monthShortFromIso(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const m = Number(iso.split('-')[1]) - 1;
  return MONTHS[m] || '';
}

function defaultProjectRangeLabel(startIso?: string, endIso?: string): string {
  const sD = dayNumFromIso(startIso);
  const sM = monthShortFromIso(startIso).toLowerCase();
  const eD = dayNumFromIso(endIso);
  const eM = monthShortFromIso(endIso).toLowerCase();
  if (sD && eD) return `${sD} ${sM} to ${eD} ${eM}`;
  return '';
}

function defaultProjectCycleLabel(project: ProjectRecord): string {
  const s = dayNumFromIso(project.startDate);
  const e = dayNumFromIso(project.productionDeadline);
  return s && e ? `${s} to ${e}` : '1 to 14';
}

function defaultPostingCycleLabel(project: ProjectRecord): string {
  const s = dayNumFromIso(project.firstPublishingDate);
  if (!s) return '15 to 13';
  const endDay = s > 2 ? s - 2 : 28;
  return `${s} to ${endDay}`;
}

export function ProductionSheetTracker({
  project,
  reels,
  canEdit,
  onSaved,
}: {
  project: ProjectRecord;
  reels: ProjectReelItem[];
  canEdit: boolean;
  onSaved?: () => void;
}) {
  const autoReelsSummary = useMemo(() => {
    const list = reels.filter((r) => r.contentType !== 'post');
    const total = list.length;
    const done = list.filter((r) => r.uploadStatus === 'Completed' || r.stage === 'completed' || r.stage === 'uploaded').length;
    const pending = Math.max(0, total - done);
    return `Total reel: ${total} reel\n${done} reel done\n${pending} reel pending`;
  }, [reels]);

  const autoGraphicsSummary = useMemo(() => {
    const list = reels.filter((r) => r.contentType === 'post');
    const total = list.length;
    if (total === 0) return 'Total post: 0';
    const posted = list.filter((r) => r.uploadStatus === 'Completed' || r.stage === 'completed' || r.stage === 'uploaded').length;
    const review = list.filter((r) => ['review_pending', 'approved', 'ready_for_publishing'].includes(r.stage)).length;
    const pending = Math.max(0, total - posted - review);
    return [
      `Total post: ${total}`,
      `${posted} posted`,
      review > 0 ? `${review} send for approval` : null,
      `${pending} post pending`,
    ]
      .filter(Boolean)
      .join('\n');
  }, [reels]);

  const makeInitialRow = (): ProductionSheetRow => ({
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    meetingDate: '',
    projectMonth: monthShortFromIso(project.startDate) || MONTHS[new Date().getMonth()],
    projectDateRange: defaultProjectRangeLabel(project.startDate, project.productionDeadline),
    startedOnTime: '',
    ifNoDate: '',
    contentFloorPlan: '',
    shooting: '',
    pendingShoot: '',
    reelsWorkProgress: '',
    graphicsWorkProgress: '',
    delayStatus: '',
    expectedCompletionDate: project.productionDeadline || '',
    reasonForDelay: '',
    note: '',
  });

  const [projectCycle, setProjectCycle] = useState(
    project.productionCycleLabel || defaultProjectCycleLabel(project)
  );
  const [postingCycle, setPostingCycle] = useState(
    project.postingCycleLabel || defaultPostingCycleLabel(project)
  );
  const [rows, setRows] = useState<ProductionSheetRow[]>(() =>
    project.productionSheetRows && project.productionSheetRows.length > 0
      ? project.productionSheetRows
      : [makeInitialRow()]
  );
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setProjectCycle(project.productionCycleLabel || defaultProjectCycleLabel(project));
    setPostingCycle(project.postingCycleLabel || defaultPostingCycleLabel(project));
    setRows(
      project.productionSheetRows && project.productionSheetRows.length > 0
        ? project.productionSheetRows
        : [makeInitialRow()]
    );
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, project.updatedAt]);

  const updateRow = (id: string, patch: Partial<ProductionSheetRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
    setFeedback('');
  };

  const addRow = () => {
    setRows((prev) => [...prev, makeInitialRow()]);
    setDirty(true);
    setFeedback('');
  };

  const deleteRow = (id: string) => {
    setRows((prev) => (prev.length <= 1 ? [makeInitialRow()] : prev.filter((r) => r.id !== id)));
    setDirty(true);
    setFeedback('');
  };

  const handleSave = async () => {
    setSaving(true);
    setErr('');
    setFeedback('');
    try {
      await api.projects.saveProductionSheet(project.id, {
        productionCycleLabel: projectCycle.trim(),
        postingCycleLabel: postingCycle.trim(),
        rows,
      });
      setDirty(false);
      setFeedback('Production sheet saved!');
      window.setTimeout(() => setFeedback(''), 3000);
      onSaved?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save production sheet.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card-surface overflow-hidden">
      {/* Top Action Bar + PROJECT / POSTING Cycle Boxes matching spreadsheet screenshot */}
      <div className="space-y-3 border-b border-[#e3e9ee] bg-[#f8fafc] p-4 dark:border-[#2a3b4c] dark:bg-[#13202c]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-bold text-[#16232e] dark:text-white">
              Production View Sheet — {project.clientName}
            </h3>
            <p className="text-[11px] text-[#738391] dark:text-[#94a3b8]">
              Complete monthly cycle, floor plan, shooting, reels/graphics progress &amp; delay tracking.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              {feedback && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {feedback}
                </span>
              )}
              <button type="button" onClick={addRow} className="btn-secondary py-1.5 text-[11px]">
                <Plus className="h-3.5 w-3.5" /> Add Row
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[11.5px] font-bold text-white shadow-sm transition disabled:opacity-50 ${
                  dirty ? 'bg-[#157547] hover:bg-[#0f5d38]' : 'bg-[#1b2936] hover:bg-[#2a3f52]'
                }`}
              >
                <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : dirty ? 'Save Changes' : 'Save Sheet'}
              </button>
            </div>
          )}
        </div>

        {err && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
            {err}
          </div>
        )}

        {/* PROJECT (START / END) and POSTING (START / END) Summary Boxes */}
        <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-[#d6dde4] bg-white shadow-sm dark:border-[#334a5e] dark:bg-[#0f1a24]">
            <div className="bg-[#e06666] py-1 text-center text-[11px] font-extrabold tracking-wide text-[#16191d]">
              PROJECT
            </div>
            <div className="grid grid-cols-2 divide-x divide-[#d6dde4] bg-[#ffe599] text-center text-[10px] font-bold text-[#16191d] dark:divide-[#334a5e]">
              <div className="py-0.5">START</div>
              <div className="py-0.5">END</div>
            </div>
            <div className="px-3 py-2 text-center">
              <input
                disabled={!canEdit}
                value={projectCycle}
                onChange={(e) => {
                  setProjectCycle(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. 1 to 14"
                className="w-full bg-transparent text-center text-[14px] font-bold text-[#16232e] focus:outline-none disabled:cursor-default dark:text-white"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-[#d6dde4] bg-white shadow-sm dark:border-[#334a5e] dark:bg-[#0f1a24]">
            <div className="bg-[#e06666] py-1 text-center text-[11px] font-extrabold tracking-wide text-[#16191d]">
              POSTING
            </div>
            <div className="grid grid-cols-2 divide-x divide-[#d6dde4] bg-[#ffe599] text-center text-[10px] font-bold text-[#16191d] dark:divide-[#334a5e]">
              <div className="py-0.5">START</div>
              <div className="py-0.5">END</div>
            </div>
            <div className="px-3 py-2 text-center">
              <input
                disabled={!canEdit}
                value={postingCycle}
                onChange={(e) => {
                  setPostingCycle(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. 15 to 13"
                className="w-full bg-transparent text-center text-[14px] font-bold text-[#16232e] focus:outline-none disabled:cursor-default dark:text-white"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Horizontal Scrollable 14-Column Production Tracking Spreadsheet */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1750px] border-collapse text-left text-[11.5px]">
          <thead>
            <tr className="bg-[#9fc5e8] text-[10px] font-extrabold uppercase tracking-wide text-[#111827] dark:bg-[#234361] dark:text-[#e2e8f0]">
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Meeting Date</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Project Month</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Project Date</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Project Started On Time</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">If No, Date</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Content Floor Plan</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Shooting</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Pending Shoot</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Reels Work Progress</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Graphics Work Progress</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Any Delay In Project</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Project Completion Expected Date</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Reason For Delay</th>
              <th className="border-b border-r border-[#89b0d4] px-2.5 py-2.5 dark:border-[#2f5170]">Note</th>
              {canEdit && (
                <th className="border-b border-[#89b0d4] px-2 py-2.5 text-center dark:border-[#2f5170]">Action</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e3e9ee] dark:divide-[#243442]">
            {rows.map((row) => {
              const delayCls =
                row.delayStatus === 'On Track'
                  ? 'bg-[#137333] text-white border-[#137333]'
                  : row.delayStatus === 'Delay'
                    ? 'bg-[#b31412] text-white border-[#b31412]'
                    : 'bg-[#f1f5f9] text-[#334155] border-[#cbd5e1] dark:bg-[#1b2936] dark:text-[#e2e8f0] dark:border-[#334a5e]';
              return (
                <tr key={row.id} className="align-top bg-white hover:bg-[#f8fbff] dark:bg-[#111c26] dark:hover:bg-[#162634]">
                  {/* 1. MEETING DATE */}
                  <td className="min-w-[138px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <DateInputDMY
                      disabled={!canEdit}
                      value={row.meetingDate || ''}
                      onChange={(iso) => updateRow(row.id, { meetingDate: iso })}
                      placeholder="DD/MM/YYYY"
                      className="py-1 text-[11px]"
                    />
                  </td>

                  {/* 2. PROJECT MONTH */}
                  <td className="min-w-[92px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <select
                      disabled={!canEdit}
                      value={row.projectMonth || ''}
                      onChange={(e) => updateRow(row.id, { projectMonth: e.target.value })}
                      className="field-input py-1 text-[11px]"
                    >
                      <option value="">—</option>
                      {MONTHS.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </td>

                  {/* 3. PROJECT DATE */}
                  <td className="min-w-[138px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <input
                      disabled={!canEdit}
                      value={row.projectDateRange || ''}
                      onChange={(e) => updateRow(row.id, { projectDateRange: e.target.value })}
                      placeholder="1 nov to 14 nov"
                      className="field-input py-1 text-[11px]"
                    />
                  </td>

                  {/* 4. PROJECT STARTED ON TIME */}
                  <td className="min-w-[110px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <select
                      disabled={!canEdit}
                      value={row.startedOnTime || ''}
                      onChange={(e) => updateRow(row.id, { startedOnTime: e.target.value as '' | 'Yes' | 'No' })}
                      className={`field-input py-1 text-[11px] font-semibold ${
                        row.startedOnTime === 'No'
                          ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-300'
                          : row.startedOnTime === 'Yes'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : ''
                      }`}
                    >
                      <option value="">—</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  </td>

                  {/* 5. IF NO, DATE */}
                  <td className="min-w-[138px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <DateInputDMY
                      disabled={!canEdit}
                      value={row.ifNoDate || ''}
                      onChange={(iso) => updateRow(row.id, { ifNoDate: iso })}
                      placeholder="DD/MM/YYYY"
                      className={`py-1 text-[11px] ${row.startedOnTime === 'No' ? 'ring-1 ring-rose-300 dark:ring-rose-500/40' : ''}`}
                    />
                  </td>

                  {/* 6. CONTENT FLOOR PLAN */}
                  <td className="min-w-[100px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <select
                      disabled={!canEdit}
                      value={row.contentFloorPlan || ''}
                      onChange={(e) => updateRow(row.id, { contentFloorPlan: e.target.value as '' | 'Yes' | 'No' })}
                      className={`field-input py-1 text-[11px] font-semibold ${
                        row.contentFloorPlan === 'Yes'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : row.contentFloorPlan === 'No'
                            ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300'
                            : ''
                      }`}
                    >
                      <option value="">—</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  </td>

                  {/* 7. SHOOTING */}
                  <td className="min-w-[96px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <select
                      disabled={!canEdit}
                      value={row.shooting || ''}
                      onChange={(e) => updateRow(row.id, { shooting: e.target.value as '' | 'Yes' | 'No' })}
                      className={`field-input py-1 text-[11px] font-semibold ${
                        row.shooting === 'Yes'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : row.shooting === 'No'
                            ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300'
                            : ''
                      }`}
                    >
                      <option value="">—</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  </td>

                  {/* 8. PENDING SHOOT */}
                  <td className="min-w-[120px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <input
                      disabled={!canEdit}
                      value={row.pendingShoot || ''}
                      onChange={(e) => updateRow(row.id, { pendingShoot: e.target.value })}
                      placeholder="e.g. 2 pending"
                      className="field-input py-1 text-[11px]"
                    />
                  </td>

                  {/* 9. REELS WORK PROGRESS */}
                  <td className="min-w-[165px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <textarea
                      disabled={!canEdit}
                      rows={3}
                      value={row.reelsWorkProgress !== undefined && row.reelsWorkProgress !== '' ? row.reelsWorkProgress : autoReelsSummary}
                      onChange={(e) => updateRow(row.id, { reelsWorkProgress: e.target.value })}
                      className="field-input py-1 text-[10.5px] leading-snug"
                    />
                  </td>

                  {/* 10. GRAPHICS WORK PROGRESS */}
                  <td className="min-w-[170px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <textarea
                      disabled={!canEdit}
                      rows={3}
                      value={row.graphicsWorkProgress !== undefined && row.graphicsWorkProgress !== '' ? row.graphicsWorkProgress : autoGraphicsSummary}
                      onChange={(e) => updateRow(row.id, { graphicsWorkProgress: e.target.value })}
                      className="field-input py-1 text-[10.5px] leading-snug"
                    />
                  </td>

                  {/* 11. ANY DELAY IN PROJECT */}
                  <td className="min-w-[122px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <select
                      disabled={!canEdit}
                      value={row.delayStatus || ''}
                      onChange={(e) => updateRow(row.id, { delayStatus: e.target.value as '' | 'On Track' | 'Delay' })}
                      className={`w-full rounded-full border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${delayCls}`}
                    >
                      <option value="">—</option>
                      <option value="On Track">On Track</option>
                      <option value="Delay">Delay</option>
                    </select>
                  </td>

                  {/* 12. PROJECT COMPLETION EXPECTED DATE */}
                  <td className="min-w-[144px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <DateInputDMY
                      disabled={!canEdit}
                      value={row.expectedCompletionDate || ''}
                      onChange={(iso) => updateRow(row.id, { expectedCompletionDate: iso })}
                      placeholder="DD/MM/YYYY"
                      className="py-1 text-[11px]"
                    />
                  </td>

                  {/* 13. REASON FOR DELAY */}
                  <td className="min-w-[175px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <textarea
                      disabled={!canEdit}
                      rows={2}
                      value={row.reasonForDelay || ''}
                      onChange={(e) => updateRow(row.id, { reasonForDelay: e.target.value })}
                      placeholder="e.g. Due to having other task"
                      className="field-input py-1 text-[11px] leading-snug"
                    />
                  </td>

                  {/* 14. NOTE */}
                  <td className="min-w-[155px] border-r border-[#edf1f4] p-1.5 dark:border-[#223241]">
                    <textarea
                      disabled={!canEdit}
                      rows={2}
                      value={row.note || ''}
                      onChange={(e) => updateRow(row.id, { note: e.target.value })}
                      placeholder="Optional note..."
                      className="field-input py-1 text-[11px] leading-snug"
                    />
                  </td>

                  {canEdit && (
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => deleteRow(row.id)}
                        title="Delete row"
                        className="rounded-lg p-1.5 text-[#738391] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
