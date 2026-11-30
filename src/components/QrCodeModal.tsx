import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  X,
} from 'lucide-react';
import { LmtvShieldIcon } from './LmtvLogo';

const TARGET_URL = 'https://equipos-de-medicion.vercel.app';

interface QrCodeModalProps {
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({ onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [renderError, setRenderError] = useState('');

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas) return;

    QRCode.toCanvas(
      canvas,
      TARGET_URL,
      {
        width: 240,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#0b1120',
          light: '#ffffff',
        },
      },
      (err) => {
        if (!active) return;
        if (err) {
          setRenderError('No se pudo generar el código QR.');
        } else {
          setRenderError('');
        }
      }
    );

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(TARGET_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const exportCanvas = document.createElement('canvas');
      const width = 900;
      const height = 1080;
      exportCanvas.width = width;
      exportCanvas.height = height;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) return;

      // Dark branded frame ready to share or print
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(0, 0, width, height);

      // Subtle cyan top accent border
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, 0, width, 10);

      // Header text
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Lmtv1983 - Control de Equipos', width / 2, 92);

      ctx.fillStyle = '#38bdf8';
      ctx.font = '600 24px sans-serif';
      ctx.fillText('SEPCON · ACCESO DIRECTO A LA PLATAFORMA', width / 2, 136);

      // White QR card container
      const cardSize = 680;
      const cardX = (width - cardSize) / 2;
      const cardY = 185;
      const radius = 28;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardSize, cardSize, radius);
      ctx.fill();

      // Generate high-res QR onto temporary canvas
      const qrTempCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrTempCanvas, TARGET_URL, {
        width: 600,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#0b1120',
          light: '#ffffff',
        },
      });
      ctx.drawImage(qrTempCanvas, cardX + 40, cardY + 40, 600, 600);

      // Footer instruction + URL
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 24px sans-serif';
      ctx.fillText(
        'Escanea con la cámara de tu celular para abrir',
        width / 2,
        935
      );

      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 26px monospace';
      ctx.fillText(TARGET_URL, width / 2, 985);

      const dataUrl = exportCanvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = 'Lmtv1983-Control-Equipos-QR.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-[#0f172a] border border-[#334155] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#334155] flex items-center justify-between bg-[#0b1120]/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0b1120] border border-[#38bdf8]/40 flex items-center justify-center">
              <QrCode className="w-4 h-4 text-[#38bdf8]" />
            </div>
            <div>
              <h3
                id="qr-modal-title"
                className="text-sm font-semibold text-white leading-tight"
              >
                Código QR de Acceso
              </h3>
              <p className="text-[11px] text-slate-400">
                Compartir o imprimir acceso rápido
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar ventana QR"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-[#1e293b] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col items-center space-y-4">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <LmtvShieldIcon className="w-5 h-5" />
            <span className="font-semibold text-white">
              Lmtv1983 · Control de Equipos
            </span>
          </div>

          <div className="p-3.5 bg-white rounded-2xl shadow-[0_0_28px_-8px_rgba(56,189,248,0.45)] border-2 border-[#38bdf8]/30">
            {renderError ? (
              <div className="w-[240px] h-[240px] flex items-center justify-center text-xs text-red-600 text-center px-4">
                {renderError}
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                width={240}
                height={240}
                className="block rounded-lg"
                aria-label={`Código QR hacia ${TARGET_URL}`}
              />
            )}
          </div>

          <div className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0b1120] border border-[#334155]">
            <a
              href={TARGET_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-mono text-[#7dd3fc] hover:text-[#38bdf8] truncate flex items-center gap-1.5"
            >
              <span className="truncate">{TARGET_URL}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              title="Copiar enlace"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#1e293b] hover:bg-[#26354d] text-slate-200 rounded border border-[#334155] shrink-0 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-slate-400" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#0b1120]/80 border-t border-[#334155] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d] transition-colors"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={downloading || !!renderError}
            onClick={() => void handleDownloadPng()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-[#061325] rounded-lg hover:bg-[#7dd3fc] shadow-[0_0_18px_-6px_rgba(56,189,248,0.65)] transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Generando...' : 'Descargar PNG'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
