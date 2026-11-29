import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import {
  ColumnGroupPreset,
  EquipmentItem,
  FilterState,
  SortConfig,
} from '../types/equipment';
import {
  calculateDG,
  formatDateDisplay,
  getEquipmentAvailability,
  isWarehouseLocation,
} from '../utils/equipmentHelpers';
import { downloadCertificatePdf } from '../utils/certificateStorage';
import { getEquipmentCertificates } from './PdfPreviewModal';

interface EquipmentTableProps {
  items: EquipmentItem[];
  totalCount?: number;
  canEdit?: boolean;
  locationOptions: string[];
  filters: FilterState;
  onFiltersChange: (next: FilterState) => void;
  sortConfig: SortConfig;
  onSortChange: (key: SortConfig['key']) => void;
  onSelectItem: (item: EquipmentItem) => void;
  onCreateNew: () => void;
  onOpenImport?: () => void;
  onOpenExport?: () => void;
  onRequestAssign: (item: EquipmentItem) => void;
  onReturnToWarehouse: (item: EquipmentItem) => void;
  onPreviewPdf: (item: EquipmentItem) => void;
  onDownloadPdf?: (item: EquipmentItem) => void | Promise<void>;
}

interface ColumnDef {
  id: string;
  label: string;
  group: Exclude<ColumnGroupPreset, 'all'>;
  sortKey?: SortConfig['key'];
  align?: 'left' | 'right' | 'center';
  minWidth: string;
  sticky?: boolean;
  stickyLeft?: string;
}

const ALL_COLUMNS: ColumnDef[] = [
  {
    id: 'indice',
    label: 'Índice',
    group: 'identificacion',
    sortKey: 'indice',
    align: 'right',
    minWidth: 'w-[56px] min-w-[56px] max-w-[56px]',
    sticky: true,
    stickyLeft: 'left-0',
  },
  {
    id: 'codigoSical',
    label: 'Código SICAL',
    group: 'identificacion',
    sortKey: 'codigoSical',
    align: 'left',
    minWidth: 'w-[132px] min-w-[132px] max-w-[132px]',
    sticky: true,
    stickyLeft: 'left-[56px]',
  },
  {
    id: 'descripcion',
    label: 'Descripción del Equipo',
    group: 'identificacion',
    sortKey: 'descripcion',
    align: 'left',
    minWidth: 'w-[280px] min-w-[280px] max-w-[300px]',
    sticky: true,
    stickyLeft: 'md:left-[188px]',
  },
  {
    id: 'disponibilidad',
    label: 'Stock / Disponibilidad',
    group: 'identificacion',
    align: 'left',
    minWidth: 'min-w-[165px]',
  },
  {
    id: 'accionAsignar',
    label: 'Asignación Rápida',
    group: 'identificacion',
    align: 'center',
    minWidth: 'min-w-[130px]',
  },
  {
    id: 'certificadoPdf',
    label: 'Certificado',
    group: 'calibracion',
    align: 'center',
    minWidth: 'min-w-[205px]',
  },
  {
    id: 'tipo',
    label: 'Tipo',
    group: 'identificacion',
    sortKey: 'tipo',
    align: 'left',
    minWidth: 'min-w-[92px]',
  },
  {
    id: 'unidad',
    label: 'Unidad',
    group: 'identificacion',
    sortKey: 'unidad',
    align: 'center',
    minWidth: 'min-w-[82px]',
  },
  {
    id: 'cantidad',
    label: 'Cantidad',
    group: 'identificacion',
    sortKey: 'cantidad',
    align: 'right',
    minWidth: 'min-w-[92px]',
  },
  {
    id: 'serie',
    label: 'Serie',
    group: 'identificacion',
    sortKey: 'serie',
    align: 'left',
    minWidth: 'min-w-[130px]',
  },
  {
    id: 'marca',
    label: 'Marca',
    group: 'identificacion',
    sortKey: 'marca',
    align: 'left',
    minWidth: 'min-w-[115px]',
  },
  {
    id: 'modelo',
    label: 'Modelo',
    group: 'identificacion',
    sortKey: 'modelo',
    align: 'left',
    minWidth: 'min-w-[140px]',
  },
  {
    id: 'frecuenciaCalibracion',
    label: 'Frec. Calibración',
    group: 'calibracion',
    sortKey: 'frecuenciaCalibracion',
    align: 'left',
    minWidth: 'min-w-[140px]',
  },
  {
    id: 'fechaCalibracion',
    label: 'Fecha Calibración',
    group: 'calibracion',
    sortKey: 'fechaCalibracion',
    align: 'right',
    minWidth: 'min-w-[140px]',
  },
  {
    id: 'vencimientoCalibracion',
    label: 'Vencimiento Calib.',
    group: 'calibracion',
    sortKey: 'vencimientoCalibracion',
    align: 'right',
    minWidth: 'min-w-[145px]',
  },
  {
    id: 'estadoActual',
    label: 'Estado Actual',
    group: 'calibracion',
    sortKey: 'estadoActual',
    align: 'left',
    minWidth: 'min-w-[135px]',
  },
  {
    id: 'estadoActual2',
    label: 'Estado Actual 2',
    group: 'calibracion',
    sortKey: 'estadoActual2',
    align: 'left',
    minWidth: 'min-w-[205px]',
  },
  {
    id: 'grEnvio',
    label: 'GR de Envío',
    group: 'logistica',
    sortKey: 'grEnvio',
    align: 'left',
    minWidth: 'min-w-[120px]',
  },
  {
    id: 'fechaEnvio',
    label: 'Fecha de Envío',
    group: 'logistica',
    sortKey: 'fechaEnvio',
    align: 'right',
    minWidth: 'min-w-[125px]',
  },
  {
    id: 'grRecepcion',
    label: 'GR de Recepción',
    group: 'logistica',
    sortKey: 'grRecepcion',
    align: 'left',
    minWidth: 'min-w-[135px]',
  },
  {
    id: 'fechaRecepcion',
    label: 'Fecha Recepción',
    group: 'logistica',
    sortKey: 'fechaRecepcion',
    align: 'right',
    minWidth: 'min-w-[135px]',
  },
  {
    id: 'ubicacionActual',
    label: 'Ubicación Actual',
    group: 'logistica',
    sortKey: 'ubicacionActual',
    align: 'left',
    minWidth: 'min-w-[140px]',
  },
  {
    id: 'dni',
    label: 'DNI',
    group: 'personal_almacen',
    sortKey: 'dni',
    align: 'left',
    minWidth: 'min-w-[110px]',
  },
  {
    id: 'nombreApellido',
    label: 'Nombre y Apellido',
    group: 'personal_almacen',
    sortKey: 'nombreApellido',
    align: 'left',
    minWidth: 'min-w-[210px]',
  },
  {
    id: 'cargo',
    label: 'Cargo',
    group: 'personal_almacen',
    sortKey: 'cargo',
    align: 'left',
    minWidth: 'min-w-[175px]',
  },
  {
    id: 'area',
    label: 'Área',
    group: 'personal_almacen',
    sortKey: 'area',
    align: 'left',
    minWidth: 'min-w-[175px]',
  },
  {
    id: 'fechaAsignacion',
    label: 'Fecha Asignación',
    group: 'personal_almacen',
    sortKey: 'fechaAsignacion',
    align: 'right',
    minWidth: 'min-w-[140px]',
  },
  {
    id: 'dg',
    label: 'DG (Días)',
    group: 'calibracion',
    sortKey: 'dg',
    align: 'right',
    minWidth: 'min-w-[105px]',
  },
  {
    id: 'certificado',
    label: 'N° Certificado',
    group: 'calibracion',
    sortKey: 'certificado',
    align: 'left',
    minWidth: 'min-w-[175px]',
  },
  {
    id: 'contenedor',
    label: 'Contenedor',
    group: 'personal_almacen',
    sortKey: 'contenedor',
    align: 'center',
    minWidth: 'min-w-[105px]',
  },
  {
    id: 'estante',
    label: 'Estante',
    group: 'personal_almacen',
    sortKey: 'estante',
    align: 'center',
    minWidth: 'min-w-[90px]',
  },
  {
    id: 'letra',
    label: 'Letra',
    group: 'personal_almacen',
    sortKey: 'letra',
    align: 'center',
    minWidth: 'min-w-[80px]',
  },
  {
    id: 'columna',
    label: 'Columna',
    group: 'personal_almacen',
    sortKey: 'columna',
    align: 'center',
    minWidth: 'min-w-[90px]',
  },
];

const PRESETS: { id: ColumnGroupPreset; label: string }[] = [
  { id: 'all', label: `Vista Completa (${ALL_COLUMNS.length})` },
  { id: 'identificacion', label: 'Identificación' },
  { id: 'calibracion', label: 'Calibración y DG' },
  { id: 'logistica', label: 'Guías y Ubicación' },
  { id: 'personal_almacen', label: 'Personal y Almacén' },
];

export const EquipmentTable: React.FC<EquipmentTableProps> = ({
  items,
  totalCount,
  canEdit = true,
  locationOptions,
  filters,
  onFiltersChange,
  sortConfig,
  onSortChange,
  onSelectItem,
  onCreateNew,
  onOpenImport,
  onOpenExport,
  onRequestAssign,
  onReturnToWarehouse,
  onPreviewPdf,
  onDownloadPdf,
}) => {
  const [preset, setPreset] = useState<ColumnGroupPreset>('all');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const uniqueValues = useMemo(() => {
    const marcas = Array.from(
      new Set(items.map((i) => i.marca).filter(Boolean))
    ).sort();
    const areas = Array.from(
      new Set(items.map((i) => i.area).filter(Boolean))
    ).sort();
    const contenedores = Array.from(
      new Set(items.map((i) => i.contenedor).filter(Boolean))
    ).sort((a, b) => Number(a) - Number(b));
    const estados2 = Array.from(
      new Set(items.map((i) => i.estadoActual2).filter(Boolean))
    ).sort();
    const tipos = Array.from(
      new Set(items.map((i) => i.tipo).filter(Boolean))
    ).sort();
    return { marcas, areas, contenedores, estados2, tipos };
  }, [items]);

  const selectableColumns = useMemo(
    () =>
      canEdit
        ? ALL_COLUMNS
        : ALL_COLUMNS.filter((col) => col.id !== 'accionAsignar'),
    [canEdit]
  );

  const visibleColumns = useMemo(() => {
    return selectableColumns.filter((col) => {
      if (hiddenColumns.has(col.id)) return false;
      if (preset === 'all') return true;
      if (
        col.id === 'indice' ||
        col.id === 'codigoSical' ||
        col.id === 'descripcion' ||
        col.id === 'disponibilidad' ||
        col.id === 'accionAsignar' ||
        col.id === 'certificadoPdf'
      ) {
        return true;
      }
      return col.group === preset;
    });
  }, [preset, hiddenColumns, selectableColumns]);

  const toggleColumnVisibility = (colId: string) => {
    setHiddenColumns((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) {
        next.delete(colId);
      } else {
        next.add(colId);
      }
      return next;
    });
  };

  const hasActiveFilters =
    filters.search !== '' ||
    filters.estadoActual !== '' ||
    filters.estadoActual2 !== '' ||
    filters.ubicacionActual !== '' ||
    filters.tipo !== '' ||
    filters.marca !== '' ||
    filters.frecuencia !== '' ||
    filters.area !== '' ||
    filters.contenedor !== '' ||
    filters.soloAsignados !== 'all' ||
    filters.disponibilidad !== 'all';

  const resetFilters = () => {
    onFiltersChange({
      search: '',
      estadoActual: '',
      estadoActual2: '',
      ubicacionActual: '',
      tipo: '',
      marca: '',
      frecuencia: '',
      area: '',
      contenedor: '',
      soloAsignados: 'all',
      disponibilidad: 'all',
    });
  };

  const renderSortIcon = (key?: SortConfig['key']) => {
    if (!key) return null;
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-blue-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-blue-700 shrink-0" />
    );
  };

  const renderCellContent = (item: EquipmentItem, colId: string) => {
    const dg = calculateDG(item.vencimientoCalibracion);

    switch (colId) {
      case 'indice':
        return (
          <span className="font-mono tabular-nums text-slate-500 font-medium">
            {item.indice}
          </span>
        );
      case 'codigoSical':
        return (
          <span
            className="font-mono tabular-nums text-slate-900 font-medium block w-[112px] truncate"
            title={item.codigoSical}
          >
            {item.codigoSical || '—'}
          </span>
        );
      case 'descripcion':
        return (
          <span
            className="text-slate-900 font-medium block w-[260px] truncate"
            title={item.descripcion}
          >
            {item.descripcion || 'Sin descripción'}
          </span>
        );
      case 'disponibilidad': {
        const avail = getEquipmentAvailability(item);
        const cls =
          avail.code === 'DISPONIBLE'
            ? 'bg-emerald-50 text-emerald-800'
            : avail.code === 'ASIGNADO'
              ? 'bg-red-100 text-red-900'
              : 'bg-amber-50 text-amber-900';
        return (
          <span
            className={`inline-block w-full px-2 py-1 text-xs font-semibold tracking-tight ${cls}`}
          >
            {avail.label}
          </span>
        );
      }
      case 'accionAsignar': {
        if (!canEdit) return null;
        const avail = getEquipmentAvailability(item);
        if (avail.code === 'ASIGNADO') {
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReturnToWarehouse(item);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Devolver</span>
            </button>
          );
        }
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestAssign(item);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 rounded transition-colors"
          >
            <UserCheck className="w-3 h-3" />
            <span>Asignar</span>
          </button>
        );
      }
      case 'certificadoPdf': {
        const certs = getEquipmentCertificates(item);
        if (certs.length > 0) {
          const isDownloading = downloadingId === item.id;
          return (
            <div className="inline-flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPreviewPdf(item);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 rounded transition-colors"
                title={
                  certs.length > 1
                    ? `Ver ${certs[0].fileName} (+${certs.length - 1} en historial)`
                    : `Ver ${certs[0].fileName}`
                }
              >
                <FileText className="w-3 h-3" />
                <span>
                  {certs.length > 1 ? `Ver (${certs.length})` : 'Ver PDF'}
                </span>
              </button>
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
      }
      case 'tipo':
        return <span className="text-slate-700">{item.tipo || '—'}</span>;
      case 'unidad':
        return <span className="text-slate-600">{item.unidad || '—'}</span>;
      case 'cantidad':
        return (
          <span className="font-mono tabular-nums text-slate-800">
            {item.cantidad.toFixed(2)}
          </span>
        );
      case 'serie':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {item.serie || '—'}
          </span>
        );
      case 'marca':
        return <span className="text-slate-700">{item.marca || '—'}</span>;
      case 'modelo':
        return <span className="text-slate-700">{item.modelo || '—'}</span>;
      case 'frecuenciaCalibracion':
        return (
          <span className="text-slate-700">{item.frecuenciaCalibracion}</span>
        );
      case 'fechaCalibracion':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {formatDateDisplay(item.fechaCalibracion)}
          </span>
        );
      case 'vencimientoCalibracion':
        return (
          <span className="font-mono tabular-nums text-slate-800">
            {formatDateDisplay(item.vencimientoCalibracion)}
          </span>
        );
      case 'estadoActual': {
        const cls =
          item.estadoActual === 'VIGENTE'
            ? 'bg-emerald-50 text-emerald-800'
            : item.estadoActual === 'POR CALIBRAR'
              ? 'bg-amber-100/90 text-amber-900'
              : 'bg-red-100 text-red-900';
        return (
          <span
            className={`inline-block w-full px-2 py-1 text-xs font-semibold tracking-tight ${cls}`}
          >
            {item.estadoActual}
          </span>
        );
      }
      case 'estadoActual2': {
        const isVencido = item.estadoActual === 'VENCIDO';
        const isPorCalibrar = item.estadoActual === 'POR CALIBRAR';
        const cls = isVencido
          ? 'bg-red-50 text-red-800'
          : isPorCalibrar
            ? 'bg-amber-50 text-amber-900'
            : 'bg-emerald-50 text-emerald-800';
        return (
          <span
            className={`inline-block w-full px-2 py-1 text-xs font-medium truncate ${cls}`}
            title={item.estadoActual2}
          >
            {item.estadoActual2 || '—'}
          </span>
        );
      }
      case 'grEnvio':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {item.grEnvio || '—'}
          </span>
        );
      case 'fechaEnvio':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {formatDateDisplay(item.fechaEnvio)}
          </span>
        );
      case 'grRecepcion':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {item.grRecepcion || '—'}
          </span>
        );
      case 'fechaRecepcion':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {formatDateDisplay(item.fechaRecepcion)}
          </span>
        );
      case 'ubicacionActual': {
        const colorCls =
          item.ubicacionActual === 'OBRA' || item.ubicacionActual === 'ASIGNADO'
            ? 'text-amber-700 font-semibold'
            : isWarehouseLocation(item.ubicacionActual)
              ? 'text-emerald-700 font-semibold'
              : 'text-blue-700 font-semibold';
        return <span className={`text-xs ${colorCls}`}>{item.ubicacionActual}</span>;
      }
      case 'dni':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {item.dni || '—'}
          </span>
        );
      case 'nombreApellido':
        return (
          <span className="text-slate-800 truncate block max-w-[200px]">
            {item.nombreApellido || '—'}
          </span>
        );
      case 'cargo':
        return (
          <span className="text-slate-700 truncate block max-w-[170px]">
            {item.cargo || '—'}
          </span>
        );
      case 'area':
        return (
          <span className="text-slate-700 truncate block max-w-[170px]">
            {item.area || '—'}
          </span>
        );
      case 'fechaAsignacion':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {formatDateDisplay(item.fechaAsignacion)}
          </span>
        );
      case 'dg': {
        if (dg === null) {
          return (
            <span className="font-mono tabular-nums text-xs text-slate-400">
              Sin fecha
            </span>
          );
        }
        const cls =
          dg < 0
            ? 'text-red-700 font-semibold'
            : dg <= 30
              ? 'text-amber-700 font-semibold'
              : 'text-emerald-700 font-semibold';
        return (
          <span className={`font-mono tabular-nums ${cls}`}>
            {dg > 0 ? `+${dg}` : dg} d
          </span>
        );
      }
      case 'certificado':
        return (
          <span className="font-mono tabular-nums text-slate-700">
            {item.certificado || '—'}
          </span>
        );
      case 'contenedor':
        return (
          <span className="font-mono tabular-nums text-slate-800">
            {item.contenedor || '—'}
          </span>
        );
      case 'estante':
        return (
          <span className="font-mono tabular-nums text-slate-800">
            {item.estante || '—'}
          </span>
        );
      case 'letra':
        return (
          <span className="font-mono text-slate-800 font-medium">
            {item.letra || '—'}
          </span>
        );
      case 'columna':
        return (
          <span className="font-mono tabular-nums text-slate-800">
            {item.columna || '—'}
          </span>
        );
      default:
        return '—';
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Search + Quick Status */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) =>
                  onFiltersChange({ ...filters, search: e.target.value })
                }
                placeholder="Buscar por código SICAL, descripción, serie, DNI, responsable o guía..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 transition-colors"
              />
            </div>

            <select
              aria-label="Filtrar por estado actual"
              value={filters.estadoActual}
              onChange={(e) =>
                onFiltersChange({ ...filters, estadoActual: e.target.value })
              }
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">Estado: Todos</option>
              <option value="VIGENTE">Vigente</option>
              <option value="POR CALIBRAR">Por calibrar</option>
              <option value="VENCIDO">Vencido</option>
            </select>

            <select
              aria-label="Filtrar por disponibilidad"
              value={filters.disponibilidad}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  disponibilidad: e.target
                    .value as FilterState['disponibilidad'],
                })
              }
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">Stock: Todos</option>
              <option value="DISPONIBLE">Disponible en Almacén</option>
              <option value="SIN_STOCK">Sin stock / Asignados</option>
            </select>

            <select
              aria-label="Filtrar por ubicación actual"
              value={filters.ubicacionActual}
              onChange={(e) =>
                onFiltersChange({ ...filters, ubicacionActual: e.target.value })
              }
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="">Ubicación: Todas</option>
              {locationOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showAdvancedFilters
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filtros</span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpiar</span>
              </button>
            )}
          </div>

          {/* Export + Column Visibility Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Exportar Excel</span>
              </button>
            )}

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowColumnMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Columns3 className="w-4 h-4 text-slate-500" />
                <span>
                  Columnas ({visibleColumns.length}/{selectableColumns.length})
                </span>
              </button>

            {showColumnMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowColumnMenu(false)}
                />
                <div className="absolute right-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-lg shadow-lg z-30 p-3">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                    <span className="text-xs font-semibold text-slate-900">
                      Columnas visibles
                    </span>
                    <button
                      type="button"
                      onClick={() => setHiddenColumns(new Set())}
                      className="text-xs text-blue-700 hover:underline"
                    >
                      Mostrar todas
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
                    {selectableColumns.map((col) => {
                      const checked = !hiddenColumns.has(col.id);
                      return (
                        <label
                          key={col.id}
                          className="flex items-center gap-2 px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50 rounded cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleColumnVisibility(col.id)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span className="truncate">{col.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            </div>
          </div>
        </div>

        {/* Advanced Filter Row */}
        {showAdvancedFilters && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <select
              aria-label="Filtrar por estado actual 2"
              value={filters.estadoActual2}
              onChange={(e) =>
                onFiltersChange({ ...filters, estadoActual2: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="">Estado 2: Todos</option>
              {uniqueValues.estados2.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por marca"
              value={filters.marca}
              onChange={(e) =>
                onFiltersChange({ ...filters, marca: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="">Marca: Todas</option>
              {uniqueValues.marcas.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por frecuencia"
              value={filters.frecuencia}
              onChange={(e) =>
                onFiltersChange({ ...filters, frecuencia: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="">Frecuencia: Todas</option>
              <option value="ANUAL">ANUAL</option>
              <option value="SEMESTRAL">SEMESTRAL</option>
              <option value="TRIMESTRAL">TRIMESTRAL</option>
              <option value="MENSUAL">MENSUAL</option>
              <option value="NO APLICA">NO APLICA</option>
            </select>

            <select
              aria-label="Filtrar por área"
              value={filters.area}
              onChange={(e) =>
                onFiltersChange({ ...filters, area: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="">Área: Todas</option>
              {uniqueValues.areas.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por contenedor"
              value={filters.contenedor}
              onChange={(e) =>
                onFiltersChange({ ...filters, contenedor: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="">Contenedor: Todos</option>
              {uniqueValues.contenedores.map((v) => (
                <option key={v} value={v}>
                  Contenedor {v}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por asignación"
              value={filters.soloAsignados}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  soloAsignados: e.target.value as FilterState['soloAsignados'],
                })
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded text-slate-700 focus:outline-none focus:bg-white focus:border-blue-600"
            >
              <option value="all">Asignación: Todos</option>
              <option value="assigned">Con responsable</option>
              <option value="unassigned">Sin asignar</option>
            </select>
          </div>
        )}

        {/* Column Group Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto max-w-full">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  preset === p.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-500 tabular-nums flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>
              Mostrando <strong className="text-slate-900">{items.length}</strong>{' '}
              {items.length === 1 ? 'equipo' : 'equipos'}
            </span>
          </div>
        </div>
      </div>

      {/* Data Grid */}
      {items.length === 0 ? (
        <div className="py-16 px-6 text-center">
          <p className="text-sm font-medium text-slate-900">
            {totalCount === 0
              ? 'El inventario está vacío (0 equipos)'
              : 'No se encontraron equipos con los filtros actuales'}
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {totalCount === 0
              ? 'Registra un equipo individualmente o usa la carga masiva para pegar o importar tu tabla desde Excel.'
              : 'Ajusta los criterios de búsqueda o registra un nuevo equipo para continuar el control de calibración y almacén.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors"
              >
                Restablecer filtros
              </button>
            )}
            {canEdit && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors"
              >
                Carga Masiva / Importar
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={onCreateNew}
                className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 transition-colors"
              >
                Registrar primer equipo
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto grid-scroll">
          <table className="w-max min-w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                {visibleColumns.map((col) => {
                  const alignCls =
                    col.align === 'right'
                      ? 'text-right justify-end'
                      : col.align === 'center'
                        ? 'text-center justify-center'
                        : 'text-left justify-start';
                  const stickyCls = col.sticky
                    ? `${col.id === 'descripcion' ? 'md:sticky md:z-10 md:bg-slate-50 md:border-r md:border-slate-200' : 'sticky z-10 bg-slate-50 border-r border-slate-200'} ${col.stickyLeft}`
                    : '';
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      className={`px-2.5 py-2.5 font-semibold text-xs text-slate-700 whitespace-nowrap select-none border-r border-slate-100 last:border-r-0 ${col.minWidth} ${stickyCls}`}
                    >
                      <button
                        type="button"
                        onClick={() => col.sortKey && onSortChange(col.sortKey)}
                        className={`w-full inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors ${alignCls}`}
                      >
                        <span>{col.label}</span>
                        {renderSortIcon(col.sortKey)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => onSelectItem(item)}
                  className="group hover:bg-blue-50/40 cursor-pointer transition-colors"
                >
                  {visibleColumns.map((col) => {
                    const alignCls =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    const stickyCls = col.sticky
                      ? `${col.id === 'descripcion' ? 'md:sticky md:z-10 md:bg-white md:group-hover:bg-blue-50/40 md:border-r md:border-slate-200' : 'sticky z-10 bg-white group-hover:bg-blue-50/40 border-r border-slate-200'} ${col.stickyLeft}`
                      : '';
                    const isStatusCell =
                      col.id === 'estadoActual' ||
                      col.id === 'estadoActual2' ||
                      col.id === 'disponibilidad';
                    return (
                      <td
                        key={col.id}
                        className={`${
                          isStatusCell ? 'p-1' : 'px-2.5 py-2'
                        } whitespace-nowrap border-r border-slate-100 last:border-r-0 ${alignCls} ${stickyCls}`}
                      >
                        {renderCellContent(item, col.id)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
