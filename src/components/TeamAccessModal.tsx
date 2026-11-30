import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Pencil,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AccessRequestDoc,
  AuthorizedMemberDoc,
  BOOTSTRAP_ADMIN_EMAIL,
  MAX_WORKSPACE_MEMBERS,
  WorkspaceDoc,
} from '../utils/firestoreService';

interface TeamAccessModalProps {
  adminUid: string;
  workspace: WorkspaceDoc;
  authorizedUsers: AuthorizedMemberDoc[];
  accessRequests: AccessRequestDoc[];
  equipmentIds: string[];
  personnelIds: string[];
  onCreateUserWithPassword: (params: {
    displayName: string;
    email: string;
    password: string;
    role: 'EDITOR' | 'VIEWER';
    canViewHistory: boolean;
  }) => Promise<void>;
  onAddOrUpdateMember: (params: {
    email: string;
    displayName: string;
    role: 'EDITOR' | 'VIEWER';
    canViewHistory?: boolean;
    requestUidToApprove?: string;
  }) => Promise<void>;
  onToggleHistoryPermission: (
    email: string,
    canViewHistory: boolean
  ) => Promise<void>;
  onRemoveMember: (email: string) => Promise<void>;
  onRejectRequest: (uid: string) => Promise<void>;
  onClose: () => void;
}

interface HistoryToggleProps {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  busy?: boolean;
  compact?: boolean;
  label?: string;
  description?: string;
  ariaLabel?: string;
  onChange: (next: boolean) => void;
}

const HistoryPermissionToggle: React.FC<HistoryToggleProps> = ({
  id,
  checked,
  disabled = false,
  busy = false,
  compact = false,
  label = 'Ver Historial de Movimientos',
  description,
  ariaLabel,
  onChange,
}) => (
  <div
    className={`flex items-center justify-between gap-3 ${
      compact
        ? ''
        : 'rounded-md border border-[#334155] bg-[#0b1120] px-3 py-2'
    }`}
  >
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="flex items-center gap-1.5 text-xs font-medium text-slate-200 cursor-pointer select-none"
      >
        <History
          className={`w-3.5 h-3.5 shrink-0 ${
            checked ? 'text-[#38bdf8]' : 'text-slate-500'
          }`}
        />
        <span>{label}</span>
      </label>
      {description && (
        <p className="text-[11px] text-slate-400 mt-0.5">{description}</p>
      )}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      <span
        className={`text-[11px] font-medium ${
          checked ? 'text-[#38bdf8]' : 'text-slate-400'
        }`}
      >
        {busy ? 'Guardando...' : checked ? 'Activo' : 'Desactivado'}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel || label}
        disabled={disabled || busy}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38bdf8] disabled:cursor-not-allowed disabled:opacity-50 ${
          checked
            ? 'bg-[#38bdf8] border-[#38bdf8]'
            : 'bg-slate-700 border-slate-600'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  </div>
);

export const TeamAccessModal: React.FC<TeamAccessModalProps> = ({
  workspace,
  authorizedUsers,
  accessRequests,
  onCreateUserWithPassword,
  onAddOrUpdateMember,
  onToggleHistoryPermission,
  onRemoveMember,
  onRejectRequest,
  onClose,
}) => {
  // Password user creation state
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [newCanViewHistory, setNewCanViewHistory] = useState(false);

  // Google-only quick authorization state
  const [showGoogleInvite, setShowGoogleInvite] = useState(false);
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [googleRole, setGoogleRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [googleCanViewHistory, setGoogleCanViewHistory] = useState(false);

  // Edit existing user modal state
  const [editingMember, setEditingMember] = useState<AuthorizedMemberDoc | null>(
    null
  );
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [editCanViewHistory, setEditCanViewHistory] = useState(false);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const pendingRequests = accessRequests.filter((r) => r.status === 'PENDING');
  const shareUrl = window.location.origin;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();

    if (!cleanName) {
      setErrorMsg('Ingresa el nombre del usuario.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Ingresa un correo válido (ej. nombre@sepcon.pe).');
      return;
    }
    if (cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
      setErrorMsg('Ese correo ya es el administrador principal.');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (
      !workspace.allowedEmails.includes(cleanEmail) &&
      workspace.allowedEmails.length >= MAX_WORKSPACE_MEMBERS
    ) {
      setErrorMsg(
        `Límite alcanzado (${MAX_WORKSPACE_MEMBERS} integrantes). Elimina un acceso antiguo antes de crear otro.`
      );
      return;
    }

    setBusyKey('create-user');
    try {
      await onCreateUserWithPassword({
        displayName: cleanName,
        email: cleanEmail,
        password: newPassword,
        role: newRole,
        canViewHistory: newCanViewHistory,
      });
      setSuccessMsg(
        `Usuario "${cleanName}" (${cleanEmail}) creado y autorizado como ${
          newRole === 'EDITOR' ? 'Editor' : 'Solo Lectura'
        }. Tu sesión de administradora sigue activa.`
      );
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('EDITOR');
      setNewCanViewHistory(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo crear el usuario.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddGoogleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const cleanEmail = googleEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Ingresa un correo de Google válido.');
      return;
    }
    if (cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
      setErrorMsg('Ese correo ya es el administrador principal.');
      return;
    }
    if (
      !workspace.allowedEmails.includes(cleanEmail) &&
      workspace.allowedEmails.length >= MAX_WORKSPACE_MEMBERS
    ) {
      setErrorMsg(
        `Límite alcanzado (${MAX_WORKSPACE_MEMBERS} integrantes). Elimina un acceso antiguo antes de agregar otro.`
      );
      return;
    }

    setBusyKey('add-google');
    try {
      await onAddOrUpdateMember({
        email: cleanEmail,
        displayName: googleName.trim() || cleanEmail,
        role: googleRole,
        canViewHistory: googleCanViewHistory,
      });
      setSuccessMsg(`Acceso de Google autorizado para ${cleanEmail}.`);
      setGoogleEmail('');
      setGoogleName('');
      setGoogleRole('EDITOR');
      setGoogleCanViewHistory(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo autorizar el correo.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenEditMember = (member: AuthorizedMemberDoc) => {
    setErrorMsg('');
    setEditingMember(member);
    setEditName(member.displayName);
    setEditRole(member.role);
    setEditCanViewHistory(member.canViewHistory === true);
  };

  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setErrorMsg('');
    setSuccessMsg('');
    const cleanName = editName.trim() || editingMember.email;
    setBusyKey(`edit-${editingMember.email}`);
    try {
      await onAddOrUpdateMember({
        email: editingMember.email,
        displayName: cleanName,
        role: editRole,
        canViewHistory: editCanViewHistory,
      });
      setSuccessMsg(`Permisos actualizados para ${editingMember.email}.`);
      setEditingMember(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el usuario.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Gestión de acceso y usuarios del equipo"
      >
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#38bdf8]" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Equipo y Usuarios Autorizados
              </h2>
              <p className="text-xs text-slate-400">
                Crea usuarios con correo y contraseña o administra los permisos
                del inventario en tiempo real.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1e293b] rounded transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Share link bar */}
          <div className="bg-[#0f172a] border border-[#334155] rounded-md p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-slate-400">
                Enlace del sistema para compartir
              </div>
              <div className="text-xs font-mono text-slate-200 truncate">
                {shareUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded hover:bg-[#334155] shrink-0 transition-colors"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#10b981]" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copiar enlace</span>
                </>
              )}
            </button>
          </div>

          {successMsg && (
            <div className="bg-[#10b981]/10 border border-[#10b981]/40 rounded-md p-3 flex items-start gap-2 text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="bg-[#ef4444]/10 border border-[#ef4444]/40 rounded-md p-3 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Create User with Email & Password Form */}
          <form
            onSubmit={(e) => void handleCreateUserSubmit(e)}
            className="border border-[#38bdf8]/35 bg-[#38bdf8]/5 rounded-lg p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Crear nuevo usuario con correo y contraseña</span>
              </div>
              <span className="text-[11px] text-slate-400">
                Sin verificación de correo
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Carlos Mendoza"
                  className="w-full px-3 py-2 text-xs bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Correo (puede ser interno)
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="carlos@sepcon.pe"
                  className="w-full px-3 py-2 text-xs bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Contraseña (mínimo 6 caracteres)
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full pl-3 pr-8 py-2 text-xs bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                  <button
                    type="button"
                    aria-label={
                      showNewPassword
                        ? 'Ocultar contraseña'
                        : 'Mostrar contraseña'
                    }
                    onClick={() => setShowNewPassword((p) => !p)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Rol de acceso
                </label>
                <select
                  value={newRole}
                  onChange={(e) =>
                    setNewRole(e.target.value as 'EDITOR' | 'VIEWER')
                  }
                  aria-label="Rol del nuevo usuario"
                  className="w-full px-2.5 py-2 text-xs bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                >
                  <option value="EDITOR">Editor (Crear, editar y asignar)</option>
                  <option value="VIEWER">Solo Lectura</option>
                </select>
              </div>
            </div>

            <HistoryPermissionToggle
              id="create-user-history-toggle"
              checked={newCanViewHistory}
              disabled={busyKey !== null}
              description="Desactivado por defecto para nuevos usuarios."
              onChange={setNewCanViewHistory}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowGoogleInvite((v) => !v)}
                className="text-[11px] font-medium text-[#38bdf8] hover:underline"
              >
                {showGoogleInvite
                  ? 'Ocultar autorización por Google'
                  : '+ O autorizar solo por correo de Google'}
              </button>
              <button
                type="submit"
                disabled={busyKey !== null}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50 transition-colors"
              >
                {busyKey === 'create-user' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                <span>Crear usuario</span>
              </button>
            </div>
          </form>

          {/* Optional Google Email Pre-authorization */}
          {showGoogleInvite && (
            <form
              onSubmit={(e) => void handleAddGoogleSubmit(e)}
              className="border border-[#334155] bg-[#0f172a] rounded-lg p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Autorizar cuenta existente de Google</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="email"
                  value={googleEmail}
                  onChange={(e) => setGoogleEmail(e.target.value)}
                  placeholder="correo@gmail.com"
                  className="sm:col-span-5 px-3 py-2 text-xs bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
                <input
                  type="text"
                  value={googleName}
                  onChange={(e) => setGoogleName(e.target.value)}
                  placeholder="Nombre"
                  className="sm:col-span-4 px-3 py-2 text-xs bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
                <select
                  value={googleRole}
                  onChange={(e) =>
                    setGoogleRole(e.target.value as 'EDITOR' | 'VIEWER')
                  }
                  aria-label="Permiso del compañero Google"
                  className="sm:col-span-3 px-2.5 py-2 text-xs bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                >
                  <option value="EDITOR">Editor (Todo)</option>
                  <option value="VIEWER">Solo Lectura</option>
                </select>
              </div>
              <HistoryPermissionToggle
                id="google-user-history-toggle"
                checked={googleCanViewHistory}
                disabled={busyKey !== null}
                description="Desactivado por defecto al autorizar nuevos correos."
                onChange={setGoogleCanViewHistory}
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busyKey !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#1e293b] border border-[#334155] text-slate-100 rounded-md hover:bg-[#334155] disabled:opacity-50 transition-colors"
                >
                  {busyKey === 'add-google' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Autorizar correo Google</span>
                </button>
              </div>
            </form>
          )}

          {/* Pending access requests */}
          {pendingRequests.length > 0 && (
            <div className="border border-[#f59e0b]/40 bg-[#f59e0b]/10 rounded-lg p-4 space-y-3">
              <div className="text-xs font-semibold text-amber-200">
                Solicitudes pendientes ({pendingRequests.length})
              </div>
              <div className="space-y-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="bg-[#0f172a] border border-[#f59e0b]/30 rounded-md p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100">
                        {req.displayName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {req.email}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={async () => {
                          setBusyKey(req.uid);
                          try {
                            await onAddOrUpdateMember({
                              email: req.email,
                              displayName: req.displayName,
                              role: 'EDITOR',
                              requestUidToApprove: req.uid,
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="px-2.5 py-1 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded hover:bg-sky-300 disabled:opacity-50"
                      >
                        Aprobar Editor
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={async () => {
                          setBusyKey(req.uid);
                          try {
                            await onAddOrUpdateMember({
                              email: req.email,
                              displayName: req.displayName,
                              role: 'VIEWER',
                              requestUidToApprove: req.uid,
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="px-2.5 py-1 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded hover:bg-[#334155] disabled:opacity-50"
                      >
                        Solo Lectura
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={async () => {
                          setBusyKey(req.uid);
                          try {
                            await onRejectRequest(req.uid);
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="px-2 py-1 text-xs font-medium text-[#ef4444] hover:bg-[#ef4444]/15 rounded"
                      >
                        Rechazar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Authorized list */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-100">
              Personas con acceso ({authorizedUsers.length + 1}/
              {MAX_WORKSPACE_MEMBERS})
            </div>
            <div className="border border-[#334155] bg-[#0f172a] rounded-lg divide-y divide-[#334155]">
              {/* Bootstrap Admin row */}
              <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-[#0b1120]/60">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>Administrador Principal</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    {BOOTSTRAP_ADMIN_EMAIL}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-medium">
                    <History className="w-3 h-3 text-[#38bdf8]" />
                    <span>Historial siempre activo</span>
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#38bdf8]">
                    ADMIN
                  </span>
                </div>
              </div>

              {authorizedUsers.map((m) => {
                const canHistory = m.canViewHistory === true;
                const isHistoryBusy = busyKey === `history-${m.email}`;
                return (
                  <div
                    key={m.email}
                    className="px-4 py-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {m.displayName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {m.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Rol de ${m.email}`}
                          value={m.role}
                          disabled={busyKey !== null}
                          onChange={async (e) => {
                            const nextRole = e.target.value as 'EDITOR' | 'VIEWER';
                            setErrorMsg('');
                            setSuccessMsg('');
                            setBusyKey(m.email);
                            try {
                              await onAddOrUpdateMember({
                                email: m.email,
                                displayName: m.displayName,
                                role: nextRole,
                                canViewHistory: canHistory,
                              });
                              setSuccessMsg(
                                `Rol actualizado para ${m.email}.`
                              );
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo actualizar el rol.'
                              );
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                          className="px-2 py-1 text-xs bg-[#0b1120] border border-[#334155] rounded text-slate-200 focus:outline-none focus:border-[#38bdf8]"
                        >
                          <option value="EDITOR">Editor</option>
                          <option value="VIEWER">Solo Lectura</option>
                        </select>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          aria-label={`Editar usuario ${m.email}`}
                          title="Editar usuario y permisos"
                          onClick={() => handleOpenEditMember(m)}
                          className="p-1.5 text-slate-300 hover:text-[#38bdf8] hover:bg-[#38bdf8]/10 rounded disabled:opacity-50 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          aria-label={`Quitar acceso a ${m.email}`}
                          onClick={async () => {
                            setErrorMsg('');
                            setSuccessMsg('');
                            setBusyKey(m.email);
                            try {
                              await onRemoveMember(m.email);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo quitar el acceso.'
                              );
                            } finally {
                              setBusyKey(null);
                            }
                          }}
                          className="p-1.5 text-[#ef4444] hover:bg-[#ef4444]/15 rounded disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#334155]/60">
                      <HistoryPermissionToggle
                        id={`history-toggle-${m.email}`}
                        compact
                        checked={canHistory}
                        busy={isHistoryBusy}
                        disabled={busyKey !== null}
                        ariaLabel={`Ver Historial de Movimientos para ${m.email}`}
                        onChange={async (next) => {
                          setErrorMsg('');
                          setSuccessMsg('');
                          setBusyKey(`history-${m.email}`);
                          try {
                            await onToggleHistoryPermission(m.email, next);
                            setSuccessMsg(
                              `Permiso de Historial de Movimientos ${
                                next ? 'activado' : 'desactivado'
                              } para ${m.displayName || m.email}.`
                            );
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error
                                ? err.message
                                : 'No se pudo guardar el permiso de historial.'
                            );
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="px-6 py-3 bg-[#0f172a] border-t border-[#334155] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>

      {/* Edit Existing User Sub-modal */}
      {editingMember && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4"
          onClick={() => {
            if (busyKey === null) setEditingMember(null);
          }}
        >
          <form
            onSubmit={(e) => void handleSaveEditMember(e)}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`Editar usuario ${editingMember.email}`}
          >
            <div className="px-5 py-3.5 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Pencil className="w-4 h-4 text-[#38bdf8] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">
                    Editar usuario
                  </h3>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {editingMember.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar edición"
                disabled={busyKey !== null}
                onClick={() => setEditingMember(null)}
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Rol de acceso
                </label>
                <select
                  value={editRole}
                  onChange={(e) =>
                    setEditRole(e.target.value as 'EDITOR' | 'VIEWER')
                  }
                  className="w-full px-2.5 py-2 text-xs bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                >
                  <option value="EDITOR">Editor (Crear, editar y asignar)</option>
                  <option value="VIEWER">Solo Lectura</option>
                </select>
              </div>

              <HistoryPermissionToggle
                id="edit-user-history-toggle"
                checked={editCanViewHistory}
                disabled={busyKey !== null}
                description="Permite consultar la vista Historial de Movimientos."
                onChange={setEditCanViewHistory}
              />
            </div>

            <div className="px-5 py-3 bg-[#0f172a] border-t border-[#334155] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => setEditingMember(null)}
                className="px-3.5 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyKey !== null}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50"
              >
                {busyKey === `edit-${editingMember.email}` && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Guardar cambios</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
