import { Check, FileText, Maximize2, X } from 'lucide-react';
import React, { useEffect, useRef } from 'react';

/**
 * Reusable A4-size document/note sheet modal (210mm x 297mm proportion, max-w-[794px]).
 * Clicking any Description / Note field opens this clean full-page sheet for writing or reading.
 */
export function A4NoteSheetModal({
  open,
  title,
  subtitle,
  value,
  onChange,
  onClose,
  readOnly = false,
  placeholder = 'Write your detailed note, brief, script, or instructions here…',
  maxLength = 5000,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  value: string;
  onChange?: (next: string) => void;
  onClose: () => void;
  readOnly?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    if (!readOnly) {
      window.setTimeout(() => areaRef.current?.focus(), 40);
    }
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, readOnly]);

  if (!open) return null;

  const words = value.trim() ? value.trim().split(/\s+/).length : 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-[#0b121a]/75 p-4 sm:p-8 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* A4 Sheet container (210:297 ratio feel, max width 794px = standard 96dpi A4 width) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex w-full max-w-[794px] min-h-[min(92vh,1040px)] flex-col overflow-hidden rounded-xl border border-[#d6dfe7] bg-white shadow-2xl dark:border-[#304356] dark:bg-[#131e2b]"
      >
        {/* Top Letterhead-style bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e3e9ee] bg-[#f8fafc] px-6 py-4 dark:border-[#263647] dark:bg-[#182534]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4e6c87]/12 text-[#4e6c87] dark:bg-[#4e6c87]/25 dark:text-[#9ec5ea]">
              <FileText className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-bold text-[#16232e] dark:text-[#e6edf3]">
                {title}
              </div>
              <div className="truncate text-[11px] text-[#6d7f8e] dark:text-[#9bb0c2]">
                {subtitle || 'A4 Note Sheet (210 × 297 mm) · Click Done or press Esc to close'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-[#dce3e9] bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-[#556776] sm:inline-flex dark:border-[#304356] dark:bg-[#0f1a26] dark:text-[#9bb0c2]">
              A4 Page
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#6d7f8e] transition hover:bg-[#e8edf1] hover:text-[#16232e] dark:text-[#9bb0c2] dark:hover:bg-[#233344] dark:hover:text-white"
              aria-label="Close A4 note sheet"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Body (A4 writing / reading area) */}
        <div className="flex flex-1 flex-col px-6 py-6 sm:px-12 sm:py-9">
          {readOnly ? (
            <div className="flex-1 whitespace-pre-wrap break-words text-[14.5px] leading-[1.85] text-[#1f2f3d] dark:text-[#e6edf3]">
              {value.trim() ? value : <span className="italic text-[#8c9aa6]">No note added.</span>}
            </div>
          ) : (
            <textarea
              ref={areaRef}
              value={value}
              maxLength={maxLength}
              onChange={(e) => onChange?.(e.target.value)}
              placeholder={placeholder}
              className="w-full flex-1 resize-none border-0 bg-transparent text-[14.5px] leading-[1.85] text-[#1f2f3d] placeholder:text-[#9aa8b5] focus:outline-none focus:ring-0 dark:text-[#e6edf3] dark:placeholder:text-[#6f8498]"
              style={{ minHeight: '620px' }}
            />
          )}
        </div>

        {/* Footer bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e3e9ee] bg-[#f8fafc] px-6 py-3 text-[11.5px] text-[#6d7f8e] dark:border-[#263647] dark:bg-[#182534] dark:text-[#9bb0c2]">
          <span>
            {words} word{words === 1 ? '' : 's'} · {value.length} / {maxLength} chars
          </span>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary px-4 py-1.5 text-xs"
          >
            <Check className="h-3.5 w-3.5" /> {readOnly ? 'Close' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact clickable note trigger box — displays a preview and opens the A4 sheet on click.
 */
export function A4NoteTrigger({
  label,
  value,
  placeholder = 'Click to open A4 note sheet & write details…',
  onOpen,
  optionalHint,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onOpen: () => void;
  optionalHint?: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#556776]">
          {label}
          {optionalHint && <span className="ml-1 font-normal text-[#7c8c99]">{optionalHint}</span>}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-[#4e6c87] transition hover:bg-[#eef3f7] dark:text-[#9ec5ea] dark:hover:bg-[#1f2f40]"
        >
          <Maximize2 className="h-3 w-3" /> Open A4 Note
        </button>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="field-input flex min-h-[76px] w-full flex-col items-start justify-between gap-1.5 text-left transition hover:border-[#4e6c87]"
      >
        <span
          className={`line-clamp-3 w-full whitespace-pre-wrap break-words text-xs leading-relaxed ${
            value.trim() ? 'text-[#16232e] dark:text-[#e6edf3]' : 'text-[#8c9aa6]'
          }`}
        >
          {value.trim() || placeholder}
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#4e6c87] dark:text-[#9ec5ea]">
          <FileText className="h-3 w-3" />
          {value.trim() ? `${value.trim().split(/\s+/).length} words · Click to view/edit full A4 note` : 'Click to open full A4 page'}
        </span>
      </button>
    </div>
  );
}
