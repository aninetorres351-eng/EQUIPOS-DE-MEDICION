import React, { useMemo, useState } from 'react';
import {
  Boxes,
  FileSpreadsheet,
  Package,
  RotateCcw,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { EquipmentItem } from '../types/equipment';
import {
  formatDateDisplay,
  getStockSummaryByEquipment,
  isWarehouseLocation,
} from '../utils/equipmentHelpers';
import { exportWarehouseReportExcel } from '../utils/excelExport';

interface WarehouseViewProps {
  items: EquipmentItem[];
  canEdit?: boolean;
  onSelectItem: (item: EquipmentItem) => void;
  onRequestAssign: (item: EquipmentItem) => void;
  onReturnToWarehouse: (item: EquipmentItem) => void;
}

export const WarehouseView: React.FC<WarehouseViewProps> = ({
  items,
  canEdit = true,
  onSelectItem,
  onRequestAssign,
  onReturnToWarehouse,
}) => {
  const [subTab, setSubTab] = useState<
    'stock' | 'asignaciones' | 'coordenadas'
  >('stock');
  const [stockFilter, setStockFilter] = useState<
    'ALL' | 'DISPONIBLE' | 'SIN_STOCK'
  >('ALL');
  const [search, setSearch] = useState('');
  const [selectedContainer, setSelectedContainer] = useState<string>('ALL');

  const stockGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return getStockSummaryByEquipment(items).filter((group) => {
      if (stockFilter === 'DISPONIBLE' && group.sinStock) return false;
      if (stockFilter === 'SIN_STOCK' && !group.sinStock) return false;
      if (q) {
        const match =
          group.descripcion.toLowerCase().includes(q) ||
          group.codigos.some((c) => c.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [items, stockFilter, search]);

  const containers = useMemo(() => {
    const set = new Set(items.map((i) => i.contenedor).filter(Boolean));
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [items]);

  const groupedByCoordinate = useMemo(() => {
    const map = new Map<string, EquipmentItem[]>();
    const filtered = items.filter((i) =>
      selectedContainer === 'ALL' ? true : i.contenedor === selectedContainer
    );

    filtered.forEach((item) => {
      const hasCoords =
        item.contenedor || item.estante || item.letra || item.columna;
      const key = hasCoords
        ? `Contenedor ${item.contenedor || '—'} · Estante ${item.estante || '—'} · Letra ${item.letra || '—'} · Columna ${item.columna || '—'}`
        : 'Sin coordenada física asignada (En tránsito / Obra)';
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    });

    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a.startsWith('Sin coordenada')) return 1;
      if (b.startsWith('Sin coordenada')) return -1;
      return a.localeCompare(b, 'es', { numeric: true });
    });
  }, [items, selectedContainer]);

  const assignedItems = useMemo(
    () => items.filter((i) => i.dni.trim() !== '' || i.nombreApellido.trim() !== ''),
    [items]
  );

  const availableItems = useMemo(
    () =>
      items.filter(
        (i) =>
          i.dni.trim() === '' &&
          i.nombreApellido.trim() === '' &&
          isWarehouseLocation(i.ubicacionActual)
      ),
    [items]
  );

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Stock, Disponibilidad y Custodia
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Controla qué equipos están disponibles en almacén, cuáles quedaron
            sin stock por asignación y devuelve unidades al almacén.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto max-w-full">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0b1120] border border-[#334155] rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSubTab('stock')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'stock'
                  ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35'
                  : 'text-slate-400 border border-transparent hover:text-slate-100'
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>Stock por Equipo</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('asignaciones')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'asignaciones'
                  ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35'
                  : 'text-slate-400 border border-transparent hover:text-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Asignados ({assignedItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('coordenadas')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'coordenadas'
                  ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35'
                  : 'text-slate-400 border border-transparent hover:text-slate-100'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Coordenadas</span>
            </button>
          </div>
          <button
            type="button"
            disabled={items.length === 0}
            onClick={() => {
              void exportWarehouseReportExcel(items);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#162033] hover:border-emerald-500/40 disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Exportar Excel</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Stock & Disponibilidad */}
      {subTab === 'stock' && (
        <div className="space-y-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar equipo o código SICAL..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#0b1120] border border-[#334155] text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[#0b1120] border border-[#334155] rounded-lg">
              <button
                type="button"
                onClick={() => setStockFilter('ALL')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  stockFilter === 'ALL'
                    ? 'bg-[#1e293b] text-[#38bdf8]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => setStockFilter('DISPONIBLE')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  stockFilter === 'DISPONIBLE'
                    ? 'bg-[#1e293b] text-[#10b981]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Disponibles
              </button>
              <button
                type="button"
                onClick={() => setStockFilter('SIN_STOCK')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                  stockFilter === 'SIN_STOCK'
                    ? 'bg-[#1e293b] text-[#ef4444]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sin Stock
              </button>
            </div>
          </div>

          <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
            <div className="overflow-x-auto grid-scroll">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-[#0f172a] border-b border-[#334155] text-xs font-semibold text-slate-300">
                    <th className="px-4 py-3">Equipo / Descripción</th>
                    <th className="px-4 py-3">Códigos SICAL</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">
                      Disponibles (Almacén)
                    </th>
                    <th className="px-4 py-3 text-right">Asignados</th>
                    <th className="px-4 py-3">Estado de Stock</th>
                    <th className="px-4 py-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#334155]/60">
                  {stockGroups.map((group) => (
                    <tr key={group.key} className="hover:bg-[#26354d]/65 transition-colors">
                      <td className="px-4 py-2.5 font-medium text-slate-100 max-w-[320px]">
                        <div className="truncate" title={group.descripcion}>
                          {group.descripcion}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-300 max-w-[180px] truncate">
                        {group.codigos.join(', ') || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                        {group.totalUnidades}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-white">
                        {group.disponibles}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300">
                        {group.asignados}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {group.sinStock ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-xs font-semibold text-red-300">
                            <span
                              aria-hidden="true"
                              className="w-2 h-2 rounded-full bg-[#ef4444] shadow-[0_0_8px_#ef4444]"
                            />
                            <span>SIN STOCK</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                            <span
                              aria-hidden="true"
                              className="w-2 h-2 rounded-full bg-[#10b981] shadow-[0_0_8px_#10b981]"
                            />
                            <span>DISPONIBLE ({group.disponibles})</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {canEdit && group.availableItems.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestAssign(group.availableItems[0])
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#38bdf8] hover:bg-[#38bdf8]/25 rounded-md transition-colors"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Asignar unidad</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onSelectItem(
                                group.availableItems[0] || group.items[0]
                              )
                            }
                            className="text-xs text-slate-300 hover:text-[#38bdf8] font-medium"
                          >
                            Ver detalle
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Assigned Equipment & Return */}
      {subTab === 'asignaciones' && (
        <div className="space-y-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
            <div className="px-4 py-3 bg-[#0f172a] border-b border-[#334155] flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">
                Equipos Asignados al Personal (Sin stock en almacén)
              </h3>
              <span className="text-xs text-slate-400 tabular-nums">
                {assignedItems.length} registros
              </span>
            </div>
            {assignedItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No hay equipos asignados todavía. Puedes asignar cualquier equipo
                disponible desde Stock por Equipo o Inventario Maestro.
              </div>
            ) : (
              <div className="overflow-x-auto grid-scroll">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#334155] text-xs font-semibold text-slate-300 bg-[#0f172a]/70">
                      <th className="px-3 py-2.5">DNI</th>
                      <th className="px-3 py-2.5">Nombre y Apellido</th>
                      <th className="px-3 py-2.5">Cargo / Área</th>
                      <th className="px-3 py-2.5 text-right">
                        Fecha Asignación
                      </th>
                      <th className="px-3 py-2.5">Código SICAL</th>
                      <th className="px-3 py-2.5">Equipo Asignado</th>
                      {canEdit && (
                        <th className="px-3 py-2.5 text-right">Acción</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {assignedItems.map((item) => (
                      <tr
                        key={item.id}
                        onClick={() => onSelectItem(item)}
                        className="hover:bg-[#26354d]/65 cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-200">
                          {item.dni || '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-white">
                          {item.nombreApellido || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-300 text-xs">
                          {[item.cargo, item.area].filter(Boolean).join(' · ') ||
                            '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {formatDateDisplay(item.fechaAsignacion)}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-200">
                          {item.codigoSical}
                        </td>
                        <td className="px-3 py-2 text-slate-100 truncate max-w-[240px]">
                          {item.descripcion}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onReturnToWarehouse(item);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 rounded-md transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Devolver a Almacén</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
            <div className="px-4 py-3 bg-[#0f172a] border-b border-[#334155] flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">
                Equipos Disponibles en Almacén para Asignar
              </h3>
              <span className="text-xs text-[#10b981] font-medium tabular-nums">
                {availableItems.length} disponibles
              </span>
            </div>
            <div className="divide-y divide-[#334155]/60 max-h-72 overflow-y-auto grid-scroll">
              {availableItems.slice(0, 60).map((item) => (
                <div
                  key={item.id}
                  onClick={() => onSelectItem(item)}
                  className="px-4 py-2.5 hover:bg-[#26354d]/65 cursor-pointer transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="text-xs font-mono text-[#38bdf8] mr-2">
                      {item.codigoSical}
                    </span>
                    <span className="text-sm text-slate-100 font-medium">
                      {item.descripcion}
                    </span>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestAssign(item);
                      }}
                      className="px-2.5 py-1 text-xs font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#38bdf8] hover:bg-[#38bdf8]/25 rounded-md shrink-0"
                    >
                      Asignar
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Physical Coordinates */}
      {subTab === 'coordenadas' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedContainer('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                selectedContainer === 'ALL'
                  ? 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/45'
                  : 'bg-[#1e293b] text-slate-300 border-[#334155] hover:bg-[#26354d]'
              }`}
            >
              Todos los contenedores
            </button>
            {containers.slice(0, 12).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSelectedContainer(c)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border font-mono transition-colors ${
                  selectedContainer === c
                    ? 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/45'
                    : 'bg-[#1e293b] text-slate-300 border-[#334155] hover:bg-[#26354d]'
                }`}
              >
                Contenedor {c}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groupedByCoordinate.slice(0, 40).map(([coord, groupItems]) => (
              <div
                key={coord}
                className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg"
              >
                <div className="px-4 py-3 bg-[#0f172a] border-b border-[#334155] flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white font-mono">
                    {coord}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums shrink-0">
                    {groupItems.length}{' '}
                    {groupItems.length === 1 ? 'equipo' : 'equipos'}
                  </span>
                </div>
                <div className="divide-y divide-[#334155]/60">
                  {groupItems.slice(0, 10).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#26354d]/65 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-slate-400">
                          #{item.indice} · {item.codigoSical} · Serie:{' '}
                          {item.serie || '—'}
                        </div>
                        <div className="text-sm font-medium text-slate-100 truncate">
                          {item.descripcion}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          item.dni || item.nombreApellido
                            ? 'text-[#ef4444]'
                            : isWarehouseLocation(item.ubicacionActual)
                              ? 'text-[#10b981]'
                              : 'text-[#38bdf8]'
                        }`}
                      >
                        {item.dni || item.nombreApellido
                          ? 'ASIGNADO'
                          : isWarehouseLocation(item.ubicacionActual)
                            ? 'DISPONIBLE'
                            : item.ubicacionActual}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
