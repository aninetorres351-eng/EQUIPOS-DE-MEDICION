import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    return { hasError: true, message: raw };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0b1120] flex items-center justify-center p-4">
          <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#ef4444]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-semibold text-slate-100">
                Ocurrió un problema de conexión o permisos
              </h2>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              No se pudo completar la operación en la base de datos. Verifica tu
              sesión o recarga la página para continuar.
            </p>
            <div className="bg-[#0b1120] border border-[#334155] rounded p-2.5 text-[11px] font-mono text-slate-300 break-all max-h-32 overflow-y-auto">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-[#0b1120] rounded-md hover:bg-[#7dd3fc] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recargar aplicación</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
