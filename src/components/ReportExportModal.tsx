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
  onClose: () => void;
}

export const ReportExportModal: React.FC<ReportExportModalProps> = ({
  allItems,
  filteredItems,
  personnel,
  hasActiveFilters,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Exportar reportes en Excel"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Exportar Reportes en Excel (.xlsx)
              </h2>
              <p className="text-xs text-slate-500">
                Archivos Excel completos con encabezados, filtros automáticos y
                todo el detalle de tus registros.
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

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Primary Full Report Card */}
          <div className="border-2 border-emerald-200 bg-emerald-50/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Reporte Completo — Todos los Equipos ({allItems.length})
                </h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Ideal para presentar o entregar reporte general. Incluye{' '}
                <strong>5 hojas detalladas</strong>: Resumen Gerencial,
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
                    scopeLabel: `Todos los equipos (${allItems.length})`,
                    filenamePrefix: 'reporte_completo_todos_equipos',
                  })
                )
              }
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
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
            <div className="border border-blue-200 bg-blue-50/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-blue-700" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Solo Vista Filtrada Actual ({filteredItems.length} de{' '}
                    {allItems.length})
                  </h3>
                </div>
                <p className="text-xs text-slate-600">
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
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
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
              className="p-3.5 text-left bg-white border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <UserCheck className="w-4 h-4 text-blue-700" />
                  Equipos Asignados a Personal
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {assignedItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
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
              className="p-3.5 text-left bg-white border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <CalendarClock className="w-4 h-4 text-amber-700" />
                  Calibraciones y Vencimientos
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {allItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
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
              className="p-3.5 text-left bg-white border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Boxes className="w-4 h-4 text-emerald-700" />
                  Stock y Almacén Físico
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {allItems.length} eq.
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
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
              className="p-3.5 text-left bg-white border border-slate-200 rounded-lg hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <Users className="w-4 h-4 text-slate-700" />
                  Base de Datos de Personal
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {personnel.length} pers.
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Directorio completo con DNI, cargo, área, cantidad y lista
                detallada de equipos asignados.
              </p>
            </button>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={allItems.length === 0}
            onClick={() => exportEquipmentToCSV(allItems)}
            className="text-xs text-slate-500 hover:text-slate-800 underline disabled:opacity-40"
          >
            Descargar respaldo en CSV plano (30 col.)
          </button>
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
