import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileText,
  FileUp,
  Loader2,
  Search,
  Sparkles,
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
  saveCertificateBase64ToFirestore,
} from '../utils/certificateStorage';
import {
  isQuotaExceededError,
  logEquipmentAuditEvent,
  saveEquipmentToFirestore,
} from '../utils/firestoreService';
import {
  BASE64_OPTIMIZE_THRESHOLD,
  preparePdfForFirestoreUpload,
} from '../utils/pdfCompression';

const BATCH_SIZE = 5;
const MATCHED_PAGE_SIZE = 50;
const REVIEW_PAGE_SIZE = 30;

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
    oversizedCount?: number;
    compressedCount?: number;
  }) => void;
}

interface PdfMatchEntry {
  rowId: string;
  file: File | null;
  fileName: string;
  sizeBytes: number;
  needsCompression: boolean;
  readError?: string;
  matchedBy?: 'SERIE' | 'SICAL' | 'MANUAL';
  initialBucket: 'matched' | 'review';
  issueReason?: string;
  selectedEquipmentId: string;
  omitted: boolean;
  processStatus?: 'pending' | 'saved' | 'oversized' | 'failed';
  processNote?: string;
}

interface OversizedReportItem {
  fileName: string;
  originalBytes: number;
  attemptedBytes: number;
  attemptedBase64Bytes: number;
  reason: string;
}

interface FailedReportItem {
  fileName: string;
  message: string;
}

interface IndexedEquipmentKey {
  equipmentId: string;
  upperSerie: string;
  compactSerie: string;
  upperSical: string;
  compactSical: string;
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

function estimateRequiresCompression(fileSizeBytes: number): boolean {
  const estimatedBase64 = Math.ceil((fileSizeBytes * 4) / 3);
  return (
    fileSizeBytes > MAX_PDF_BYTES ||
    estimatedBase64 > BASE64_OPTIMIZE_THRESHOLD
  );
}

function findBestEquipmentMatchForFilename(
  fileName: string,
  indexedEquipment: IndexedEquipmentKey[]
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

  for (const eq of indexedEquipment) {
    let bestForEq: ScoredCandidate | null = null;

    if (
      eq.compactSerie.length >= 3 &&
      eq.compactSerie !== 'SINSERIE' &&
      eq.compactSerie !== '000' &&
      eq.compactSerie !== '0000'
    ) {
      if (
        compactFile.includes(eq.compactSerie) ||
        compactClean.includes(eq.compactSerie)
      ) {
        const bounded = isTokenBounded(upperBase, eq.upperSerie);
        const score = eq.compactSerie.length * 12 + 100 + (bounded ? 60 : 0);
        bestForEq = {
          equipmentId: eq.equipmentId,
          matchedBy: 'SERIE',
          score,
        };
      }
    }

    if (
      eq.compactSical.length >= 3 &&
      eq.compactSical !== 'SINCODIGO' &&
      eq.compactSical !== '000' &&
      eq.compactSical !== '0000'
    ) {
      if (
        compactFile.includes(eq.compactSical) ||
        compactClean.includes(eq.compactSical)
      ) {
        const bounded = isTokenBounded(upperBase, eq.upperSical);
        const score = eq.compactSical.length * 12 + 70 + (bounded ? 60 : 0);
        if (!bestForEq || score > bestForEq.score) {
          bestForEq = {
            equipmentId: eq.equipmentId,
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
  const [saveProgress, setSaveProgress] = useState({
    processed: 0,
    total: 0,
    currentBatch: 0,
    totalBatches: 0,
    savedCount: 0,
    compressedCount: 0,
    oversizedCount: 0,
    failedCount: 0,
    activeLabel: '',
  });
  const [saveError, setSaveError] = useState('');
  const [saveResult, setSaveResult] = useState<{
    savedCount: number;
    compressedCount: number;
    oversizedFiles: OversizedReportItem[];
    failedFiles: FailedReportItem[];
  } | null>(null);

  const [calibrationDate, setCalibrationDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [updateCalStatus, setUpdateCalStatus] = useState(true);
  const [equipmentFilter, setEquipmentFilter] = useState('');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [matchedPage, setMatchedPage] = useState(1);
  const [reviewPage, setReviewPage] = useState(1);
  const [copiedOversized, setCopiedOversized] = useState(false);

  const equipmentById = useMemo(() => {
    const map = new Map<string, EquipmentItem>();
    items.forEach((eq) => map.set(eq.id, eq));
    return map;
  }, [items]);

  const indexedEquipment = useMemo<IndexedEquipmentKey[]>(() => {
    return items.map((eq) => {
      const cleanSerie = normalizeSerieKey(eq.serie);
      const cleanSical = normalizeSicalKey(eq.codigoSical);
      return {
        equipmentId: eq.id,
        upperSerie: normalizeTextUpper(cleanSerie),
        compactSerie: toCompactAlphaNum(cleanSerie),
        upperSical: normalizeTextUpper(cleanSical),
        compactSical: toCompactAlphaNum(cleanSical),
      };
    });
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

    // Yield one animation frame so the loading state renders smoothly even for 500+ files
    await new Promise((resolve) => setTimeout(resolve, 0));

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
      const cleanName = file.name.trim() || `certificado-${i + 1}.pdf`;
      const isPdfMime = file.type === 'application/pdf';
      const isPdfExt = cleanName.toLowerCase().endsWith('.pdf');

      if (!isPdfMime && !isPdfExt) {
        nextEntries.push({
          rowId,
          file: null,
          fileName: cleanName,
          sizeBytes: file.size,
          needsCompression: false,
          readError: 'Formato inválido (solo se permiten archivos .pdf).',
          initialBucket: 'review',
          issueReason: 'No es un archivo PDF',
          selectedEquipmentId: '',
          omitted: true,
        });
        continue;
      }

      if (file.size <= 0) {
        nextEntries.push({
          rowId,
          file: null,
          fileName: cleanName,
          sizeBytes: 0,
          needsCompression: false,
          readError: 'El archivo PDF está vacío (0 bytes).',
          initialBucket: 'review',
          issueReason: 'Archivo vacío',
          selectedEquipmentId: '',
          omitted: true,
        });
        continue;
      }

      const needsCompression = estimateRequiresCompression(file.size);
      const match = findBestEquipmentMatchForFilename(
        cleanName,
        indexedEquipment
      );

      if (match.equipmentId && !usedTargets.has(match.equipmentId)) {
        usedTargets.add(match.equipmentId);
        nextEntries.push({
          rowId,
          file,
          fileName: cleanName,
          sizeBytes: file.size,
          needsCompression,
          matchedBy: match.matchedBy,
          initialBucket: 'matched',
          selectedEquipmentId: match.equipmentId,
          omitted: false,
          processStatus: 'pending',
        });
      } else if (match.equipmentId && usedTargets.has(match.equipmentId)) {
        const dupEq = equipmentById.get(match.equipmentId);
        nextEntries.push({
          rowId,
          file,
          fileName: cleanName,
          sizeBytes: file.size,
          needsCompression,
          initialBucket: 'review',
          issueReason: `Duplicado: otro PDF ya emparejó con ${
            dupEq?.serie || dupEq?.codigoSical || 'este equipo'
          }`,
          selectedEquipmentId: '',
          omitted: false,
          processStatus: 'pending',
        });
      } else {
        nextEntries.push({
          rowId,
          file,
          fileName: cleanName,
          sizeBytes: file.size,
          needsCompression,
          initialBucket: 'review',
          issueReason: match.reason || 'Sin coincidencia encontrada',
          selectedEquipmentId: '',
          omitted: false,
          processStatus: 'pending',
        });
      }
    }

    setEntries((prev) => [...prev, ...nextEntries]);
    setMatchedPage(1);
    setReviewPage(1);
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

  const clearAllEntries = () => {
    if (saving) return;
    setEntries([]);
    setSaveResult(null);
    setSaveError('');
    setEditingRowId(null);
    setMatchedPage(1);
    setReviewPage(1);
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
          e.processStatus !== 'saved' &&
          Boolean(e.file) &&
          Boolean(e.selectedEquipmentId) &&
          equipmentById.has(e.selectedEquipmentId)
      ),
    [entries, equipmentById]
  );

  const autoCompressCount = useMemo(
    () => readyToSaveRows.filter((e) => e.needsCompression).length,
    [readyToSaveRows]
  );

  const matchedTotalPages = Math.max(
    1,
    Math.ceil(matchedRows.length / MATCHED_PAGE_SIZE)
  );
  const safeMatchedPage = Math.min(matchedPage, matchedTotalPages);
  const pagedMatchedRows = useMemo(() => {
    const start = (safeMatchedPage - 1) * MATCHED_PAGE_SIZE;
    return matchedRows.slice(start, start + MATCHED_PAGE_SIZE);
  }, [matchedRows, safeMatchedPage]);

  const reviewTotalPages = Math.max(
    1,
    Math.ceil(reviewRows.length / REVIEW_PAGE_SIZE)
  );
  const safeReviewPage = Math.min(reviewPage, reviewTotalPages);
  const pagedReviewRows = useMemo(() => {
    const start = (safeReviewPage - 1) * REVIEW_PAGE_SIZE;
    return reviewRows.slice(start, start + REVIEW_PAGE_SIZE);
  }, [reviewRows, safeReviewPage]);

  const handleSaveAll = async () => {
    if (readyToSaveRows.length === 0 || saving) return;

    const total = readyToSaveRows.length;
    const totalBatches = Math.ceil(total / BATCH_SIZE);

    setSaving(true);
    setSaveError('');
    setSaveResult(null);
    setSaveProgress({
      processed: 0,
      total,
      currentBatch: 1,
      totalBatches,
      savedCount: 0,
      compressedCount: 0,
      oversizedCount: 0,
      failedCount: 0,
      activeLabel: 'Iniciando cola de procesamiento por lotes...',
    });

    let processed = 0;
    let savedCount = 0;
    let compressedCount = 0;
    let quotaExceeded = false;
    const oversizedFiles: OversizedReportItem[] = [];
    const failedFiles: FailedReportItem[] = [];
    const rowOutcomeMap = new Map<
      string,
      { status: 'saved' | 'oversized' | 'failed'; note: string }
    >();

    // Mutable snapshot per equipmentId so multiple PDFs for the same equipment merge cleanly
    const workingEquipment = new Map<string, EquipmentItem>();
    items.forEach((eq) => workingEquipment.set(eq.id, eq));

    type BatchPrepResult =
      | {
          kind: 'uploaded';
          row: PdfMatchEntry;
          savedCert: EquipmentCertificate;
          wasCompressed: boolean;
          originalBytes: number;
          finalBytes: number;
        }
      | {
          kind: 'oversized';
          row: PdfMatchEntry;
          oversizedItem: OversizedReportItem;
        }
      | {
          kind: 'failed';
          row: PdfMatchEntry;
          message: string;
        };

    for (let start = 0; start < total; start += BATCH_SIZE) {
      if (quotaExceeded) break;
      const currentBatch = Math.floor(start / BATCH_SIZE) + 1;
      const batch = readyToSaveRows.slice(start, start + BATCH_SIZE);

      setSaveProgress((prev) => ({
        ...prev,
        currentBatch,
        activeLabel: `Procesando lote ${currentBatch} de ${totalBatches}...`,
      }));

      // Step 1: Compress (if > 900 KB Base64) and upload certificate payloads in parallel within the batch of 5
      const batchResults: BatchPrepResult[] = await Promise.all(
        batch.map(async (row): Promise<BatchPrepResult> => {
          if (!row.file || !workingEquipment.has(row.selectedEquipmentId)) {
            processed++;
            failedFiles.push({
              fileName: row.fileName,
              message: 'Equipo o archivo no disponible.',
            });
            rowOutcomeMap.set(row.rowId, {
              status: 'failed',
              note: 'Equipo o archivo no disponible',
            });
            setSaveProgress((prev) => ({
              ...prev,
              processed,
              failedCount: failedFiles.length,
              activeLabel: row.fileName,
            }));
            return {
              kind: 'failed',
              row,
              message: 'Equipo o archivo no disponible.',
            };
          }

          try {
            const prepared = await preparePdfForFirestoreUpload(row.file);

            if (prepared.status === 'oversized') {
              const oversizedItem: OversizedReportItem = {
                fileName: prepared.fileName,
                originalBytes: prepared.originalBytes,
                attemptedBytes: prepared.attemptedBytes,
                attemptedBase64Bytes: prepared.attemptedBase64Bytes,
                reason: prepared.reason,
              };
              oversizedFiles.push(oversizedItem);
              rowOutcomeMap.set(row.rowId, {
                status: 'oversized',
                note: `Supera 1 MB (${formatBytes(
                  prepared.attemptedBase64Bytes
                )} en Base64)`,
              });
              processed++;
              setSaveProgress((prev) => ({
                ...prev,
                processed,
                oversizedCount: oversizedFiles.length,
                activeLabel: `${row.fileName} (> 1 MB)`,
              }));
              return { kind: 'oversized', row, oversizedItem };
            }

            const savedCert = await saveCertificateBase64ToFirestore({
              equipmentId: row.selectedEquipmentId,
              fileName: prepared.fileName,
              base64Data: prepared.base64Data,
              sizeBytes: prepared.sizeBytes,
              calibrationDate,
              uploadedBy: currentUserName || currentUserEmail,
              allowedEmails,
              uid: currentUserUid,
            });

            if (prepared.wasCompressed) {
              compressedCount++;
            }

            return {
              kind: 'uploaded',
              row,
              savedCert,
              wasCompressed: prepared.wasCompressed,
              originalBytes: prepared.originalBytes,
              finalBytes: prepared.sizeBytes,
            };
          } catch (err) {
            if (isQuotaExceededError(err)) {
              quotaExceeded = true;
            }
            const message = isQuotaExceededError(err)
              ? 'Límite diario de escritura de Firestore alcanzado (cuota diaria gratuita).'
              : err instanceof Error
                ? err.message
                : 'Error inesperado al procesar o subir el PDF.';
            failedFiles.push({ fileName: row.fileName, message });
            rowOutcomeMap.set(row.rowId, {
              status: 'failed',
              note: message,
            });
            processed++;
            setSaveProgress((prev) => ({
              ...prev,
              processed,
              failedCount: failedFiles.length,
              activeLabel: row.fileName,
            }));
            return { kind: 'failed', row, message };
          }
        })
      );

      // Step 2: Sequentially commit equipment metadata & audit logs for succeeded items in this batch
      for (const result of batchResults) {
        if (result.kind !== 'uploaded') continue;

        const { row, savedCert, wasCompressed, originalBytes, finalBytes } =
          result;
        const currentEq = workingEquipment.get(row.selectedEquipmentId);
        if (!currentEq) {
          failedFiles.push({
            fileName: row.fileName,
            message: 'Equipo destino no encontrado al actualizar.',
          });
          rowOutcomeMap.set(row.rowId, {
            status: 'failed',
            note: 'Equipo destino no encontrado',
          });
          processed++;
          setSaveProgress((prev) => ({
            ...prev,
            processed,
            failedCount: failedFiles.length,
          }));
          continue;
        }

        try {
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
            details: `Carga masiva PDF: certificado "${row.fileName}" adjuntado${
              wasCompressed
                ? ` (optimizado automáticamente de ${formatBytes(
                    originalBytes
                  )} a ${formatBytes(finalBytes)})`
                : ''
            } · Fecha cal.: ${calibrationDate || '—'}${
              updateCalStatus && nextVenc
                ? `, Nuevo venc.: ${nextVenc}, Estado: ${nextEstado}`
                : ''
            }`,
            allowedEmails,
          });

          savedCount++;
          rowOutcomeMap.set(row.rowId, {
            status: 'saved',
            note: wasCompressed
              ? `Guardado (optimizado: ${formatBytes(
                  originalBytes
                )} → ${formatBytes(finalBytes)})`
              : 'Guardado en Firestore',
          });
        } catch (err) {
          if (isQuotaExceededError(err)) {
            quotaExceeded = true;
          }
          const message = isQuotaExceededError(err)
            ? 'Límite diario de escritura de Firestore alcanzado (cuota diaria gratuita).'
            : err instanceof Error
              ? err.message
              : 'Error al actualizar el equipo en Firestore.';
          failedFiles.push({ fileName: row.fileName, message });
          rowOutcomeMap.set(row.rowId, {
            status: 'failed',
            note: message,
          });
        } finally {
          processed++;
          setSaveProgress((prev) => ({
            ...prev,
            processed,
            savedCount,
            compressedCount,
            failedCount: failedFiles.length,
            activeLabel: row.fileName,
          }));
        }
        if (quotaExceeded) break;
      }

      if (quotaExceeded) break;

      // Brief yield between batches so UI stays responsive over 300+ files
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    setEntries((prev) =>
      prev.map((ent) => {
        const outcome = rowOutcomeMap.get(ent.rowId);
        if (!outcome) return ent;
        return {
          ...ent,
          processStatus: outcome.status,
          processNote: outcome.note,
        };
      })
    );

    if (quotaExceeded) {
      setSaveError(
        'Se alcanzó el límite diario gratuito de escritura en Firestore (Free daily write units per project). El proceso se detuvo automáticamente para evitar bloqueos; la cuota se restablece a la medianoche (hora del Pacífico). Detalles de base de datos: https://console.firebase.google.com/project/sepcon-equipos/firestore/databases/ai-studio-controldeequipos-dbc556f0-bf60-4af9-ae06-032723540be4/data?openUpgradeDialog=true'
      );
    } else if (failedFiles.length > 0) {
      setSaveError(
        `${failedFiles.length} archivo(s) presentaron error de lectura o red. Los demás certificados se procesaron normalmente.`
      );
    }

    setSaving(false);
    setSaveResult({
      savedCount,
      compressedCount,
      oversizedFiles,
      failedFiles,
    });
    onCompleted?.({
      savedCount,
      failedCount: failedFiles.length,
      oversizedCount: oversizedFiles.length,
      compressedCount,
    });
  };

  const handleCopyOversizedList = async () => {
    if (!saveResult || saveResult.oversizedFiles.length === 0) return;
    const text = saveResult.oversizedFiles
      .map(
        (f, idx) =>
          `${idx + 1}. ${f.fileName} (Original: ${formatBytes(
            f.originalBytes
          )}, Tras intento: ${formatBytes(f.attemptedBytes)} / ${formatBytes(
            f.attemptedBase64Bytes
          )} Base64)`
      )
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedOversized(true);
      window.setTimeout(() => setCopiedOversized(false), 2500);
    } catch {
      // Fallback ignored if clipboard permissions are blocked
    }
  };

  const handleDownloadOversizedReport = () => {
    if (!saveResult || saveResult.oversizedFiles.length === 0) return;
    const lines = [
      'ARCHIVOS QUE SUPERAN 1 MB Y REQUIEREN COMPRESION EXTERNA',
      `Fecha: ${new Date().toLocaleString()}`,
      `Total pendientes: ${saveResult.oversizedFiles.length}`,
      '------------------------------------------------------------',
      ...saveResult.oversizedFiles.map(
        (f, idx) =>
          `${idx + 1}. ${f.fileName} | Original: ${formatBytes(
            f.originalBytes
          )} | Post-optimizacion: ${formatBytes(
            f.attemptedBytes
          )} (${formatBytes(f.attemptedBase64Bytes)} Base64)`
      ),
    ];
    const blob = new Blob([lines.join('\n')], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `PDF_PENDIENTES_COMPRESION_${new Date()
      .toISOString()
      .slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const progressPercent =
    saveProgress.total > 0
      ? Math.min(
          100,
          Math.round((saveProgress.processed / saveProgress.total) * 100)
        )
      : 0;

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
                Selecciona cientos de PDFs sin límite de cantidad: empareja por
                N° de Serie o SICAL, optimiza archivos &gt; 900 KB y guarda en
                lotes de 5 en 5.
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
                  ? 'Indexando archivos PDF...'
                  : entries.length > 0
                    ? `Agregar más archivos PDF (${entries.length} cargados)`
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
          {/* Real-time batch progress bar */}
          {saving && (
            <div className="p-4 rounded-xl border border-[#38bdf8]/45 bg-[#0f172a] space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Loader2 className="w-5 h-5 text-[#38bdf8] animate-spin shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Guardando {saveProgress.processed} de{' '}
                      {saveProgress.total} certificados...
                    </p>
                    <p className="text-xs text-slate-400 truncate max-w-md">
                      Lote {saveProgress.currentBatch} de{' '}
                      {saveProgress.totalBatches} (5 archivos en paralelo)
                      {saveProgress.activeLabel
                        ? ` · ${saveProgress.activeLabel}`
                        : ''}
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold text-[#38bdf8] tabular-nums">
                  {progressPercent}%
                </span>
              </div>

              <div className="w-full h-3 rounded-full bg-[#0b1120] border border-[#334155] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#38bdf8] to-emerald-400 transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-medium">
                  Guardados: {saveProgress.savedCount}
                </span>
                <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-medium">
                  Optimizados auto.: {saveProgress.compressedCount}
                </span>
                {saveProgress.oversizedCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-medium">
                    Superan 1 MB: {saveProgress.oversizedCount}
                  </span>
                )}
                {saveProgress.failedCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-red-500/15 border border-red-500/35 text-red-300 font-medium">
                    Con error: {saveProgress.failedCount}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Final Report */}
          {saveResult && !saving && (
            <div className="space-y-3">
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 text-xs ${
                  saveResult.oversizedFiles.length === 0 &&
                  saveResult.failedFiles.length === 0
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-100'
                    : 'bg-amber-950/50 border-amber-500/50 text-amber-100'
                }`}
              >
                <CheckCircle2
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    saveResult.oversizedFiles.length === 0 &&
                    saveResult.failedFiles.length === 0
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
                <div className="space-y-1">
                  <p className="font-semibold text-sm">
                    Proceso completado: {saveResult.savedCount} certificado(s)
                    guardado(s) en Firestore
                    {saveResult.compressedCount > 0
                      ? ` (${saveResult.compressedCount} optimizados automáticamente)`
                      : ''}
                    {saveResult.oversizedFiles.length > 0
                      ? ` · ${saveResult.oversizedFiles.length} superan 1 MB`
                      : ''}
                    {saveResult.failedFiles.length > 0
                      ? ` · ${saveResult.failedFiles.length} con error`
                      : ''}
                    .
                  </p>
                  <p className="text-slate-300">
                    Cada certificado válido fue adjuntado al equipo
                    correspondiente y registrado en el Historial de Movimientos.
                  </p>
                </div>
              </div>

              {saveResult.oversizedFiles.length > 0 && (
                <div className="rounded-xl border border-amber-500/50 bg-[#1a1308] overflow-hidden">
                  <div className="px-4 py-3 bg-amber-950/70 border-b border-amber-500/35 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      <h4 className="text-xs sm:text-sm font-semibold text-amber-200">
                        Archivos que superan 1 MB y requieren compresión
                        externa ({saveResult.oversizedFiles.length})
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyOversizedList();
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#0f172a] border border-amber-500/40 text-amber-200 hover:bg-amber-900/40"
                      >
                        {copiedOversized ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedOversized ? 'Copiado' : 'Copiar listado'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadOversizedReport}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#0f172a] border border-amber-500/40 text-amber-200 hover:bg-amber-900/40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar .TXT</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-amber-500/20">
                    {saveResult.oversizedFiles.map((item, idx) => (
                      <div
                        key={`${item.fileName}-${idx}`}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                          <span className="font-medium text-amber-100 truncate max-w-md">
                            {item.fileName}
                          </span>
                        </div>
                        <div className="text-[11px] text-amber-300/90 tabular-nums">
                          Original: {formatBytes(item.originalBytes)} ·
                          Post-compresión: {formatBytes(item.attemptedBytes)} (
                          {formatBytes(item.attemptedBase64Bytes)} Base64)
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {saveResult.failedFiles.length > 0 && (
                <div className="rounded-xl border border-red-500/45 bg-red-950/35 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-red-200">
                    Archivos con error de lectura o red (
                    {saveResult.failedFiles.length}):
                  </p>
                  <ul className="space-y-1 max-h-40 overflow-y-auto text-red-300">
                    {saveResult.failedFiles.map((f, idx) => (
                      <li key={`${f.fileName}-${idx}`}>
                        • <strong>{f.fileName}</strong>: {f.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {saveError && !saveResult && (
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
              <p className="text-xs text-slate-400 max-w-xl mx-auto leading-relaxed">
                Puedes seleccionar cientos de archivos PDF a la vez (por ejemplo{' '}
                <code className="text-[#38bdf8]">
                  MEDIDOR DE PELICULA HUMEDA NS SERP05.pdf
                </code>{' '}
                o <code className="text-[#38bdf8]">CERT_8080-000-0100.pdf</code>
                ). Si algún archivo supera los 900 KB en Base64, el sistema lo
                optimizará automáticamente antes de guardarlo en Firestore.
              </p>
            </div>
          ) : (
            <>
              {/* Quick counters & search filter */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                    Emparejados: {matchedRows.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold">
                    Sin coincidencia / Duplicados: {reviewRows.length}
                  </span>
                  {autoCompressCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-semibold">
                      <Sparkles className="w-3.5 h-3.5" />
                      {autoCompressCount} se optimizarán (&gt; 900 KB)
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={clearAllEntries}
                    className="px-2.5 py-1 rounded-md bg-[#0b1120] border border-[#334155] text-slate-300 hover:text-white disabled:opacity-50"
                  >
                    Limpiar lista
                  </button>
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <h4 className="text-sm font-semibold text-emerald-300">
                      Emparejados correctamente ({matchedRows.length})
                    </h4>
                  </div>

                  {matchedRows.length > MATCHED_PAGE_SIZE && (
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <span>
                        Página {safeMatchedPage} de {matchedTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeMatchedPage <= 1}
                        onClick={() =>
                          setMatchedPage((p) => Math.max(1, p - 1))
                        }
                        aria-label="Página anterior de emparejados"
                        className="p-1 rounded border border-[#334155] bg-[#0f172a] hover:bg-[#1e293b] disabled:opacity-40"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={safeMatchedPage >= matchedTotalPages}
                        onClick={() =>
                          setMatchedPage((p) =>
                            Math.min(matchedTotalPages, p + 1)
                          )
                        }
                        aria-label="Página siguiente de emparejados"
                        className="p-1 rounded border border-[#334155] bg-[#0f172a] hover:bg-[#1e293b] disabled:opacity-40"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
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
                          <th className="px-3 py-2.5 text-right w-36">
                            Acción
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {pagedMatchedRows.map((row) => {
                          const targetEq = equipmentById.get(
                            row.selectedEquipmentId
                          );
                          const isEditing = editingRowId === row.rowId;
                          return (
                            <tr
                              key={row.rowId}
                              className={
                                row.omitted
                                  ? 'opacity-45 bg-slate-900/50'
                                  : row.processStatus === 'saved'
                                    ? 'bg-emerald-950/20'
                                    : row.processStatus === 'oversized'
                                      ? 'bg-amber-950/25'
                                      : 'hover:bg-[#1e293b]/60'
                              }
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2">
                                  <FileText
                                    className={`w-4 h-4 shrink-0 ${
                                      row.processStatus === 'oversized'
                                        ? 'text-amber-400'
                                        : row.processStatus === 'failed'
                                          ? 'text-red-400'
                                          : 'text-emerald-400'
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-100 truncate max-w-[240px]">
                                      {row.fileName}
                                    </div>
                                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                                      <span>{formatBytes(row.sizeBytes)}</span>
                                      {row.needsCompression &&
                                        row.processStatus === 'pending' && (
                                          <span className="text-cyan-300 font-medium">
                                            · Auto-optimización
                                          </span>
                                        )}
                                      {row.processNote && (
                                        <span
                                          className={
                                            row.processStatus === 'saved'
                                              ? 'text-emerald-300 font-medium'
                                              : row.processStatus ===
                                                  'oversized'
                                                ? 'text-amber-300 font-medium'
                                                : 'text-red-300 font-medium'
                                          }
                                        >
                                          · {row.processNote}
                                        </span>
                                      )}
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
                                {isEditing ? (
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      aria-label={`Equipo para ${row.fileName}`}
                                      value={row.selectedEquipmentId}
                                      disabled={saving}
                                      onChange={(e) => {
                                        updateEntryEquipment(
                                          row.rowId,
                                          e.target.value
                                        );
                                        setEditingRowId(null);
                                      }}
                                      className="w-full px-2.5 py-1.5 text-xs bg-[#0b1120] border border-[#38bdf8] rounded-md text-slate-100 focus:outline-none"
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
                                            {targetEq.codigoSical ||
                                              'SIN CÓDIGO'}{' '}
                                            | {targetEq.descripcion}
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
                                    <button
                                      type="button"
                                      onClick={() => setEditingRowId(null)}
                                      className="px-2 py-1 text-[11px] text-slate-300 hover:text-white border border-[#334155] rounded"
                                    >
                                      OK
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-200 truncate max-w-[360px]">
                                      {targetEq
                                        ? `${targetEq.serie || 'S/N'} | ${
                                            targetEq.codigoSical ||
                                            'SIN CÓDIGO'
                                          } | ${targetEq.descripcion}`
                                        : 'Sin equipo asignado'}
                                    </span>
                                    {!saving &&
                                      row.processStatus !== 'saved' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEditingRowId(row.rowId)
                                          }
                                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] text-[#38bdf8] hover:bg-[#38bdf8]/10 rounded border border-[#38bdf8]/30 shrink-0"
                                        >
                                          <Edit3 className="w-3 h-3" />
                                          <span>Cambiar</span>
                                        </button>
                                      )}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={
                                      saving || row.processStatus === 'saved'
                                    }
                                    onClick={() => toggleOmitEntry(row.rowId)}
                                    className="px-2 py-1 text-[11px] font-medium rounded border border-[#334155] bg-[#0b1120] text-slate-300 hover:text-white disabled:opacity-40"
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      <h4 className="text-sm font-semibold text-amber-300">
                        Sin coincidencia / Duplicados ({reviewRows.length})
                      </h4>
                    </div>

                    {reviewRows.length > REVIEW_PAGE_SIZE && (
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <span>
                          Página {safeReviewPage} de {reviewTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeReviewPage <= 1}
                          onClick={() =>
                            setReviewPage((p) => Math.max(1, p - 1))
                          }
                          aria-label="Página anterior de revisión"
                          className="p-1 rounded border border-[#334155] bg-[#0f172a] hover:bg-[#1e293b] disabled:opacity-40"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={safeReviewPage >= reviewTotalPages}
                          onClick={() =>
                            setReviewPage((p) =>
                              Math.min(reviewTotalPages, p + 1)
                            )
                          }
                          aria-label="Página siguiente de revisión"
                          className="p-1 rounded border border-[#334155] bg-[#0f172a] hover:bg-[#1e293b] disabled:opacity-40"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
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
                        {pagedReviewRows.map((row) => (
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
                                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                                    <span>{formatBytes(row.sizeBytes)}</span>
                                    {row.needsCompression &&
                                      !row.readError && (
                                        <span className="text-cyan-300 font-medium">
                                          · Auto-optimización
                                        </span>
                                      )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              {row.readError ? (
                                <span className="text-red-300">
                                  {row.readError}
                                </span>
                              ) : row.processNote ? (
                                <span
                                  className={
                                    row.processStatus === 'saved'
                                      ? 'text-emerald-300 font-medium'
                                      : row.processStatus === 'oversized'
                                        ? 'text-amber-300 font-medium'
                                        : 'text-red-300 font-medium'
                                  }
                                >
                                  {row.processNote}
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
                                  disabled={
                                    saving || row.processStatus === 'saved'
                                  }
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
                                    disabled={
                                      saving || row.processStatus === 'saved'
                                    }
                                    onClick={() => toggleOmitEntry(row.rowId)}
                                    className="px-2 py-1 text-[11px] font-medium rounded border border-[#334155] bg-[#0b1120] text-slate-300 hover:text-white disabled:opacity-40"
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
                  Guardando {saveProgress.processed} de {saveProgress.total}{' '}
                  certificados...
                </span>
              </span>
            ) : (
              <span>
                <strong className="text-white">{readyToSaveRows.length}</strong>{' '}
                certificado(s) listo(s) para guardar en lotes de {BATCH_SIZE}.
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
