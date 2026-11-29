import React, { useEffect, useState } from 'react';

interface LocationFieldProps {
  value: string;
  options: string[];
  onChange: (nextValue: string) => void;
  ariaLabel?: string;
  required?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

const CUSTOM_SENTINEL = '__CUSTOM_LOCATION__';

export const LocationField: React.FC<LocationFieldProps> = ({
  value,
  options,
  onChange,
  ariaLabel = 'Ubicación Actual',
  required = false,
  compact = false,
  disabled = false,
}) => {
  const normalizedVal = value.trim().toUpperCase();
  const isKnownOption =
    normalizedVal === '' || options.includes(normalizedVal);

  const [isCustomMode, setIsCustomMode] = useState<boolean>(!isKnownOption);

  useEffect(() => {
    const norm = value.trim().toUpperCase();
    if (norm !== '' && !options.includes(norm)) {
      setIsCustomMode(true);
    }
  }, [value, options]);

  const selectClass = compact
    ? 'w-full px-2 py-1 border border-slate-200 rounded bg-white text-xs focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed'
    : 'w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-600 disabled:cursor-not-allowed';

  const inputClass = compact
    ? 'w-full px-2 py-1 border border-blue-400 rounded bg-white text-xs uppercase focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed'
    : 'w-full px-3 py-2 text-sm border border-blue-400 rounded-md bg-white uppercase focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:border-slate-200 disabled:text-slate-600 disabled:cursor-not-allowed';

  if (isCustomMode) {
    return (
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          aria-label={ariaLabel}
          required={required}
          disabled={disabled}
          maxLength={120}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          placeholder="Escribir nueva ubicación..."
          className={inputClass}
          autoFocus={!compact && !disabled}
        />
        {!disabled && (
          <button
            type="button"
            onClick={() => {
              setIsCustomMode(false);
              if (!options.includes(normalizedVal) && options.length > 0) {
                onChange(options[0]);
              }
            }}
            className={
              compact
                ? 'px-1.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded shrink-0'
                : 'px-2.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md shrink-0'
            }
            title="Volver a la lista desplegable"
          >
            Lista
          </button>
        )}
      </div>
    );
  }

  return (
    <select
      aria-label={ariaLabel}
      required={required}
      disabled={disabled}
      value={normalizedVal || options[0] || 'ALM MALV'}
      onChange={(e) => {
        if (e.target.value === CUSTOM_SENTINEL) {
          setIsCustomMode(true);
          onChange('');
        } else {
          onChange(e.target.value);
        }
      }}
      className={selectClass}
    >
      {options.map((loc) => (
        <option key={loc} value={loc}>
          {loc}
        </option>
      ))}
      <option value={CUSTOM_SENTINEL}>+ Escribir otra ubicación...</option>
    </select>
  );
};
