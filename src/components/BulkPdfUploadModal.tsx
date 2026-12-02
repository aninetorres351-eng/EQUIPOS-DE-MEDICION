import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EquipmentCertificate,
  EquipmentItem,
} from '../types/equipment';
import {
  computeExpirationDate,
  inferEstado2,
  inferEstadoFromVencimiento,
  normalizeSerieKey,
  normalizeSicalKey,
} from '../utils/equipmentHelpers';
import {
  formatBytes,
  MAX_PDF_BYTES,
  readPdfFileAsBase64,
  saveCertificateBase64ToFirestore,
} from '../utils/certificateStorage';
import {
  logEquipmentAuditEvent,
  saveEquipmentToFirestore,
} from '../utils/firestoreService';

interface BulkPdfUploadModalProps {
  items: EquipmentItem[];
  allowedEmails: string[];
  currentUserUid: string;
  currentUserEmail: string;
  currentUserName: string;
  onClose: () => void;
  onCompleted?: (summary: {
    savedCount: number;
    failedCount: number;
  }) => void;
}

interface PdfMatchEntry {
  rowId: string;
  fileName: string;
  sizeBytes: number;
  base64Data: string;
  readError?: string;
  matchedBy?: 'SERIE' | 'SICAL' | 'MANUAL';
  initialBucket: 'matched' | 'review';
  issueReason?: string;
  selectedEquipmentId: string;
  omitted: boolean;
}

function normalizeTextUpper(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function toCompactAlphaNum(raw: string): string {
  return normalizeTextUpper(raw).replace(/[^A-Z0-9]/g, '');
}

function isTokenBounded(haystackUpper: string, needleUpper: string): boolean {
  const escaped = needleUpper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flex = escaped.replace(/[\s_-]+/g, '[\\s_\\-.]*');
  try {
    const regex = new RegExp(`(^|[^A-Z0-9])${flex}($|[^A-Z0-9])`, 'i');
    return regex.test(haystackUpper);
  } catch {
    return false;
  }
}

function findBestEquipmentMatchForFilename(
  fileName: string,
  equipmentList: EquipmentItem[]
): {
  equipmentId: string;
  matchedBy?: 'SERIE' | 'SICAL';
  ambiguous: boolean;
  reason?: string;
} {
  const baseName = fileName.replace(/\.pdf$/i, '');
  const upperBase = normalizeTextUpper(baseName);
  const compactFile = toCompactAlphaNum(upperBase);
  const withoutNoisePrefixes = upperBase.replace(
    /(?:^|[^A-Z0-9])(NS|NRO|SERIAL|SERIE|SICAL|CERTIFICADO|CERT|NO|N)(?=[^A-Z0-9]|$)/g,
    ' '
  );
  const compactClean = toCompactAlphaNum(withoutNoisePrefixes);

  if (!compactFile) {
    return {
      equipmentId: '',
      ambiguous: false,
      reason: 'Nombre de archivo inválido',
    };
  }

  interface ScoredCandidate {
    equipmentId: string;
    matchedBy: 'SERIE' | 'SICAL';
    score: number;
  }

  const candidates: ScoredCandidate[] = [];

  for (const eq of equipmentList) {
    let bestForEq: ScoredCandidate | null = null;

    const cleanSerie = normalizeSerieKey(eq.serie);
    const compactSerie = toCompactAlphaNum(cleanSerie);
    if (
      compactSerie.length >= 3 &&
      compactSerie !== 'SINSERIE' &&
      compactSerie !== '000' &&
      compactSerie !== '0000'
    ) {
      if (
        compactFile.includes(compactSerie) ||
        compactClean.includes(compactSerie)
      ) {
        const bounded = isTokenBounded(
          upperBase,
          normalizeTextUpper(cleanSerie)
        );
        const score = compactSerie.length * 12 + 100 + (bounded ? 60 : 0);
        bestForEq = {
          equipmentId: eq.id,
          matchedBy: 'SERIE',
          score,
        };
      }
    }

    const cleanSical = normalizeSicalKey(eq.codigoSical);
    const compactSical = toCompactAlphaNum(cleanSical);
    if (
      compactSical.length >= 3 &&
      compactSical !== 'SINCODIGO' &&
      compactSical !== '000' &&
      compactSical !== '0000'
    ) {
      if (
        compactFile.includes(compactSical) ||
        compactClean.includes(compactSical)
      ) {
        const bounded = isTokenBounded(
          upperBase,
          normalizeTextUpper(cleanSical)
        );
        const score = compactSical.length * 12 + 70 + (bounded ? 60 : 0);
        if (!bestForEq || score > bestForEq.score) {
          bestForEq = {
            equipmentId: eq.id,
            matchedBy: 'SICAL',
            score,
          };
        }
      }
    }

    if (bestForEq) {
      candidates.push(bestForEq);
    }
  }

  if (candidates.length === 0) {
    return {
      equipmentId: '',
      ambiguous: false,
      reason: 'Sin coincidencia por N° de Serie ni Código SICAL',
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  const runnerUp = candidates[1];

  if (runnerUp && runnerUp.score === top.score) {
    return {
      equipmentId: '',
      ambiguous: true,
      reason: 'Coincidencia ambigua entre múltiples equipos',
    };
  }

  return {
    equipmentId: top.equipmentId,
    matchedBy: top.matchedBy,
    ambiguous: false,
  };
}

export const BulkPdfUploadModal: React.FC<BulkPdfUploadModalProps> = ({
  items,
  allowedEmails,
  currentUserUid,
  currentUserEmail,
  currentUserName,
  onClose,
  onCompleted,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [entries, setEntries] = useState<PdfMatchEntry[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState({ current: 0, total: 0 });
  const [saveError, setSaveError] = useState('');
  const [saveResult, setSaveResult] = useState<{
    savedCount: number;
    failedCount: number;
  } | null>(null);

  const [calibrationDate, setCalibrationDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [updateCalStatus, setUpdateCalStatus] = useState(true);
  const [equipmentFilter, setEquipmentFilter] = useState('');

  const equipmentById = useMemo(() => {
    const map = new Map<string, EquipmentItem>();
    items.forEach((eq) => map.set(eq.id, eq));
    return map;
  }, [items]);

  const sortedEquipmentOptions = useMemo(() => {
    const q = equipmentFilter.trim().toLowerCase();
    return [...items]
      .filter((eq) => {
        if (!q) return true;
        return [eq.serie, eq.codigoSical, eq.descripcion, eq.marca, eq.modelo]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.indice - b.indice);
  }, [items, equipmentFilter]);

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    setLoadingFiles(true);
    setSaveError('');
    setSaveResult(null);

    const usedTargets = new Set<string>();
    entries.forEach((ent) => {
      if (ent.selectedEquipmentId && !ent.omitted && !ent.readError) {
        usedTargets.add(ent.selectedEquipmentId);
      }
    });

    const nextEntries: PdfMatchEntry[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const rowId = `pdf-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

      try {
        const parsed = await readPdfFileAsBase64(file);
        const match = findBestEquipmentMatchForFilename(parsed.fileName, items);

        if (match.equipmentId && !usedTargets.has(match.equipmentId)) {
          usedTargets.add(match.equipmentId);
          nextEntries.push({
            rowId,
            fileName: parsed.fileName,
            sizeBytes: parsed.sizeBytes,
            base64Data: parsed.base64Data,
            matchedBy: match.matchedBy,
            initialBucket: 'matched',
            selectedEquipmentId: match.equipmentId,
            omitted: false,
          });
        } else if (match.equipmentId && usedTargets.has(match.equipmentId)) {
          const dupEq = equipmentById.get(match.equipmentId);
          nextEntries.push({
            rowId,
            fileName: parsed.fileName,
            sizeBytes: parsed.sizeBytes,
            base64Data: parsed.base64Data,
            initialBucket: 'review',
            issueReason: `Duplicado: otro PDF ya emparejó con ${dupEq?.serie || dupEq?.codigoSical || 'este equipo'}`,
            selectedEquipmentId: '',
            omitted: false,
          });
        } else {
          nextEntries.push({
            rowId,
            fileName: parsed.fileName,
            sizeBytes: parsed.sizeBytes,
            base64Data: parsed.base64Data,
            initialBucket: 'review',
            issueReason: match.reason || 'Sin coincidencia encontrada',
            selectedEquipmentId: '',
            omitted: false,
          });
        }
      } catch (err) {
        nextEntries.push({
          rowId,
          fileName: file.name,
          sizeBytes: file.size,
          base64Data: '',
          readError:
            err instanceof Error
              ? err.message
              : `Error al leer el archivo (máximo ${formatBytes(MAX_PDF_BYTES)}).`,
          initialBucket: 'review',
          issueReason: 'Archivo no válido o supera 900 KB',
          selectedEquipmentId: '',
          omitted: true,
        });
      }
    }

    setEntries((prev) => [...prev, ...nextEntries]);
    setLoadingFiles(false);
  };

  const updateEntryEquipment = (rowId: string, equipmentId: string) => {
    setEntries((prev) =>
      prev.map((ent) =>
        ent.rowId === rowId
          ? {
              ...ent,
              selectedEquipmentId: equipmentId,
              matchedBy: equipmentId ? 'MANUAL' : ent.matchedBy,
              omitted: equipmentId ? false : ent.omitted,
            }
          : ent
      )
    );
  };

  const toggleOmitEntry = (rowId: string) => {
    setEntries((prev) =>
      prev.map((ent) =>
        ent.rowId === rowId ? { ...ent, omitted: !ent.omitted } : ent
      )
    );
  };

  const removeEntry = (rowId: string) => {
    setEntries((prev) => prev.filter((ent) => ent.rowId !== rowId));
  };

  const matchedRows = useMemo(
    () => entries.filter((e) => e.initialBucket === 'matched'),
    [entries]
  );
  const reviewRows = useMemo(
    () => entries.filter((e) => e.initialBucket === 'review'),
    [entries]
  );

  const readyToSaveRows = useMemo(
    () =>
      entries.filter(
        (e) =>
          !e.omitted &&
          !e.readError &&
          Boolean(e.base64Data) &&
          Boolean(e.selectedEquipmentId) &&
          equipmentById.has(e.selectedEquipmentId)
      ),
    [entries, equipmentById]
  );

  const handleSaveAll = async () => {
    if (readyToSaveRows.length === 0 || saving) return;

    setSaving(true);
    setSaveError('');
    setSaveProgress({ current: 0, total: readyToSaveRows.length });

    let savedCount = 0;
    let failedCount = 0;

    // Keep latest mutable copy per equipmentId in case multiple PDFs target the same equipment
    const workingEquipment = new Map<string, EquipmentItem>();
    items.forEach((eq) => workingEquipment.set(eq.id, eq));

    for (let i = 0; i < readyToSaveRows.length; i++) {
      const row = readyToSaveRows[i];
      setSaveProgress({ current: i + 1, total: readyToSaveRows.length });

      const currentEq = workingEquipment.get(row.selectedEquipmentId);
      if (!currentEq) {
        failedCount++;
        continue;
      }

      try {
        const savedCert = await saveCertificateBase64ToFirestore({
          equipmentId: currentEq.id,
          fileName: row.fileName,
          base64Data: row.base64Data,
          sizeBytes: row.sizeBytes,
          calibrationDate,
          uploadedBy: currentUserName || currentUserEmail,
          allowedEmails,
          uid: currentUserUid,
        });

        const existingHistory: EquipmentCertificate[] = Array.isArray(
          currentEq.certificadosHistorial
        )
          ? currentEq.certificadosHistorial
          : [];

        const nextHistory = [
          savedCert,
          ...existingHistory.filter((c) => c.id !== savedCert.id),
        ].slice(0, 50);

        let nextFechaCal = currentEq.fechaCalibracion;
        let nextVenc = currentEq.vencimientoCalibracion;
        let nextEstado = currentEq.estadoActual;
        let nextEstado2 = currentEq.estadoActual2;

        if (updateCalStatus && calibrationDate) {
          nextFechaCal = calibrationDate;
          if (currentEq.frecuenciaCalibracion !== 'NO APLICA') {
            nextVenc = computeExpirationDate(
              calibrationDate,
              currentEq.frecuenciaCalibracion
            );
            nextEstado = inferEstadoFromVencimiento(nextVenc);
            nextEstado2 = inferEstado2(nextEstado, currentEq.ubicacionActual);
          }
        }

        const updatedEq: EquipmentItem = {
          ...currentEq,
          fechaCalibracion: nextFechaCal,
          vencimientoCalibracion: nextVenc,
          estadoActual: nextEstado,
          estadoActual2: nextEstado2,
          certificadoPdfUrl: savedCert.url,
          certificadoPdfNombre: savedCert.fileName,
          certificadoPdfFecha: savedCert.calibrationDate,
          certificadosHistorial: nextHistory,
        };

        await saveEquipmentToFirestore(
          updatedEq,
          false,
          allowedEmails,
          currentUserUid
        );
        workingEquipment.set(updatedEq.id, updatedEq);

        await logEquipmentAuditEvent({
          actorUid: currentUserUid,
          actorEmail: currentUserEmail,
          actorName: currentUserName || currentUserEmail,
          action: 'CALIBRACION',
          equipmentId: updatedEq.id,
          codigoSical: updatedEq.codigoSical,
          equipmentDescription: updatedEq.descripcion,
          equipmentSerie: updatedEq.serie,
          custodianName: updatedEq.nombreApellido,
          custodianDni: updatedEq.dni,
          details: `Carga masiva PDF: certificado "${row.fileName}" adjuntado (Fecha cal.: ${
            calibrationDate || '—'
          }${
            updateCalStatus && nextVenc
              ? `, Nuevo venc.: ${nextVenc}, Estado: ${nextEstado}`
              : ''
          })`,
          allowedEmails,
        });

        savedCount++;
      } catch (err) {
        failedCount++;
        setSaveError(
          err instanceof Error
            ? `Error en "${row.fileName}": ${err.message}`
            : `No se pudo guardar "${row.fileName}".`
        );
      }
    }

    setSaving(false);
    setSaveResult({ savedCount, failedCount });
    onCompleted?.({ savedCount, failedCount });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-3 sm:p-5">
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/35 flex items-center justify-center shrink-0">
              <FileUp className="w-5 h-5 text-[#38bdf8]" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                Carga Masiva de Certificados PDF
              </h3>
              <p className="text-xs text-slate-400">
                Selecciona varios archivos PDF a la vez; el sistema los empareja
                automáticamente por N° de Serie o Código SICAL.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-[#1e293b] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Upload Zone & Calibration Settings */}
        <div className="px-6 py-4 bg-[#0b1120] border-b border-[#334155] grid grid-cols-1 lg:grid-cols-12 gap-4 items-center shrink-0">
          <div className="lg:col-span-6">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,application/pdf"
              onChange={(e) => {
                void handleSelectFiles(e);
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={loadingFiles || saving}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 border-2 border-dashed border-[#38bdf8]/45 hover:border-[#38bdf8] bg-[#0f172a] hover:bg-[#162033] rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-50"
            >
              {loadingFiles ? (
                <Loader2 className="w-5 h-5 text-[#38bdf8] animate-spin" />
              ) : (
                <Upload className="w-5 h-5 text-[#38bdf8]" />
              )}
              <span>
                {loadingFiles
                  ? 'Analizando archivos PDF...'
                  : entries.length > 0
                    ? 'Agregar más archivos PDF (.pdf)'
                    : 'Seleccionar múltiples certificados PDF (.pdf)'}
              </span>
            </button>
          </div>

          <div className="lg:col-span-6 flex flex-wrap items-center gap-4 bg-[#0f172a] border border-[#334155] rounded-xl px-4 py-2.5">
            <div className="flex items-center gap-2">
              <label
                htmlFor="bulk-pdf-cal-date"
                className="text-xs font-medium text-slate-300 whitespace-nowrap"
              >
                Fecha de Calibración:
              </label>
              <input
                id="bulk-pdf-cal-date"
                type="date"
                value={calibrationDate}
                disabled={saving}
                onChange={(e) => setCalibrationDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-md text-slate-100 focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={updateCalStatus}
                disabled={saving}
                onChange={(e) => setUpdateCalStatus(e.target.checked)}
                className="rounded border-slate-600 bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
              />
              <span>Actualizar vigencia y estado de calibración</span>
            </label>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {saveResult && (
            <div
              className={`p-4 rounded-xl border flex items-start gap-3 text-xs ${
                saveResult.failedCount === 0
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-100'
                  : 'bg-amber-950/60 border-amber-500/50 text-amber-100'
              }`}
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-sm">
                  Proceso completado: {saveResult.savedCount} certificado(s)
                  guardado(s) en Firestore
                  {saveResult.failedCount > 0
                    ? ` · ${saveResult.failedCount} con error`
                    : '.'}
                </p>
                <p className="text-slate-300">
                  Cada certificado fue adjuntado al equipo correspondiente y
                  registrado en el Historial de Movimientos.
                </p>
              </div>
            </div>
          )}

          {saveError && (
            <div className="p-3 rounded-lg bg-red-950/60 border border-red-500/45 text-xs text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{saveError}</span>
            </div>
          )}

          {entries.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-[#334155] rounded-xl bg-[#0f172a]/50 space-y-2">
              <FileText className="w-10 h-10 text-slate-500 mx-auto" />
              <p className="text-sm font-medium text-slate-200">
                Aún no has seleccionado certificados PDF
              </p>
              <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
                Ejemplo: si tu archivo se llama{' '}
                <code className="text-[#38bdf8]">
                  MEDIDOR DE PELICULA HUMEDA NS SERP05.pdf
                </code>{' '}
                o <code className="text-[#38bdf8]">CERT_8080-000-0100.pdf</code>
                , el sistema detectará el equipo por su N° de Serie o Código
                SICAL automáticamente (máximo 900 KB por archivo).
              </p>
            </div>
          ) : (
            <>
              {/* Quick search filter for manual dropdowns */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                    Emparejados: {matchedRows.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold">
                    Sin coincidencia / Duplicados: {reviewRows.length}
                  </span>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={equipmentFilter}
                    onChange={(e) => setEquipmentFilter(e.target.value)}
                    placeholder="Filtrar equipos en desplegables..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>

              {/* Section 1: Emparejados correctamente */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <h4 className="text-sm font-semibold text-emerald-300">
                    Emparejados correctamente ({matchedRows.length})
                  </h4>
                </div>

                {matchedRows.length === 0 ? (
                  <div className="p-4 text-xs text-slate-400 bg-[#0f172a] border border-[#334155] rounded-lg">
                    Ningún PDF coincidió automáticamente. Revisa la sección de
                    asignación manual abajo.
                  </div>
                ) : (
                  <div className="border border-emerald-500/30 bg-[#0f172a] rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#0b1120] border-b border-[#334155] text-slate-300">
                        <tr>
                          <th className="px-3 py-2.5 min-w-[230px]">
                            Archivo PDF
                          </th>
                          <th className="px-3 py-2.5">Coincidencia</th>
                          <th className="px-3 py-2.5 min-w-[340px]">
                            N° de Serie | Código SICAL | Descripción del equipo
                          </th>
                          <th className="px-3 py-2.5 text-right w-28">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {matchedRows.map((row) => {
                          const targetEq = equipmentById.get(
                            row.selectedEquipmentId
                          );
                          return (
                            <tr
                              key={row.rowId}
                              className={
                                row.omitted
                                  ? 'opacity-45 bg-slate-900/50'
                                  : 'hover:bg-[#1e293b]/60'
                              }
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2">
                                  <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-100 truncate max-w-[240px]">
                                      {row.fileName}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {formatBytes(row.sizeBytes)}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                  {row.matchedBy === 'SICAL'
                                    ? 'Código SICAL'
                                    : row.matchedBy === 'MANUAL'
                                      ? 'Manual'
                                      : 'N° de Serie'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                <select
                                  aria-label={`Equipo para ${row.fileName}`}
                                  value={row.selectedEquipmentId}
                                  disabled={saving}
                                  onChange={(e) =>
                                    updateEntryEquipment(
                                      row.rowId,
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-md text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                                >
                                  <option value="">
                                    -- Seleccionar equipo --
                                  </option>
                                  {targetEq &&
                                    !sortedEquipmentOptions.some(
                                      (o) => o.id === targetEq.id
                                    ) && (
                                      <option value={targetEq.id}>
                                        {targetEq.serie || 'S/N'} |{' '}
                                        {targetEq.codigoSical || 'SIN CÓDIGO'} |{' '}
                                        {targetEq.descripcion}
                                      </option>
                                    )}
                                  {sortedEquipmentOptions.map((eq) => (
                                    <option key={eq.id} value={eq.id}>
                                      {eq.serie || 'S/N'} |{' '}
                                      {eq.codigoSical || 'SIN CÓDIGO'} |{' '}
                                      {eq.descripcion}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleOmitEntry(row.rowId)}
                                    className="px-2 py-1 text-[11px] font-medium rounded border border-[#334155] bg-[#0b1120] text-slate-300 hover:text-white"
                                  >
                                    {row.omitted ? 'Incluir' : 'Omitir'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    aria-label="Quitar archivo"
                                    onClick={() => removeEntry(row.rowId)}
                                    className="p-1 text-slate-400 hover:text-red-400"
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
              </section>

              {/* Section 2: Sin coincidencia / Duplicados */}
              {reviewRows.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <h4 className="text-sm font-semibold text-amber-300">
                      Sin coincidencia / Duplicados ({reviewRows.length})
                    </h4>
                  </div>

                  <div className="border border-amber-500/35 bg-[#0f172a] rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-[#0b1120] border-b border-[#334155] text-slate-300">
                        <tr>
                          <th className="px-3 py-2.5 min-w-[230px]">
                            Archivo PDF
                          </th>
                          <th className="px-3 py-2.5 min-w-[200px]">Motivo</th>
                          <th className="px-3 py-2.5 min-w-[340px]">
                            Asignar manualmente a equipo
                          </th>
                          <th className="px-3 py-2.5 text-right w-28">
                            Acción
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {reviewRows.map((row) => (
                          <tr
                            key={row.rowId}
                            className={
                              row.omitted || row.readError
                                ? 'opacity-50 bg-slate-900/50'
                                : 'hover:bg-[#1e293b]/60'
                            }
                          >
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                <FileText
                                  className={`w-4 h-4 shrink-0 ${
                                    row.readError
                                      ? 'text-red-400'
                                      : row.selectedEquipmentId && !row.omitted
                                        ? 'text-emerald-400'
                                        : 'text-amber-400'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-100 truncate max-w-[240px]">
                                    {row.fileName}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    {formatBytes(row.sizeBytes)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {row.readError ? (
                                <span className="text-red-300">
                                  {row.readError}
                                </span>
                              ) : row.selectedEquipmentId && !row.omitted ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                  Asignado manualmente
                                </span>
                              ) : (
                                <span className="text-amber-300">
                                  {row.issueReason}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {row.readError ? (
                                <span className="text-xs text-slate-500">
                                  No disponible (archivo inválido)
                                </span>
                              ) : (
                                <select
                                  aria-label={`Asignar equipo para ${row.fileName}`}
                                  value={row.selectedEquipmentId}
                                  disabled={saving}
                                  onChange={(e) =>
                                    updateEntryEquipment(
                                      row.rowId,
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#334155] rounded-md text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                                >
                                  <option value="">
                                    -- Omitir / Seleccionar equipo --
                                  </option>
                                  {sortedEquipmentOptions.map((eq) => (
                                    <option key={eq.id} value={eq.id}>
                                      {eq.serie || 'S/N'} |{' '}
                                      {eq.codigoSical || 'SIN CÓDIGO'} |{' '}
                                      {eq.descripcion}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {!row.readError && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => toggleOmitEntry(row.rowId)}
                                    className="px-2 py-1 text-[11px] font-medium rounded border border-[#334155] bg-[#0b1120] text-slate-300 hover:text-white"
                                  >
                                    {row.omitted ? 'Incluir' : 'Omitir'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={saving}
                                  aria-label="Quitar archivo"
                                  onClick={() => removeEntry(row.rowId)}
                                  className="p-1 text-slate-400 hover:text-red-400"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-300">
            {saving ? (
              <span className="inline-flex items-center gap-2 text-[#38bdf8] font-medium">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  Guardando certificado {saveProgress.current} de{' '}
                  {saveProgress.total} en Firestore...
                </span>
              </span>
            ) : (
              <span>
                <strong className="text-white">{readyToSaveRows.length}</strong>{' '}
                certificado(s) listo(s) para guardar en Firestore.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] disabled:opacity-50 transition-colors"
            >
              {saveResult && saveResult.savedCount > 0 ? 'Cerrar' : 'Cancelar'}
            </button>
            <button
              type="button"
              disabled={readyToSaveRows.length === 0 || saving || loadingFiles}
              onClick={() => {
                void handleSaveAll();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-500 text-slate-950 rounded-md hover:bg-emerald-400 disabled:bg-[#334155] disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                Guardar todos los certificados ({readyToSaveRows.length})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
