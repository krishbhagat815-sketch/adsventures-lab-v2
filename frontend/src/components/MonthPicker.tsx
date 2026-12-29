import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthLong(ym: string): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function currentYm(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function MonthPicker({
  value,
  onChange,
  placeholder = 'Select month',
  ariaLabel = 'Select month',
  allowClear = true,
  align = 'left',
  className = 'field-input',
}: {
  value: string;
  onChange: (nextYm: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  allowClear?: boolean;
  align?: 'left' | 'right';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const parsedYear = /^\d{4}-\d{2}$/.test(value) ? Number(value.slice(0, 4)) : new Date().getFullYear();
  const parsedMonth = /^\d{4}-\d{2}$/.test(value) ? Number(value.slice(5, 7)) : -1;
  const [viewYear, setViewYear] = useState(parsedYear);
  const wrapRef = useRef<HTMLDivElement>(null);

  const thisYm = useMemo(() => currentYm(), []);
  const thisYear = Number(thisYm.slice(0, 4));
  const thisMonth = Number(thisYm.slice(5, 7));

  useEffect(() => {
    if (open) {
      setViewYear(/^\d{4}-\d{2}$/.test(value) ? Number(value.slice(0, 4)) : new Date().getFullYear());
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleSelect = (monthIndex: number) => {
    const ym = `${viewYear}-${String(monthIndex + 1).padStart(2, '0')}`;
    onChange(ym);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative w-full">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={`${className} flex items-center justify-between gap-2 text-left transition ${
          open ? 'border-[#4e6c87] ring-2 ring-[#4e6c87]/15' : ''
        }`}
      >
        <span className={value ? 'text-[#16232e]' : 'text-[#8c9aa6]'}>
          {value ? formatMonthLong(value) : placeholder}
        </span>
        <Calendar className="h-4 w-4 shrink-0 text-[#556776]" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose month and year"
          className={`absolute top-full z-50 mt-2 w-[276px] rounded-2xl border border-[#dce3e9] bg-white p-3.5 shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Year navigation header */}
          <div className="mb-3 flex items-center justify-between rounded-xl bg-[#f4f7f9] px-2 py-1.5">
            <button
              type="button"
              aria-label="Previous year"
              onClick={() => setViewYear((y) => y - 1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#455c70] transition hover:bg-white hover:text-[#16232e] hover:shadow-sm"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-[13.5px] font-bold tracking-wide text-[#16232e]">{viewYear}</span>
            <button
              type="button"
              aria-label="Next year"
              onClick={() => setViewYear((y) => y + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#455c70] transition hover:bg-white hover:text-[#16232e] hover:shadow-sm"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* 4x3 Month Grid */}
          <div className="grid grid-cols-4 gap-1.5">
            {MONTHS_SHORT.map((label, idx) => {
              const isSelected = viewYear === parsedYear && idx + 1 === parsedMonth;
              const isCurrent = viewYear === thisYear && idx + 1 === thisMonth;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleSelect(idx)}
                  className={`rounded-xl py-2 text-[12.5px] font-semibold transition ${
                    isSelected
                      ? 'bg-[#1b2936] text-white shadow-sm'
                      : isCurrent
                        ? 'border border-[#4e6c87]/40 bg-[#eef4f8] text-[#1b2936] hover:bg-[#dfe9f1]'
                        : 'text-[#2c3f4e] hover:bg-[#f1f5f9]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Footer actions */}
          <div className="mt-3 flex items-center justify-between border-t border-[#edf1f4] pt-2.5 text-[12px] font-semibold">
            {allowClear ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="rounded-lg px-2 py-1 text-[#6d7f8e] transition hover:bg-[#f4f7f9] hover:text-[#16232e]"
              >
                Clear
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                onChange(thisYm);
                setOpen(false);
              }}
              className="rounded-lg px-2 py-1 text-[#1a73e8] transition hover:bg-[#e8f0fe]"
            >
              This month
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
