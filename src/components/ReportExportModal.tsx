import React, { useState } from 'react';
import {
  Boxes,
  CalendarClock,
  FileSpreadsheet,
  Filter,
  Loader2,
  Package,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { EquipmentItem, PersonnelMember } from '../types/equipment';
import {
  exportAssignedReportExcel,
  exportCalibrationReportExcel,
  exportMasterEquipmentExcel,
  exportPersonnelExcel,
  exportWarehouseReportExcel,
} from '../utils/excelExport';
import { exportEquipmentToCSV } from '../utils/equipmentHelpers';

interface ReportExportModalProps {
  allItems: EquipmentItem[];
  filteredItems: EquipmentItem[];
  personnel: PersonnelMember[];
  hasActiveFilters: boolean;
  sectionLabel?: string;
  filenameSlug?: string;
  onClose: () => void;
}

export const ReportExportModal: React.FC<ReportExportModalProps> = ({
  allItems,
  filteredItems,
  personnel,
  hasActiveFilters,
  sectionLabel,
  filenameSlug,
  onClose,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const assignedItems = allItems.filter(
    (i) => i.dni.trim() !== '' || i.nombreApellido.trim() !== ''
  );

  const runExport = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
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
        aria-label="Exportar reportes en Excel"
      >
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#10b981]" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Exportar Reportes en Excel (.xlsx)
              </h2>
              <p className="text-xs text-slate-400">
                Archivos Excel completos con encabezados, filtros automáticos y
                todo el detalle de tus registros.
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

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Primary Full Report Card */}
          <div className="border border-[#10b981]/40 bg-[#10b981]/10 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#10b981]" />
                <h3 className="text-sm font-semibold text-slate-100">
                  {sectionLabel
                    ? `Reporte Completo — ${sectionLabel} (${allItems.length})`
                    : `Reporte Completo — Todos los Equipos (${allItems.length})`}
                </h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Ideal para presentar o entregar reporte general. Incluye{' '}
                <strong className="text-slate-100">5 hojas detalladas</strong>: Resumen Gerencial,
                Inventario Detallado (31 columnas), Equipos Asignados, Stock por
                Equipo y Base de Personal.
              </p>
            </div>
            <button
              type="button"
              disabled={allItems.length === 0 || busyId !== null}
              onClick={() =>
                runExport('all', () =>
                  exportMasterEquipmentExcel(allItems, personnel, {
                    scopeLabel: sectionLabel
                      ? `${sectionLabel} (${allItems.length})`
                      : `Todos los equipos (${allItems.length})`,
                    filenamePrefix: filenameSlug
                      ? `reporte_completo_${filenameSlug}`
                      : 'reporte_completo_todos_equipos',
                  })
                )
              }
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#10b981] text-slate-950 rounded-md hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              {busyId === 'all' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>Exportar Todos (.xlsx)</span>
            </button>
          </div>

          {/* Filtered View Export */}
          {hasActiveFilters && (
            <div className="border border-[#38bdf8]/40 bg-[#38bdf8]/10 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-[#38bdf8]" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Solo Vista Filtrada Actual ({filteredItems.length} de{' '}
                    {allItems.length})
                  </h3>
                </div>
                <p className="text-xs text-slate-300">
                  Exporta en Excel únicamente los equipos que coinciden con tu
                  búsqueda o filtros activos en pantalla.
                </p>
              </div>
              <button
                type="button"
                disabled={filteredItems.length === 0 || busyId !== null}
                onClick={() =>
                  runExport('filtered', () =>
                    exportMasterEquipmentExcel(filteredItems, personnel, {
                      scopeLabel: `Vista filtrada (${filteredItems.length} de ${allItems.length} equipos)`,
                      filenamePrefix: 'reporte_equipos_filtrados',
                    })
                  )
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
              >
                {busyId === 'filtered' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                <span>Exportar Filtrados (.xlsx)</span>
              </button>
            </div>
          )}

          {/* Specific Reports Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={assignedItems.length === 0 || busyId !== null}
              onClick={() =>
                runExport('assigned', () =>
                  exportAssignedReportExcel(assignedItems)
                )
              }
              className="p-3.5 text-left bg-[#0f172a] border border-[#334155] rounded-lg hover:border-[#38bdf8]/50 hover:bg-[#162032] disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <UserCheck className="w-4 h-4 text-[#38bdf8]" />
                  Equipos Asignados a Personal
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {assignedItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Detalle completo por trabajador (DNI, cargo, área, serie,
                calibración) + hoja resumen agrupada.
              </p>
            </button>

            <button
              type="button"
              disabled={allItems.length === 0 || busyId !== null}
              onClick={() =>
                runExport('calibrations', () =>
                  exportCalibrationReportExcel(allItems)
                )
              }
              className="p-3.5 text-left bg-[#0f172a] border border-[#334155] rounded-lg hover:border-[#f59e0b]/50 hover:bg-[#162032] disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <CalendarClock className="w-4 h-4 text-[#f59e0b]" />
                  Calibraciones y Vencimientos
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {allItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ordenado por prioridad de vencimiento (DG), certificados,
                frecuencia y custodio actual.
              </p>
            </button>

            <button
              type="button"
              disabled={allItems.length === 0 || busyId !== null}
              onClick={() =>
                runExport('warehouse', () =>
                  exportWarehouseReportExcel(allItems)
                )
              }
              className="p-3.5 text-left bg-[#0f172a] border border-[#334155] rounded-lg hover:border-[#10b981]/50 hover:bg-[#162032] disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Boxes className="w-4 h-4 text-[#10b981]" />
                  Stock y Almacén Físico
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {allItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Disponibles vs. sin stock por equipo y coordenadas físicas
                (Contenedor, Estante, Letra, Columna).
              </p>
            </button>

            <button
              type="button"
              disabled={personnel.length === 0 || busyId !== null}
              onClick={() =>
                runExport('personnel', () =>
                  exportPersonnelExcel(personnel, allItems)
                )
              }
              className="p-3.5 text-left bg-[#0f172a] border border-[#334155] rounded-lg hover:border-slate-500 hover:bg-[#162032] disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Users className="w-4 h-4 text-slate-300" />
                  Base de Datos de Personal
                </span>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {personnel.length} pers.
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Directorio completo con DNI, cargo, área, cantidad y lista
                detallada de equipos asignados.
              </p>
            </button>
          </div>
        </div>

        <div className="px-6 py-3 bg-[#0f172a] border-t border-[#334155] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={allItems.length === 0}
            onClick={() => exportEquipmentToCSV(allItems)}
            className="text-xs text-slate-400 hover:text-slate-200 underline disabled:opacity-40"
          >
            Descargar respaldo en CSV plano (30 col.)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
