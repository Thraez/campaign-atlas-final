import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AtlasLoader } from "./AtlasLoader";

interface AtlasLoadStateProps {
  error: string | null;
  loading: boolean;
  /** Null: no way back, for the page that is itself the site's home. */
  backHref?: string | null;
  backLabel?: string;
  loadingLabel?: string;
  errorTitle?: string;
  offlineTitle?: string;
  extraHint?: ReactNode;
  /** When provided, an error (while online) shows a "Try again" button that
   *  calls this instead of forcing a full page reload. Omitted while offline
   *  — a retry would just fail again, and the offline copy already explains
   *  what to do. */
  onRetry?: () => void;
}

/** Shared offline-aware loading/error screen for the player-facing reader
 *  pages. Renders nothing when neither `error` nor `loading` applies — the
 *  caller decides when to mount this in place of its real content. */
export function AtlasLoadState({
  error,
  loading,
  backHref = "/atlas",
  backLabel = "Back to atlas",
  loadingLabel = "Loading atlas…",
  errorTitle = __INCLUDE_EDITOR__ ? "Atlas not built yet" : "The atlas did not load",
  offlineTitle = "You are offline",
  extraHint,
  onRetry,
}: AtlasLoadStateProps) {
  if (error) {
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-background text-foreground p-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="font-display text-2xl text-primary">
            {offline ? offlineTitle : errorTitle}
          </h1>
          <p className="text-sm text-muted-foreground">
            {offline
              ? "This device has no saved copy of the atlas yet. Open it once with a connection and it stays here."
              : __INCLUDE_EDITOR__
                ? error
                : "Something went wrong on the way. Check your connection and try again in a moment."}
          </p>
          {!offline && extraHint}
          <div className="flex gap-2 justify-center">
            {onRetry && !offline && (
              <Button variant="default" onClick={onRetry}>
                Try again
              </Button>
            )}
            {backHref !== null && (
              <Button asChild variant="secondary">
                <Link to={backHref}>
                  <ArrowLeft className="h-4 w-4 mr-1" />
                  {backLabel}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <AtlasLoader label={loadingLabel} />;
}
