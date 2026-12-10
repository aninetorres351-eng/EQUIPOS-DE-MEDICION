import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Download,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Maximize2,
  Monitor,
  Smartphone,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { EquipmentCertificate, EquipmentItem } from '../types/equipment';
import { formatDateDisplay } from '../utils/equipmentHelpers';
import {
  base64ToPdfBytes,
  fetchCertificateBase64FromFirestore,
  formatBytes,
  resolveCertificateId,
} from '../utils/certificateStorage';
import { loadPdfJs } from '../utils/pdfCompression';

interface PdfPreviewModalProps {
  equipment: EquipmentItem | null;
  initialCertificateId?: string | null;
  onClose: () => void;
}

type ViewerMode = 'canvas' | 'iframe';

const MIN_ZOOM = 0.45;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.2;

function detectCanvasPreferred(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return true;
  }
  // Inside nested iframes (e.g. AI Studio preview), Chrome often blocks native PDF plugins
  try {
    if (window.self !== window.top) return true;
  } catch {
    return true;
  }
  // Mobile browsers (Android, iPhone, iPad) generally do not render inline PDF iframes
  const ua = navigator.userAgent || '';
  if (/android|iphone|ipad|ipod|mobile|silk|tablet/i.test(ua)) {
    return true;
  }
  // iPadOS desktop-mode Safari
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) {
    return true;
  }
  // Browser explicitly reports inline PDF viewer disabled
  const navWithPdf = navigator as Navigator & { pdfViewerEnabled?: boolean };
  if (navWithPdf.pdfViewerEnabled === false) {
    return true;
  }
  return false;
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
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Auto-prefer pdf.js Canvas in iframes, Android, iPhone, or restricted browsers
  const [viewerMode, setViewerMode] = useState<ViewerMode>(() =>
    detectCanvasPreferred() ? 'canvas' : 'iframe'
  );
  const [zoomScale, setZoomScale] = useState<number | null>(null);
  const [basePageWidth, setBasePageWidth] = useState<number>(595);
  const [numPages, setNumPages] = useState<number>(0);
  const [renderingPages, setRenderingPages] = useState(false);
  const [canvasError, setCanvasError] = useState('');

  const activeBlobRef = useRef<Blob | null>(null);
  const activeBlobUrlRef = useRef<string>('');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const [loadedPdfVersion, setLoadedPdfVersion] = useState(0);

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

  // Load certificate bytes + create real Blob + URL.createObjectURL(blob)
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
      setPdfBytes(null);
      setLoadError('');
      setLoadingPdf(false);
      return;
    }

    let cancelled = false;

    const assignPdfBytes = (bytes: Uint8Array) => {
      const blob = new Blob([bytes.buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      const nextBlobUrl = URL.createObjectURL(blob);
      if (cancelled) {
        URL.revokeObjectURL(nextBlobUrl);
        return;
      }
      revokeActiveBlobUrl();
      activeBlobRef.current = blob;
      activeBlobUrlRef.current = nextBlobUrl;
      setPdfBytes(bytes);
      setResolvedUrl(nextBlobUrl);
      setViewerMode(detectCanvasPreferred() ? 'canvas' : 'iframe');
    };

    const load = async () => {
      revokeActiveBlobUrl();
      setLoadingPdf(false);
      setLoadError('');
      setCanvasError('');
      setResolvedUrl('');
      setPdfBytes(null);
      setNumPages(0);
      setZoomScale(null);

      if (activeCertBase64) {
        try {
          assignPdfBytes(base64ToPdfBytes(activeCertBase64));
        } catch {
          if (!cancelled) {
            setLoadError('No se pudo decodificar el archivo PDF.');
          }
        }
        return;
      }

      if (activeCertUrl.startsWith('data:')) {
        try {
          assignPdfBytes(base64ToPdfBytes(activeCertUrl));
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
        setLoadingPdf(true);
        try {
          const response = await fetch(activeCertUrl);
          if (response.ok) {
            const buffer = await response.arrayBuffer();
            if (!cancelled) {
              assignPdfBytes(new Uint8Array(buffer));
              setLoadingPdf(false);
              return;
            }
          } else {
            const errBody = await response.text().catch(() => '');
            if (!cancelled) {
              setLoadError(
                `No se pudo cargar el certificado PDF (HTTP ${response.status})${
                  errBody ? `: ${errBody}` : '.'
                }`
              );
              setLoadingPdf(false);
            }
            return;
          }
        } catch {
          // Fall back to direct URL in iframe if CORS prevents fetching bytes
        }
        if (!cancelled) {
          setResolvedUrl(activeCertUrl);
          setViewerMode('iframe');
          setLoadingPdf(false);
        }
        return;
      }

      setLoadingPdf(true);
      try {
        const base64 = await fetchCertificateBase64FromFirestore(
          equipmentId,
          activeCertId
        );
        if (cancelled) return;
        assignPdfBytes(base64ToPdfBytes(base64));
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

  const computeFitWidthScale = useCallback(
    (pageWidthPts: number): number => {
      const containerWidth = scrollContainerRef.current?.clientWidth || 720;
      const availableWidth = Math.max(260, containerWidth - 32);
      const rawFit = availableWidth / Math.max(1, pageWidthPts);
      return Math.min(1.4, Math.max(MIN_ZOOM, Number(rawFit.toFixed(2))));
    },
    []
  );

  // Parse PDF document into pdf.js when pdfBytes changes and Canvas viewer is active
  useEffect(() => {
    if (!pdfBytes || viewerMode !== 'canvas') {
      return;
    }

    let cancelled = false;
    let loadingTask: ReturnType<
      Awaited<ReturnType<typeof loadPdfJs>>['getDocument']
    > | null = null;
    let currentDoc: PDFDocumentProxy | null = null;

    const initPdfDocument = async () => {
      setCanvasError('');
      setRenderingPages(true);
      try {
        const pdfjs = await loadPdfJs();
        if (cancelled) return;

        // Pass a fresh copy because pdf.js transfers the ArrayBuffer to its worker
        loadingTask = pdfjs.getDocument({
          data: pdfBytes.slice(),
          useWorkerFetch: false,
        });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.cleanup().catch(() => {});
          await loadingTask.destroy().catch(() => {});
          return;
        }

        currentDoc = doc;
        pdfDocRef.current = doc;
        canvasRefs.current = new Array(doc.numPages).fill(null);

        const firstPage = await doc.getPage(1);
        const firstViewport = firstPage.getViewport({ scale: 1 });
        firstPage.cleanup();

        if (cancelled) return;

        setBasePageWidth(firstViewport.width);
        setZoomScale((prev) =>
          prev === null ? computeFitWidthScale(firstViewport.width) : prev
        );
        setNumPages(doc.numPages);
        setLoadedPdfVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) {
          setCanvasError(
            err instanceof Error
              ? `No se pudo renderizar el PDF en pantalla (${err.message}). Usa "Nueva pestaña" o "Descargar PDF".`
              : 'No se pudo renderizar el PDF en pantalla.'
          );
          setRenderingPages(false);
        }
      }
    };

    void initPdfDocument();

    return () => {
      cancelled = true;
      pdfDocRef.current = null;
      if (currentDoc) {
        void currentDoc.cleanup().catch(() => {});
      }
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfBytes, viewerMode, computeFitWidthScale]);

  const effectiveScale = zoomScale ?? computeFitWidthScale(basePageWidth);

  // Render all pages onto canvases whenever document version or zoom changes
  useEffect(() => {
    const doc = pdfDocRef.current;
    if (viewerMode !== 'canvas' || !doc || numPages <= 0) {
      return;
    }

    let cancelled = false;
    let activeRenderTask: RenderTask | null = null;

    const renderAllPages = async () => {
      setRenderingPages(true);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

      try {
        for (let pageNum = 1; pageNum <= numPages; pageNum++) {
          if (cancelled) return;
          const canvas = canvasRefs.current[pageNum - 1];
          if (!canvas) continue;

          const page = await doc.getPage(pageNum);
          if (cancelled) {
            page.cleanup();
            return;
          }

          const cssViewport = page.getViewport({ scale: effectiveScale });
          const renderViewport = page.getViewport({
            scale: effectiveScale * dpr,
          });

          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          canvas.style.width = `${Math.max(1, Math.floor(cssViewport.width))}px`;
          canvas.style.height = `${Math.max(1, Math.floor(cssViewport.height))}px`;

          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }

          activeRenderTask = page.render({
            canvas,
            viewport: renderViewport,
          });

          try {
            await activeRenderTask.promise;
          } catch (err) {
            const isCancelledErr =
              err instanceof Error &&
              err.name === 'RenderingCancelledException';
            if (!isCancelledErr && !cancelled) {
              throw err;
            }
          } finally {
            activeRenderTask = null;
            page.cleanup();
          }
        }
      } catch (err) {
        if (!cancelled) {
          setCanvasError(
            err instanceof Error
              ? `Error al dibujar páginas del PDF: ${err.message}`
              : 'Error al dibujar páginas del PDF.'
          );
        }
      } finally {
        if (!cancelled) {
          setRenderingPages(false);
        }
      }
    };

    void renderAllPages();

    return () => {
      cancelled = true;
      if (activeRenderTask) {
        activeRenderTask.cancel();
      }
    };
  }, [viewerMode, numPages, effectiveScale, loadedPdfVersion]);

  if (!equipment || certs.length === 0 || !activeCert) return null;

  const handleOpenNewTab = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!resolvedUrl) {
      e.preventDefault();
    }
  };

  const handleDownload = () => {
    if (!resolvedUrl) return;
    const link = document.createElement('a');
    link.href = resolvedUrl;
    link.download = activeCert.fileName || 'certificado_calibracion.pdf';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleZoomOut = () => {
    setZoomScale(
      Math.max(MIN_ZOOM, Number((effectiveScale - ZOOM_STEP).toFixed(2)))
    );
  };

  const handleZoomIn = () => {
    setZoomScale(
      Math.min(MAX_ZOOM, Number((effectiveScale + ZOOM_STEP).toFixed(2)))
    );
  };

  const handleFitWidth = () => {
    setZoomScale(computeFitWidthScale(basePageWidth));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Vista previa de certificado PDF - ${equipment.codigoSical}`}
        className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#334155] flex flex-wrap items-center justify-between gap-3 bg-[#0f172a] shrink-0">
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
          <div className="px-4 sm:px-5 py-2 bg-[#0b1120] border-b border-[#334155] flex items-center gap-2 overflow-x-auto shrink-0">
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

        {/* Viewer Controls Toolbar (Zoom + Canvas/Native Switch) */}
        {resolvedUrl && !loadError && !loadingPdf && (
          <div className="px-4 sm:px-5 py-2 bg-[#162033] border-b border-[#334155] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              {pdfBytes && (
                <div className="inline-flex rounded-md border border-[#334155] bg-[#0b1120] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setViewerMode('canvas')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded transition-colors ${
                      viewerMode === 'canvas'
                        ? 'bg-[#38bdf8] text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Visor HD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewerMode('iframe')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded transition-colors ${
                      viewerMode === 'iframe'
                        ? 'bg-[#38bdf8] text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Nativo</span>
                  </button>
                </div>
              )}

              {viewerMode === 'canvas' && numPages > 0 && (
                <span className="ml-1 text-[11px] font-medium text-slate-300 px-2 py-0.5 rounded bg-[#0b1120] border border-[#334155]">
                  {numPages} {numPages === 1 ? 'página' : 'páginas'}
                </span>
              )}
            </div>

            {viewerMode === 'canvas' ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={effectiveScale <= MIN_ZOOM}
                  aria-label="Alejar PDF"
                  title="Alejar"
                  className="p-1.5 rounded border border-[#334155] bg-[#0b1120] text-slate-200 hover:bg-[#1e293b] disabled:opacity-40"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="min-w-[46px] text-center text-xs font-mono font-semibold text-slate-200 tabular-nums">
                  {Math.round(effectiveScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={effectiveScale >= MAX_ZOOM}
                  aria-label="Acercar PDF"
                  title="Acercar"
                  className="p-1.5 rounded border border-[#334155] bg-[#0b1120] text-slate-200 hover:bg-[#1e293b] disabled:opacity-40"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFitWidth}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#334155] bg-[#0b1120] text-[11px] font-medium text-slate-200 hover:bg-[#1e293b]"
                >
                  <Maximize2 className="w-3 h-3 text-[#38bdf8]" />
                  <span>Ajustar</span>
                </button>
              </div>
            ) : (
              pdfBytes && (
                <button
                  type="button"
                  onClick={() => setViewerMode('canvas')}
                  className="text-[11px] text-[#38bdf8] hover:underline"
                >
                  ¿No se ve el PDF? Cambiar a Visor HD
                </button>
              )
            )}
          </div>
        )}

        {/* Integrated PDF Viewer */}
        <div
          ref={scrollContainerRef}
          className="flex-1 bg-[#0b1120] relative min-h-0 overflow-auto flex flex-col"
        >
          {loadingPdf ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-[#38bdf8]" />
              <span>Cargando certificado PDF...</span>
            </div>
          ) : loadError ? (
            <div className="flex-1 flex items-center justify-center p-4">
              <div className="max-w-md bg-[#ef4444]/10 border border-[#ef4444]/40 rounded-lg p-4 flex items-start gap-2.5 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
            </div>
          ) : viewerMode === 'canvas' && pdfBytes ? (
            <div className="flex-1 w-full p-3 sm:p-5 flex flex-col items-center gap-4">
              {canvasError ? (
                <div className="max-w-md my-auto bg-[#ef4444]/10 border border-[#ef4444]/40 rounded-lg p-4 flex items-start gap-2.5 text-xs text-red-200">
                  <AlertCircle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
                  <span>{canvasError}</span>
                </div>
              ) : (
                <>
                  {renderingPages && numPages === 0 && (
                    <div className="my-auto flex flex-col items-center gap-2 text-slate-300 text-xs py-10">
                      <Loader2 className="w-6 h-6 animate-spin text-[#38bdf8]" />
                      <span>Preparando páginas del certificado...</span>
                    </div>
                  )}
                  {Array.from({ length: numPages }, (_, idx) => (
                    <div
                      key={`${activeCertId}-p-${idx + 1}`}
                      className="flex flex-col items-center gap-1.5 max-w-full"
                    >
                      <div className="bg-white rounded shadow-xl border border-slate-700 overflow-hidden max-w-full overflow-x-auto">
                        <canvas
                          ref={(el) => {
                            canvasRefs.current[idx] = el;
                          }}
                          className="block"
                        />
                      </div>
                      {numPages > 1 && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          Página {idx + 1} de {numPages}
                        </span>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          ) : resolvedUrl ? (
            <iframe
              key={resolvedUrl}
              src={resolvedUrl}
              title={activeCert.fileName}
              onError={() => {
                if (pdfBytes) setViewerMode('canvas');
              }}
              className="w-full h-full flex-1 border-0 bg-white"
            />
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-2 bg-[#0f172a] border-t border-[#334155] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
          <span>
            {activeCert.uploadedBy
              ? `Subido por ${activeCert.uploadedBy}`
              : activeCert.url?.startsWith('http')
                ? 'Almacenado en Supabase Storage'
                : 'Guardado en Firestore (Base64)'}
            {activeCert.sizeBytes
              ? ` · ${formatBytes(activeCert.sizeBytes)}`
              : ''}
          </span>
          <span>
            Compatible con PC, Android, iPhone y vista previa. También puedes
            abrir en{' '}
            <strong className="text-slate-200">Nueva pestaña</strong> o{' '}
            <strong className="text-slate-200">Descargar PDF</strong>.
          </span>
        </div>
      </div>
    </div>
  );
};
