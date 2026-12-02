import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  FileJson,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  parseBackupJsonFile,
  restoreFullSystemBackup,
  SystemBackupPayload,
} from '../utils/backupService';

interface BackupRestoreModalProps {
  onClose: () => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [backup, setBackup] = useState<SystemBackupPayload | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [parsing, setParsing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    equipmentCount: number;
    certCount: number;
    personnelCount: number;
    auditCount: number;
    userCount: number;
  } | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileName(file.name);
    setError('');
    setResult(null);
    setBackup(null);
    setParsing(true);

    try {
      const parsed = await parseBackupJsonFile(file);
      setBackup(parsed);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo de respaldo .JSON.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleRestore = async () => {
    if (!backup || restoring) return;
    setRestoring(true);
    setError('');
    setProgressMsg('Iniciando restauración...');

    try {
      const summary = await restoreFullSystemBackup({
        backup,
        mode,
        onProgress: (msg) => setProgressMsg(msg),
      });
      setResult(summary);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error al restaurar el respaldo.'
      );
    } finally {
      setRestoring(false);
      setProgressMsg('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4">
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/35 flex items-center justify-center shrink-0">
              <DatabaseBackup className="w-5 h-5 text-[#38bdf8]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                Restaurar Respaldo Total (.JSON)
              </h3>
              <p className="text-xs text-slate-400">
                Recupera equipos, certificados PDF, historial de movimientos,
                personal y usuarios autorizados.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={restoring}
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-[#1e293b] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              void handleFileChange(e);
            }}
            className="hidden"
          />

          <button
            type="button"
            disabled={parsing || restoring}
            onClick={() => inputRef.current?.click()}
            className="w-full border-2 border-dashed border-[#334155] hover:border-[#38bdf8] bg-[#0f172a] rounded-xl p-6 text-center transition-colors disabled:opacity-50"
          >
            {parsing ? (
              <Loader2 className="w-7 h-7 text-[#38bdf8] mx-auto mb-2 animate-spin" />
            ) : (
              <FileJson className="w-7 h-7 text-[#38bdf8] mx-auto mb-2" />
            )}
            <span className="block text-sm font-medium text-white">
              {parsing
                ? 'Analizando respaldo .JSON...'
                : fileName || 'Seleccionar archivo RESPALDO_SEPCON_EQUIPOS_*.json'}
            </span>
            <span className="block text-xs text-slate-400 mt-1">
              Haz clic para elegir el archivo .JSON generado desde Copia de
              Seguridad.
            </span>
          </button>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-950/60 border border-red-500/45 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {backup && !result && (
            <>
              {/* Backup Summary */}
              <div className="bg-[#0f172a] border border-[#334155] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#334155] pb-2.5">
                  <span className="text-xs font-semibold text-[#38bdf8]">
                    Contenido detectado en el respaldo
                  </span>
                  {backup.exportedAt && (
                    <span className="text-[11px] text-slate-400">
                      Exportado:{' '}
                      {new Date(backup.exportedAt).toLocaleString('es-PE')}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                  <div className="bg-[#0b1120] border border-[#334155] rounded-lg p-2.5">
                    <div className="text-lg font-bold text-white tabular-nums">
                      {backup.equipment.length}
                    </div>
                    <div className="text-[11px] text-slate-400">Equipos</div>
                  </div>
                  <div className="bg-[#0b1120] border border-[#334155] rounded-lg p-2.5">
                    <div className="text-lg font-bold text-emerald-400 tabular-nums">
                      {backup.certificates.length}
                    </div>
                    <div className="text-[11px] text-slate-400">PDFs</div>
                  </div>
                  <div className="bg-[#0b1120] border border-[#334155] rounded-lg p-2.5">
                    <div className="text-lg font-bold text-sky-400 tabular-nums">
                      {backup.auditLogs.length}
                    </div>
                    <div className="text-[11px] text-slate-400">Historial</div>
                  </div>
                  <div className="bg-[#0b1120] border border-[#334155] rounded-lg p-2.5">
                    <div className="text-lg font-bold text-white tabular-nums">
                      {backup.personnel.length}
                    </div>
                    <div className="text-[11px] text-slate-400">Personal</div>
                  </div>
                  <div className="bg-[#0b1120] border border-[#334155] rounded-lg p-2.5">
                    <div className="text-lg font-bold text-white tabular-nums">
                      {backup.authorizedUsers.length}
                    </div>
                    <div className="text-[11px] text-slate-400">Usuarios</div>
                  </div>
                </div>
              </div>

              {/* Restore Mode Selection */}
              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-slate-200">
                  Elige el modo de restauración:
                </span>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    mode === 'merge'
                      ? 'bg-emerald-500/10 border-emerald-500/50'
                      : 'bg-[#0f172a] border-[#334155] hover:border-slate-500'
                  }`}
                >
                  <input
                    type="radio"
                    name="restore-mode"
                    checked={mode === 'merge'}
                    disabled={restoring}
                    onChange={() => setMode('merge')}
                    className="mt-1"
                  />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Combinar sin borrar datos actuales</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Conserva todos los registros vigentes en Firestore y
                      agrega únicamente equipos, certificados PDF, personal,
                      historial o usuarios faltantes desde el respaldo.
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    mode === 'replace'
                      ? 'bg-red-500/10 border-red-500/50'
                      : 'bg-[#0f172a] border-[#334155] hover:border-slate-500'
                  }`}
                >
                  <input
                    type="radio"
                    name="restore-mode"
                    checked={mode === 'replace'}
                    disabled={restoring}
                    onChange={() => setMode('replace')}
                    className="mt-1"
                  />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-300">
                      <RotateCcw className="w-4 h-4" />
                      <span>Restaurar todo (reemplazar)</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Elimina los datos actuales del espacio de trabajo y deja
                      la base de datos exactamente igual que en el archivo de
                      respaldo (equipos, PDFs, historial, personal y usuarios).
                    </p>
                  </div>
                </label>
              </div>
            </>
          )}

          {result && (
            <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-xs text-emerald-100 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="w-5 h-5" />
                <span>Respaldo restaurado correctamente en Firestore</span>
              </div>
              <p className="text-slate-200 leading-relaxed">
                Se restauraron{' '}
                <strong>{result.equipmentCount}</strong> equipos nuevos/actualizados,{' '}
                <strong>{result.certCount}</strong> certificados PDF,{' '}
                <strong>{result.personnelCount}</strong> trabajadores,{' '}
                <strong>{result.auditCount}</strong> registros de historial y{' '}
                <strong>{result.userCount}</strong> usuarios autorizados.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-300">
            {restoring && (
              <span className="inline-flex items-center gap-2 text-[#38bdf8] font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{progressMsg || 'Restaurando...'}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={restoring}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] disabled:opacity-50"
            >
              {result ? 'Cerrar' : 'Cancelar'}
            </button>
            {!result && (
              <button
                type="button"
                disabled={!backup || restoring || parsing}
                onClick={() => {
                  void handleRestore();
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors disabled:bg-[#334155] disabled:text-slate-500 disabled:cursor-not-allowed ${
                  mode === 'replace'
                    ? 'bg-red-500 text-white hover:bg-red-400'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {restoring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>
                  {mode === 'replace'
                    ? 'Confirmar Restauración Total'
                    : 'Confirmar Combinación'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
