import React from 'react';
import {AlertTriangle, RotateCcw} from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Une erreur inattendue est survenue dans BATIGPT.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('BATIGPT ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendlyMessage =
        'Une erreur inattendue est survenue dans BATIGPT. Rechargez la page pour continuer.';

      if (/Quota exceeded/i.test(this.state.errorMessage)) {
        friendlyMessage =
          'Le quota gratuit Firestore est temporairement dépassé pour aujourd’hui. Il sera réinitialisé demain.';
      } else if (/Missing or insufficient permissions/i.test(this.state.errorMessage)) {
        friendlyMessage =
          'Accès Firestore refusé par les règles de sécurité. Reconnectez-vous ou vérifiez vos autorisations.';
      }

      return (
        <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 text-slate-900">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 text-red-600 shrink-0" />
              <div className="space-y-2">
                <h1 className="text-lg font-bold text-slate-900">BATIGPT</h1>
                <p className="text-sm leading-relaxed text-slate-700">{friendlyMessage}</p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Recharger BATIGPT</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
