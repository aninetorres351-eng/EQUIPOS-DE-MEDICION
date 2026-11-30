import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Instalar aplicación en este dispositivo"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#38bdf8]/40 text-[#7dd3fc] rounded-lg hover:bg-[#26354d] hover:border-[#38bdf8]/70 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 text-[#38bdf8]" />
        <span className="hidden xl:inline">Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Instalar en iPhone / iPad"
          className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium bg-[#1e293b] border border-[#38bdf8]/40 text-[#7dd3fc] rounded-lg hover:bg-[#26354d] transition-colors whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#38bdf8]" />
          <span className="hidden sm:inline">Instalar</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#0f172a] border border-[#334155] shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#334155] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#38bdf8]" />
                  <h3 className="text-sm font-semibold text-white">
                    Instalar en iPhone / iPad
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-white rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs text-slate-300 leading-relaxed">
                <p>
                  Para instalar <strong className="text-white">Lmtv1983</strong>{' '}
                  como aplicación en tu pantalla de inicio desde Safari:
                </p>
                <ol className="space-y-2 list-decimal list-inside text-slate-200">
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#38bdf8]">1.</span>
                    <span>
                      Toca el botón{' '}
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1e293b] border border-[#334155] text-white font-medium">
                        <Share className="w-3 h-3 text-[#38bdf8]" /> Compartir
                      </span>{' '}
                      en la barra de Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#38bdf8]">2.</span>
                    <span>
                      Desliza hacia abajo y selecciona{' '}
                      <strong className="text-white">
                        Agregar a pantalla de inicio
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-[#38bdf8]">3.</span>
                    <span>
                      Confirma tocando{' '}
                      <strong className="text-white">Agregar</strong> en la
                      esquina superior derecha.
                    </span>
                  </li>
                </ol>
              </div>
              <div className="px-5 py-3 bg-[#0b1120] border-t border-[#334155] flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="px-4 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d]"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
