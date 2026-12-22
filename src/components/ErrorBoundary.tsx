import React from 'react';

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
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Something went wrong.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center liquid-ambient-bg p-6">
          <div className="liquid-glass-sheet max-w-md w-full rounded-3xl p-8 text-center space-y-4">
            <h1 className="text-xl font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Something went wrong
            </h1>
            <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="liquid-glass-blue px-5 py-2 text-[13px] font-medium rounded-full cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
