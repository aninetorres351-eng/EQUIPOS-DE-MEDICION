import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Download,
  ExternalLink,
  FileText,
  History,
  Loader2,
  X,
} from 'lucide-react';
import { EquipmentCertificate, EquipmentItem } from '../types/equipment';
import { formatDateDisplay } from '../utils/equipmentHelpers';
import {
  base64ToPdfBlob,
  fetchCertificateBase64FromFirestore,
  formatBytes,
  resolveCertificateId,
} from '../utils/certificateStorage';

interface PdfPreviewModalProps {
  equipment: EquipmentItem | null;
  initialCertificateId?: string | null;
  onClose: () => void;
}

export function getEquipmentCertificates(
  item: EquipmentItem
): EquipmentCertificate[] {
  if (
    Array.isArray(item.certificadosHistorial) &&
    item.certificadosHistorial.length > 0
  ) {
    return item.certificadosHistorial;
  }
  if (item.certificadoPdfUrl) {
    const resolvedId = item.certificadoPdfUrl.startsWith('firestore:')
      ? item.certificadoPdfUrl.slice('firestore:'.length).trim() || 'legacy-cert'
      : 'legacy-cert';
    return [
      {
        id: resolvedId,
        fileName: item.certificadoPdfNombre || 'Certificado.pdf',
        url: item.certificadoPdfUrl,
        storagePath: '',
        calibrationDate:
          item.certificadoPdfFecha || item.fechaCalibracion || '',
        uploadedAt: '',
      },
    ];
  }
  return [];
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  equipment,
  initialCertificateId,
  onClose,
}) => {
  const certs = useMemo(
    () => (equipment ? getEquipmentCertificates(equipment) : []),
    [equipment]
  );
  const [selectedId, setSelectedId] = useState<string>('');
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState('');
  const activeBlobRef = useRef<Blob | null>(null);
  const activeBlobUrlRef = useRef<string>('');

  useEffect(() => {
    if (!equipment) {
      setSelectedId('');
      return;
    }
    if (
      initialCertificateId &&
      certs.some((c) => c.id === initialCertificateId)
    ) {
      setSelectedId(initialCertificateId);
    } else {
      setSelectedId(certs[0]?.id || '');
    }
  }, [equipment, certs, initialCertificateId]);

  const activeCert = useMemo(
    () => certs.find((c) => c.id === selectedId) || certs[0] || null,
    [certs, selectedId]
  );

  const equipmentId = equipment?.id || '';
  const activeCertId = activeCert ? resolveCertificateId(activeCert) : '';
  const activeCertUrl = activeCert?.url || '';
  const activeCertBase64 = activeCert?.base64Data || '';

  useEffect(() => {
    const revokeActiveBlobUrl = () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = '';
      }
      activeBlobRef.current = null;
    };

    if (!equipmentId || !activeCertId) {
      revokeActiveBlobUrl();
      setResolvedUrl('');
      setLoadError('');
      setLoadingPdf(false);
      return;
    }

    let cancelled = false;

    const assignBlob = (blob: Blob) => {
      const nextBlobUrl = URL.createObjectURL(blob);
      if (cancelled) {
        URL.revokeObjectURL(nextBlobUrl);
        return;
      }
      revokeActiveBlobUrl();
      activeBlobRef.current = blob;
      activeBlobUrlRef.current = nextBlobUrl;
      setResolvedUrl(nextBlobUrl);
    };

    const load = async () => {
      revokeActiveBlobUrl();
      setLoadError('');
      setResolvedUrl('');

      if (activeCertBase64) {
        try {
          assignBlob(base64ToPdfBlob(activeCertBase64));
        } catch {
          if (!cancelled) {
            setLoadError('No se pudo decodificar el archivo PDF.');
          }
        }
        return;
      }

      if (activeCertUrl.startsWith('data:')) {
        try {
          assignBlob(base64ToPdfBlob(activeCertUrl));
        } catch {
          if (!cancelled) {
            setLoadError('No se pudo decodificar el archivo PDF.');
          }
        }
        return;
      }

      if (
        activeCertUrl.startsWith('http://') ||
        activeCertUrl.startsWith('https://')
      ) {
        if (!cancelled) setResolvedUrl(activeCertUrl);
        return;
      }

      setLoadingPdf(true);
      try {
        const base64 = await fetchCertificateBase64FromFirestore(
          equipmentId,
          activeCertId
        );
        if (cancelled) return;
        assignBlob(base64ToPdfBlob(base64));
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'No se pudo cargar el certificado PDF desde Firestore.'
          );
        }
      } finally {
        if (!cancelled) setLoadingPdf(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      revokeActiveBlobUrl();
    };
  }, [equipmentId, activeCertId, activeCertUrl, activeCertBase64]);

  if (!equipment || certs.length === 0 || !activeCert) return null;

  const handleOpenNewTab = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!resolvedUrl) {
      e.preventDefault();
      return;
    }
    if (activeBlobRef.current) {
      const tabBlobUrl = URL.createObjectURL(activeBlobRef.current);
      e.currentTarget.href = tabBlobUrl;
      window.setTimeout(() => {
        URL.revokeObjectURL(tabBlobUrl);
      }, 60_000);
    }
  };

  const handleDownload = () => {
    if (!resolvedUrl && !activeBlobRef.current) return;
    const downloadUrl = activeBlobRef.current
      ? URL.createObjectURL(activeBlobRef.current)
      : resolvedUrl;
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = activeCert.fileName || 'certificado_calibracion.pdf';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (activeBlobRef.current) {
      window.setTimeout(() => {
        URL.revokeObjectURL(downloadUrl);
      }, 10_000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Vista previa de certificado PDF - ${equipment.codigoSical}`}
        className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#334155] flex flex-wrap items-center justify-between gap-3 bg-[#0f172a] shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[#38bdf8] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                <span className="font-semibold text-slate-100">
                  {equipment.codigoSical || `Ítem #${equipment.indice}`}
                </span>
                {equipment.certificado && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>N° {equipment.certificado}</span>
                  </>
                )}
                {activeCert.calibrationDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#10b981] font-sans font-medium">
                      <Calendar className="w-3 h-3" />
                      Calib: {formatDateDisplay(activeCert.calibrationDate)}
                    </span>
                  </>
                )}
              </div>
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                {activeCert.fileName} — {equipment.descripcion}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={resolvedUrl || '#'}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!resolvedUrl}
              onClick={handleOpenNewTab}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md transition-colors ${
                resolvedUrl
                  ? 'hover:bg-[#334155]'
                  : 'opacity-50 pointer-events-none'
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Nueva pestaña</span>
            </a>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!resolvedUrl || loadingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa"
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-[#1e293b] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Certificate History Switcher if > 1 */}
        {certs.length > 1 && (
          <div className="px-5 py-2.5 bg-[#0b1120] border-b border-[#334155] flex items-center gap-2 overflow-x-auto shrink-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 shrink-0 mr-1">
              <History className="w-3.5 h-3.5 text-slate-400" />
              Historial ({certs.length}):
            </span>
            {certs.map((c, idx) => {
              const isSelected = c.id === activeCert.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs border transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-[#38bdf8] text-slate-950 border-[#38bdf8] font-semibold'
                      : 'bg-[#1e293b] text-slate-200 border-[#334155] hover:bg-[#26354d]'
                  }`}
                >
                  <span>
                    {idx === 0 ? 'Vigente · ' : ''}
                    {c.calibrationDate
                      ? formatDateDisplay(c.calibrationDate)
                      : 'Sin fecha'}
                  </span>
                  <span
                    className={`truncate max-w-[160px] ${
                      isSelected ? 'text-slate-900/80' : 'text-slate-400'
                    }`}
                  >
                    ({c.fileName})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Integrated PDF Viewer */}
        <div className="flex-1 bg-[#0b1120] relative min-h-0 flex items-center justify-center">
          {loadingPdf ? (
            <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-[#38bdf8]" />
              <span>Cargando certificado PDF desde Firestore...</span>
            </div>
          ) : loadError ? (
            <div className="max-w-md mx-4 bg-[#ef4444]/10 border border-[#ef4444]/40 rounded-lg p-4 flex items-start gap-2.5 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          ) : resolvedUrl ? (
            <iframe
              key={resolvedUrl}
              src={resolvedUrl}
              title={activeCert.fileName}
              className="w-full h-full border-0"
            />
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-2 bg-[#0f172a] border-t border-[#334155] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
          <span>
            {activeCert.uploadedBy
              ? `Subido por ${activeCert.uploadedBy}`
              : 'Guardado en Firestore (Base64)'}
            {activeCert.sizeBytes
              ? ` · ${formatBytes(activeCert.sizeBytes)}`
              : ''}
          </span>
          <span>
            Si el navegador móvil no previsualiza el PDF integrado, usa el botón{' '}
            <strong className="text-slate-200">Nueva pestaña</strong> o{' '}
            <strong className="text-slate-200">Descargar PDF</strong>.
          </span>
        </div>
      </div>
    </div>
  );
};
