import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileSpreadsheet,
  History,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AuditAction, AuditLogEntry, EquipmentItem } from '../types/equipment';
import {
  buildEquipmentLookupMaps,
  resolveAuditLogDisplay,
} from '../utils/equipmentHelpers';
import { exportAuditLogsExcel } from '../utils/excelExport';

interface AuditHistoryViewProps {
  logs: AuditLogEntry[];
  equipment: EquipmentItem[];
  userEmail?: string | null;
  onClearHistory?: () => Promise<void>;
}

const ACTION_LABELS: Record<AuditAction, string> = {
  CREACION: 'Creación',
  EDICION: 'Edición',
  CALIBRACION: 'Calibración',
  ASIGNACION: 'Asignación',
  DEVOLUCION: 'Devolución',
  ELIMINACION: 'Eliminación',
  IMPORTACION: 'Carga Masiva',
};

const ACTION_BADGE_CLASS: Record<AuditAction, string> = {
  CREACION: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  EDICION: 'bg-slate-100 text-slate-800 border-slate-200',
  CALIBRACION: 'bg-blue-50 text-blue-800 border-blue-200',
  ASIGNACION: 'bg-amber-50 text-amber-800 border-amber-200',
  DEVOLUCION: 'bg-teal-50 text-teal-800 border-teal-200',
  ELIMINACION: 'bg-red-50 text-red-800 border-red-200',
  IMPORTACION: 'bg-indigo-50 text-indigo-800 border-indigo-200',
};

function formatExactDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso || '—';
  return dt.toLocaleString('es-PE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const AuditHistoryView: React.FC<AuditHistoryViewProps> = ({
  logs,
  equipment,
  userEmail,
  onClearHistory,
}) => {
  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [showConfirmClear, setShowConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const canClearHistory =
    userEmail?.toLowerCase() === 'aninetorres351@gmail.com' &&
    Boolean(onClearHistory);

  const equipmentLookups = useMemo(
    () => buildEquipmentLookupMaps(equipment),
    [equipment]
  );

  const enrichedLogs = useMemo(
    () =>
      logs.map((log) => ({
        log,
        resolved: resolveAuditLogDisplay(
          log,
          equipmentLookups.byId,
          equipmentLookups.bySical
        ),
      })),
    [logs, equipmentLookups]
  );

  const uniqueUsers = useMemo(() => {
    const map = new Map<string, string>();
    logs.forEach((log) => {
      const emailKey = log.actorEmail.toLowerCase();
      if (!map.has(emailKey)) {
        map.set(emailKey, log.actorName || log.actorEmail);
      }
    });
    return Array.from(map.entries())
      .map(([email, name]) => ({ email, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [logs]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedLogs.filter(({ log, resolved }) => {
      if (userFilter && log.actorEmail.toLowerCase() !== userFilter) {
        return false;
      }
      if (actionFilter && log.action !== actionFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          resolved.codigoSical,
          resolved.serie,
          resolved.descripcion,
          resolved.custodianName,
          resolved.custodianDni,
          resolved.custodianDisplay,
          log.actorName,
          log.actorEmail,
          log.details,
          ACTION_LABELS[log.action],
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedLogs, search, userFilter, actionFilter]);

  const stats = useMemo(() => {
    const creaciones = logs.filter((l) => l.action === 'CREACION').length;
    const calibraciones = logs.filter((l) => l.action === 'CALIBRACION').length;
    const custodia = logs.filter(
      (l) => l.action === 'ASIGNACION' || l.action === 'DEVOLUCION'
    ).length;
    const eliminaciones = logs.filter((l) => l.action === 'ELIMINACION').length;
    return { creaciones, calibraciones, custodia, eliminaciones };
  }, [logs]);

  const hasFilters = Boolean(search || userFilter || actionFilter);

  const handleExport = async () => {
    setExporting(true);
    try {
      const scopeParts: string[] = [];
      if (userFilter) scopeParts.push(`Usuario: ${userFilter}`);
      if (actionFilter) {
        scopeParts.push(
          `Acción: ${ACTION_LABELS[actionFilter as AuditAction] || actionFilter}`
        );
      }
      if (search) scopeParts.push(`Búsqueda: "${search}"`);
      const scopeLabel =
        scopeParts.length > 0 ? scopeParts.join(' · ') : 'Todos los movimientos';
      await exportAuditLogsExcel(
        filteredEntries.map((entry) => entry.log),
        scopeLabel,
        equipment
      );
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmClear = async () => {
    if (!canClearHistory || !onClearHistory) return;
    setClearing(true);
    try {
      await onClearHistory();
      setShowConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Historial de Movimientos y Auditoría
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Registro automático e inalterable de creaciones, ediciones,
              calibraciones, asignaciones, devoluciones y eliminaciones de
              equipos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canClearHistory && (
              <button
                type="button"
                disabled={logs.length === 0 || clearing}
                onClick={() => setShowConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                <span>{clearing ? 'Limpiando...' : 'Limpiar historial'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={filteredEntries.length === 0 || exporting}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>
                {exporting
                  ? 'Exportando...'
                  : `Exportar Excel (${filteredEntries.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-50 border border-slate-200/80 rounded-md px-3 py-2">
            <div className="text-slate-500">Total registrados</div>
            <div className="text-lg font-display font-bold text-slate-900 tabular-nums">
              {logs.length}
            </div>
          </div>
          <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-md px-3 py-2">
            <div className="text-emerald-800">Creaciones</div>
            <div className="text-lg font-display font-bold text-emerald-700 tabular-nums">
              {stats.creaciones}
            </div>
          </div>
          <div className="bg-blue-50/60 border border-blue-200/70 rounded-md px-3 py-2">
            <div className="text-blue-800">Calibraciones / Custodia</div>
            <div className="text-lg font-display font-bold text-blue-700 tabular-nums">
              {stats.calibraciones + stats.custodia}
            </div>
          </div>
          <div className="bg-red-50/60 border border-red-200/70 rounded-md px-3 py-2">
            <div className="text-red-800">Eliminaciones</div>
            <div className="text-lg font-display font-bold text-red-700 tabular-nums">
              {stats.eliminaciones}
            </div>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código SICAL, N° de serie, equipo, responsable, usuario o detalle..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
          />
        </div>

        <select
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          aria-label="Filtrar por usuario"
          className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
        >
          <option value="">Usuario: Todos</option>
          {uniqueUsers.map((u) => (
            <option key={u.email} value={u.email}>
              {u.name}
            </option>
          ))}
        </select>

        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          aria-label="Filtrar por acción"
          className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
        >
          <option value="">Acción: Todas</option>
          <option value="CREACION">Creación</option>
          <option value="EDICION">Edición</option>
          <option value="CALIBRACION">Calibración</option>
          <option value="ASIGNACION">Asignación</option>
          <option value="DEVOLUCION">Devolución</option>
          <option value="ELIMINACION">Eliminación</option>
          <option value="IMPORTACION">Carga Masiva</option>
        </select>

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setUserFilter('');
              setActionFilter('');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <X className="w-3.5 h-3.5" />
            <span>Limpiar</span>
          </button>
        )}

        <span className="text-xs text-slate-500 ml-auto tabular-nums">
          Mostrando <strong className="text-slate-900">{filteredEntries.length}</strong>{' '}
          movimiento(s)
        </span>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredEntries.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-1.5">
            <History className="w-7 h-7 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-700">
              {logs.length === 0
                ? 'Aún no hay movimientos registrados'
                : 'No hay movimientos que coincidan con el filtro'}
            </div>
            <p className="text-xs text-slate-500">
              Cada creación, calibración, asignación, devolución, edición o
              eliminación quedará guardada aquí automáticamente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    Fecha y Hora
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Usuario</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Acción</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    Código SICAL
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    N° de Serie
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    Descripción del Equipo
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    Quién lo Devuelve / Asignado a
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    Detalle del Cambio
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEntries.map(({ log, resolved }) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-50/80 transition-colors align-top"
                  >
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-700 tabular-nums">
                      {formatExactDateTime(log.timestampIso)}
                    </td>
                    <td className="py-3 px-4 min-w-[160px]">
                      <div className="font-medium text-slate-900">
                        {log.actorName || log.actorEmail}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate max-w-[200px]">
                        {log.actorEmail}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${
                          ACTION_BADGE_CLASS[log.action]
                        }`}
                      >
                        {ACTION_LABELS[log.action]}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono font-semibold text-slate-900">
                      {resolved.codigoSical}
                    </td>
                    <td
                      className={`py-3 px-4 whitespace-nowrap font-mono text-[11px] ${
                        resolved.serie === '—'
                          ? 'text-slate-400'
                          : 'text-slate-700'
                      }`}
                    >
                      {resolved.serie}
                    </td>
                    <td className="py-3 px-4 min-w-[200px] max-w-[260px]">
                      <div
                        className={
                          resolved.descripcion === '—'
                            ? 'text-slate-400'
                            : 'font-medium text-slate-800 leading-snug'
                        }
                      >
                        {resolved.descripcion}
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-[190px]">
                      {resolved.custodianName || resolved.custodianDni ? (
                        <div>
                          {resolved.custodianName && (
                            <div className="font-medium text-slate-900 leading-snug">
                              {resolved.custodianName}
                            </div>
                          )}
                          {resolved.custodianDni && (
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                              DNI: {resolved.custodianDni}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700 leading-relaxed min-w-[260px]">
                      {log.details}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Clear Movement History Modal (Restricted to aninetorres351@gmail.com) */}
      {canClearHistory && showConfirmClear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-clear-history-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <h3
                  id="confirm-clear-history-title"
                  className="text-sm font-semibold text-slate-900"
                >
                  Limpiar historial de movimientos
                </h3>
              </div>
              <button
                type="button"
                disabled={clearing}
                aria-label="Cerrar"
                onClick={() => setShowConfirmClear(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded disabled:opacity-45"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-700 leading-relaxed">
                ¿Estás seguro de que deseas borrar todo el historial de
                movimientos? Tus equipos y certificados permanecerán intactos, y
                el historial iniciará en cero a partir de ahora.
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-slate-600">Movimientos a eliminar:</span>
                <strong className="text-slate-900 tabular-nums">
                  {logs.length} registro(s)
                </strong>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={clearing}
                onClick={() => setShowConfirmClear(false)}
                className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100 disabled:opacity-45 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleConfirmClear()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {clearing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{clearing ? 'Borrando...' : 'Limpiar historial'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
