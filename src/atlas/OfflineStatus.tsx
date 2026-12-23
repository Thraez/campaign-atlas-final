import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CloudOff, Cloud, RefreshCw, Trash2, CheckCircle2, Download } from "lucide-react";
import {
  activateUpdate,
  clearOfflineCache,
  getOfflineCoverageSnapshot,
  onUpdateAvailable,
  refreshOfflineCoverage,
  reloadLatestAtlas,
  saveCurrentMapForOffline,
  shouldEnableServiceWorker,
  subscribeOfflineCoverage,
  type OfflineCoverage,
} from "@/pwa";

interface CoverageText {
  /** Menu heading. */
  label: string;
  /** Second line under the heading, when the map isn't covered. */
  note?: string;
  /** Banner shown while the device is offline. */
  banner: string;
  /** Something works offline (cloud icon, check mark). */
  saved: boolean;
  /** "Save this map for offline" would add something. */
  canSave: boolean;
}

/** Everything the offline views say, per state, in plain words. */
const COVERAGE_TEXT: Record<OfflineCoverage | "checking", CoverageText> = {
  checking: {
    label: "Checking what is saved…",
    banner: "Offline: checking what is saved",
    saved: false,
    canSave: false,
  },
  none: {
    label: "Not saved for offline yet",
    banner: "Offline: the atlas isn't saved on this device",
    saved: false,
    canSave: true,
  },
  notes: {
    label: "Works offline: the notes; pictures you have opened",
    note: "This map is not saved yet",
    banner: "Offline: showing the saved notes; this map isn't saved",
    saved: true,
    canSave: true,
  },
  "notes-map-online": {
    label: "Works offline: the notes; pictures you have opened",
    note: "This map's pictures come from another site and aren't saved",
    banner: "Offline: showing the saved notes; this map needs the internet",
    saved: true,
    canSave: false,
  },
  "notes-and-map": {
    label: "Works offline: this map and the notes; pictures you have opened",
    banner: "Offline: showing the saved map and notes",
    saved: true,
    canSave: false,
  },
};

/** What is stored for the map on screen; one shared read for every view. */
function useCoverageText(): CoverageText {
  const coverage = useSyncExternalStore(subscribeOfflineCoverage, getOfflineCoverageSnapshot);
  return COVERAGE_TEXT[coverage ?? "checking"];
}

/**
 * The "update available" toast. It sits in the map's notice dock
 * (MapNoticeDock), so it never covers the map controls and stays under every
 * scrim. Prompt mode: the new service worker waits until the player taps
 * Refresh (or closes every tab of the atlas), so until then it shows on every
 * load. "Later" hides it for this page only.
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
      <span className="min-w-0 flex-1">
        Atlas update available. Refresh to load the newest version.
      </span>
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

/**
 * Floating offline indicator for /atlas, under the toolbar.
 * Hidden in dev, where the SW is intentionally not registered.
 */
export function OfflineStatus() {
  const enabled = shouldEnableServiceWorker();
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const text = useCoverageText();

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (!enabled || online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-14 left-1/2 -translate-x-1/2 z-toast flex w-max max-w-[calc(100vw-1.5rem)] items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-card text-xs text-muted-foreground shadow"
    >
      <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {text.banner}
    </div>
  );
}

interface OfflineMenuProps {
  className?: string;
  /** A full-width labelled row, for the phone menu drawer (R-38). */
  row?: boolean;
}

const SAVE_MESSAGES = {
  offline: "You're offline. Connect to save",
  failed: "Couldn't save everything. Try again",
  unsupported: "This browser can't save pages for offline use",
} as const;

/** Compact dropdown trigger to be placed in the toolbar. */
export function OfflineMenu({ className, row = false }: OfflineMenuProps) {
  const enabled = shouldEnableServiceWorker();
  const [busy, setBusy] = useState<null | "save" | "reload" | "clear">(null);
  const [done, setDone] = useState<null | string>(null);
  const text = useCoverageText();

  // Hide the message after a moment; the cleanup drops the timer on unmount
  // and when a newer message replaces it.
  useEffect(() => {
    if (done === null) return;
    const timer = setTimeout(() => setDone(null), 1800);
    return () => clearTimeout(timer);
  }, [done]);

  if (!enabled) return null;

  const flash = (message: string) => setDone(message);

  const handleSave = async () => {
    setBusy("save");
    const result = await saveCurrentMapForOffline();
    setBusy(null);
    flash(result.ok ? "This map is saved for offline" : SAVE_MESSAGES[result.reason]);
  };
  const handleReload = async () => {
    setBusy("reload");
    const result = await reloadLatestAtlas();
    setBusy(null);
    // The page is reloading on success; this state rarely paints. Set it
    // anyway so the menu is never left looking stuck if the reload is slow.
    flash(result.ok ? "Loading latest atlas…" : "You're offline. Reconnect to get the latest");
  };
  const handleClear = async () => {
    setBusy("clear");
    await clearOfflineCache();
    setBusy(null);
    flash("Offline cache cleared");
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && void refreshOfflineCoverage()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={row ? "default" : "icon"}
          aria-label={row ? undefined : "Offline options"}
          className={
            row
              ? `h-auto min-h-10 w-full justify-start gap-3 whitespace-normal px-3 font-normal ${className ?? ""}`
              : className
          }
          title={text.label}
        >
          {text.saved ? (
            <Cloud className="h-4 w-4" aria-hidden="true" />
          ) : (
            <CloudOff className="h-4 w-4" aria-hidden="true" />
          )}
          {row && (
            <>
              <span className="flex-1 text-left">
                Offline options
                <span className="block text-xs text-muted-foreground">{text.label}</span>
              </span>
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={row ? "start" : "end"} className="w-64">
        <DropdownMenuLabel className="flex items-start gap-2 text-xs font-normal">
          {text.saved ? (
            <CheckCircle2
              className="h-3.5 w-3.5 mt-0.5 shrink-0 text-green-500"
              aria-hidden="true"
            />
          ) : (
            <CloudOff className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <span>{text.label}</span>
        </DropdownMenuLabel>
        {text.note && (
          <div className="px-2 pb-1.5 pl-[1.875rem] text-[11px] text-muted-foreground">
            {text.note}
          </div>
        )}
        <DropdownMenuSeparator />
        {text.canSave && (
          <DropdownMenuItem
            className="atlas-phone-target"
            onClick={handleSave}
            disabled={busy !== null}
          >
            <Download className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Save this map for offline
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="atlas-phone-target"
          onClick={handleReload}
          disabled={busy !== null}
        >
          <RefreshCw className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Reload latest atlas
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleClear}
          disabled={busy !== null}
          className="flex-col items-start gap-0.5"
        >
          <span className="flex items-center">
            <Trash2 className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Clear offline cache
          </span>
          <span className="pl-[1.375rem] text-[11px] text-muted-foreground">
            Removes saved notes, maps and pictures; the app itself stays
          </span>
        </DropdownMenuItem>
        {done && (
          <>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-[11px] text-muted-foreground">{done}</div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
