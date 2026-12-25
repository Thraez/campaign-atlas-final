import { Component, type ErrorInfo, type ReactNode } from "react";
import { logger } from "@/lib/logger";

interface Props {
  children: ReactNode;
  /** When any value in this array changes after a caught error, the boundary resets. */
  resetKeys?: unknown[];
  onReset?: () => void;
}

interface State {
  hasError: boolean;
}

function keysChanged(a?: unknown[], b?: unknown[]): boolean {
  if (a === b) return false;
  if (!a || !b || a.length !== b.length) return true;
  return a.some((value, i) => value !== b[i]);
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Single seam: attach an error reporter here to capture every caught crash.
    logger.error("[ErrorBoundary] caught:", error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && keysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.setState({ hasError: false });
      this.props.onReset?.();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen w-full flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6 text-center"
        >
          <h1 className="font-display text-2xl text-primary">Something went wrong on this page</h1>
          <p className="text-sm text-muted-foreground">
            Your saved notes are safe. Reload the page, and if that doesn't help, go back to the
            map.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => window.location.reload()}
              className="text-sm px-4 py-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Reload
            </button>
            <a
              // A full page load, not a router link: it starts afresh. Under the site's own folder.
              href={`${import.meta.env.BASE_URL.replace(/\/+$/, "")}/atlas`}
              className="text-sm px-4 py-2 rounded-md border border-border hover:bg-accent"
            >
              Back to the atlas
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
