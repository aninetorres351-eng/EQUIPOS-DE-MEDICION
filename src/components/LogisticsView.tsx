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
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Control de Guías de Remisión y Despachos
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Trazabilidad de GR de Envío, GR de Recepción y ubicación operativa
            entre Obra y Almacén.
          </p>
        </div>

        <select
          aria-label="Filtrar por ubicación actual"
          value={locFilter}
          onChange={(e) => setLocFilter(e.target.value)}
          className="px-3 py-2 text-xs sm:text-sm bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8] self-start sm:self-auto"
        >
          <option value="ALL">Ubicación: Todas</option>
          {locationOptions.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
        <div className="overflow-x-auto grid-scroll">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-[#0f172a] border-b border-[#334155] text-xs font-semibold text-slate-300">
                <th className="px-3 py-3 text-right w-14">Ítem</th>
                <th className="px-3 py-3">Código SICAL</th>
                <th className="px-3 py-3 min-w-[260px]">
                  Descripción del Equipo
                </th>
                <th className="px-3 py-3">Ubicación Actual</th>
                <th className="px-3 py-3">GR de Envío</th>
                <th className="px-3 py-3 text-right">Fecha Envío</th>
                <th className="px-3 py-3">GR de Recepción</th>
                <th className="px-3 py-3 text-right">Fecha Recepción</th>
                <th className="px-3 py-3">Estado Operativo (2)</th>
                {canEdit && (
                  <th className="px-3 py-3 text-right">Movimiento</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/60">
              {filteredItems.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => onSelectItem(item)}
                  className="hover:bg-[#26354d]/65 cursor-pointer transition-colors"
                >
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                    {item.indice}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums font-semibold text-slate-100 whitespace-nowrap">
                    {item.codigoSical}
                  </td>
                  <td className="px-3 py-2 text-slate-100 font-medium max-w-[300px] truncate">
                    {item.descripcion}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold ${
                        item.ubicacionActual === 'OBRA' ||
                        item.ubicacionActual === 'ASIGNADO'
                          ? 'text-[#f59e0b]'
                          : isWarehouseLocation(item.ubicacionActual)
                            ? 'text-[#10b981]'
                            : 'text-[#38bdf8]'
                      }`}
                    >
                      {item.ubicacionActual}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-200 whitespace-nowrap">
                    {item.grEnvio || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                    {formatDateDisplay(item.fechaEnvio)}
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-200 whitespace-nowrap">
                    {item.grRecepcion || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                    {formatDateDisplay(item.fechaRecepcion)}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-300 whitespace-nowrap">
                    {item.estadoActual2 || '—'}
                  </td>
                  {canEdit && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => openMoveModal(item, e)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#0b1120] border border-[#334155] hover:border-[#38bdf8]/40 hover:text-[#38bdf8] rounded-md transition-colors"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-[#334155] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Registrar Guía y Ubicación
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {movingItem.codigoSical} · {movingItem.serie}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMovingItem(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmMove} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#0b1120] border border-[#334155] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMoveType('ENVIO');
                    setTargetLocation('LIMA');
                  }}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    moveType === 'ENVIO'
                      ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35'
                      : 'text-slate-400 hover:text-slate-200'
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
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    moveType === 'RECEPCION'
                      ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  GR de Recepción (Retorno)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    {moveType === 'ENVIO' ? 'N° GR de Envío' : 'N° GR de Recepción'}
                  </label>
                  <input
                    type="text"
                    required
                    value={grNumber}
                    onChange={(e) => setGrNumber(e.target.value)}
                    placeholder="Ej. 000-141471"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] border border-[#334155] text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fecha
                  </label>
                  <input
                    type="date"
                    required
                    value={moveDate}
                    onChange={(e) => setMoveDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] border border-[#334155] text-slate-100 rounded-lg focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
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

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#334155]">
                <button
                  type="button"
                  onClick={() => setMovingItem(null)}
                  className="px-4 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#162033]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-[#061325] rounded-lg hover:bg-[#7dd3fc]"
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
