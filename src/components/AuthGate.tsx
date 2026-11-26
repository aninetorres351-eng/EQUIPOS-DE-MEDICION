import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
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
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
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
  onGoogleSignIn,
  onEmailSignIn,
  onSignOut,
  onRequestAccess,
}) => {
  const [busy, setBusy] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localValidationError, setLocalValidationError] = useState('');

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
    setLocalValidationError('');
    setBusy(true);
    void onGoogleSignIn().finally(() => {
      setBusy(false);
    });
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalValidationError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalValidationError('Ingresa un correo válido.');
      return;
    }
    if (!password) {
      setLocalValidationError('Ingresa tu contraseña.');
      return;
    }

    setBusy(true);
    try {
      await onEmailSignIn(cleanEmail, password);
    } finally {
      setBusy(false);
    }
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
              Acceso Restringido
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Iniciaste sesión como{' '}
              <strong className="text-slate-900">{user.email}</strong>, pero tu
              cuenta aún no está habilitada por la administradora del sistema.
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
                  La administradora puede autorizarte desde su panel de Equipo.
                  Cuando te apruebe, presiona Verificar.
                </div>
              </div>
            </div>
          ) : isRejected ? (
            <div className="bg-red-50 border border-red-200 rounded-md p-3.5 text-xs text-red-800">
              Tu solicitud anterior fue rechazada. Comunícate con la
              administradora si necesitas acceso al inventario SEPCON.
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
              <span>Solicitar autorización a la administradora</span>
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

  const displayedError = localValidationError || authError;

  // Closed Sign-In Screen (NO public sign-up)
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg shadow-sm max-w-md w-full p-7 space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <ShieldCheck className="w-4 h-4" />
            <span>Acceso Privado · SEPCON 2026</span>
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            Control de Equipos y Calibración 2026
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Ingresa con el usuario y contraseña asignados por la administradora
            o inicia sesión con tu cuenta autorizada de Google.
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
                  <strong>{inAppBrowser.appName}</strong>, el cual puede
                  bloquear el acceso con Google. Toca el menú de{' '}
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

        {displayedError && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-3 leading-relaxed">
            {displayedError}
          </div>
        )}

        {/* Email & Password Login Form */}
        <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Correo de usuario
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@sepcon.pe"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Contraseña
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-3 pr-9 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                aria-label={
                  showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                }
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <KeyRound className="w-4 h-4" />
            )}
            <span>Ingresar con correo y contraseña</span>
          </button>
        </form>

        <div className="relative flex items-center py-0.5">
          <div className="flex-grow border-t border-slate-200" />
          <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-400 font-medium">
            o también
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handlePopupSignInClick}
          className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
        >
          <svg
            className="w-4 h-4 shrink-0"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              fill="#EA4335"
              d="M12 10.2v3.9h5.5c-.2 1.2-.9 2.3-2 3l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2.1H12z"
            />
            <path
              fill="#34A853"
              d="M12 21c2.7 0 5-0.9 6.7-2.4l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.7 0-4.9-1.8-5.7-4.2H3v2.6C4.7 18.8 8.1 21 12 21z"
            />
            <path
              fill="#4A90E2"
              d="M6.3 12.9c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9V6.5H3C2.4 7.8 2 9.4 2 11s.4 3.2 1 4.5l3.3-2.6z"
            />
            <path
              fill="#FBBC05"
              d="M12 4.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8C17 2 14.7 1 12 1 8.1 1 4.7 3.2 3 6.5l3.3 2.6c.8-2.4 3-4.2 5.7-4.2z"
            />
          </svg>
          <span>Continuar con Google</span>
        </button>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
          <Lock className="w-3 h-3 text-slate-400" />
          <span>
            Acceso exclusivo para usuarios creados o autorizados por la
            administradora.
          </span>
        </div>
      </div>
    </div>
  );
};
