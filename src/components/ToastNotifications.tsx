import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CornerDownLeft,
  Info,
  Loader2,
  PackagePlus,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { LmtvShieldIcon } from './LmtvLogo';

export type ToastVariant =
  | 'assign'
  | 'return'
  | 'create-equipment'
  | 'create-person'
  | 'danger';

export interface ToastMetaItem {
  label: string;
  value: string;
  mono?: boolean;
}

export interface ConfirmDialogRequest {
  id: string;
  variant: ToastVariant;
  title: string;
  detail: string;
  meta: ToastMetaItem[];
  badgeLabel?: string;
  confirmLabel?: string;
  submittingLabel?: string;
  onConfirm: () => Promise<boolean>;
  onCancel: () => void;
}

interface ModalStyleConfig {
  borderClass: string;
  glowClass: string;
  topLineClass: string;
  iconBoxClass: string;
  iconClass: string;
  badgeClass: string;
  badgeLabel: string;
  metaValueClass: string;
  Icon: React.FC<{ className?: string }>;
}

const VARIANT_CONFIG: Record<ToastVariant, ModalStyleConfig> = {
  assign: {
    borderClass: 'border-emerald-400/80',
    glowClass: 'shadow-[0_20px_60px_-10px_rgba(16,185,129,0.55)]',
    topLineClass: 'via-emerald-400',
    iconBoxClass:
      'bg-emerald-500/20 border-emerald-400/60 shadow-[0_0_24px_-4px_rgba(16,185,129,0.65)]',
    iconClass: 'text-emerald-300',
    badgeClass: 'text-emerald-300',
    badgeLabel: 'Asignación de Equipo',
    metaValueClass: 'text-emerald-200',
    Icon: CheckCircle2,
  },
  'create-equipment': {
    borderClass: 'border-teal-400/80',
    glowClass: 'shadow-[0_20px_60px_-10px_rgba(20,184,166,0.55)]',
    topLineClass: 'via-teal-400',
    iconBoxClass:
      'bg-teal-500/20 border-teal-400/60 shadow-[0_0_24px_-4px_rgba(45,212,191,0.65)]',
    iconClass: 'text-teal-300',
    badgeClass: 'text-teal-300',
    badgeLabel: 'Nuevo Equipo en Inventario',
    metaValueClass: 'text-teal-200',
    Icon: PackagePlus,
  },
  return: {
    borderClass: 'border-cyan-400/80',
    glowClass: 'shadow-[0_20px_60px_-10px_rgba(34,211,238,0.55)]',
    topLineClass: 'via-cyan-400',
    iconBoxClass:
      'bg-cyan-500/20 border-cyan-400/60 shadow-[0_0_24px_-4px_rgba(34,211,238,0.65)]',
    iconClass: 'text-cyan-300',
    badgeClass: 'text-cyan-300',
    badgeLabel: 'Devolución a Almacén',
    metaValueClass: 'text-cyan-200',
    Icon: RefreshCw,
  },
  'create-person': {
    borderClass: 'border-sky-400/85',
    glowClass: 'shadow-[0_20px_60px_-10px_rgba(56,189,248,0.58)]',
    topLineClass: 'via-sky-400',
    iconBoxClass:
      'bg-sky-500/20 border-sky-400/60 shadow-[0_0_24px_-4px_rgba(56,189,248,0.65)]',
    iconClass: 'text-sky-300',
    badgeClass: 'text-sky-300',
    badgeLabel: 'Registro en Base de Personal',
    metaValueClass: 'text-sky-200',
    Icon: UserPlus,
  },
  danger: {
    borderClass: 'border-red-400/80',
    glowClass: 'shadow-[0_20px_60px_-10px_rgba(239,68,68,0.5)]',
    topLineClass: 'via-red-400',
    iconBoxClass:
      'bg-red-500/20 border-red-400/60 shadow-[0_0_24px_-4px_rgba(239,68,68,0.6)]',
    iconClass: 'text-red-300',
    badgeClass: 'text-red-300',
    badgeLabel: 'Limpieza de Registros',
    metaValueClass: 'text-red-200',
    Icon: Trash2,
  },
};

interface ConfirmActionModalProps {
  request: ConfirmDialogRequest | null;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  request,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const acceptButtonRef = useRef<HTMLButtonElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const openedAtRef = useRef<number>(0);

  const handleConfirm = useCallback(async () => {
    if (!request || submitting) return;
    setSubmitting(true);
    try {
      await request.onConfirm();
    } finally {
      setSubmitting(false);
    }
  }, [request, submitting]);

  const handleCancel = useCallback(() => {
    if (!request || submitting) return;
    request.onCancel();
  }, [request, submitting]);

  useEffect(() => {
    if (!request) {
      setSubmitting(false);
      return;
    }

    openedAtRef.current = performance.now();
    const focusTimer = window.setTimeout(() => {
      if (request.variant === 'danger') {
        cancelButtonRef.current?.focus();
      } else {
        acceptButtonRef.current?.focus();
      }
    }, 30);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
        return;
      }
      if (e.key === 'Enter') {
        // Ignore the Enter keystroke that may have just submitted the underlying form
        if (performance.now() - openedAtRef.current < 160) {
          return;
        }
        if (document.activeElement === cancelButtonRef.current) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        void handleConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [request, handleConfirm, handleCancel]);

  if (!request) return null;

  const cfg = VARIANT_CONFIG[request.variant];
  const Icon = cfg.Icon;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
      aria-describedby="confirm-action-detail"
    >
      <div
        className={`toast-enter relative w-full max-w-lg overflow-hidden rounded-2xl bg-[#0f172a] border-2 ${cfg.borderClass} ${cfg.glowClass} text-slate-100`}
      >
        {/* Top luminous gradient line */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-6 top-0 h-[2px] bg-gradient-to-r from-transparent ${cfg.topLineClass} to-transparent`}
        />

        {/* Brand header bar */}
        <div className="px-5 py-3 bg-[#0b1120] border-b border-[#334155]/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <LmtvShieldIcon className="w-5 h-5 shrink-0" />
            <span className="font-display text-xs font-bold tracking-tight text-slate-200 truncate">
              Lmtv1983 app System
            </span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span
              className={`text-[11px] font-bold uppercase tracking-wider truncate ${cfg.badgeClass}`}
            >
              {request.badgeLabel || cfg.badgeLabel}
            </span>
          </div>
        </div>

        {/* Main body */}
        <div className="p-6 space-y-5">
          <div className="flex items-start gap-4">
            <div
              className={`shrink-0 w-14 h-14 rounded-2xl border flex items-center justify-center ${cfg.iconBoxClass}`}
            >
              <Icon className={`w-7 h-7 ${cfg.iconClass}`} />
            </div>

            <div className="min-w-0 flex-1 pt-0.5">
              <h3
                id="confirm-action-title"
                className="font-display text-xl sm:text-[22px] font-bold text-white leading-tight"
              >
                {request.title}
              </h3>
              <p
                id="confirm-action-detail"
                className="mt-2 text-base text-slate-200 leading-relaxed break-words"
              >
                {request.detail}
              </p>
            </div>
          </div>

          {request.meta.length > 0 && (
            <div className="bg-[#0b1120] border border-[#334155] rounded-xl divide-y divide-[#334155]/70 overflow-hidden">
              {request.meta.map((row) => (
                <div
                  key={row.label}
                  className="px-4 py-2.5 flex items-center justify-between gap-4"
                >
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 shrink-0">
                    {row.label}
                  </span>
                  <span
                    className={`text-sm sm:text-[15px] font-semibold text-right break-words ${
                      row.mono ? 'font-mono tabular-nums' : ''
                    } ${cfg.metaValueClass}`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Action footer: Cancelar (left) + Aceptar (right) */}
          <div className="pt-1 space-y-2.5">
            <div className="grid grid-cols-2 gap-3">
              <button
                ref={cancelButtonRef}
                type="button"
                disabled={submitting}
                onClick={handleCancel}
                className="w-full py-3.5 px-5 rounded-xl font-display text-base font-semibold bg-[#1e293b] border border-[#475569] text-slate-200 hover:bg-[#334155] hover:text-white disabled:opacity-50 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                Cancelar
              </button>
              <button
                ref={acceptButtonRef}
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className={`w-full py-3.5 px-5 rounded-xl font-display text-base font-bold disabled:opacity-60 transition-all duration-150 inline-flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 ${
                  request.variant === 'danger'
                    ? 'bg-red-600 hover:bg-red-500 text-white shadow-[0_0_24px_-4px_rgba(239,68,68,0.65)] focus-visible:ring-red-300'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-[0_0_24px_-4px_rgba(16,185,129,0.75)] focus-visible:ring-emerald-300'
                }`}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {request.submittingLabel ||
                        (request.variant === 'danger'
                          ? 'Eliminando...'
                          : 'Guardando...')}
                    </span>
                  </>
                ) : (
                  <span>
                    {request.confirmLabel ||
                      (request.variant === 'danger' ? 'Eliminar' : 'Aceptar')}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>
                Presiona <strong className="text-slate-200">Esc</strong> para
                cancelar
                {request.variant !== 'danger' && (
                  <>
                    {' '}
                    o <strong className="text-slate-200">Enter</strong> para
                    aceptar
                  </>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export interface FloatingToastItem {
  id: string;
  message: string;
}

interface FloatingToastsProps {
  toasts: FloatingToastItem[];
  onDismiss: (id: string) => void;
}

export const FloatingToasts: React.FC<FloatingToastsProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-[110] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="toast-enter pointer-events-auto flex items-start gap-3 rounded-xl bg-[#0f172a]/95 backdrop-blur-sm border border-amber-400/60 shadow-[0_12px_36px_-8px_rgba(0,0,0,0.65)] px-4 py-3 text-slate-100"
        >
          <div className="mt-0.5 shrink-0 w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
            <Info className="w-4 h-4 text-amber-300" />
          </div>
          <p className="flex-1 text-sm font-medium leading-snug text-slate-100 break-words">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Cerrar notificación"
            className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

