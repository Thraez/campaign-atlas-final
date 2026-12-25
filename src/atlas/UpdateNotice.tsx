import { useEffect, useState } from "react";
import { useMatch } from "react-router";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { activateUpdate, onUpdateAvailable, shouldEnableServiceWorker } from "@/pwa";

/**
 * "The atlas has changed. Refresh to see it." A new version taken as the atlas
 * is opened needs no asking (R-120, `src/autoUpdate.ts`). This is for whoever
 * is already reading: a new version waits, or another tab has taken it and this
 * page is still the old one. The page stays until they tap Refresh. "Later"
 * hides it for this page only.
 * On the map it sits in the notice dock (MapNoticeDock), so it never covers the
 * map controls and stays under every scrim.
 * Hidden in dev, where the SW is intentionally not registered.
 */
export function UpdateNotice() {
  const enabled = shouldEnableServiceWorker();
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    return onUpdateAvailable(() => setUpdateReady(true));
  }, [enabled]);

  if (!enabled || !updateReady || dismissed) return null;

  return (
    <div
      role="status"
      className="atlas-notice flex w-full items-center gap-2 rounded-lg border border-border bg-card/95 py-1.5 pl-4 pr-1 text-sm shadow-lg sm:w-auto sm:max-w-md"
    >
      <span className="min-w-0 flex-1">The atlas has changed. Refresh to see it.</span>
      <Button size="sm" className="h-10 shrink-0" onClick={activateUpdate}>
        <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
        Refresh
      </Button>
      <button
        type="button"
        aria-label="Later"
        title="Later"
        onClick={() => setDismissed(true)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
      >
        <span aria-hidden>✕</span>
      </button>
    </div>
  );
}

/** The same on every other page: at the bottom, over the text. The map has a place for it. */
export function PageUpdateNotice() {
  if (useMatch("/atlas")) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-toast flex justify-end *:pointer-events-auto">
      <UpdateNotice />
    </div>
  );
}
