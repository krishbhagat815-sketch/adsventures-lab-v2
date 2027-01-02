import { AlertCircle, Calendar, CheckCircle2, Film, Image, Save, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { DateInputDMY } from './DateInputDMY';
import { broadcastTaskSync } from './liveSync';
import { isReelFloorPlanNamed, type ProjectReelItem } from '../types';

export interface FloorPlanEntryPayload {
  reelId: string;
  title: string;
  contentType: 'reel' | 'post';
  scheduledUploadDate: string | null;
}

export interface FloorPlanEditorState {
  loading: boolean;
  entries: FloorPlanEntryPayload[];
  namedCount: number;
  total: number;
  allNamed: boolean;
}

type DraftRow = {
  title: string;
  contentType: 'reel' | 'post';
  scheduledUploadDate: string;
};

export function FloorPlanTaskEditor({
  projectId,
  projectName,
  editable,
  onStateChange,
}: {
  projectId: string;
  projectName?: string | null;
  editable: boolean;
  onStateChange?: (state: FloorPlanEditorState) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [reels, setReels] = useState<ProjectReelItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [projectMissing, setProjectMissing] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const buildDrafts = (sorted: ProjectReelItem[]): Record<string, DraftRow> => {
    const init: Record<string, DraftRow> = {};
    for (const r of sorted) {
      init[r.id] = {
        title: isReelFloorPlanNamed(r) ? r.title.trim() : '',
        contentType: r.contentType === 'post' ? 'post' : 'reel',
        scheduledUploadDate: r.scheduledUploadDate || '',
      };
    }
    return init;
  };

  const loadReels = useCallback(async () => {
    setLoading(true);
    setError('');
    setProjectMissing(false);
    try {
      const bundle = await api.projects.get(projectId);
      const sorted = [...(bundle.reels || [])].sort((a, b) => a.reelNumber - b.reelNumber);
      setReels(sorted);
      setDrafts(buildDrafts(sorted));
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to load project reels/posts.';
      if (/not found|404/i.test(msg)) {
        setProjectMissing(true);
        setReels([]);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadReels();
  }, [loadReels]);

  useEffect(() => {
    const entries: FloorPlanEntryPayload[] = reels.map((r) => ({
      reelId: r.id,
      title: drafts[r.id]?.title ?? '',
      contentType: drafts[r.id]?.contentType ?? (r.contentType === 'post' ? 'post' : 'reel'),
      scheduledUploadDate: drafts[r.id]?.scheduledUploadDate?.trim() || null,
    }));
    const namedCount = entries.filter((e) => e.title.trim().length > 0).length;
    const total = entries.length;
    onStateChange?.({
      loading,
      entries,
      namedCount,
      total,
      allNamed: total > 0 && namedCount === total,
    });
  }, [reels, drafts, loading, onStateChange]);

  const handleSaveDraft = async () => {
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const entries: FloorPlanEntryPayload[] = reels.map((r) => ({
        reelId: r.id,
        title: drafts[r.id]?.title ?? '',
        contentType: drafts[r.id]?.contentType ?? 'reel',
        scheduledUploadDate: drafts[r.id]?.scheduledUploadDate?.trim() || null,
      }));
      const res = await api.projects.saveFloorPlan(projectId, entries);
      const sorted = [...res.reels].sort((a, b) => a.reelNumber - b.reelNumber);
      setReels(sorted);
      setDrafts(buildDrafts(sorted));
      const datedCount = entries.filter((e) => e.scheduledUploadDate).length;
      setSavedMsg(
        `Draft saved (${res.namedCount}/${res.totalReels} named${datedCount > 0 ? ` · ${datedCount} upload date(s) synced to Calendar` : ''}).`
      );
      broadcastTaskSync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save Floor Plan draft.');
    } finally {
      setSaving(false);
    }
  };

  const total = reels.length;
  const namedCount = reels.filter((r) => (drafts[r.id]?.title ?? '').trim().length > 0).length;
  const scheduledCount = reels.filter((r) => Boolean(drafts[r.id]?.scheduledUploadDate?.trim())).length;
  const allNamed = total > 0 && namedCount === total;
  const pct = total > 0 ? Math.round((namedCount / total) * 100) : 0;

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff] p-4 dark:border-[#334a5e] dark:bg-[#182634]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#16232e] dark:text-[#f1f5f9]">
            <Film className="h-3.5 w-3.5 text-[#1967d2] dark:text-[#60a5fa]" />
            <span>Floor Plan — Reel &amp; Post Names</span>
            {!projectMissing && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                  allNamed
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'
                }`}
              >
                {namedCount} / {total} Named
              </span>
            )}
            {scheduledCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f3e8fd] px-2 py-0.5 text-[10.5px] font-bold text-[#7627bb] dark:bg-purple-500/20 dark:text-purple-200">
                <Calendar className="h-3 w-3" /> {scheduledCount} on Calendar
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-[#556776] dark:text-[#94a3b8]">
            {projectName ? `Project: ${projectName} · ` : ''}
            {projectMissing
              ? 'Linked project is no longer available (it may have been deleted).'
              : editable
                ? 'Enter a name/topic for every reel & post. Any Upload Date you pick syncs automatically to the Calendar.'
                : 'Submitted Floor Plan reel & post names with scheduled upload dates.'}
          </p>
        </div>
        {editable && !projectMissing && total > 0 && (
          <button
            type="button"
            disabled={saving || loading}
            onClick={handleSaveDraft}
            className="btn-secondary bg-white py-1.5 text-[11px] font-bold"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save Draft'}
          </button>
        )}
      </div>

      {/* Progress bar */}
      {total > 0 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#dce7f5] dark:bg-[#233240]">
          <div
            className={`h-full rounded-full transition-all ${allNamed ? 'bg-emerald-500' : 'bg-[#1967d2]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-800">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
        </div>
      )}
      {savedMsg && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11.5px] font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {savedMsg}
        </div>
      )}

      {loading ? (
        <div className="py-4 text-center text-xs text-[#738391] dark:text-[#94a3b8]">Loading project reels &amp; posts…</div>
      ) : projectMissing ? (
        <div className="rounded-lg border border-[#dce3e9] bg-white/70 px-3.5 py-2.5 text-xs font-medium text-[#556776] dark:border-[#334a5e] dark:bg-[#13202c] dark:text-[#cbd5e1]">
          This project was removed from All Projects, so its reel/post slots are no longer available. Task history remains safely preserved.
        </div>
      ) : total === 0 ? (
        <div className="py-3 text-center text-xs text-[#738391] dark:text-[#94a3b8]">No reel/post slots found for this project.</div>
      ) : (
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {reels.map((r) => {
            const numStr = String(r.reelNumber).padStart(2, '0');
            const row = drafts[r.id] ?? { title: '', contentType: 'reel', scheduledUploadDate: '' };
            const filled = row.title.trim().length > 0;
            return (
              <div
                key={r.id}
                className={`space-y-2 rounded-lg border px-2.5 py-2 ${
                  filled
                    ? 'border-emerald-200 bg-white dark:border-emerald-500/35 dark:bg-[#13222b]'
                    : 'border-amber-200 bg-amber-50/40 dark:border-amber-500/35 dark:bg-[#1f1d16]'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <span className="inline-flex w-8 shrink-0 items-center justify-center rounded-md bg-[#eef2f6] py-1 font-mono text-[11px] font-bold text-[#334656] dark:bg-[#233240] dark:text-[#e2e8f0]">
                    #{numStr}
                  </span>

                  {editable ? (
                    <select
                      value={row.contentType}
                      onChange={(e) => {
                        const nextType = e.target.value === 'post' ? 'post' : 'reel';
                        setSavedMsg('');
                        setDrafts((prev) => ({
                          ...prev,
                          [r.id]: { ...row, contentType: nextType },
                        }));
                      }}
                      className="w-20 shrink-0 rounded-lg border border-[#dce3e9] bg-white px-1.5 py-1.5 text-[11px] font-semibold text-[#2c3f4e] dark:border-[#334a5e] dark:bg-[#0f1a24] dark:text-[#f1f5f9]"
                    >
                      <option value="reel">Reel</option>
                      <option value="post">Post</option>
                    </select>
                  ) : (
                    <span className="inline-flex w-16 shrink-0 items-center justify-center gap-1 rounded-md bg-[#edf2f6] px-1.5 py-1 text-[10.5px] font-bold uppercase text-[#455c70]">
                      {row.contentType === 'post' ? <Image className="h-3 w-3" /> : <Film className="h-3 w-3" />}
                      {row.contentType}
                    </span>
                  )}

                  {editable ? (
                    <input
                      type="text"
                      value={row.title}
                      maxLength={160}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setSavedMsg('');
                        setDrafts((prev) => ({
                          ...prev,
                          [r.id]: { ...row, title: nextVal },
                        }));
                      }}
                      placeholder={`Enter ${row.contentType === 'post' ? 'Post' : 'Reel'} ${numStr} name / topic...`}
                      className="field-input min-w-[160px] flex-1 bg-white py-1.5 text-xs"
                    />
                  ) : (
                    <div className="min-w-[160px] flex-1 truncate text-xs font-semibold text-[#16232e]">
                      {filled ? row.title : <span className="italic text-amber-700">Pending name</span>}
                    </div>
                  )}

                  <span className="shrink-0" title={filled ? 'Named' : 'Name required'}>
                    {filled ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-amber-400" />
                    )}
                  </span>
                </div>

                {/* Upload Date row right below each reel/post name (auto-syncs to Calendar) */}
                <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-10">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-[#7627bb]" />
                  <span className="text-[11px] font-semibold text-[#556776]">Upload Date:</span>
                  {editable ? (
                    <>
                      <DateInputDMY
                        value={row.scheduledUploadDate}
                        onChange={(nextDate) => {
                          setSavedMsg('');
                          setDrafts((prev) => ({
                            ...prev,
                            [r.id]: { ...row, scheduledUploadDate: nextDate },
                          }));
                        }}
                        className="w-36 bg-white py-1 text-[11px]"
                      />
                      {row.scheduledUploadDate ? (
                        <>
                          <span className="rounded-full bg-[#f3e8fd] px-2 py-0.5 text-[10px] font-bold text-[#7627bb]">
                            Will show on Calendar
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSavedMsg('');
                              setDrafts((prev) => ({
                                ...prev,
                                [r.id]: { ...row, scheduledUploadDate: '' },
                              }));
                            }}
                            title="Clear upload date"
                            className="rounded p-0.5 text-[#7c8c99] hover:bg-[#f1f5f9] hover:text-rose-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-[10.5px] text-[#7c8c99]">Pick date to add to Calendar</span>
                      )}
                    </>
                  ) : row.scheduledUploadDate ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#f3e8fd] px-2 py-0.5 text-[10.5px] font-bold text-[#7627bb]">
                      {row.scheduledUploadDate} · On Calendar
                    </span>
                  ) : (
                    <span className="text-[10.5px] italic text-[#7c8c99]">Not scheduled</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
