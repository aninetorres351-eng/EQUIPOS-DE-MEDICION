import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Folder,
  LayoutGrid,
  Loader2,
  MapPin,
  RefreshCw,
  ScanBarcode,
  Search,
  Trash2,
  Undo2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { BarcodeScanRecord, EquipmentItem } from '../types/equipment';
import {
  calculateDG,
  formatDateDisplay,
  isWarehouseLocation,
} from '../utils/equipmentHelpers';
import { exportBarcodeVerificationExcel } from '../utils/excelExport';

export const SCAN_DESTINATION_OPTIONS = [
  'ALMACEN',
  'MIPAYA',
  'PUCALLPA',
  'LIMA',
  'INOPERATIVO',
] as const;

export type ScanDestinationLocation =
  (typeof SCAN_DESTINATION_OPTIONS)[number];

interface BarcodeVerificationViewProps {
  items: EquipmentItem[];
  scanHistory: BarcodeScanRecord[];
  destinationLocation: ScanDestinationLocation;
  autoUpdateLocation: boolean;
  onDestinationChange: (next: ScanDestinationLocation) => void;
  onAutoUpdateChange: (next: boolean) => void;
  onCheckExistingScan: (equipmentId: string) => Promise<BarcodeScanRecord | null>;
  onAddScan: (
    record: BarcodeScanRecord
  ) => Promise<{ created: boolean; existing?: BarcodeScanRecord }>;
  onClearHistory: () => Promise<boolean>;
  onUpdateEquipmentLocation: (
    equipment: EquipmentItem,
    newLocation: ScanDestinationLocation
  ) => Promise<{ updated: boolean; releasedFromAssignment: boolean }>;
  onVoidScan: (record: BarcodeScanRecord) => Promise<boolean>;
  onSelectEquipment: (item: EquipmentItem) => void;
}

type BannerState =
  | {
      kind: 'FOUND';
      bannerId: string;
      record: BarcodeScanRecord;
    }
  | {
      kind: 'DUPLICATE';
      bannerId: string;
      scannedCode: string;
      attemptedAtIso: string;
      firstRecord: BarcodeScanRecord;
    }
  | {
      kind: 'NOT_FOUND';
      bannerId: string;
      scannedCode: string;
      attemptedAtIso: string;
    }
  | {
      kind: 'ERROR';
      bannerId: string;
      scannedCode: string;
      attemptedAtIso: string;
      message: string;
    };

function stripSeparators(value: string): string {
  return value.replace(/[\s\-_/]+/g, '').toUpperCase();
}

function codesMatch(a: string, b: string): boolean {
  const normA = a.trim().toUpperCase();
  const normB = b.trim().toUpperCase();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const compactA = stripSeparators(normA);
  const compactB = stripSeparators(normB);
  return compactA.length >= 3 && compactA === compactB;
}

function findMatchingEquipment(
  items: EquipmentItem[],
  rawCode: string
): { matches: EquipmentItem[]; matchedBy: 'SERIE' | 'SICAL' } | null {
  const norm = rawCode.trim().toUpperCase();
  if (!norm) return null;

  // 1. Exact match by Serial Number
  const exactSerie = items.filter(
    (item) => item.serie.trim().toUpperCase() === norm
  );
  if (exactSerie.length > 0) {
    return { matches: exactSerie, matchedBy: 'SERIE' };
  }

  // 2. Exact match by SICAL Code
  const exactSical = items.filter(
    (item) => item.codigoSical.trim().toUpperCase() === norm
  );
  if (exactSical.length > 0) {
    return { matches: exactSical, matchedBy: 'SICAL' };
  }

  // 3. Fallback ignoring spaces/hyphens/slashes
  const compact = stripSeparators(norm);
  if (compact.length >= 3) {
    const compactSerie = items.filter(
      (item) =>
        item.serie.trim() !== '' && stripSeparators(item.serie) === compact
    );
    if (compactSerie.length > 0) {
      return { matches: compactSerie, matchedBy: 'SERIE' };
    }
    const compactSical = items.filter(
      (item) =>
        item.codigoSical.trim() !== '' &&
        stripSeparators(item.codigoSical) === compact
    );
    if (compactSical.length > 0) {
      return { matches: compactSical, matchedBy: 'SICAL' };
    }
  }

  return null;
}

function formatScanTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getCalibrationBadgeClasses(estado: string): string {
  if (estado === 'VIGENTE') {
    return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40';
  }
  if (estado === 'POR CALIBRAR') {
    return 'bg-amber-500/15 text-amber-300 border border-amber-500/40';
  }
  if (estado === 'VENCIDO') {
    return 'bg-red-500/15 text-red-300 border border-red-500/40';
  }
  return 'bg-slate-700/40 text-slate-300 border border-slate-600/50';
}

function getLocationBadgeClasses(ubicacion: string): string {
  const upper = ubicacion.trim().toUpperCase();
  if (upper === 'ASIGNADO' || upper === 'OBRA') {
    return 'bg-amber-500/15 text-amber-300 border border-amber-500/40';
  }
  if (upper === 'INOPERATIVO') {
    return 'bg-red-500/15 text-red-300 border border-red-500/40';
  }
  if (isWarehouseLocation(upper)) {
    return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40';
  }
  return 'bg-[#38bdf8]/15 text-sky-200 border border-[#38bdf8]/40';
}

export const BarcodeVerificationView: React.FC<
  BarcodeVerificationViewProps
> = ({
  items,
  scanHistory,
  destinationLocation,
  autoUpdateLocation,
  onDestinationChange,
  onAutoUpdateChange,
  onCheckExistingScan,
  onAddScan,
  onClearHistory,
  onUpdateEquipmentLocation,
  onVoidScan,
  onSelectEquipment,
}) => {
  const [scanInput, setScanInput] = useState('');
  const [tableSearch, setTableSearch] = useState('');
  const [tableStatusFilter, setTableStatusFilter] = useState<
    'ALL' | 'VIGENTE' | 'POR CALIBRAR' | 'VENCIDO' | 'NOT_FOUND'
  >('ALL');
  const [processing, setProcessing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [banner, setBanner] = useState<BannerState | null>(() => {
    const latest = scanHistory[0];
    if (!latest) return null;
    if (latest.status === 'FOUND') {
      return { kind: 'FOUND', bannerId: latest.id, record: latest };
    }
    return {
      kind: 'NOT_FOUND',
      bannerId: latest.id,
      scannedCode: latest.scannedCode,
      attemptedAtIso: latest.scannedAtIso,
    };
  });
  const inputRef = useRef<HTMLInputElement | null>(null);

  const focusScannerInput = () => {
    inputRef.current?.focus();
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  useEffect(() => {
    focusScannerInput();
  }, []);

  useEffect(() => {
    setBanner((prev) => {
      if (!prev) return null;
      if (prev.kind === 'FOUND') {
        const stillExists = prev.record.equipmentId
          ? scanHistory.some(
              (r) =>
                r.status === 'FOUND' &&
                r.equipmentId === prev.record.equipmentId
            )
          : scanHistory.some((r) => r.id === prev.record.id);
        return stillExists ? prev : null;
      }
      if (prev.kind === 'DUPLICATE') {
        const stillExists = prev.firstRecord.equipmentId
          ? scanHistory.some(
              (r) =>
                r.status === 'FOUND' &&
                r.equipmentId === prev.firstRecord.equipmentId
            )
          : scanHistory.some((r) => r.id === prev.firstRecord.id);
        return stillExists ? prev : null;
      }
      return prev;
    });
  }, [scanHistory]);

  const itemsById = useMemo(() => {
    const map = new Map<string, EquipmentItem>();
    items.forEach((eq) => map.set(eq.id, eq));
    return map;
  }, [items]);

  const sessionStats = useMemo(() => {
    const foundRecords = scanHistory.filter((r) => r.status === 'FOUND');
    const uniqueVerified = foundRecords.length;
    const updatedCount = foundRecords.filter((r) => r.locationUpdated).length;
    const notFound = scanHistory.length - uniqueVerified;
    return { uniqueVerified, updatedCount, notFound };
  }, [scanHistory]);

  const rowNumberById = useMemo(() => {
    const map = new Map<string, number>();
    scanHistory.forEach((rec, idx) => {
      map.set(rec.id, scanHistory.length - idx);
    });
    return map;
  }, [scanHistory]);

  const hasActiveTableFilter =
    tableSearch.trim() !== '' || tableStatusFilter !== 'ALL';

  const filteredScanHistory = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return scanHistory.filter((rec) => {
      if (tableStatusFilter === 'NOT_FOUND') {
        if (rec.status !== 'NOT_FOUND') return false;
      } else if (tableStatusFilter !== 'ALL') {
        if (rec.status !== 'FOUND' || rec.estadoActual !== tableStatusFilter) {
          return false;
        }
      }

      if (!q) return true;
      const fields = [
        rec.serie,
        rec.scannedCode,
        rec.codigoSical,
        rec.descripcion,
      ];
      return fields.some((val) => val.toLowerCase().includes(q));
    });
  }, [scanHistory, tableSearch, tableStatusFilter]);

  const handleClearTableFilter = () => {
    setTableSearch('');
    setTableStatusFilter('ALL');
  };

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = scanInput.trim();
    // Immediately clear input for continuous scanning
    setScanInput('');
    if (!cleaned || processing) {
      focusScannerInput();
      return;
    }

    const nowIso = new Date().toISOString();
    const bannerId = `banner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    // 1. Check direct duplicate in current session by scanned code / serial / SICAL
    const directDuplicate = scanHistory.find(
      (r) =>
        codesMatch(r.scannedCode, cleaned) ||
        (r.status === 'FOUND' &&
          (codesMatch(r.serie, cleaned) || codesMatch(r.codigoSical, cleaned)))
    );
    if (directDuplicate && directDuplicate.status === 'FOUND') {
      setBanner({
        kind: 'DUPLICATE',
        bannerId,
        scannedCode: cleaned,
        attemptedAtIso: nowIso,
        firstRecord: directDuplicate,
      });
      focusScannerInput();
      return;
    }

    // 2. Search across entire inventory (Inventario Maestro + Equipos Piping)
    const matchResult = findMatchingEquipment(items, cleaned);
    if (!matchResult || matchResult.matches.length === 0) {
      const notFoundRecord: BarcodeScanRecord = {
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scannedAtIso: nowIso,
        scannedCode: cleaned,
        status: 'NOT_FOUND',
        codigoSical: '',
        serie: '',
        descripcion: '',
        marca: '',
        modelo: '',
        ubicacionActual: '',
        ubicacionAnterior: '',
        ubicacionNueva: '',
        estadoActual: '',
        vencimientoCalibracion: '',
        responsable: '',
        dniResponsable: '',
      };
      // Only add unregistered code once to avoid cluttering shared session table
      const alreadyUnregistered = scanHistory.some(
        (r) => r.status === 'NOT_FOUND' && codesMatch(r.scannedCode, cleaned)
      );
      if (!alreadyUnregistered) {
        setProcessing(true);
        try {
          await onAddScan(notFoundRecord);
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'No se pudo guardar el código en la lista compartida.';
          setBanner({
            kind: 'ERROR',
            bannerId,
            scannedCode: cleaned,
            attemptedAtIso: nowIso,
            message,
          });
          setProcessing(false);
          focusScannerInput();
          return;
        } finally {
          setProcessing(false);
        }
      }
      setBanner({
        kind: 'NOT_FOUND',
        bannerId,
        scannedCode: cleaned,
        attemptedAtIso: nowIso,
      });
      focusScannerInput();
      return;
    }

    const eq = matchResult.matches[0];

    // 3. Double-check duplicate by equipmentId (covers scanning Serial first, then SICAL code)
    const duplicateById = scanHistory.find(
      (r) => r.status === 'FOUND' && r.equipmentId === eq.id
    );
    if (duplicateById) {
      setBanner({
        kind: 'DUPLICATE',
        bannerId,
        scannedCode: cleaned,
        attemptedAtIso: nowIso,
        firstRecord: duplicateById,
      });
      focusScannerInput();
      return;
    }

    // 4. First time scanned locally — double check remotely in Firestore before
    // updating equipment location so two computers cannot double-count or overwrite.
    const previousLocation = eq.ubicacionActual || 'SIN UBICACIÓN';
    const wasAssigned =
      eq.dni.trim() !== '' || eq.nombreApellido.trim() !== '';
    let newLocation = previousLocation;
    let locationUpdated = false;
    let alreadyAtDestination = false;
    let releasedFromAssignment = false;

    setProcessing(true);
    try {
      const existingRemote = await onCheckExistingScan(eq.id);
      if (existingRemote) {
        setBanner({
          kind: 'DUPLICATE',
          bannerId,
          scannedCode: cleaned,
          attemptedAtIso: nowIso,
          firstRecord: existingRemote,
        });
        return;
      }

      if (autoUpdateLocation) {
        const res = await onUpdateEquipmentLocation(eq, destinationLocation);
        newLocation = destinationLocation;
        locationUpdated = res.updated;
        alreadyAtDestination = !res.updated;
        releasedFromAssignment = res.releasedFromAssignment;
      }

      const record: BarcodeScanRecord = {
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scannedAtIso: nowIso,
        scannedCode: cleaned,
        status: 'FOUND',
        matchedBy: matchResult.matchedBy,
        equipmentId: eq.id,
        seccion: eq.seccion === 'PIPING' ? 'PIPING' : 'MASTER',
        codigoSical: eq.codigoSical,
        serie: eq.serie,
        descripcion: eq.descripcion,
        marca: eq.marca,
        modelo: eq.modelo,
        ubicacionActual: newLocation,
        ubicacionAnterior: previousLocation,
        ubicacionNueva: newLocation,
        locationUpdated,
        alreadyAtDestination,
        releasedFromAssignment,
        estadoActual: eq.estadoActual,
        vencimientoCalibracion: eq.vencimientoCalibracion,
        responsable: releasedFromAssignment ? '' : eq.nombreApellido,
        dniResponsable: releasedFromAssignment ? '' : eq.dni,
        previousResponsable: wasAssigned ? eq.nombreApellido : undefined,
        previousDni: wasAssigned ? eq.dni : undefined,
        matchCount: matchResult.matches.length,
      };

      const saveResult = await onAddScan(record);
      if (!saveResult.created && saveResult.existing) {
        setBanner({
          kind: 'DUPLICATE',
          bannerId,
          scannedCode: cleaned,
          attemptedAtIso: nowIso,
          firstRecord: saveResult.existing,
        });
        return;
      }

      setBanner({
        kind: 'FOUND',
        bannerId,
        record,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el escaneo en la base de datos.';
      setBanner({
        kind: 'ERROR',
        bannerId,
        scannedCode: cleaned,
        attemptedAtIso: nowIso,
        message,
      });
    } finally {
      setProcessing(false);
      focusScannerInput();
    }
  };

  const handleClearClick = async () => {
    if (scanHistory.length === 0) {
      setBanner(null);
      focusScannerInput();
      return;
    }
    const cleared = await onClearHistory();
    if (cleared) {
      setBanner(null);
      setScanInput('');
    }
    focusScannerInput();
  };

  const handleExportClick = async () => {
    if (scanHistory.length === 0 || exporting) return;
    setExporting(true);
    try {
      await exportBarcodeVerificationExcel(scanHistory);
    } finally {
      setExporting(false);
      focusScannerInput();
    }
  };

  const renderEquipmentCard = (
    rec: BarcodeScanRecord,
    mode: 'FOUND' | 'DUPLICATE',
    extraMeta: { scannedCode: string; attemptedAtIso: string; bannerId: string }
  ) => {
    const liveEq = rec.equipmentId ? itemsById.get(rec.equipmentId) : undefined;
    const isDuplicate = mode === 'DUPLICATE';

    const displaySection =
      liveEq?.seccion === 'PIPING' || (!liveEq && rec.seccion === 'PIPING')
        ? 'PIPING'
        : 'MASTER';
    const displayEstado = liveEq?.estadoActual || rec.estadoActual || '';
    const displayVencimiento =
      liveEq?.vencimientoCalibracion || rec.vencimientoCalibracion || '';
    const displayDg = displayVencimiento ? calculateDG(displayVencimiento) : null;
    const displayCodigoSical = liveEq?.codigoSical || rec.codigoSical || '—';
    const displaySerie = liveEq?.serie || rec.serie || '—';
    const displayDescripcion =
      liveEq?.descripcion || rec.descripcion || 'Sin descripción';
    const displayMarca = liveEq?.marca || rec.marca || '';
    const displayModelo = liveEq?.modelo || rec.modelo || '';
    const displayCurrentLocation =
      liveEq?.ubicacionActual || rec.ubicacionNueva || rec.ubicacionActual || '';
    const displayResponsable =
      liveEq?.nombreApellido ?? rec.responsable ?? '';
    const displayDni = liveEq?.dni ?? rec.dniResponsable ?? '';

    const headlineText = isDuplicate
      ? '⚠️ DENEGADO: EQUIPO YA PISTOLEADO EN ESTA SESIÓN'
      : rec.locationUpdated
        ? `✅ VERIFICADO Y UBICACIÓN ACTUALIZADA A ${rec.ubicacionNueva}`
        : rec.alreadyAtDestination
          ? `✅ VERIFICADO EN ${rec.ubicacionNueva}`
          : '✅ ENCONTRADO EN SISTEMA';

    return (
      <div
        key={extraMeta.bannerId}
        className={`relative overflow-hidden rounded-2xl border-2 p-5 sm:p-6 space-y-5 ${
          isDuplicate
            ? 'border-amber-400/85 bg-[#2a1f0b] shadow-[0_0_40px_-10px_rgba(245,158,11,0.45)]'
            : 'border-emerald-400/80 bg-[#0d1f1d] shadow-[0_0_40px_-10px_rgba(16,185,129,0.45)]'
        }`}
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-8 top-0 h-[2px] bg-gradient-to-r from-transparent to-transparent ${
            isDuplicate ? 'via-amber-400' : 'via-emerald-400'
          }`}
        />

        {/* Top Banner */}
        <div
          className={`flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b ${
            isDuplicate ? 'border-amber-500/35' : 'border-emerald-500/30'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3">
            <div
              className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
                isDuplicate
                  ? 'bg-amber-500/20 border-amber-400/60'
                  : 'bg-emerald-500/20 border-emerald-400/60'
              }`}
            >
              {isDuplicate ? (
                <AlertTriangle className="w-7 h-7 text-amber-300" />
              ) : (
                <CheckCircle2 className="w-7 h-7 text-emerald-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  className={`font-display text-lg sm:text-2xl font-bold tracking-tight ${
                    isDuplicate ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {headlineText}
                </h3>
                {!isDuplicate && rec.alreadyAtDestination && (
                  <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/40">
                    Ya estaba en esta ubicación
                  </span>
                )}
                {!isDuplicate && rec.releasedFromAssignment && (
                  <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-sky-500/15 text-sky-200 border border-sky-400/40">
                    Pasó a En stock
                  </span>
                )}
              </div>
              <p
                className={`text-xs mt-1 ${
                  isDuplicate ? 'text-amber-100/85' : 'text-emerald-100/80'
                }`}
              >
                {isDuplicate ? (
                  <>
                    Primer escaneo registrado a las{' '}
                    <strong className="text-white font-mono">
                      {formatScanTime(rec.scannedAtIso)}
                    </strong>
                    . No se modificó la base de datos ni se duplicó en el
                    conteo.
                  </>
                ) : (
                  <>
                    Lectura:{' '}
                    <span className="font-mono font-semibold text-white">
                      {extraMeta.scannedCode}
                    </span>{' '}
                    · Coincidencia por{' '}
                    <strong className="text-emerald-200">
                      {rec.matchedBy === 'SICAL'
                        ? 'Código SICAL'
                        : 'N° de Serie'}
                    </strong>{' '}
                    · {formatScanTime(rec.scannedAtIso)}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border ${
                displaySection === 'PIPING'
                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50'
                  : 'bg-[#38bdf8]/20 text-sky-200 border-[#38bdf8]/50'
              }`}
            >
              {displaySection === 'PIPING' ? (
                <Folder className="w-4 h-4" />
              ) : (
                <LayoutGrid className="w-4 h-4" />
              )}
              <span>
                {displaySection === 'PIPING'
                  ? 'Equipos Piping'
                  : 'Inventario Maestro'}
              </span>
            </span>

            {liveEq && (
              <button
                type="button"
                onClick={() => onSelectEquipment(liveEq)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0b1120] border border-slate-600 text-slate-100 hover:bg-[#1e293b] transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Ver ficha</span>
              </button>
            )}
          </div>
        </div>

        {/* Description */}
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Descripción del Equipo
          </div>
          <div className="text-lg sm:text-xl font-bold text-white leading-snug">
            {displayDescripcion}
          </div>
        </div>

        {/* Key Fields Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Location Comparison or Current Location */}
          <div className="rounded-xl bg-[#0b1120]/90 border border-[#334155] p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <MapPin className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>
                {isDuplicate ? 'Ubicación Actual' : 'Anterior → Nueva'}
              </span>
            </div>
            {isDuplicate ? (
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-bold ${getLocationBadgeClasses(
                  displayCurrentLocation
                )}`}
              >
                {displayCurrentLocation || 'SIN UBICACIÓN'}
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-600">
                  {rec.ubicacionAnterior || '—'}
                </span>
                <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-bold ${getLocationBadgeClasses(
                    rec.ubicacionNueva
                  )}`}
                >
                  {rec.ubicacionNueva || '—'}
                </span>
              </div>
            )}
            {!isDuplicate && rec.releasedFromAssignment && (
              <p className="text-[11px] text-sky-300">
                Antes asignado a:{' '}
                <strong className="text-white">
                  {rec.previousResponsable || 'Personal'}
                </strong>
              </p>
            )}
          </div>

          {/* Calibration Status */}
          <div className="rounded-xl bg-[#0b1120]/90 border border-[#334155] p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Clock className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>Estado de Calibración</span>
            </div>
            <div>
              <span
                className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-bold ${getCalibrationBadgeClasses(
                  displayEstado
                )}`}
              >
                {displayEstado || '—'}
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              Vence:{' '}
              <strong className="text-slate-200">
                {displayVencimiento
                  ? formatDateDisplay(displayVencimiento)
                  : '—'}
              </strong>
              {displayDg !== null && (
                <span
                  className={`ml-1.5 ${
                    displayDg < 0
                      ? 'text-red-400'
                      : displayDg <= 30
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }`}
                >
                  ({displayDg > 0 ? `+${displayDg}` : displayDg} d)
                </span>
              )}
            </p>
          </div>

          {/* SICAL / Serial */}
          <div className="rounded-xl bg-[#0b1120]/90 border border-[#334155] p-3.5 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Código SICAL / N° Serie
            </div>
            <div className="font-mono text-base font-bold text-[#38bdf8] tabular-nums break-all">
              {displayCodigoSical}
            </div>
            <div className="text-xs text-slate-300 font-mono tabular-nums break-all">
              Serie: <strong className="text-white">{displaySerie}</strong>
            </div>
          </div>

          {/* Brand / Model */}
          <div className="rounded-xl bg-[#0b1120]/90 border border-[#334155] p-3.5 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Marca / Modelo
            </div>
            <div className="text-sm font-semibold text-white break-words">
              {displayMarca || '—'}
            </div>
            <div className="text-xs text-slate-300 break-words">
              Modelo:{' '}
              <strong className="text-slate-100">{displayModelo || '—'}</strong>
            </div>
          </div>
        </div>

        {/* Custodian line */}
        <div className="rounded-xl bg-[#0b1120]/80 border border-[#334155] px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
          <UserCheck
            className={`w-4 h-4 shrink-0 ${
              displayResponsable ? 'text-amber-300' : 'text-emerald-400'
            }`}
          />
          <span className="font-semibold uppercase tracking-wider text-slate-400">
            Disponibilidad / Responsable:
          </span>
          {displayResponsable ? (
            <span className="text-sm font-semibold text-white">
              {displayResponsable}
              {displayDni ? (
                <span className="font-mono text-xs text-slate-300 ml-1.5">
                  (DNI: {displayDni})
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-sm font-semibold text-emerald-300">
              En stock ({displayCurrentLocation || 'ALMACEN'})
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Controls + Primary Scanner Input */}
      <div className="relative overflow-hidden rounded-2xl bg-[#1e293b] border border-[#38bdf8]/45 shadow-[0_0_32px_-12px_rgba(56,189,248,0.45)] p-5 sm:p-6 space-y-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#38bdf8]/80 to-transparent"
        />

        {/* Row 1: Warehouse Destination Selector & Auto-Update Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-[#334155]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label
              htmlFor="scan-destination-select"
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-200 whitespace-nowrap"
            >
              <MapPin className="w-4 h-4 text-[#38bdf8]" />
              <span>Ubicación de destino</span>
            </label>
            <select
              id="scan-destination-select"
              value={destinationLocation}
              onChange={(e) => {
                onDestinationChange(
                  e.target.value as ScanDestinationLocation
                );
                focusScannerInput();
              }}
              className="px-4 py-2.5 text-sm font-bold bg-[#0b1120] border border-[#38bdf8]/50 rounded-lg text-white focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/25 cursor-pointer min-w-[200px]"
            >
              {SCAN_DESTINATION_OPTIONS.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-3 cursor-pointer select-none self-start lg:self-center">
            <span className="text-sm font-medium text-slate-200">
              Actualizar ubicación automáticamente al pistolear
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoUpdateLocation}
              onClick={() => {
                onAutoUpdateChange(!autoUpdateLocation);
                focusScannerInput();
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#38bdf8]/40 ${
                autoUpdateLocation
                  ? 'bg-emerald-500 border-emerald-400'
                  : 'bg-slate-700 border-slate-500'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  autoUpdateLocation ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </label>
        </div>

        {/* Row 2: Scanner Input Box */}
        <div onClick={focusScannerInput} className="space-y-2.5 cursor-text">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Busca al instante en{' '}
              <strong className="text-slate-200">Inventario Maestro</strong> y{' '}
              <strong className="text-slate-200">Equipos Piping</strong> (
              {items.length} equipos).
              {autoUpdateLocation ? (
                <>
                  {' '}
                  Cada equipo nuevo se actualizará a{' '}
                  <strong className="text-[#38bdf8]">
                    {destinationLocation}
                  </strong>
                  .
                </>
              ) : (
                ' Modo solo lectura (no modifica ubicaciones).'
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-[#10b981] shadow-[0_0_8px_#10b981]" />
              <span>Listo para pistolear</span>
            </span>
          </div>

          <form onSubmit={(e) => void handleScanSubmit(e)} className="relative">
            <ScanBarcode
              aria-hidden="true"
              className="w-6 h-6 text-[#38bdf8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              ref={inputRef}
              type="text"
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Escanea el N° de Serie o Código SICAL con la pistola y presiona Enter..."
              aria-label="Campo de escaneo de código de barras"
              className="w-full pl-14 pr-36 py-4 text-lg sm:text-xl font-mono font-semibold bg-[#0b1120] border-2 border-[#38bdf8]/60 rounded-xl text-white placeholder:text-slate-500 placeholder:font-sans placeholder:font-normal placeholder:text-base focus:outline-none focus:border-[#38bdf8] focus:ring-4 focus:ring-[#38bdf8]/20 transition-all"
            />
            <button
              type="submit"
              disabled={processing}
              onClick={(e) => e.stopPropagation()}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 px-4 py-2.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] disabled:opacity-60 text-[#061325] text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {processing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <span>Verificar</span>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Main Result Card */}
      {!banner ? (
        <div className="rounded-2xl border border-dashed border-[#334155] bg-[#1e293b]/50 px-6 py-12 text-center">
          <ScanBarcode className="w-10 h-10 text-slate-500 mx-auto mb-3" />
          <p className="text-base font-semibold text-slate-200">
            Esperando lectura del escáner
          </p>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            El cursor permanece activo automáticamente. Apunta la pistola al
            código de barras para verificar y{' '}
            {autoUpdateLocation
              ? `actualizar su ubicación a ${destinationLocation}`
              : 'consultar su estado actual'}{' '}
            al instante.
          </p>
        </div>
      ) : banner.kind === 'FOUND' ? (
        renderEquipmentCard(banner.record, 'FOUND', {
          scannedCode: banner.record.scannedCode,
          attemptedAtIso: banner.record.scannedAtIso,
          bannerId: banner.bannerId,
        })
      ) : banner.kind === 'DUPLICATE' ? (
        renderEquipmentCard(banner.firstRecord, 'DUPLICATE', {
          scannedCode: banner.scannedCode,
          attemptedAtIso: banner.attemptedAtIso,
          bannerId: banner.bannerId,
        })
      ) : banner.kind === 'NOT_FOUND' ? (
        <div
          key={banner.bannerId}
          className="relative overflow-hidden rounded-2xl border-2 border-red-400/80 bg-[#2a1216] shadow-[0_0_40px_-10px_rgba(239,68,68,0.45)] p-6 sm:p-8"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-[2px] bg-gradient-to-r from-transparent via-red-400 to-transparent"
          />
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-red-500/20 border border-red-400/60 flex items-center justify-center shrink-0">
              <XCircle className="w-8 h-8 text-red-300" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <h3 className="font-display text-xl sm:text-2xl font-bold text-red-300 tracking-tight">
                ❌ NO REGISTRADO EN SISTEMA
              </h3>
              <p className="text-sm text-red-100/90">
                No se encontró ningún equipo con este N° de Serie ni Código
                SICAL en <strong>Inventario Maestro</strong> ni en{' '}
                <strong>Equipos Piping</strong>.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#0b1120] border border-red-400/50 font-mono text-lg font-bold text-white break-all">
                  {banner.scannedCode}
                </span>
                <span className="text-xs text-red-200/80">
                  Escaneado a las {formatScanTime(banner.attemptedAtIso)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          key={banner.bannerId}
          className="relative overflow-hidden rounded-2xl border-2 border-red-400/80 bg-[#2a1216] p-6"
        >
          <div className="flex items-start gap-3">
            <RefreshCw className="w-6 h-6 text-red-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-red-300">
                Error al actualizar ubicación en Firestore
              </h3>
              <p className="text-sm text-red-100/90">
                Código:{' '}
                <strong className="font-mono text-white">
                  {banner.scannedCode}
                </strong>{' '}
                — {banner.message}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Session Unique Equipment History */}
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl overflow-hidden shadow-lg">
        <div className="p-4 border-b border-[#334155] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-white">
              Total equipos únicos verificados:{' '}
              <span className="text-[#38bdf8] tabular-nums">
                {sessionStats.uniqueVerified}
              </span>
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>
                Ubicaciones actualizadas:{' '}
                <strong className="text-emerald-300">
                  {sessionStats.updatedCount}
                </strong>
              </span>
              <span>
                No registrados:{' '}
                <strong className="text-red-300">
                  {sessionStats.notFound}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={scanHistory.length === 0 || exporting}
              onClick={() => void handleExportClick()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 hover:bg-[#162033] hover:border-emerald-500/40 disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Exportar conteo a Excel</span>
            </button>
            <button
              type="button"
              disabled={scanHistory.length === 0}
              onClick={() => void handleClearClick()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0b1120] border border-[#334155] rounded-lg text-red-300 hover:bg-red-500/15 hover:border-red-500/40 disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpiar lista / Nueva sesión</span>
            </button>
          </div>
        </div>

        {scanHistory.length > 0 && (
          <div className="px-4 py-3 bg-[#0f172a]/70 border-b border-[#334155] flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                aria-hidden="true"
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Buscar por Serie, Código SICAL o Descripción..."
                aria-label="Buscar en la lista de equipos pistoleados"
                className="w-full pl-9 pr-8 py-2 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/20 transition-colors"
              />
              {tableSearch && (
                <button
                  type="button"
                  onClick={() => setTableSearch('')}
                  aria-label="Limpiar texto de búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={tableStatusFilter}
              onChange={(e) =>
                setTableStatusFilter(
                  e.target.value as
                    | 'ALL'
                    | 'VIGENTE'
                    | 'POR CALIBRAR'
                    | 'VENCIDO'
                    | 'NOT_FOUND'
                )
              }
              aria-label="Filtrar por estado"
              className="px-3 py-2 text-xs font-medium bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 focus:outline-none focus:border-[#38bdf8] focus:ring-2 focus:ring-[#38bdf8]/20 cursor-pointer sm:w-48"
            >
              <option value="ALL">Todos los estados</option>
              <option value="VIGENTE">Vigente</option>
              <option value="POR CALIBRAR">Por calibrar</option>
              <option value="VENCIDO">Vencido</option>
              <option value="NOT_FOUND">No registrado</option>
            </select>

            {hasActiveTableFilter && (
              <button
                type="button"
                onClick={handleClearTableFilter}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0b1120] border border-[#334155] rounded-lg text-slate-200 hover:bg-[#162033] hover:border-[#38bdf8]/50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <X className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>Limpiar filtro</span>
              </button>
            )}

            <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap sm:ml-auto">
              Mostrando{' '}
              <strong className="text-slate-200">
                {filteredScanHistory.length}
              </strong>{' '}
              de <strong className="text-slate-200">{scanHistory.length}</strong>
            </span>
          </div>
        )}

        {scanHistory.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-slate-400">
            Aún no hay equipos verificados en esta sesión. Cada lectura única
            quedará registrada aquí.
          </div>
        ) : filteredScanHistory.length === 0 ? (
          <div className="py-10 px-6 text-center space-y-2.5">
            <p className="text-xs text-slate-300 font-medium">
              No se encontraron equipos pistoleados que coincidan con el filtro
              actual.
            </p>
            <button
              type="button"
              onClick={handleClearTableFilter}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0b1120] border border-[#334155] rounded-lg text-[#38bdf8] hover:border-[#38bdf8]/60 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Limpiar filtro</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto grid-scroll">
            <table className="w-full min-w-[980px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-[#0f172a] border-b border-[#334155] text-xs font-semibold text-slate-300">
                  <th className="px-3 py-2.5 whitespace-nowrap text-right w-12">
                    N°
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap">
                    Hora de escaneo
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Serie</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">
                    Código SICAL
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Descripción</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">
                    Ubicación anterior
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap">
                    Nueva ubicación
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-center">
                    Estado
                  </th>
                  <th className="px-3 py-2.5 whitespace-nowrap text-center">
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#334155]/60">
                {filteredScanHistory.map((rec, idx) => {
                  const isFound = rec.status === 'FOUND';
                  const rowNumber =
                    rowNumberById.get(rec.id) ??
                    filteredScanHistory.length - idx;
                  const eq = rec.equipmentId
                    ? itemsById.get(rec.equipmentId)
                    : undefined;
                  return (
                    <tr
                      key={rec.id}
                      onClick={() => {
                        if (eq) onSelectEquipment(eq);
                      }}
                      className={`transition-colors ${
                        eq
                          ? 'hover:bg-[#26354d]/65 cursor-pointer'
                          : 'bg-red-500/[0.04]'
                      }`}
                    >
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-slate-400 text-right whitespace-nowrap">
                        {rowNumber}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                        {formatScanTime(rec.scannedAtIso)}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-xs font-semibold text-slate-100 whitespace-nowrap">
                        {isFound ? rec.serie || '—' : rec.scannedCode}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-xs text-[#38bdf8] font-semibold whitespace-nowrap">
                        {isFound ? rec.codigoSical || '—' : '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-200 max-w-[290px] truncate">
                        {isFound ? (
                          <span title={rec.descripcion}>
                            {rec.descripcion || 'Sin descripción'}
                          </span>
                        ) : (
                          <span className="text-red-300 font-medium">
                            No registrado en sistema
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">
                        {isFound ? (
                          <span className="text-slate-300 font-medium">
                            {rec.ubicacionAnterior || '—'}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">
                        {isFound ? (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${getLocationBadgeClasses(
                              rec.ubicacionNueva
                            )}`}
                          >
                            {rec.ubicacionNueva || '—'}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-center whitespace-nowrap">
                        {isFound ? (
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${getCalibrationBadgeClasses(
                              rec.estadoActual
                            )}`}
                          >
                            {rec.estadoActual || 'VERIFICADO'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/40">
                            NO REGISTRADO
                          </span>
                        )}
                      </td>
                      <td
                        className="px-3 py-2 text-xs text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={async () => {
                            const voided = await onVoidScan(rec);
                            if (voided) {
                              focusScannerInput();
                            }
                          }}
                          title="Anular escaneo y revertir ubicación anterior"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/40 hover:bg-red-500/25 hover:border-red-400/70 transition-colors cursor-pointer"
                        >
                          <Undo2 className="w-3 h-3" />
                          <span>Anular</span>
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
  );
};
