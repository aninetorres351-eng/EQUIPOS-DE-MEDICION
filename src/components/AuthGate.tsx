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
  const [emblemError, setEmblemError] = useState(false);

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

  const renderEmblem = (sizeClass: string) => {
    if (emblemError) {
      return (
        <div
          className={`${sizeClass} rounded-full bg-[#0C2D59] border-2 border-white/25 flex flex-col items-center justify-center text-center text-white p-4 shadow-lg`}
        >
          <span className="font-display text-lg font-bold tracking-tight">
            SEPCON
          </span>
          <span className="text-[11px] tracking-widest uppercase text-blue-200 mt-0.5">
            Almacén · 4500 F&amp;G
          </span>
        </div>
      );
    }

    return (
      <div
        className={`${sizeClass} rounded-full overflow-hidden ring-2 ring-white/20 shadow-2xl bg-[#0C2D59] shrink-0`}
      >
        <img
          src="/assets/aistudio/equipos_fbaa11bd.jpg"
          alt="Sepcon Almacén - Planta de Gas de Camisea Malvinas - Proyecto 4500 F&G 2026"
          referrerPolicy="no-referrer"
          onError={() => setEmblemError(true)}
          className="w-full h-full object-cover scale-[1.03]"
        />
      </div>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#071A36] flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-lg px-6 py-5 flex items-center gap-3 shadow-lg">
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
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm max-w-md w-full p-6 sm:p-7 space-y-5">
          <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100">
            {renderEmblem('w-12 h-12')}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-blue-800 truncate">
                Control de Equipos y Calibración 2026
              </div>
              <div className="text-xs text-slate-500 truncate">
                SEPCON · Proyecto 4500 F&amp;G
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-semibold text-slate-900">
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
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-blue-800 text-white rounded-md hover:bg-blue-900 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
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
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Ya me aprobaron, verificar</span>
            </button>
            <button
              type="button"
              onClick={() => void handleAction(onSignOut)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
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
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#0b1120]">
      {/* Left Brand Showcase Panel (Desktop) with Ambient Backdrop + Soft Dark Scrim */}
      <aside className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-[#071B36] text-white p-10 xl:p-14">
        {/* Softly blurred background copy of the Sepcon emblem + dark scrim for depth */}
        {!emblemError && (
          <img
            src="/assets/aistudio/equipos_fbaa11bd.jpg"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-35 pointer-events-none select-none"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#06152B]/90 via-[#0A254B]/82 to-[#051224]/92"
        />

        {/* Top Identity Line */}
        <div className="relative z-10 flex items-center justify-between gap-4 text-xs text-blue-100/80 tracking-wide">
          <span className="font-display font-semibold text-white">
            SEPCON Almacén
          </span>
          <span className="flex items-center gap-2">
            <span>Planta de Gas de Camisea</span>
            <span aria-hidden="true">·</span>
            <span>Malvinas</span>
          </span>
        </div>

        {/* Central Focal Medallion */}
        <div className="relative z-10 flex flex-col items-center text-center my-auto py-8">
          {renderEmblem(
            'w-72 h-72 xl:w-[340px] xl:h-[340px] ring-4 ring-white/15',
          )}

          <div className="mt-8 max-w-md space-y-2">
            <h2 className="font-display text-2xl xl:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Control de Equipos y Calibración 2026
            </h2>
            <p className="text-sm text-blue-100/85 leading-relaxed">
              Gestión centralizada de instrumentos, certificados vigentes, guías
              de remisión y ubicación física en almacén.
            </p>
          </div>
        </div>

        {/* Bottom Metadata Row (unboxed, clean separators) */}
        <div className="relative z-10 flex items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-blue-100/75">
          <span>Proyecto 4500 F&amp;G</span>
          <span className="flex items-center gap-2">
            <span>Control</span>
            <span aria-hidden="true">·</span>
            <span>Orden</span>
            <span aria-hidden="true">·</span>
            <span>Eficiencia</span>
            <span aria-hidden="true">·</span>
            <span>Seguridad</span>
          </span>
        </div>
      </aside>

      {/* Right Authentication Panel (Dark Tech Glassmorphism) */}
      <main className="relative lg:col-span-6 xl:col-span-5 flex flex-col items-center justify-center p-4 sm:p-8 lg:p-10 bg-[#0b1120] overflow-hidden">
        {/* Subtle technical grid & ambient cyan/navy radial lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(56,189,248,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.45) 1px, transparent 1px)',
            backgroundSize: '42px 42px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#38bdf8]/12 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-24 w-80 h-80 rounded-full bg-blue-600/15 blur-3xl"
        />

        {/* Compact Brand Header for Mobile / Tablet */}
        <div className="relative z-10 lg:hidden w-full max-w-md mb-5 rounded-xl overflow-hidden bg-[#081F3F] border border-white/10 text-white p-4 shadow-lg">
          {!emblemError && (
            <img
              src="/assets/aistudio/equipos_fbaa11bd.jpg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover blur-md opacity-25 pointer-events-none"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[#081F3F]/80"
          />
          <div className="relative z-10 flex items-center gap-4">
            {renderEmblem('w-16 h-16')}
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-blue-200 tracking-wide">
                SEPCON Almacén · Proyecto 4500 F&amp;G
              </div>
              <div className="font-display text-base font-bold text-white leading-snug">
                Control de Equipos y Calibración 2026
              </div>
              <div className="text-[11px] text-blue-100/80 mt-0.5">
                Planta de Gas de Camisea · Malvinas
              </div>
            </div>
          </div>
        </div>

        {/* Central Glassmorphism Login Card */}
        <div className="relative z-10 max-w-md w-full rounded-2xl bg-[#111a2e]/75 backdrop-blur-xl border border-[#38bdf8]/25 shadow-[0_0_55px_-14px_rgba(56,189,248,0.28),0_24px_48px_-12px_rgba(0,0,0,0.7)] p-6 sm:p-8 space-y-5">
          {/* Top hairline cyan accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#38bdf8]/80 to-transparent"
          />

          {/* Metallic Shield SVG Logo + System Brand & Title */}
          <div className="space-y-4">
            <div className="flex items-center gap-3.5 pb-4 border-b border-slate-700/60">
              <div className="shrink-0 flex items-center justify-center w-12 h-12 rounded-xl bg-[#0b1120]/90 border border-[#38bdf8]/30 shadow-[0_0_20px_-4px_rgba(56,189,248,0.4)]">
                <svg
                  className="w-8 h-8"
                  viewBox="0 0 48 48"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient
                      id="lmtvShieldMetal"
                      x1="6"
                      y1="4"
                      x2="42"
                      y2="44"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0%" stopColor="#F8FAFC" />
                      <stop offset="35%" stopColor="#94A3B8" />
                      <stop offset="70%" stopColor="#475569" />
                      <stop offset="100%" stopColor="#CBD5E1" />
                    </linearGradient>
                    <linearGradient
                      id="lmtvShieldCore"
                      x1="10"
                      y1="8"
                      x2="38"
                      y2="40"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0%" stopColor="#0F172A" />
                      <stop offset="100%" stopColor="#06101F" />
                    </linearGradient>
                    <linearGradient
                      id="lmtvCyanAccent"
                      x1="14"
                      y1="14"
                      x2="34"
                      y2="34"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0%" stopColor="#7DD3FC" />
                      <stop offset="100%" stopColor="#0284C7" />
                    </linearGradient>
                  </defs>
                  {/* Outer metallic shield */}
                  <path
                    d="M24 3.5L40.5 9.8V22.4C40.5 32.8 33.4 40.9 24 44.5C14.6 40.9 7.5 32.8 7.5 22.4V9.8L24 3.5Z"
                    fill="url(#lmtvShieldMetal)"
                  />
                  {/* Inner recessed dark core */}
                  <path
                    d="M24 6.8L37.4 11.9V22.2C37.4 30.8 31.6 37.6 24 40.8C16.4 37.6 10.6 30.8 10.6 22.2V11.9L24 6.8Z"
                    fill="url(#lmtvShieldCore)"
                    stroke="#38BDF8"
                    strokeOpacity="0.45"
                    strokeWidth="0.9"
                  />
                  {/* Metallic center specular ridge */}
                  <path
                    d="M24 6.8V40.8"
                    stroke="#94A3B8"
                    strokeOpacity="0.18"
                    strokeWidth="1"
                  />
                  {/* Precision calibration chevron / circuit mark */}
                  <path
                    d="M16.5 23.5L21.5 28.5L32 17.5"
                    stroke="url(#lmtvCyanAccent)"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="16.5" cy="23.5" r="1.6" fill="#38BDF8" />
                  <circle cx="32" cy="17.5" r="1.6" fill="#7DD3FC" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm sm:text-base font-bold tracking-tight text-white truncate">
                  Lmtv1983 app System
                </div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#38bdf8] mt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Acceso Privado</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-300">SEPCON 2026</span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-xl font-bold text-white tracking-tight [text-wrap:balance]">
                Control de Equipos y Calibración 2026
              </h1>
              <p className="text-xs text-slate-300/90 leading-relaxed">
                Ingresa con el usuario y contraseña asignados por la
                administradora o inicia sesión con tu cuenta autorizada de
                Google.
              </p>
            </div>
          </div>

          {inAppBrowser.isInApp && (
            <div className="bg-amber-950/60 border border-amber-500/40 rounded-lg p-3.5 space-y-2.5 text-xs text-amber-100">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold text-amber-200">
                    Abre este enlace en Chrome o Safari
                  </div>
                  <p className="text-amber-100/90 leading-relaxed">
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
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0b1120]/80 border border-amber-500/40 text-amber-200 rounded-md hover:bg-amber-900/40 transition-colors"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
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
            <div className="text-xs text-red-200 bg-red-950/65 border border-red-500/45 rounded-lg p-3 leading-relaxed">
              {displayedError}
            </div>
          )}

          {/* Email & Password Login Form */}
          <form
            onSubmit={(e) => void handleEmailSubmit(e)}
            className="space-y-4"
          >
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium tracking-wide text-slate-200 mb-1.5"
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
                className="w-full px-3.5 py-2.5 text-sm bg-[#0b1120]/90 border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/25 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium tracking-wide text-slate-200 mb-1.5"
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
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-[#0b1120]/90 border border-slate-700/90 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/25 transition-colors"
                />
                <button
                  type="button"
                  aria-label={
                    showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                  }
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#38bdf8] rounded transition-colors focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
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
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#38bdf8] text-[#061325] rounded-lg hover:bg-[#7dd3fc] disabled:opacity-50 shadow-[0_0_24px_-6px_rgba(56,189,248,0.6)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8]"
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
            <div className="flex-grow border-t border-slate-700/70" />
            <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-slate-400 font-medium">
              o también
            </span>
            <div className="flex-grow border-t border-slate-700/70" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handlePopupSignInClick}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold bg-[#0b1120]/85 text-slate-100 border border-slate-700 hover:border-[#38bdf8]/60 hover:bg-slate-800/80 rounded-lg disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8]"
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

          <div className="flex items-start justify-center gap-1.5 text-[11px] text-slate-400 pt-1">
            <Lock className="w-3.5 h-3.5 text-[#38bdf8]/80 shrink-0 mt-0.5" />
            <span>
              Acceso exclusivo para usuarios creados o autorizados por la
              administradora.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
};
