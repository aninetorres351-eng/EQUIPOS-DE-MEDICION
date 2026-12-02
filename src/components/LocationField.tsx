import React from 'react';

interface LocationFieldProps {
  value: string;
  options: string[];
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
  required?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

export const LocationField: React.FC<LocationFieldProps> = ({
  value,
  options,
  onChange,
  ariaLabel = 'Ubicación Actual',
  required = false,
  compact = false,
  disabled = false,
}) => {
  const rawNormalized = value.trim().toUpperCase();
  const normalizedVal = rawNormalized === 'ALM MALV' ? 'ALMACEN' : rawNormalized;
  const selectValue = options.includes(normalizedVal)
    ? normalizedVal
    : options[0] || 'ALMACEN';

  const selectClass = compact
    ? 'w-full px-2 py-1 border border-[#334155] rounded bg-[#0b1120] text-slate-100 text-xs focus:outline-none focus:border-[#38bdf8] disabled:bg-[#0f172a] disabled:text-slate-400 disabled:cursor-not-allowed'
    : 'w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8] disabled:bg-[#0f172a] disabled:text-slate-400 disabled:cursor-not-allowed';

  return (
    <select
      aria-label={ariaLabel}
      required={required}
      disabled={disabled}
      value={selectValue}
      onChange={(e) => onChange(e.target.value)}
      className={selectClass}
    >
      {options.map((loc) => (
        <option key={loc} value={loc}>
          {loc}
        </option>
      ))}
    </select>
  );
};
