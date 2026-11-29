import React, { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import {
  EquipmentItem,
  FrecuenciaCalibracion,
} from '../types/equipment';
import {
  calculateDG,
  computeExpirationDate,
  formatDateDisplay,
  inferEstado2,
  inferEstadoFromVencimiento,
} from '../utils/equipmentHelpers';
import { downloadCertificatePdf } from '../utils/certificateStorage';
import { exportCalibrationReportExcel } from '../utils/excelExport';
import { getEquipmentCertificates } from './PdfPreviewModal';

interface CalibrationViewProps {
  items: EquipmentItem[];
  canEdit?: boolean;
  onUpdateItem: (item: EquipmentItem) => void;
  onSelectItem: (item: EquipmentItem) => void;
  onPreviewPdf?: (item: EquipmentItem) => void;
  onDownloadPdf?: (item: EquipmentItem) => void | Promise<void>;
}

export const CalibrationView: React.FC<CalibrationViewProps> = ({
  items,
  canEdit = true,
  onUpdateItem,
  onSelectItem,
  onPreviewPdf,
  onDownloadPdf,
}) => {
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'VENCIDO' | 'POR CALIBRAR' | 'VIGENTE'
  >('ALL');
  const [calibratingItem, setCalibratingItem] =
    useState<EquipmentItem | null>(null);
  const [fechaCal, setFechaCal] = useState('');
  const [frecuencia, setFrecuencia] = useState<FrecuenciaCalibracion>('ANUAL');
  const [certificado, setCertificado] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const sortedItems = useMemo(() => {
    const filtered = items.filter((item) =>
      statusFilter === 'ALL' ? true : item.estadoActual === statusFilter
    );

    return [...filtered].sort((a, b) => {
      const dgA = calculateDG(a.vencimientoCalibracion);
      const dgB = calculateDG(b.vencimientoCalibracion);
      if (dgA === null && dgB === null) return a.indice - b.indice;
      if (dgA === null) return -1;
      if (dgB === null) return 1;
      return dgA - dgB;
    });
  }, [items, statusFilter]);

  const openCalibrateModal = (item: EquipmentItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit) return;
    const today = new Date().toISOString().slice(0, 10);
    setCalibratingItem(item);
    setFechaCal(today);
    setFrecuencia(item.frecuenciaCalibracion);
    setCertificado(item.certificado || '');
  };

  const handleConfirmCalibration = (e: React.FormEvent) => {
    e.preventDefault();
    if (!calibratingItem || !fechaCal) return;

    const vencimiento = computeExpirationDate(fechaCal, frecuencia);
    const nextEstado = inferEstadoFromVencimiento(vencimiento);
    const nextEstado2 = inferEstado2(nextEstado, calibratingItem.ubicacionActual);

    onUpdateItem({
      ...calibratingItem,
      frecuenciaCalibracion: frecuencia,
      fechaCalibracion: fechaCal,
      vencimientoCalibracion: vencimiento,
      estadoActual: nextEstado,
      estadoActual2: nextEstado2,
      certificado: certificado.trim(),
    });
    setCalibratingItem(null);
  };

  return (
    <div className="space-y-4">
      {/* Subheader & Filter */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Agenda y Vigencia de Calibraciones
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ordenado por prioridad de vencimiento (DG). Registra certificados para
            recalcular fechas automáticamente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'ALL', label: 'Todos' },
                { id: 'VENCIDO', label: 'Vencidos' },
                { id: 'POR CALIBRAR', label: 'Por Calibrar' },
                { id: 'VIGENTE', label: 'Vigentes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={sortedItems.length === 0}
            onClick={() => {
              void exportCalibrationReportExcel(sortedItems);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Exportar Excel</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto grid-scroll">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                <th className="px-3 py-2.5 text-right w-14">Ítem</th>
                <th className="px-3 py-2.5">Código SICAL</th>
                <th className="px-3 py-2.5 min-w-[260px]">
                  Descripción del Equipo
                </th>
                <th className="px-3 py-2.5">Serie</th>
                <th className="px-3 py-2.5">Frecuencia</th>
                <th className="px-3 py-2.5 text-right">Últ. Calibración</th>
                <th className="px-3 py-2.5 text-right">Vencimiento</th>
                <th className="px-3 py-2.5 text-right">DG</th>
                <th className="px-3 py-2.5">Estado</th>
                <th className="px-3 py-2.5">N° Certificado</th>
                <th className="px-3 py-2.5 text-center">Certificado</th>
                {canEdit && <th className="px-3 py-2.5 text-right">Acción</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedItems.map((item) => {
                const dg = calculateDG(item.vencimientoCalibracion);
                const statusCls =
                  item.estadoActual === 'VIGENTE'
                    ? 'bg-emerald-50 text-emerald-800'
                    : item.estadoActual === 'POR CALIBRAR'
                      ? 'bg-amber-100/90 text-amber-900'
                      : 'bg-red-100 text-red-900';

                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectItem(item)}
                    className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                      {item.indice}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {item.codigoSical}
                    </td>
                    <td className="px-3 py-2 text-slate-900 font-medium max-w-[300px] truncate">
                      {item.descripcion}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                      {item.serie || '—'}
                    </td>
                    <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                      {item.frecuenciaCalibracion}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateDisplay(item.fechaCalibracion)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatDateDisplay(item.vencimientoCalibracion)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {dg === null ? (
                        <span className="text-slate-400 text-xs">Sin fecha</span>
                      ) : (
                        <span
                          className={
                            dg < 0
                              ? 'text-red-700 font-semibold'
                              : dg <= 30
                                ? 'text-amber-700 font-semibold'
                                : 'text-emerald-700 font-semibold'
                          }
                        >
                          {dg > 0 ? `+${dg}` : dg} d
                        </span>
                      )}
                    </td>
                    <td className="p-1 whitespace-nowrap">
                      <span
                        className={`inline-block w-full px-2 py-1 text-xs font-semibold ${statusCls}`}
                      >
                        {item.estadoActual}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                      {item.certificado || '—'}
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      {(() => {
                        const certs = getEquipmentCertificates(item);
                        if (certs.length > 0) {
                          const isDownloading = downloadingId === item.id;
                          return (
                            <div className="inline-flex items-center justify-center gap-1.5">
                              {onPreviewPdf && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onPreviewPdf(item);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded transition-colors"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>
                                    {certs.length > 1
                                      ? `Ver (${certs.length})`
                                      : 'Ver PDF'}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDownloadingId(item.id);
                                  const task = onDownloadPdf
                                    ? Promise.resolve(onDownloadPdf(item))
                                    : downloadCertificatePdf(item.id, certs[0]);
                                  void task.finally(() => {
                                    setDownloadingId((curr) =>
                                      curr === item.id ? null : curr
                                    );
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded transition-colors disabled:opacity-50"
                                title={`Descargar ${certs[0].fileName}`}
                                aria-label={`Descargar certificado PDF de ${item.codigoSical || item.descripcion}`}
                              >
                                {isDownloading ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3 text-slate-600" />
                                )}
                                <span>Descargar</span>
                              </button>
                            </div>
                          );
                        }
                        return (
                          <span className="inline-block px-2.5 py-1 text-xs font-medium bg-slate-100 text-slate-500 rounded">
                            Sin certificado
                          </span>
                        );
                      })()}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => openCalibrateModal(item, e)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded transition-colors"
                        >
                          <CalendarCheck2 className="w-3.5 h-3.5" />
                          <span>Calibrar</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Calibration Modal */}
      {canEdit && calibratingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Registrar Calibración
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  {calibratingItem.codigoSical} · {calibratingItem.serie}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCalibratingItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCalibration} className="p-5 space-y-4">
              <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded p-3">
                {calibratingItem.descripcion}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Calibración *
                  </label>
                  <input
                    type="date"
                    required
                    value={fechaCal}
                    onChange={(e) => setFechaCal(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Frecuencia
                  </label>
                  <select
                    value={frecuencia}
                    onChange={(e) =>
                      setFrecuencia(e.target.value as FrecuenciaCalibracion)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="ANUAL">ANUAL</option>
                    <option value="SEMESTRAL">SEMESTRAL</option>
                    <option value="TRIMESTRAL">TRIMESTRAL</option>
                    <option value="MENSUAL">MENSUAL</option>
                    <option value="NO APLICA">NO APLICA</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  N° Certificado
                </label>
                <input
                  type="text"
                  value={certificado}
                  onChange={(e) => setCertificado(e.target.value)}
                  placeholder="Ej. CERT-LAB-2026-1450"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                />
              </div>

              {fechaCal && frecuencia !== 'NO APLICA' && (
                <div className="text-xs text-slate-600 flex items-center justify-between pt-1">
                  <span>Próximo vencimiento calculado:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatDateDisplay(
                      computeExpirationDate(fechaCal, frecuencia)
                    )}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCalibratingItem(null)}
                  className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800"
                >
                  Guardar Calibración
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
