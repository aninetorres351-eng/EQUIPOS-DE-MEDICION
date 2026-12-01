import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  ClipboardPaste,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { EquipmentItem, PersonnelMember } from '../types/equipment';
import {
  buildPersonnelFromGrid,
  calculateDG,
  dniMatches,
  downloadPersonnelTemplateCSV,
  formatDateDisplay,
  normalizeDni,
  ParsedPersonnelGrid,
  parsePersonnelGrid,
  PersonnelColumnMap,
} from '../utils/equipmentHelpers';
import {
  exportAssignedReportExcel,
  exportPersonnelExcel,
} from '../utils/excelExport';

interface PersonnelViewProps {
  personnel: PersonnelMember[];
  equipment: EquipmentItem[];
  onSavePerson: (
    person: PersonnelMember,
    isNew: boolean
  ) => void | Promise<boolean>;
  onDeletePerson: (id: string) => void;
  onBulkImportPersonnel: (
    members: PersonnelMember[],
    mode: 'append' | 'replace'
  ) => void;
  onRequestAssignToPerson: (person: PersonnelMember) => void;
  onSelectEquipment: (item: EquipmentItem) => void;
  onReturnToWarehouse: (item: EquipmentItem) => void;
}

interface EmptyBulkPersonRow {
  id: string;
  dni: string;
  nombreApellido: string;
  cargo: string;
  area: string;
  estado: 'ACTIVO' | 'INACTIVO';
}

const createEmptyBulkRow = (idx: number): EmptyBulkPersonRow => ({
  id: `bulk-p-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
  dni: '',
  nombreApellido: '',
  cargo: '',
  area: '',
  estado: 'ACTIVO',
});

export const PersonnelView: React.FC<PersonnelViewProps> = ({
  personnel,
  equipment,
  onSavePerson,
  onDeletePerson,
  onBulkImportPersonnel,
  onRequestAssignToPerson,
  onSelectEquipment,
  onReturnToWarehouse,
}) => {
  const [subTab, setSubTab] = useState<'directory' | 'assignments'>('directory');
  const [assignmentLayout, setAssignmentLayout] = useState<'grouped' | 'flat'>(
    'grouped'
  );
  const [assignmentSearch, setAssignmentSearch] = useState('');
  const [onlyWithEquipment, setOnlyWithEquipment] = useState(false);

  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [estadoFilter, setEstadoFilter] = useState<'ALL' | 'ACTIVO' | 'INACTIVO'>('ALL');

  // Detail modal for one worker's assigned equipment
  const [detailPerson, setDetailPerson] = useState<PersonnelMember | null>(
    null
  );

  // Single create/edit modal
  const [editingPerson, setEditingPerson] = useState<PersonnelMember | null>(
    null
  );
  const [isNewPerson, setIsNewPerson] = useState(false);

  // Bulk modal
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkTab, setBulkTab] = useState<'manual' | 'paste' | 'file'>('manual');
  const [bulkRows, setBulkRows] = useState<EmptyBulkPersonRow[]>([
    createEmptyBulkRow(1),
    createEmptyBulkRow(2),
    createEmptyBulkRow(3),
    createEmptyBulkRow(4),
    createEmptyBulkRow(5),
  ]);
  const [pasteText, setPasteText] = useState('');
  const [parsedGrid, setParsedGrid] = useState<ParsedPersonnelGrid | null>(null);
  const [colMap, setColMap] = useState<PersonnelColumnMap>({
    hasHeader: false,
    dniCol: 0,
    nombreCol: 1,
    cargoCol: 2,
    areaCol: 3,
    estadoCol: 4,
  });
  const [bulkMode, setBulkMode] = useState<'append' | 'replace'>('append');

  const parsedMembers = useMemo(() => {
    if (!parsedGrid || parsedGrid.rawRows.length === 0) return [];
    return buildPersonnelFromGrid(parsedGrid, colMap);
  }, [parsedGrid, colMap]);

  const hasShiftedColumns = useMemo(() => {
    if (personnel.length === 0) return false;
    const shiftedCount = personnel.filter(
      (p) =>
        /^\d{6,9}$/.test(p.nombreApellido.trim()) &&
        /[A-Za-zÁÉÍÓÚÑ]/.test(p.cargo)
    ).length;
    return shiftedCount >= Math.max(1, Math.floor(personnel.length * 0.25));
  }, [personnel]);

  const handleFixShiftedColumns = () => {
    const fixed = personnel.map((p) => {
      if (
        /^\d{6,9}$/.test(p.nombreApellido.trim()) &&
        /[A-Za-zÁÉÍÓÚÑ]/.test(p.cargo)
      ) {
        return {
          ...p,
          dni: p.nombreApellido.trim(),
          nombreApellido: p.cargo.trim().toUpperCase(),
          cargo: p.area.trim().toUpperCase(),
          area: '',
        };
      }
      return p;
    });
    onBulkImportPersonnel(fixed, 'replace');
  };

  const allAssignedEquipment = useMemo(
    () =>
      equipment.filter(
        (eq) => eq.dni.trim() !== '' || eq.nombreApellido.trim() !== ''
      ),
    [equipment]
  );

  const getEquipmentForPerson = (person: PersonnelMember): EquipmentItem[] => {
    const pDni = normalizeDni(person.dni);
    if (!pDni) return [];
    return allAssignedEquipment.filter((eq) => dniMatches(eq.dni, pDni));
  };

  const assignedCountByPersonId = useMemo(() => {
    const map = new Map<string, number>();
    personnel.forEach((p) => {
      const pDni = normalizeDni(p.dni);
      if (!pDni) {
        map.set(p.id, 0);
        return;
      }
      const count = allAssignedEquipment.filter((eq) =>
        dniMatches(eq.dni, pDni)
      ).length;
      map.set(p.id, count);
    });
    return map;
  }, [personnel, allAssignedEquipment]);

  const areas = useMemo(
    () => Array.from(new Set(personnel.map((p) => p.area).filter(Boolean))).sort(),
    [personnel]
  );

  const filteredPersonnel = useMemo(() => {
    const q = search.trim().toLowerCase();
    return personnel.filter((p) => {
      if (onlyWithEquipment && (assignedCountByPersonId.get(p.id) || 0) === 0) {
        return false;
      }
      if (q) {
        const match =
          p.dni.toLowerCase().includes(q) ||
          p.nombreApellido.toLowerCase().includes(q) ||
          p.cargo.toLowerCase().includes(q) ||
          p.area.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (areaFilter && p.area !== areaFilter) return false;
      if (estadoFilter !== 'ALL' && p.estado !== estadoFilter) return false;
      return true;
    });
  }, [
    personnel,
    search,
    areaFilter,
    estadoFilter,
    onlyWithEquipment,
    assignedCountByPersonId,
  ]);

  const filteredAssignedEquipment = useMemo(() => {
    const q = assignmentSearch.trim().toLowerCase();
    return allAssignedEquipment.filter((eq) => {
      if (!q) return true;
      return [
        eq.dni,
        eq.nombreApellido,
        eq.cargo,
        eq.area,
        eq.codigoSical,
        eq.descripcion,
        eq.serie,
        eq.marca,
        eq.modelo,
        eq.certificado,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [allAssignedEquipment, assignmentSearch]);

  const groupedAssignmentsByWorker = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        dni: string;
        nombreApellido: string;
        cargo: string;
        area: string;
        personObj: PersonnelMember | null;
        items: EquipmentItem[];
      }
    >();

    filteredAssignedEquipment.forEach((eq) => {
      const normDni = normalizeDni(eq.dni).replace(/^0+/, '') || normalizeDni(eq.dni);
      const matchedPerson = personnel.find((p) => dniMatches(p.dni, eq.dni));
      const key = normDni
        ? `dni:${normDni}`
        : `name:${eq.nombreApellido.trim().toUpperCase()}`;

      const existing = map.get(key);
      if (existing) {
        existing.items.push(eq);
      } else {
        map.set(key, {
          key,
          dni: matchedPerson?.dni || eq.dni,
          nombreApellido: matchedPerson?.nombreApellido || eq.nombreApellido,
          cargo: matchedPerson?.cargo || eq.cargo,
          area: matchedPerson?.area || eq.area,
          personObj: matchedPerson || null,
          items: [eq],
        });
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      (a.nombreApellido || a.dni).localeCompare(
        b.nombreApellido || b.dni,
        'es'
      )
    );
  }, [filteredAssignedEquipment, personnel]);

  const openNewPerson = () => {
    setIsNewPerson(true);
    setEditingPerson({
      id: `per-${Date.now()}`,
      dni: '',
      nombreApellido: '',
      cargo: '',
      area: '',
      estado: 'ACTIVO',
    });
  };

  const openEditPerson = (person: PersonnelMember) => {
    setIsNewPerson(false);
    setEditingPerson({ ...person });
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPerson) return;
    const saved = await onSavePerson(
      {
        ...editingPerson,
        dni: editingPerson.dni.trim(),
        nombreApellido: editingPerson.nombreApellido.trim().toUpperCase(),
        cargo: editingPerson.cargo.trim().toUpperCase(),
        area: editingPerson.area.trim().toUpperCase(),
      },
      isNewPerson
    );
    if (saved !== false) {
      setEditingPerson(null);
    }
  };

  const validManualBulk = useMemo(
    () =>
      bulkRows.filter(
        (r) => r.dni.trim() !== '' || r.nombreApellido.trim() !== ''
      ),
    [bulkRows]
  );

  const handleTextOrFileParsed = (rawText: string) => {
    const grid = parsePersonnelGrid(rawText);
    setParsedGrid(grid);
    setColMap(grid.suggestedMap);
  };

  const handleFileBulk = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleTextOrFileParsed(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmBulk = () => {
    if (bulkTab === 'manual') {
      const formatted: PersonnelMember[] = validManualBulk.map((r, i) => ({
        id: `per-m-${Date.now()}-${i}`,
        dni: r.dni.trim(),
        nombreApellido: r.nombreApellido.trim().toUpperCase(),
        cargo: r.cargo.trim().toUpperCase(),
        area: r.area.trim().toUpperCase(),
        estado: r.estado,
      }));
      if (formatted.length === 0) return;
      onBulkImportPersonnel(formatted, 'append');
    } else {
      if (parsedMembers.length === 0) return;
      onBulkImportPersonnel(parsedMembers, bulkMode);
    }
    setShowBulkModal(false);
    setPasteText('');
    setParsedGrid(null);
    setBulkRows([
      createEmptyBulkRow(1),
      createEmptyBulkRow(2),
      createEmptyBulkRow(3),
      createEmptyBulkRow(4),
      createEmptyBulkRow(5),
    ]);
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Base de Datos del Personal y Equipos a Cargo
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Carga a tus trabajadores, consulta el detalle de todos los equipos
              asignados a cada trabajador y exporta reportes de cargo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (subTab === 'assignments') {
                  void exportAssignedReportExcel(filteredAssignedEquipment);
                } else {
                  void exportPersonnelExcel(personnel, equipment);
                }
              }}
              disabled={
                subTab === 'assignments'
                  ? filteredAssignedEquipment.length === 0
                  : personnel.length === 0
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] disabled:opacity-50 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#10b981]" />
              <span>
                {subTab === 'assignments'
                  ? 'Exportar Asignaciones (.xlsx)'
                  : 'Exportar Excel'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowBulkModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-slate-400" />
              <span>Carga Masiva / Excel</span>
            </button>
            <button
              type="button"
              onClick={openNewPerson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Nuevo Trabajador</span>
            </button>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#334155]">
          <div className="inline-flex items-center gap-1 p-1 bg-[#0b1120] border border-[#334155] rounded-md">
            <button
              type="button"
              onClick={() => setSubTab('directory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === 'directory'
                  ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Directorio de Personal ({personnel.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('assignments')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === 'assignments'
                  ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>
                Equipos Asignados por Trabajador ({allAssignedEquipment.length})
              </span>
            </button>
          </div>
        </div>

        {/* Filters for Directory */}
        {subTab === 'directory' && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#334155]">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por DNI, nombre, cargo o área..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <select
              aria-label="Filtrar por área"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-md text-slate-200 focus:outline-none focus:border-[#38bdf8]"
            >
              <option value="">Área: Todas</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por estado"
              value={estadoFilter}
              onChange={(e) =>
                setEstadoFilter(e.target.value as 'ALL' | 'ACTIVO' | 'INACTIVO')
              }
              className="px-3 py-2 text-sm bg-[#0b1120] border border-[#334155] rounded-md text-slate-200 focus:outline-none focus:border-[#38bdf8]"
            >
              <option value="ALL">Estado: Todos</option>
              <option value="ACTIVO">ACTIVO</option>
              <option value="INACTIVO">INACTIVO</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] rounded-md text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithEquipment}
                onChange={(e) => setOnlyWithEquipment(e.target.checked)}
                className="rounded border-[#334155] bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
              />
              <span>Solo con equipos a cargo</span>
            </label>

            <span className="text-xs text-slate-400 ml-auto tabular-nums">
              Total:{' '}
              <strong className="text-slate-100">
                {filteredPersonnel.length}
              </strong>{' '}
              {filteredPersonnel.length === 1 ? 'trabajador' : 'trabajadores'}
            </span>
          </div>
        )}

        {/* Filters for Assignments Detail */}
        {subTab === 'assignments' && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#334155]">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={assignmentSearch}
                onChange={(e) => setAssignmentSearch(e.target.value)}
                placeholder="Buscar por DNI, trabajador, código SICAL, equipo, serie..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[#0b1120] border border-[#334155] rounded-md">
              <button
                type="button"
                onClick={() => setAssignmentLayout('grouped')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  assignmentLayout === 'grouped'
                    ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                Agrupado por Trabajador ({groupedAssignmentsByWorker.length})
              </button>
              <button
                type="button"
                onClick={() => setAssignmentLayout('flat')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  assignmentLayout === 'flat'
                    ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                Tabla Detallada ({filteredAssignedEquipment.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Shifted Columns Alert */}
      {hasShiftedColumns && (
        <div className="bg-[#f59e0b]/10 border border-[#f59e0b]/40 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0 mt-0.5" />
            <div className="text-xs text-amber-200">
              <p className="font-semibold text-amber-100">
                Columnas desplazadas detectadas en tu Base de Personal
              </p>
              <p className="mt-0.5 text-amber-200/90">
                El DNI quedó en la columna Nombre y el Nombre en Cargo, por eso
                no autocompleta al escribir el DNI. Puedes alinearlo
                automáticamente o volver a pegarlo desde Excel con el selector
                de columnas.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFixShiftedColumns}
              className="px-3 py-1.5 text-xs font-semibold bg-[#f59e0b] text-slate-950 rounded-md hover:bg-amber-400 transition-colors"
            >
              Alinear columnas ahora
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkTab('paste');
                setBulkMode('replace');
                setShowBulkModal(true);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-[#0f172a] border border-[#f59e0b]/40 text-amber-200 rounded-md hover:bg-[#1e293b] transition-colors"
            >
              Reemplazar desde Excel
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: Personnel Directory Table */}
      {subTab === 'directory' && (
        <div className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden">
          {filteredPersonnel.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm font-medium text-slate-100">
                {personnel.length === 0
                  ? 'La base de personal está vacía (0 trabajadores)'
                  : 'No hay trabajadores registrados con ese criterio'}
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Registra a tu personal manualmente o usa la carga masiva para
                pegar tu lista desde Excel o subir un archivo CSV.
              </p>
              {personnel.length === 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowBulkModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-400" />
                    <span>Carga Masiva / Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={openNewPerson}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Registrar Trabajador</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-[#0f172a] border-b border-[#334155] text-xs font-semibold text-slate-300">
                    <th className="px-4 py-2.5">DNI</th>
                    <th className="px-4 py-2.5">Nombre y Apellido</th>
                    <th className="px-4 py-2.5">Cargo</th>
                    <th className="px-4 py-2.5">Área</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5 text-right">Equipos a Cargo</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#334155]/60">
                  {filteredPersonnel.map((person) => {
                    const count = assignedCountByPersonId.get(person.id) || 0;
                    return (
                      <tr key={person.id} className="hover:bg-[#26354d]/60 transition-colors">
                        <td className="px-4 py-2.5 font-mono tabular-nums text-[#38bdf8] font-medium">
                          {person.dni}
                        </td>
                        <td className="px-4 py-2.5 text-slate-100 font-medium">
                          {person.nombreApellido}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">
                          {person.cargo || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">
                          {person.area || '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold border ${
                              person.estado === 'ACTIVO'
                                ? 'bg-[#10b981]/15 border-[#10b981]/35 text-[#10b981]'
                                : 'bg-slate-800 border-[#334155] text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                person.estado === 'ACTIVO'
                                  ? 'bg-[#10b981]'
                                  : 'bg-slate-500'
                              }`}
                            />
                            {person.estado}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {count > 0 ? (
                            <button
                              type="button"
                              onClick={() => setDetailPerson(person)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold text-[#38bdf8] bg-[#38bdf8]/15 border border-[#38bdf8]/30 hover:bg-[#38bdf8]/25 rounded transition-colors"
                              title="Ver detalle de equipos asignados"
                            >
                              <span>{count}</span>
                              <Eye className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-slate-500">0</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {count > 0 && (
                              <button
                                type="button"
                                onClick={() => setDetailPerson(person)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 hover:bg-[#334155] rounded transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Ver equipos ({count})</span>
                              </button>
                            )}
                            {person.estado === 'ACTIVO' && (
                              <button
                                type="button"
                                onClick={() => onRequestAssignToPerson(person)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[#38bdf8] hover:bg-[#38bdf8]/25 rounded transition-colors"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Asignar equipo</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditPerson(person)}
                              aria-label={`Editar a ${person.nombreApellido}`}
                              className="p-1.5 text-slate-400 hover:text-[#38bdf8] hover:bg-[#38bdf8]/15 rounded transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeletePerson(person.id)}
                              aria-label={`Eliminar a ${person.nombreApellido}`}
                              className="p-1.5 text-slate-400 hover:text-[#ef4444] hover:bg-[#ef4444]/15 rounded transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Detailed Assigned Equipment Report */}
      {subTab === 'assignments' && (
        <div className="space-y-4">
          {filteredAssignedEquipment.length === 0 ? (
            <div className="bg-[#1e293b] border border-[#334155] rounded-lg p-12 text-center">
              <p className="text-sm font-medium text-slate-100">
                No hay equipos asignados con ese filtro
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Asigna equipos desde el Inventario o desde el Directorio de
                Personal para ver aquí el detalle completo por trabajador.
              </p>
            </div>
          ) : assignmentLayout === 'grouped' ? (
            <div className="space-y-4">
              {groupedAssignmentsByWorker.map((group) => (
                <div
                  key={group.key}
                  className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-[#0f172a] border-b border-[#334155] flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#38bdf8]">
                          DNI: {group.dni || '—'}
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-sm font-semibold text-slate-100">
                          {group.nombreApellido || 'Sin nombre'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {[group.cargo, group.area].filter(Boolean).join(' · ') ||
                          'Sin cargo / área registrada'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-300 tabular-nums mr-1">
                        {group.items.length}{' '}
                        {group.items.length === 1 ? 'equipo' : 'equipos'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void exportAssignedReportExcel(group.items, {
                            workerTitle: `${group.dni ? `${group.dni} — ` : ''}${group.nombreApellido}`,
                            filenamePrefix: `cargo_${group.dni || 'trabajador'}`,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded hover:bg-[#334155] transition-colors"
                      >
                        <FileSpreadsheet className="w-3 h-3 text-[#10b981]" />
                        <span>Exportar cargo Excel</span>
                      </button>
                      {group.personObj && group.personObj.estado === 'ACTIVO' && (
                        <button
                          type="button"
                          onClick={() =>
                            group.personObj &&
                            onRequestAssignToPerson(group.personObj)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[#38bdf8] hover:bg-[#38bdf8]/25 rounded transition-colors"
                        >
                          <UserCheck className="w-3 h-3" />
                          <span>Asignar otro</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[#334155] text-xs font-semibold text-slate-300 bg-[#0b1120]">
                          <th className="px-3 py-2 text-right w-14">Ítem</th>
                          <th className="px-3 py-2">Código SICAL</th>
                          <th className="px-3 py-2">Descripción del Equipo</th>
                          <th className="px-3 py-2">Serie</th>
                          <th className="px-3 py-2">Marca / Modelo</th>
                          <th className="px-3 py-2">Calibración</th>
                          <th className="px-3 py-2">Certificado</th>
                          <th className="px-3 py-2">Ubicación</th>
                          <th className="px-3 py-2 text-right">
                            Fecha Asig.
                          </th>
                          <th className="px-3 py-2 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {group.items.map((eq) => {
                          const dg = calculateDG(eq.vencimientoCalibracion);
                          return (
                            <tr
                              key={eq.id}
                              onClick={() => onSelectEquipment(eq)}
                              className="hover:bg-[#26354d]/60 cursor-pointer transition-colors"
                            >
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                                {eq.indice}
                              </td>
                              <td className="px-3 py-2 font-mono text-[#38bdf8] font-medium whitespace-nowrap">
                                {eq.codigoSical}
                              </td>
                              <td className="px-3 py-2 text-slate-100 font-medium max-w-[260px]">
                                <div className="truncate" title={eq.descripcion}>
                                  {eq.descripcion}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                                {eq.serie || '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-400 text-xs whitespace-nowrap">
                                {[eq.marca, eq.modelo].filter(Boolean).join(' · ') ||
                                  '—'}
                              </td>
                              <td className="p-1.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${
                                    eq.estadoActual === 'VIGENTE'
                                      ? 'bg-[#10b981]/15 border-[#10b981]/35 text-[#10b981]'
                                      : eq.estadoActual === 'POR CALIBRAR'
                                        ? 'bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[#f59e0b]'
                                        : 'bg-[#ef4444]/15 border-[#ef4444]/35 text-[#ef4444]'
                                  }`}
                                >
                                  {eq.estadoActual}
                                  {dg !== null ? ` (${dg}d)` : ''}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono text-xs text-slate-300 whitespace-nowrap">
                                {eq.certificado || '—'}
                              </td>
                              <td className="px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap">
                                {eq.ubicacionActual}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                                {formatDateDisplay(eq.fechaAsignacion)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onReturnToWarehouse(eq);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#10b981]/15 border border-[#10b981]/30 text-[#10b981] hover:bg-[#10b981]/25 rounded transition-colors"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Devolver</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-[#1e293b] border border-[#334155] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-[#0f172a] border-b border-[#334155] text-xs font-semibold text-slate-300 whitespace-nowrap">
                      <th className="px-3 py-2.5">DNI</th>
                      <th className="px-3 py-2.5">Trabajador</th>
                      <th className="px-3 py-2.5">Cargo / Área</th>
                      <th className="px-3 py-2.5">Código SICAL</th>
                      <th className="px-3 py-2.5">Equipo Asignado</th>
                      <th className="px-3 py-2.5">Serie</th>
                      <th className="px-3 py-2.5">Marca / Modelo</th>
                      <th className="px-3 py-2.5">Calibración</th>
                      <th className="px-3 py-2.5">Ubicación</th>
                      <th className="px-3 py-2.5 text-right">Fecha Asig.</th>
                      <th className="px-3 py-2.5 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {filteredAssignedEquipment.map((eq) => {
                      const dg = calculateDG(eq.vencimientoCalibracion);
                      return (
                        <tr
                          key={eq.id}
                          onClick={() => onSelectEquipment(eq)}
                          className="hover:bg-[#26354d]/60 cursor-pointer transition-colors"
                        >
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                            {eq.dni || '—'}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-100 whitespace-nowrap">
                            {eq.nombreApellido || '—'}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-400 max-w-[180px] truncate">
                            {[eq.cargo, eq.area].filter(Boolean).join(' · ') ||
                              '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#38bdf8] whitespace-nowrap">
                            {eq.codigoSical}
                          </td>
                          <td className="px-3 py-2 text-slate-100 max-w-[240px] truncate">
                            {eq.descripcion}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                            {eq.serie || '—'}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-400 whitespace-nowrap">
                            {[eq.marca, eq.modelo].filter(Boolean).join(' · ') ||
                              '—'}
                          </td>
                          <td className="p-1.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${
                                eq.estadoActual === 'VIGENTE'
                                  ? 'bg-[#10b981]/15 border-[#10b981]/35 text-[#10b981]'
                                  : eq.estadoActual === 'POR CALIBRAR'
                                    ? 'bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[#f59e0b]'
                                    : 'bg-[#ef4444]/15 border-[#ef4444]/35 text-[#ef4444]'
                              }`}
                            >
                              {eq.estadoActual}
                              {dg !== null ? ` (${dg}d)` : ''}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap">
                            {eq.ubicacionActual}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                            {formatDateDisplay(eq.fechaAsignacion)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onReturnToWarehouse(eq);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#10b981]/15 border border-[#10b981]/30 text-[#10b981] hover:bg-[#10b981]/25 rounded transition-colors"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Devolver</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Worker Assigned Equipment Detail Modal */}
      {detailPerson && (() => {
        const personItems = getEquipmentForPerson(detailPerson);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
            onClick={() => setDetailPerson(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden"
              role="dialog"
              aria-modal="true"
              aria-label={`Equipos asignados a ${detailPerson.nombreApellido}`}
            >
              <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                    <span className="text-[#38bdf8]">DNI: {detailPerson.dni}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {personItems.length}{' '}
                      {personItems.length === 1
                        ? 'equipo a cargo'
                        : 'equipos a cargo'}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-100 mt-0.5">
                    {detailPerson.nombreApellido}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {[detailPerson.cargo, detailPerson.area]
                      .filter(Boolean)
                      .join(' · ') || 'Personal registrado'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={personItems.length === 0}
                    onClick={() => {
                      void exportAssignedReportExcel(personItems, {
                        workerTitle: `${detailPerson.dni} — ${detailPerson.nombreApellido}`,
                        filenamePrefix: `cargo_${detailPerson.dni}`,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] disabled:opacity-50 transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#10b981]" />
                    <span>Exportar Cargo Excel</span>
                  </button>
                  {detailPerson.estado === 'ACTIVO' && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailPerson;
                        setDetailPerson(null);
                        onRequestAssignToPerson(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 transition-colors"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Asignar otro equipo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Cerrar detalle"
                    onClick={() => setDetailPerson(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1e293b] rounded transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto">
                {personItems.length === 0 ? (
                  <div className="p-12 text-center text-xs text-slate-400">
                    Este trabajador no tiene equipos asignados actualmente.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="bg-[#0b1120] border-b border-[#334155] text-xs font-semibold text-slate-300 whitespace-nowrap">
                          <th className="px-3 py-2.5 text-right">Ítem</th>
                          <th className="px-3 py-2.5">Código SICAL</th>
                          <th className="px-3 py-2.5">
                            Descripción del Equipo
                          </th>
                          <th className="px-3 py-2.5">Serie</th>
                          <th className="px-3 py-2.5">Marca / Modelo</th>
                          <th className="px-3 py-2.5">Calibración</th>
                          <th className="px-3 py-2.5">Certificado</th>
                          <th className="px-3 py-2.5">Ubicación</th>
                          <th className="px-3 py-2.5 text-right">
                            Fecha Asig.
                          </th>
                          <th className="px-3 py-2.5">GR Envío</th>
                          <th className="px-3 py-2.5 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {personItems.map((eq) => {
                          const dg = calculateDG(eq.vencimientoCalibracion);
                          return (
                            <tr
                              key={eq.id}
                              onClick={() => {
                                setDetailPerson(null);
                                onSelectEquipment(eq);
                              }}
                              className="hover:bg-[#26354d]/60 cursor-pointer transition-colors"
                            >
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-400">
                                {eq.indice}
                              </td>
                              <td className="px-3 py-2 font-mono font-medium text-[#38bdf8] whitespace-nowrap">
                                {eq.codigoSical}
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-100 max-w-[240px]">
                                <div className="truncate" title={eq.descripcion}>
                                  {eq.descripcion}
                                </div>
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">
                                {eq.serie || '—'}
                              </td>
                              <td className="px-3 py-2 text-xs text-slate-400 whitespace-nowrap">
                                {[eq.marca, eq.modelo].filter(Boolean).join(' · ') ||
                                  '—'}
                              </td>
                              <td className="p-1.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${
                                    eq.estadoActual === 'VIGENTE'
                                      ? 'bg-[#10b981]/15 border-[#10b981]/35 text-[#10b981]'
                                      : eq.estadoActual === 'POR CALIBRAR'
                                        ? 'bg-[#f59e0b]/15 border-[#f59e0b]/35 text-[#f59e0b]'
                                        : 'bg-[#ef4444]/15 border-[#ef4444]/35 text-[#ef4444]'
                                  }`}
                                >
                                  {eq.estadoActual}
                                  {dg !== null ? ` (${dg}d)` : ''}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono text-xs text-slate-300 whitespace-nowrap">
                                {eq.certificado || '—'}
                              </td>
                              <td className="px-3 py-2 text-xs font-medium text-slate-200 whitespace-nowrap">
                                {eq.ubicacionActual}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                                {formatDateDisplay(eq.fechaAsignacion)}
                              </td>
                              <td className="px-3 py-2 font-mono text-xs text-slate-300 whitespace-nowrap">
                                {eq.grEnvio || '—'}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onReturnToWarehouse(eq);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-[#10b981]/15 border border-[#10b981]/30 text-[#10b981] hover:bg-[#10b981]/25 rounded transition-colors"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Devolver</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Single Employee Modal */}
      {editingPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                {isNewPerson
                  ? 'Registrar Nuevo Trabajador'
                  : 'Editar Datos de Personal'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPerson(null)}
                className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1e293b] rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSingle} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    DNI *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingPerson.dni}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        dni: e.target.value,
                      })
                    }
                    placeholder="Ej. 44891203"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Estado
                  </label>
                  <select
                    value={editingPerson.estado}
                    onChange={(e) =>
                      setEditingPerson({
                        ...editingPerson,
                        estado: e.target.value as 'ACTIVO' | 'INACTIVO',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                  >
                    <option value="ACTIVO">ACTIVO</option>
                    <option value="INACTIVO">INACTIVO</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nombre y Apellido *
                </label>
                <input
                  type="text"
                  required
                  value={editingPerson.nombreApellido}
                  onChange={(e) =>
                    setEditingPerson({
                      ...editingPerson,
                      nombreApellido: e.target.value,
                    })
                  }
                  placeholder="Ej. JUAN CARLOS PEREZ GOMEZ"
                  className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Cargo
                </label>
                <input
                  type="text"
                  value={editingPerson.cargo}
                  onChange={(e) =>
                    setEditingPerson({
                      ...editingPerson,
                      cargo: e.target.value,
                    })
                  }
                  placeholder="Ej. SUPERVISOR MECANICO"
                  className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Área
                </label>
                <input
                  type="text"
                  value={editingPerson.area}
                  onChange={(e) =>
                    setEditingPerson({
                      ...editingPerson,
                      area: e.target.value,
                    })
                  }
                  placeholder="Ej. CONTROL DE CALIDAD"
                  className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#334155]">
                <button
                  type="button"
                  onClick={() => setEditingPerson(null)}
                  className="px-4 py-2 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 transition-colors"
                >
                  {isNewPerson ? 'Registrar' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Personnel Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Carga Masiva de Base de Personal
                </h3>
                <p className="text-xs text-slate-400">
                  Ingresa múltiples trabajadores a la vez, pega desde Excel o
                  importa un CSV.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={downloadPersonnelTemplateCSV}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                  <span>Plantilla Personal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1e293b] rounded transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-6 py-2.5 bg-[#0b1120] border-b border-[#334155] flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-[#1e293b] border border-[#334155] rounded-md">
                <button
                  type="button"
                  onClick={() => setBulkTab('manual')}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    bulkTab === 'manual'
                      ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  Ingreso Múltiple ({validManualBulk.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBulkTab('paste')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    bulkTab === 'paste'
                      ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Pegar desde Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkTab('file')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                    bulkTab === 'file'
                      ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-slate-100'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Subir CSV</span>
                </button>
              </div>

              {bulkTab !== 'manual' && (
                <div className="flex items-center gap-4 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="bulk-person-mode"
                      checked={bulkMode === 'append'}
                      onChange={() => setBulkMode('append')}
                    />
                    <span>Agregar a la base actual</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="bulk-person-mode"
                      checked={bulkMode === 'replace'}
                      onChange={() => setBulkMode('replace')}
                    />
                    <span>Reemplazar toda la base</span>
                  </label>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {bulkTab === 'manual' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">
                      Llena DNI, Nombre y Apellido, Cargo y Área por cada
                      trabajador.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setBulkRows((prev) => [
                          ...prev,
                          createEmptyBulkRow(prev.length + 1),
                          createEmptyBulkRow(prev.length + 2),
                          createEmptyBulkRow(prev.length + 3),
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded hover:bg-sky-300 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+3 Filas</span>
                    </button>
                  </div>

                  <div className="border border-[#334155] bg-[#0f172a] rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#0b1120] border-b border-[#334155] text-slate-300 font-semibold">
                        <tr>
                          <th className="px-2 py-2 w-8"></th>
                          <th className="px-2 py-2 min-w-[110px]">DNI *</th>
                          <th className="px-2 py-2 min-w-[220px]">
                            Nombre y Apellido *
                          </th>
                          <th className="px-2 py-2 min-w-[170px]">Cargo</th>
                          <th className="px-2 py-2 min-w-[170px]">Área</th>
                          <th className="px-2 py-2 min-w-[100px]">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {bulkRows.map((row) => (
                          <tr key={row.id}>
                            <td className="px-1.5 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setBulkRows((prev) =>
                                    prev.filter((r) => r.id !== row.id)
                                  )
                                }
                                className="p-1 text-slate-400 hover:text-[#ef4444] rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.dni}
                                placeholder="44891203"
                                onChange={(e) =>
                                  setBulkRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, dni: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.nombreApellido}
                                placeholder="APELLIDOS Y NOMBRES"
                                onChange={(e) =>
                                  setBulkRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? {
                                            ...r,
                                            nombreApellido: e.target.value,
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.cargo}
                                placeholder="Ej. TECNICO"
                                onChange={(e) =>
                                  setBulkRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, cargo: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.area}
                                placeholder="Ej. OBRA / CALIDAD"
                                onChange={(e) =>
                                  setBulkRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, area: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <select
                                value={row.estado}
                                onChange={(e) =>
                                  setBulkRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? {
                                            ...r,
                                            estado: e.target.value as
                                              | 'ACTIVO'
                                              | 'INACTIVO',
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 border border-[#334155] rounded bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                              >
                                <option value="ACTIVO">ACTIVO</option>
                                <option value="INACTIVO">INACTIVO</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {bulkTab === 'paste' && (
                <div className="space-y-3">
                  <div className="text-xs text-slate-300 bg-[#0f172a] border border-[#334155] rounded p-3">
                    Copia tus filas desde Excel y pégalas aquí abajo. El
                    sistema detectará automáticamente qué columna corresponde a{' '}
                    <span className="font-mono font-semibold text-[#38bdf8]">
                      DNI · NOMBRE · CARGO · ÁREA
                    </span>{' '}
                    y podrás ajustarlo antes de guardar.
                  </div>
                  <textarea
                    rows={6}
                    value={pasteText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPasteText(val);
                      handleTextOrFileParsed(val);
                    }}
                    placeholder="44891203	CARLOS MENDOZA RUIZ	SUPERVISOR MECANICO	MONTAJE INDUSTRIAL"
                    className="w-full p-3 text-xs font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-lg focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              )}

              {bulkTab === 'file' && (
                <label className="block border-2 border-dashed border-[#334155] hover:border-[#38bdf8] bg-[#0f172a]/60 rounded-lg p-8 text-center cursor-pointer transition-colors">
                  <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                  <span className="block text-sm font-medium text-slate-100">
                    Seleccionar archivo CSV de personal
                  </span>
                  <span className="block text-xs text-slate-400 mt-1">
                    Columnas: DNI, NOMBRE Y APELLIDO, CARGO, AREA, ESTADO
                  </span>
                  <input
                    type="file"
                    accept=".csv,.txt,text/csv"
                    onChange={handleFileBulk}
                    className="hidden"
                  />
                </label>
              )}

              {bulkTab !== 'manual' && parsedGrid && parsedGrid.rawRows.length > 0 && (
                <div className="space-y-3 border border-[#334155] rounded-lg p-4 bg-[#0f172a]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      Mapeo de Columnas y Vista Previa ({parsedMembers.length}{' '}
                      trabajadores)
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={colMap.hasHeader}
                        onChange={(e) =>
                          setColMap((prev) => ({
                            ...prev,
                            hasHeader: e.target.checked,
                          }))
                        }
                        className="rounded border-[#334155] bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
                      />
                      <span>La primera fila es encabezado</span>
                    </label>
                  </div>

                  {(() => {
                    const maxCols = Math.max(
                      ...parsedGrid.rawRows.slice(0, 10).map((r) => r.length)
                    );
                    const sampleRow = parsedGrid.rawRows[colMap.hasHeader ? 1 : 0] || parsedGrid.rawRows[0] || [];
                    const colOptions = Array.from({ length: maxCols }, (_, i) => ({
                      idx: i,
                      label: `Col ${i + 1}: "${(parsedGrid.rawRows[0][i] || sampleRow[i] || '').slice(0, 18)}"`,
                    }));
                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            Columna DNI *
                          </label>
                          <select
                            value={colMap.dniCol}
                            onChange={(e) =>
                              setColMap((prev) => ({
                                ...prev,
                                dniCol: Number(e.target.value),
                              }))
                            }
                            className="w-full px-2 py-1.5 bg-[#0b1120] text-slate-100 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value={-1}>-- Ninguna --</option>
                            {colOptions.map((o) => (
                              <option key={o.idx} value={o.idx}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            Columna Nombre *
                          </label>
                          <select
                            value={colMap.nombreCol}
                            onChange={(e) =>
                              setColMap((prev) => ({
                                ...prev,
                                nombreCol: Number(e.target.value),
                              }))
                            }
                            className="w-full px-2 py-1.5 bg-[#0b1120] text-slate-100 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value={-1}>-- Ninguna --</option>
                            {colOptions.map((o) => (
                              <option key={o.idx} value={o.idx}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            Columna Cargo
                          </label>
                          <select
                            value={colMap.cargoCol}
                            onChange={(e) =>
                              setColMap((prev) => ({
                                ...prev,
                                cargoCol: Number(e.target.value),
                              }))
                            }
                            className="w-full px-2 py-1.5 bg-[#0b1120] text-slate-100 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value={-1}>-- Ninguna --</option>
                            {colOptions.map((o) => (
                              <option key={o.idx} value={o.idx}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block font-medium text-slate-300 mb-1">
                            Columna Área
                          </label>
                          <select
                            value={colMap.areaCol}
                            onChange={(e) =>
                              setColMap((prev) => ({
                                ...prev,
                                areaCol: Number(e.target.value),
                              }))
                            }
                            className="w-full px-2 py-1.5 bg-[#0b1120] text-slate-100 border border-[#334155] rounded focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value={-1}>-- Ninguna --</option>
                            {colOptions.map((o) => (
                              <option key={o.idx} value={o.idx}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })()}

                  {parsedMembers.length > 0 && (
                    <div className="bg-[#0b1120] border border-[#334155] rounded overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-[#1e293b] border-b border-[#334155] text-slate-300">
                          <tr>
                            <th className="px-2.5 py-1.5">DNI</th>
                            <th className="px-2.5 py-1.5">Nombre y Apellido</th>
                            <th className="px-2.5 py-1.5">Cargo</th>
                            <th className="px-2.5 py-1.5">Área</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#334155]/60">
                          {parsedMembers.slice(0, 5).map((m) => (
                            <tr key={m.id}>
                              <td className="px-2.5 py-1.5 font-mono text-[#38bdf8]">
                                {m.dni || '—'}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-100">
                                {m.nombreApellido || '—'}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-300">
                                {m.cargo || '—'}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-300">
                                {m.area || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-[#334155] bg-[#0f172a] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-4 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  bulkTab === 'manual'
                    ? validManualBulk.length === 0
                    : parsedMembers.length === 0
                }
                onClick={handleConfirmBulk}
                className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:bg-[#334155] disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
              >
                Guardar Personal (
                {bulkTab === 'manual'
                  ? validManualBulk.length
                  : parsedMembers.length}
                )
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
