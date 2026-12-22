import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns3,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Filter,
  FolderInput,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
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
  isAdmin?: boolean;
  locationOptions: string[];
  filters: FilterState;
  onFiltersChange: (next: FilterState) => void;
  sortConfig: SortConfig;
  onSortChange: (key: SortConfig['key']) => void;
  onSelectItem: (item: EquipmentItem) => void;
  onCreateNew: () => void;
  onOpenImport?: () => void;
  onOpenBulkPdf?: () => void;
  onOpenExport?: () => void;
  onDeleteSelected?: (selectedItems: EquipmentItem[]) => Promise<boolean>;
  sectionMode?: 'MASTER' | 'PIPING';
  onMoveSelected?: (selectedItems: EquipmentItem[]) => Promise<boolean>;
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
    minWidth: 'min-w-[185px]',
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
    minWidth: 'min-w-[300px]',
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
  isAdmin = false,
  locationOptions,
  filters,
  onFiltersChange,
  sortConfig,
  onSortChange,
  onSelectItem,
  onCreateNew,
  onOpenImport,
  onOpenBulkPdf,
  onOpenExport,
  onDeleteSelected,
  sectionMode = 'MASTER',
  onMoveSelected,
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkMoving, setBulkMoving] = useState(false);
  const masterCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [sectionMode]);

  const visibleSelectedItems = useMemo(() => {
    return items.filter((item) => selectedIds.has(item.id));
  }, [items, selectedIds]);

  const selectedCount = visibleSelectedItems.length;
  const allVisibleSelected = items.length > 0 && selectedCount === items.length;
  const someVisibleSelected = selectedCount > 0 && selectedCount < items.length;

  useEffect(() => {
    const visibleIdSet = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (visibleIdSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [items]);

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((item) => item.id)));
    }
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDeleteSelectedClick = async () => {
    if (
      !onDeleteSelected ||
      visibleSelectedItems.length === 0 ||
      bulkDeleting ||
      bulkMoving
    ) {
      return;
    }
    setBulkDeleting(true);
    try {
      const deleted = await onDeleteSelected(visibleSelectedItems);
      if (deleted) {
        setSelectedIds(new Set());
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleMoveSelectedClick = async () => {
    if (
      !onMoveSelected ||
      visibleSelectedItems.length === 0 ||
      bulkMoving ||
      bulkDeleting
    ) {
      return;
    }
    setBulkMoving(true);
    try {
      const moved = await onMoveSelected(visibleSelectedItems);
      if (moved) {
        setSelectedIds(new Set());
      }
    } finally {
      setBulkMoving(false);
    }
  };

  const getStickyLeftClass = (colId: string): string => {
    if (colId === 'indice') return 'left-[44px]';
    if (colId === 'codigoSical') return 'left-[100px]';
    if (colId === 'descripcion') return 'md:left-[232px]';
    return '';
  };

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
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
    );
  };

  const getCalibrationBadgeVisual = (
    item: EquipmentItem,
    dg: number | null
  ): { cls: string; label: string } => {
    if (item.estadoActual === 'VENCIDO' || (dg !== null && dg < 0)) {
      return {
        cls: 'bg-red-500/15 text-red-300 border border-red-500/35',
        label: 'Vencido',
      };
    }
    if (item.estadoActual === 'POR CALIBRAR' || (dg !== null && dg <= 30)) {
      return {
        cls: 'bg-amber-500/15 text-amber-300 border border-amber-500/35',
        label: 'Por vencer',
      };
    }
    return {
      cls: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35',
      label: 'Vigente',
    };
  };

  const renderCellContent = (item: EquipmentItem, colId: string) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    const calVisual = getCalibrationBadgeVisual(item, dg);

    switch (colId) {
      case 'indice':
        return (
          <span className="font-mono tabular-nums text-slate-400 font-medium">
            {item.indice}
          </span>
        );
      case 'codigoSical':
        return (
          <span
            className="font-mono tabular-nums text-slate-100 font-semibold block w-[112px] truncate"
            title={item.codigoSical}
          >
            {item.codigoSical || '—'}
          </span>
        );
      case 'descripcion':
        return (
          <span
            className="text-slate-100 font-medium block w-[260px] truncate"
            title={item.descripcion}
          >
            {item.descripcion || 'Sin descripción'}
          </span>
        );
      case 'disponibilidad': {
        const avail = getEquipmentAvailability(item);
        const badgeConfig =
          avail.code === 'DISPONIBLE'
            ? {
                label: 'Disponible',
                pillCls:
                  'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
                dotCls: 'bg-[#10b981] shadow-[0_0_8px_#10b981]',
              }
            : avail.code === 'ASIGNADO'
              ? {
                  label: 'Sin stock (Asignado)',
                  pillCls: 'bg-red-500/15 text-red-300 border-red-500/40',
                  dotCls: 'bg-[#ef4444] shadow-[0_0_8px_#ef4444]',
                }
              : {
                  label: `En stock (${item.ubicacionActual})`,
                  pillCls:
                    'bg-[#38bdf8]/15 text-sky-200 border-[#38bdf8]/40',
                  dotCls: 'bg-[#38bdf8] shadow-[0_0_8px_#38bdf8]',
                };
        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${badgeConfig.pillCls}`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${badgeConfig.dotCls}`}
            />
            <span>{badgeConfig.label}</span>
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
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 rounded-md transition-colors"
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
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#38bdf8] hover:bg-[#38bdf8]/25 rounded-md transition-colors"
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
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 whitespace-nowrap">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#10b981] shadow-[0_0_6px_#10b981]"
                />
                <span>Con certificado</span>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPreviewPdf(item);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#38bdf8] text-[#061325] hover:bg-[#7dd3fc] rounded-md transition-colors"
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
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#0b1120] border border-[#334155] text-slate-200 hover:bg-[#1e293b] hover:border-[#38bdf8]/40 rounded-md transition-colors disabled:opacity-50"
                title={`Descargar ${certs[0].fileName}`}
                aria-label={`Descargar certificado PDF de ${item.codigoSical || item.descripcion}`}
              >
                {isDownloading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Download className="w-3 h-3 text-slate-300" />
                )}
                <span>Descargar</span>
              </button>
            </div>
          );
        }
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full bg-red-500/15 text-red-300 border border-red-500/35 whitespace-nowrap">
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-[#ef4444] shadow-[0_0_6px_#ef4444]"
            />
            <span>Sin certificado</span>
          </span>
        );
      }
      case 'tipo':
        return <span className="text-slate-300">{item.tipo || '—'}</span>;
      case 'unidad':
        return <span className="text-slate-400">{item.unidad || '—'}</span>;
      case 'cantidad':
        return (
          <span className="font-mono tabular-nums text-slate-200">
            {item.cantidad.toFixed(2)}
          </span>
        );
      case 'serie':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {item.serie || '—'}
          </span>
        );
      case 'marca':
        return <span className="text-slate-300">{item.marca || '—'}</span>;
      case 'modelo':
        return <span className="text-slate-300">{item.modelo || '—'}</span>;
      case 'frecuenciaCalibracion':
        return (
          <span className="text-slate-300">{item.frecuenciaCalibracion}</span>
        );
      case 'fechaCalibracion': {
        const formatted = formatDateDisplay(item.fechaCalibracion);
        if (formatted === '—') {
          return (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/35">
              Sin fecha
            </span>
          );
        }
        return (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-semibold tabular-nums ${calVisual.cls}`}
          >
            <span>{formatted}</span>
          </span>
        );
      }
      case 'vencimientoCalibracion': {
        const formatted = formatDateDisplay(item.vencimientoCalibracion);
        if (formatted === '—') {
          return (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/35">
              Sin fecha
            </span>
          );
        }
        return (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums whitespace-nowrap ${calVisual.cls}`}
          >
            <span className="font-mono">{formatted}</span>
            <span aria-hidden="true">·</span>
            <span>{calVisual.label}</span>
          </span>
        );
      }
      case 'estadoActual': {
        const cls =
          item.estadoActual === 'VIGENTE'
            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
            : item.estadoActual === 'POR CALIBRAR'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
              : 'bg-red-500/15 text-red-300 border border-red-500/35';
        return (
          <span
            className={`inline-block w-full px-2.5 py-1 rounded-md text-xs font-semibold tracking-tight text-center ${cls}`}
          >
            {item.estadoActual}
          </span>
        );
      }
      case 'estadoActual2': {
        const isVencido = item.estadoActual === 'VENCIDO';
        const isPorCalibrar = item.estadoActual === 'POR CALIBRAR';
        const cls = isVencido
          ? 'bg-red-500/12 text-red-300 border border-red-500/30'
          : isPorCalibrar
            ? 'bg-amber-500/12 text-amber-300 border border-amber-500/30'
            : 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/30';
        return (
          <span
            className={`inline-block w-full px-2.5 py-1 rounded-md text-xs font-medium truncate ${cls}`}
            title={item.estadoActual2}
          >
            {item.estadoActual2 || '—'}
          </span>
        );
      }
      case 'grEnvio':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {item.grEnvio || '—'}
          </span>
        );
      case 'fechaEnvio':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {formatDateDisplay(item.fechaEnvio)}
          </span>
        );
      case 'grRecepcion':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {item.grRecepcion || '—'}
          </span>
        );
      case 'fechaRecepcion':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {formatDateDisplay(item.fechaRecepcion)}
          </span>
        );
      case 'ubicacionActual': {
        const colorCls =
          item.ubicacionActual === 'OBRA' || item.ubicacionActual === 'ASIGNADO'
            ? 'text-[#f59e0b] font-semibold'
            : isWarehouseLocation(item.ubicacionActual)
              ? 'text-[#10b981] font-semibold'
              : 'text-[#38bdf8] font-semibold';
        return <span className={`text-xs ${colorCls}`}>{item.ubicacionActual}</span>;
      }
      case 'dni':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {item.dni || '—'}
          </span>
        );
      case 'nombreApellido':
        return (
          <span className="text-slate-100 truncate block max-w-[200px]">
            {item.nombreApellido || '—'}
          </span>
        );
      case 'cargo':
        return (
          <span className="text-slate-300 truncate block max-w-[170px]">
            {item.cargo || '—'}
          </span>
        );
      case 'area':
        return (
          <span className="text-slate-300 truncate block max-w-[170px]">
            {item.area || '—'}
          </span>
        );
      case 'fechaAsignacion':
        return (
          <span className="font-mono tabular-nums text-slate-300">
            {formatDateDisplay(item.fechaAsignacion)}
          </span>
        );
      case 'dg': {
        if (dg === null) {
          return (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full font-mono tabular-nums text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/35">
              Sin fecha
            </span>
          );
        }
        const cls =
          dg < 0
            ? 'text-[#ef4444] font-semibold'
            : dg <= 30
              ? 'text-[#f59e0b] font-semibold'
              : 'text-[#10b981] font-semibold';
        return (
          <span className={`font-mono tabular-nums ${cls}`}>
            {dg > 0 ? `+${dg}` : dg} d
          </span>
        );
      }
      case 'certificado': {
        if (!item.certificado) {
          return (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/35">
              Sin certificado
            </span>
          );
        }
        return (
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-full font-mono text-xs font-semibold tabular-nums ${calVisual.cls}`}
          >
            {item.certificado}
          </span>
        );
      }
      case 'contenedor':
        return (
          <span className="font-mono tabular-nums text-slate-200">
            {item.contenedor || '—'}
          </span>
        );
      case 'estante':
        return (
          <span className="font-mono tabular-nums text-slate-200">
            {item.estante || '—'}
          </span>
        );
      case 'letra':
        return (
          <span className="font-mono text-slate-200 font-medium">
            {item.letra || '—'}
          </span>
        );
      case 'columna':
        return (
          <span className="font-mono tabular-nums text-slate-200">
            {item.columna || '—'}
          </span>
        );
      default:
        return '—';
    }
  };

  return (
    <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
      {/* Toolbar */}
      <div className="p-4 border-b border-[#334155] space-y-3">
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
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/20 transition-colors"
              />
            </div>

            <select
              aria-label="Filtrar por estado actual"
              value={filters.estadoActual}
              onChange={(e) =>
                onFiltersChange({ ...filters, estadoActual: e.target.value })
              }
              className="px-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                showAdvancedFilters
                  ? 'bg-[#38bdf8]/15 text-[#38bdf8] border-[#38bdf8]/40'
                  : 'bg-[#0b1120] text-slate-200 border-[#334155] hover:bg-[#162033]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filtros</span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-300 hover:text-white hover:bg-[#0b1120] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpiar</span>
              </button>
            )}
          </div>

          {/* Bulk Move + Bulk Delete + Bulk PDF + Export + Column Visibility Toggle */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {selectedCount > 0 && onMoveSelected && (
              <button
                type="button"
                disabled={bulkMoving || bulkDeleting}
                onClick={() => void handleMoveSelectedClick()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-lg text-white disabled:opacity-60 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  sectionMode === 'PIPING'
                    ? 'bg-sky-600 border-sky-400/50 hover:bg-sky-500 active:bg-sky-700 shadow-sky-950/50'
                    : 'bg-indigo-600 border-indigo-400/50 hover:bg-indigo-500 active:bg-indigo-700 shadow-indigo-950/50'
                }`}
              >
                {sectionMode === 'PIPING' ? (
                  <>
                    <Undo2 className="w-4 h-4 shrink-0" />
                    <span>Devolver a Inventario Maestro ({selectedCount})</span>
                  </>
                ) : (
                  <>
                    <FolderInput className="w-4 h-4 shrink-0" />
                    <span>Mover a Equipos Piping ({selectedCount})</span>
                  </>
                )}
              </button>
            )}
            {selectedCount > 0 && onDeleteSelected && (
              <button
                type="button"
                disabled={bulkDeleting || bulkMoving}
                onClick={() => void handleDeleteSelectedClick()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold bg-red-600 border border-red-400/50 rounded-lg text-white hover:bg-red-500 active:bg-red-700 disabled:opacity-60 shadow-sm shadow-red-950/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Eliminar seleccionados ({selectedCount})</span>
              </button>
            )}
            {onOpenBulkPdf && (
              <button
                type="button"
                onClick={onOpenBulkPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-[#0b1120] border border-[#38bdf8]/40 rounded-lg text-[#38bdf8] hover:bg-[#38bdf8]/15 transition-colors whitespace-nowrap shrink-0"
              >
                <FileUp className="w-4 h-4" />
                <span>Carga Masiva de PDFs</span>
              </button>
            )}
            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 hover:bg-[#162033] hover:border-emerald-500/40 transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>Exportar Excel</span>
              </button>
            )}

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowColumnMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 hover:bg-[#162033] hover:border-[#38bdf8]/40 transition-colors whitespace-nowrap shrink-0"
              >
                <Columns3 className="w-4 h-4 text-slate-400" />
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
                  <div className="absolute right-0 mt-1.5 w-72 bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl z-30 p-3">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#334155]">
                      <span className="text-xs font-semibold text-white">
                        Columnas visibles
                      </span>
                      <button
                        type="button"
                        onClick={() => setHiddenColumns(new Set())}
                        className="text-xs text-[#38bdf8] hover:underline"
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
                            className="flex items-center gap-2 px-1.5 py-1 text-xs text-slate-200 hover:bg-[#0b1120]/70 rounded cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleColumnVisibility(col.id)}
                              className="rounded border-slate-600 bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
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
          <div className="pt-3 border-t border-[#334155] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <select
              aria-label="Filtrar por estado actual 2"
              value={filters.estadoActual2}
              onChange={(e) =>
                onFiltersChange({ ...filters, estadoActual2: e.target.value })
              }
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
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
              className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8]"
            >
              <option value="all">Asignación: Todos</option>
              <option value="assigned">Con responsable</option>
              <option value="unassigned">Sin asignar</option>
            </select>
          </div>
        )}

        {/* Column Group Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0b1120] border border-[#334155] rounded-lg overflow-x-auto max-w-full">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  preset === p.id
                    ? 'bg-[#1e293b] text-[#38bdf8] border border-[#38bdf8]/35 shadow-xs'
                    : 'text-slate-400 border border-transparent hover:text-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-400 tabular-nums flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#38bdf8]/80" />
            <span>
              Mostrando <strong className="text-white">{items.length}</strong>{' '}
              {items.length === 1 ? 'equipo' : 'equipos'}
            </span>
          </div>
        </div>
      </div>

      {/* Data Grid */}
      {items.length === 0 ? (
        <div className="py-16 px-6 text-center">
          <p className="text-sm font-medium text-white">
            {totalCount === 0
              ? sectionMode === 'PIPING'
                ? 'No hay equipos en Equipos Piping (0 equipos)'
                : 'El inventario está vacío (0 equipos)'
              : 'No se encontraron equipos con los filtros actuales'}
          </p>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            {totalCount === 0
              ? sectionMode === 'PIPING'
                ? 'Selecciona equipos en Inventario Maestro y pulsa «Mover a Equipos Piping (X)» para trasladarlos aquí sin alterar sus datos, certificados ni historial.'
                : 'Registra un equipo individualmente o usa la carga masiva para pegar o importar tu tabla desde Excel.'
              : 'Ajusta los criterios de búsqueda o registra un nuevo equipo para continuar el control de calibración y almacén.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#162033] transition-colors"
              >
                Restablecer filtros
              </button>
            )}
            {sectionMode === 'MASTER' && canEdit && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="px-4 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#162033] transition-colors"
              >
                Carga Masiva / Importar
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={onCreateNew}
                className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-[#061325] rounded-lg hover:bg-[#7dd3fc] transition-colors"
              >
                {sectionMode === 'PIPING'
                  ? 'Registrar equipo en Piping'
                  : 'Registrar primer equipo'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto grid-scroll">
          <table className="w-max min-w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-[#0f172a] border-b border-[#334155]">
                <th
                  scope="col"
                  className="sticky left-0 z-20 w-[44px] min-w-[44px] max-w-[44px] px-2.5 py-3 text-center bg-[#0f172a] border-r border-[#334155]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    ref={masterCheckboxRef}
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label={
                      allVisibleSelected
                        ? 'Deseleccionar todos los equipos visibles'
                        : 'Seleccionar todos los equipos visibles'
                    }
                    title={
                      allVisibleSelected
                        ? 'Deseleccionar todos los equipos visibles'
                        : 'Seleccionar todos los equipos visibles'
                    }
                    className="w-4 h-4 rounded border-slate-500 bg-[#0b1120] text-[#38bdf8] accent-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/40 cursor-pointer align-middle"
                  />
                </th>
                {visibleColumns.map((col) => {
                  const alignCls =
                    col.align === 'right'
                      ? 'text-right justify-end'
                      : col.align === 'center'
                        ? 'text-center justify-center'
                        : 'text-left justify-start';
                  const stickyCls = col.sticky
                    ? `${col.id === 'descripcion' ? 'md:sticky md:z-10 md:bg-[#0f172a] md:border-r md:border-[#334155]' : 'sticky z-10 bg-[#0f172a] border-r border-[#334155]'} ${getStickyLeftClass(col.id)}`
                    : '';
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      className={`px-2.5 py-3 font-semibold text-xs text-slate-300 whitespace-nowrap select-none border-r border-[#334155]/60 last:border-r-0 ${col.minWidth} ${stickyCls}`}
                    >
                      <button
                        type="button"
                        onClick={() => col.sortKey && onSortChange(col.sortKey)}
                        className={`w-full inline-flex items-center gap-1.5 hover:text-[#38bdf8] transition-colors ${alignCls}`}
                      >
                        <span>{col.label}</span>
                        {renderSortIcon(col.sortKey)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/60">
              {items.map((item) => {
                const isSelected = selectedIds.has(item.id);
                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectItem(item)}
                    className={`group cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#38bdf8]/[0.09] hover:bg-[#38bdf8]/[0.14]'
                        : 'hover:bg-[#26354d]/65'
                    }`}
                  >
                    <td
                      className={`sticky left-0 z-10 w-[44px] min-w-[44px] max-w-[44px] px-2.5 py-2 text-center border-r border-[#334155] ${
                        isSelected
                          ? 'bg-[#21334d] group-hover:bg-[#253a57]'
                          : 'bg-[#1e293b] group-hover:bg-[#26354d]'
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectItem(item.id)}
                        aria-label={`Seleccionar equipo ${item.codigoSical || item.descripcion || item.id}`}
                        className="w-4 h-4 rounded border-slate-500 bg-[#0b1120] text-[#38bdf8] accent-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/40 cursor-pointer align-middle"
                      />
                    </td>
                    {visibleColumns.map((col) => {
                      const alignCls =
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left';
                      const stickyBgCls = isSelected
                        ? col.id === 'descripcion'
                          ? 'md:bg-[#21334d] md:group-hover:bg-[#253a57]'
                          : 'bg-[#21334d] group-hover:bg-[#253a57]'
                        : col.id === 'descripcion'
                          ? 'md:bg-[#1e293b] md:group-hover:bg-[#26354d]'
                          : 'bg-[#1e293b] group-hover:bg-[#26354d]';
                      const stickyCls = col.sticky
                        ? `${col.id === 'descripcion' ? `md:sticky md:z-10 ${stickyBgCls} md:border-r md:border-[#334155]` : `sticky z-10 ${stickyBgCls} border-r border-[#334155]`} ${getStickyLeftClass(col.id)}`
                        : '';
                      const isStatusCell =
                        col.id === 'estadoActual' ||
                        col.id === 'estadoActual2' ||
                        col.id === 'disponibilidad';
                      return (
                        <td
                          key={col.id}
                          className={`${
                            isStatusCell ? 'px-2 py-1.5' : 'px-2.5 py-2'
                          } whitespace-nowrap border-r border-[#334155]/45 last:border-r-0 ${alignCls} ${stickyCls}`}
                        >
                          {renderCellContent(item, col.id)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
