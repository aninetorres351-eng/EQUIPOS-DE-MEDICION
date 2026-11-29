import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { EquipmentItem, UbicacionActual } from '../types/equipment';
import {
  formatDateDisplay,
  getLocationOptions,
  inferEstado2,
  isWarehouseLocation,
} from '../utils/equipmentHelpers';
import { LocationField } from './LocationField';

interface LogisticsViewProps {
  items: EquipmentItem[];
  canEdit?: boolean;
  onUpdateItem: (item: EquipmentItem) => void;
  onSelectItem: (item: EquipmentItem) => void;
}

export const LogisticsView: React.FC<LogisticsViewProps> = ({
  items,
  canEdit = true,
  onUpdateItem,
  onSelectItem,
}) => {
  const [locFilter, setLocFilter] = useState<string>('ALL');
  const [movingItem, setMovingItem] = useState<EquipmentItem | null>(null);
  const [moveType, setMoveType] = useState<'ENVIO' | 'RECEPCION'>('ENVIO');
  const [grNumber, setGrNumber] = useState('');
  const [moveDate, setMoveDate] = useState('');
  const [targetLocation, setTargetLocation] =
    useState<UbicacionActual>('LIMA');

  const locationOptions = useMemo(() => getLocationOptions(items), [items]);

  const filteredItems = useMemo(() => {
    return items.filter((i) =>
      locFilter === 'ALL' ? true : i.ubicacionActual === locFilter
    );
  }, [items, locFilter]);

  const openMoveModal = (item: EquipmentItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit) return;
    const today = new Date().toISOString().slice(0, 10);
    const defaultType = isWarehouseLocation(item.ubicacionActual)
      ? 'ENVIO'
      : 'RECEPCION';
    setMovingItem(item);
    setMoveType(defaultType);
    setTargetLocation(defaultType === 'ENVIO' ? 'LIMA' : 'ALM MALV');
    setGrNumber(
      defaultType === 'ENVIO' ? item.grEnvio || '' : item.grRecepcion || ''
    );
    setMoveDate(today);
  };

  const handleConfirmMove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!movingItem) return;

    const updated: EquipmentItem = {
      ...movingItem,
      ubicacionActual: targetLocation,
      estadoActual2: inferEstado2(movingItem.estadoActual, targetLocation),
    };

    if (moveType === 'ENVIO') {
      updated.grEnvio = grNumber.trim();
      updated.fechaEnvio = moveDate;
    } else {
      updated.grRecepcion = grNumber.trim();
      updated.fechaRecepcion = moveDate;
    }

    onUpdateItem(updated);
    setMovingItem(null);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Control de Guías de Remisión y Despachos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Trazabilidad de GR de Envío, GR de Recepción y ubicación operativa
            entre Obra y Almacén.
          </p>
        </div>

        <select
          aria-label="Filtrar por ubicación actual"
          value={locFilter}
          onChange={(e) => setLocFilter(e.target.value)}
          className="px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600 self-start sm:self-auto"
        >
          <option value="ALL">Ubicación: Todas</option>
          {locationOptions.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>
      </div>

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
                <th className="px-3 py-2.5">Ubicación Actual</th>
                <th className="px-3 py-2.5">GR de Envío</th>
                <th className="px-3 py-2.5 text-right">Fecha Envío</th>
                <th className="px-3 py-2.5">GR de Recepción</th>
                <th className="px-3 py-2.5 text-right">Fecha Recepción</th>
                <th className="px-3 py-2.5">Estado Operativo (2)</th>
                {canEdit && (
                  <th className="px-3 py-2.5 text-right">Movimiento</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((item) => (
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
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold ${
                        item.ubicacionActual === 'OBRA' ||
                        item.ubicacionActual === 'ASIGNADO'
                          ? 'text-amber-700'
                          : isWarehouseLocation(item.ubicacionActual)
                            ? 'text-emerald-700'
                            : 'text-blue-700'
                      }`}
                    >
                      {item.ubicacionActual}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-800 whitespace-nowrap">
                    {item.grEnvio || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatDateDisplay(item.fechaEnvio)}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-800 whitespace-nowrap">
                    {item.grRecepcion || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatDateDisplay(item.fechaRecepcion)}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">
                    {item.estadoActual2 || '—'}
                  </td>
                  {canEdit && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => openMoveModal(item, e)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Registrar Guía</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Movement Modal */}
      {canEdit && movingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Registrar Guía y Ubicación
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  {movingItem.codigoSical} · {movingItem.serie}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMovingItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmMove} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => {
                    setMoveType('ENVIO');
                    setTargetLocation('LIMA');
                  }}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    moveType === 'ENVIO'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  GR de Envío (Salida)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoveType('RECEPCION');
                    setTargetLocation('ALM MALV');
                  }}
                  className={`py-1.5 text-xs font-medium rounded transition-colors ${
                    moveType === 'RECEPCION'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  GR de Recepción (Retorno)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {moveType === 'ENVIO' ? 'N° GR de Envío' : 'N° GR de Recepción'}
                  </label>
                  <input
                    type="text"
                    required
                    value={grNumber}
                    onChange={(e) => setGrNumber(e.target.value)}
                    placeholder="Ej. 000-141471"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={moveDate}
                    onChange={(e) => setMoveDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nueva Ubicación Actual
                </label>
                <LocationField
                  ariaLabel="Nueva Ubicación Actual"
                  value={targetLocation}
                  options={locationOptions}
                  onChange={(nextLoc) =>
                    setTargetLocation(nextLoc as UbicacionActual)
                  }
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setMovingItem(null)}
                  className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800"
                >
                  Actualizar Guía
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
