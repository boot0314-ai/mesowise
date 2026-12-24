import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : 'An unexpected display error occurred.';
    return { hasError: true, message };
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo): void {
    // Error captured safely by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-screen w-full max-w-[460px] items-center justify-center bg-[#080B10] px-5 text-slate-200">
          <div className="w-full rounded-3xl border border-white/[0.1] bg-[#141A26] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-500/15 text-lg font-bold text-amber-300">
              !
            </div>
            <h1 className="mt-3 text-base font-bold text-white">
              MesoWise Needed a Quick Reload
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Your workouts and logs remain safely stored on this device. Tap below to reload the latest view.
            </p>
            {this.state.message && (
              <p className="mt-2 rounded-xl border border-white/[0.06] bg-[#0B0E14] px-3 py-2 font-mono text-[10px] text-slate-400">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 h-11 w-full rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950"
            >
              Reload MesoWise
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
