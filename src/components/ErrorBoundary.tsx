import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('MesaChip ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B0F14] px-4">
          <div className="max-w-sm w-full rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center flex flex-col gap-3 shadow-sm">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Algo salió mal en la mesa
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recarga la página para volver a conectarte a tu partida.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-1 min-h-[44px] rounded-2xl bg-emerald-600 text-white text-sm font-semibold"
            >
              Recargar mesa
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
