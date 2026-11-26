import React, { useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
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
  onAddOrUpdateMember: (params: {
    email: string;
    displayName: string;
    role: 'EDITOR' | 'VIEWER';
    requestUidToApprove?: string;
  }) => Promise<void>;
  onRemoveMember: (email: string) => Promise<void>;
  onRejectRequest: (uid: string) => Promise<void>;
  onClose: () => void;
}

export const TeamAccessModal: React.FC<TeamAccessModalProps> = ({
  workspace,
  authorizedUsers,
  accessRequests,
  onAddOrUpdateMember,
  onRemoveMember,
  onRejectRequest,
  onClose,
}) => {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Ingresa un correo de Google válido.');
      return;
    }
    if (cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
      setErrorMsg('Ese correo ya es el administrador principal.');
      return;
    }
    if (workspace.allowedEmails.length >= MAX_WORKSPACE_MEMBERS) {
      setErrorMsg(
        `Límite alcanzado (${MAX_WORKSPACE_MEMBERS} integrantes). Elimina un acceso antiguo antes de agregar otro.`
      );
      return;
    }

    setBusyKey('add');
    try {
      await onAddOrUpdateMember({
        email: cleanEmail,
        displayName: displayName.trim() || cleanEmail,
        role,
      });
      setEmail('');
      setDisplayName('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo autorizar el correo.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Gestión de acceso del equipo"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Acceso Compartido del Equipo
              </h2>
              <p className="text-xs text-slate-500">
                Autoriza correos de Google para que vean o editen este mismo
                inventario en tiempo real.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Share link bar */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-slate-500">
                Enlace del sistema para compartir
              </div>
              <div className="text-xs font-mono text-slate-800 truncate">
                {shareUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded hover:bg-slate-100 shrink-0"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copiar enlace</span>
                </>
              )}
            </button>
          </div>

          {/* Pending access requests */}
          {pendingRequests.length > 0 && (
            <div className="border border-amber-200 bg-amber-50/60 rounded-lg p-4 space-y-3">
              <div className="text-xs font-semibold text-amber-900">
                Solicitudes pendientes ({pendingRequests.length})
              </div>
              <div className="space-y-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="bg-white border border-amber-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">
                        {req.displayName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600">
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
                        className="px-2.5 py-1 text-xs font-medium bg-blue-700 text-white rounded hover:bg-blue-800 disabled:opacity-50"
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
                        className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded hover:bg-slate-50 disabled:opacity-50"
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
                        className="px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded"
                      >
                        Rechazar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add new member form */}
          <form
            onSubmit={handleAddSubmit}
            className="border border-slate-200 rounded-lg p-4 space-y-3"
          >
            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5 text-blue-700" />
              <span>Agregar compañero por correo Google</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="correo@gmail.com"
                className="sm:col-span-5 px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Nombre (opcional)"
                className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as 'EDITOR' | 'VIEWER')
                }
                aria-label="Permiso del compañero"
                className="sm:col-span-3 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              >
                <option value="EDITOR">Editor (Todo)</option>
                <option value="VIEWER">Solo Lectura</option>
              </select>
            </div>
            {errorMsg && (
              <div className="text-xs text-red-700">{errorMsg}</div>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyKey !== null}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50"
              >
                {busyKey === 'add' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Autorizar acceso</span>
              </button>
            </div>
          </form>

          {/* Authorized list */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-900">
              Personas con acceso ({authorizedUsers.length + 1}/
              {MAX_WORKSPACE_MEMBERS})
            </div>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
              {/* Bootstrap Admin row */}
              <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-slate-50/70">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-blue-700" />
                    <span>Administrador Principal</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 truncate">
                    {BOOTSTRAP_ADMIN_EMAIL}
                  </div>
                </div>
                <span className="text-[11px] font-semibold px-2 py-0.5 bg-blue-50 text-blue-800">
                  ADMIN
                </span>
              </div>

              {authorizedUsers.map((m) => (
                <div
                  key={m.email}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 truncate">
                      {m.displayName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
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
                        setBusyKey(m.email);
                        try {
                          await onAddOrUpdateMember({
                            email: m.email,
                            displayName: m.displayName,
                            role: nextRole,
                          });
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="px-2 py-1 text-xs bg-white border border-slate-200 rounded text-slate-700"
                    >
                      <option value="EDITOR">Editor</option>
                      <option value="VIEWER">Solo Lectura</option>
                    </select>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      aria-label={`Quitar acceso a ${m.email}`}
                      onClick={async () => {
                        setBusyKey(m.email);
                        try {
                          await onRemoveMember(m.email);
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
