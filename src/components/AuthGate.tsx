import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { AccessRequestDoc } from '../utils/firestoreService';

interface AuthGateProps {
  loading: boolean;
  user: User | null;
  authError: string;
  accessRequest: AccessRequestDoc | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRequestAccess: () => Promise<void>;
}

interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
}

function detectInAppBrowser(): InAppBrowserInfo {
  if (typeof navigator === 'undefined') {
    return { isInApp: false, appName: null };
  }
  const ua = navigator.userAgent || '';

  if (/\bWhatsApp\b/i.test(ua)) {
    return { isInApp: true, appName: 'WhatsApp' };
  }
  if (/\bInstagram\b/i.test(ua)) {
    return { isInApp: true, appName: 'Instagram' };
  }
  if (/\b(FBAN|FBAV|FB_IAB|FBIOS)\b/i.test(ua)) {
    return { isInApp: true, appName: 'Facebook' };
  }
  if (/\b(BytedanceWebview|musical_ly|TikTok)\b/i.test(ua)) {
    return { isInApp: true, appName: 'TikTok' };
  }
  if (/; wv\b/i.test(ua)) {
    return { isInApp: true, appName: 'una aplicación interna' };
  }

  return { isInApp: false, appName: null };
}

export const AuthGate: React.FC<AuthGateProps> = ({
  loading,
  user,
  authError,
  accessRequest,
  onSignIn,
  onSignOut,
  onRequestAccess,
}) => {
  const [busy, setBusy] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const inAppBrowser = useMemo(() => detectInAppBrowser(), []);

  const handleAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const handlePopupSignInClick = () => {
    setBusy(true);
    void onSignIn().finally(() => {
      setBusy(false);
    });
  };

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Clipboard may be restricted in some webviews
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 flex items-center gap-3 shadow-xs">
          <Loader2 className="w-5 h-5 text-blue-700 animate-spin shrink-0" />
          <span className="text-sm font-medium text-slate-700">
            Conectando con la base de datos SEPCON...
          </span>
        </div>
      </div>
    );
  }

  // Logged-in user awaiting admin authorization
  if (user) {
    const isRejected = accessRequest?.status === 'REJECTED';
    const isPending = accessRequest?.status === 'PENDING';

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-md w-full p-6 space-y-5">
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Control de Equipos y Calibración 2026 SEPCON
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              Autorización de Acceso Requerida
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Iniciaste sesión como{' '}
              <strong className="text-slate-900">{user.email}</strong>. Para ver
              y trabajar con el inventario compartido, tu correo debe estar
              autorizado por el administrador del sistema.
            </p>
          </div>

          {isPending ? (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
              <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Solicitud enviada y pendiente de aprobación
                </div>
                <div className="mt-0.5 text-amber-800">
                  El administrador ya puede aprobar tu acceso desde su panel de
                  Equipo. Cuando te apruebe, recarga esta pantalla.
                </div>
              </div>
            </div>
          ) : isRejected ? (
            <div className="bg-red-50 border border-red-200 rounded-md p-3.5 text-xs text-red-800">
              Tu solicitud anterior fue rechazada. Comunícate con el
              administrador si necesitas acceso al inventario SEPCON.
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAction(onRequestAccess)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserCheck className="w-4 h-4" />
              )}
              <span>Solicitar acceso al administrador</span>
            </button>
          )}

          {authError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">
              {authError}
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded hover:bg-slate-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Ya me aprobaron, verificar</span>
            </button>
            <button
              type="button"
              onClick={() => void handleAction(onSignOut)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cambiar cuenta</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Sign-In Screen
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-md w-full p-7 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <ShieldCheck className="w-4 h-4" />
            <span>Base de Datos en la Nube · SEPCON</span>
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            Control de Equipos y Calibración 2026
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Inicia sesión con tu cuenta de Google para acceder al inventario
            maestro, calibraciones, stock en almacén y asignaciones del personal
            en tiempo real.
          </p>
        </div>

        {inAppBrowser.isInApp && (
          <div className="bg-amber-50 border border-amber-300 rounded-md p-3.5 space-y-2.5 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">
                  Abre este enlace en Chrome o Safari
                </div>
                <p className="text-amber-900 leading-relaxed">
                  Abriste la página desde el navegador interno de{' '}
                  <strong>{inAppBrowser.appName}</strong>, el cual bloquea el
                  inicio de sesión con Google. Toca el menú de{' '}
                  <strong>3 puntos (⋮)</strong> o <strong>Compartir</strong> y
                  elige <strong>&ldquo;Abrir en Chrome&rdquo;</strong> o{' '}
                  <strong>&ldquo;Abrir en Safari&rdquo;</strong>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCurrentUrl()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded hover:bg-amber-100/60 transition-colors"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Enlace copiado, pégalo en Chrome o Safari</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar enlace para abrir en Chrome / Safari</span>
                </>
              )}
            </button>
          </div>
        )}

        {authError && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3 leading-relaxed">
            {authError}
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={handlePopupSignInClick}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
        >
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LogIn className="w-4 h-4" />
          )}
          <span>Iniciar sesión con Google</span>
        </button>

        <p className="text-[11px] text-slate-500 text-center">
          Los cambios se guardan automáticamente en la nube y se sincronizan
          con todos los usuarios autorizados.
        </p>
      </div>
    </div>
  );
};
