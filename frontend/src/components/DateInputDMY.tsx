import { Calendar } from 'lucide-react';
import React, { useRef } from 'react';

/** Converts ISO YYYY-MM-DD to strict Indian DD/MM/YYYY display string. */
export function formatDateDMY(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Locale-independent date picker that ALWAYS displays DD/MM/YYYY
 * regardless of the user's Windows/Chrome region (fixes US MM/DD/YYYY display),
 * while keeping value/onChange strictly in ISO YYYY-MM-DD format.
 */
export function DateInputDMY({
  value,
  onChange,
  required,
  disabled,
  min,
  max,
  placeholder = 'DD/MM/YYYY',
  className = '',
}: {
  value: string;
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const display = formatDateDMY(value);

  const openPicker = () => {
    if (disabled || !inputRef.current) return;
    const el = inputRef.current as HTMLInputElement & { showPicker?: () => void };
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback to focus/click below
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div
      onClick={openPicker}
      className={`field-input relative flex cursor-pointer items-center justify-between gap-2 text-xs ${
        disabled ? 'cursor-not-allowed opacity-60' : ''
      } ${className}`}
    >
      <span className={`tabular-nums ${display ? 'text-inherit' : 'text-[#8c9aa6]'}`}>
        {display || placeholder}
      </span>
      <Calendar className="h-3.5 w-3.5 shrink-0 text-[#64748b] dark:text-[#cbd5e1]" />
      <input
        ref={inputRef}
        type="date"
        required={required}
        disabled={disabled}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={placeholder}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}
