import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F4F7FC] flex items-center justify-center p-6">
          <div className="bg-white rounded-3xl border border-gray-200 shadow-sm p-8 max-w-md w-full text-center space-y-5">
            <div className="inline-flex p-3.5 rounded-2xl bg-red-50 text-red-600">
              <AlertTriangle size={32} />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-extrabold text-gray-900">Something went wrong</h1>
              <p className="text-xs sm:text-sm text-gray-500">
                The page encountered a problem while loading. Please reload or return to the home page.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#09246B] text-white text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95"
              >
                <RefreshCw size={15} />
                <span>Reload Page</span>
              </button>
              <a
                href="/"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 text-gray-700 text-xs sm:text-sm font-semibold hover:bg-gray-50"
              >
                <Home size={15} />
                <span>Home</span>
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
