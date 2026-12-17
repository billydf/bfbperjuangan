import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';

interface BuilderErrorBoundaryProps {
  resetKey?: string;
  onRetry?: () => void;
  onBack?: () => void;
  children: ReactNode;
}

interface BuilderErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class BuilderErrorBoundary extends Component<
  BuilderErrorBoundaryProps,
  BuilderErrorBoundaryState
> {
  constructor(props: BuilderErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): BuilderErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'An unexpected error occurred while rendering Quotation Builder.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ActiveQuotationBuilder] Render error caught by ErrorBoundary:', error, info);
  }

  componentDidUpdate(prevProps: BuilderErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="bg-white border border-rose-200 rounded-xl p-8 text-center space-y-4">
          <AlertTriangle className="w-9 h-9 text-rose-500 mx-auto" />
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900">
              Unable to Render Quotation Builder
            </h2>
            <p className="text-xs text-rose-700 max-w-xl mx-auto bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 font-mono break-words">
              {this.state.errorMessage}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                this.props.onRetry?.();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Quotation Builder</span>
            </button>
            {this.props.onBack && (
              <button
                type="button"
                onClick={this.props.onBack}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>Back to Incoming Requests</span>
              </button>
            )}
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
