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
import {
  CloudOff,
  Cloud,
  RefreshCw,
  Trash2,
  CheckCircle2,
  Download,
  Smartphone,
} from "lucide-react";
import {
  clearOfflineCache,
  getInstallWay,
  getOfflineCoverageSnapshot,
  promptInstall,
  refreshOfflineCoverage,
  reloadLatestAtlas,
  saveWholeAtlas,
  shouldEnableServiceWorker,
  subscribeInstall,
  subscribeOfflineCoverage,
  type OfflineCoverage,
  type SaveProgress,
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
  /** "Save the whole atlas" would add something. */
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
    label: "Not saved on this device yet",
    banner: "Offline: the atlas isn't saved on this device",
    saved: false,
    canSave: true,
  },
  notes: {
    label: "Works offline: the stories, and pictures you have opened",
    note: "The map in view is not saved yet",
    banner: "Offline: showing the saved stories; this map isn't saved",
    saved: true,
    canSave: true,
  },
  "notes-map-online": {
    label: "Works offline: the stories, and pictures you have opened",
    note: "The pictures of the map in view come from another site and can't be saved",
    banner: "Offline: showing the saved stories; this map needs the internet",
    saved: true,
    canSave: true,
  },
  "notes-and-map": {
    label: "Works offline: the map in view, the stories, and pictures you have opened",
    banner: "Offline: showing the saved map and stories",
    saved: true,
    canSave: true,
  },
  everything: {
    label: "Works offline: the whole atlas",
    banner: "Offline: the whole atlas is saved here",
    saved: true,
    canSave: false,
  },
};

/** What is stored for the map on screen; one shared read for every view. */
function useCoverageText(): CoverageText {
  const coverage = useSyncExternalStore(subscribeOfflineCoverage, getOfflineCoverageSnapshot);
  return COVERAGE_TEXT[coverage ?? "checking"];
}

/** Between two tries to reach the site while it doesn't answer. */
const ASK_AGAIN_MS = 15_000;
/** A phone that wakes up shows the page before its network is back: once is not enough to say offline. */
const MAKE_SURE_MS = 2_000;
/** No answer by then is none: a bad network can swallow a question whole. */
const ANSWER_MS = 10_000;

/**
 * Does the site itself answer? Past the saved copy: the service worker takes no HEAD. A login
 * page in between is an answer too.
 */
async function siteAnswers(): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    const how = { method: "HEAD", cache: "no-store", redirect: "manual" } as const;
    await fetch(import.meta.env.BASE_URL, { ...how, signal: stop.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Offline indicator for /atlas, under the toolbar: a row of its own on a phone
 * or tablet, where a floating one lay over the map's hint and buttons.
 * Hidden in dev, where the SW is intentionally not registered.
 */
export function OfflineStatus() {
  const enabled = shouldEnableServiceWorker();
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  // The browser says "online" for any network, also one that leads nowhere: the site is asked
  // when it opens and when one comes back to its tab.
  const [reached, setReached] = useState(true);
  const text = useCoverageText();

  useEffect(() => {
    if (!enabled || !online) return;
    let gone = false;
    let asking = false;
    let missed = 0;
    /** The tab went away while a question was out: a miss then says nothing. */
    let away = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      if (asking || document.hidden) return;
      clearTimeout(timer);
      asking = true;
      away = false;
      const answers = await siteAnswers();
      asking = false;
      if (gone) return;
      if (!answers && away) return void ask();
      missed = answers ? 0 : missed + 1;
      if (missed !== 1) setReached(answers);
      if (missed) timer = setTimeout(() => void ask(), missed === 1 ? MAKE_SURE_MS : ASK_AGAIN_MS);
    };
    const turned = () => {
      if (!document.hidden) return void ask();
      away = true;
      if (missed === 1) missed = 0;
    };
    void ask();
    document.addEventListener("visibilitychange", turned);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", turned);
    };
  }, [enabled, online]);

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

  if (!enabled || (online && reached)) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-border bg-card px-3 py-1.5 text-xs text-muted-foreground lg:fixed lg:left-1/2 lg:top-[calc(3.5rem+var(--atlas-screen-top,0px))] lg:z-toast lg:w-max lg:-translate-x-1/2 lg:rounded-full lg:border lg:shadow"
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
  failed: "Couldn't save everything. What came in is kept; try again",
  full: "This device is out of space. What came in is kept",
  unsupported: "This browser can't keep pages for offline use",
} as const;

/** "Saving… 12 of 40 files, 18 MB" */
function progressText({ done, total, bytes }: SaveProgress): string {
  if (total === 0) return "Saving…";
  const mb = bytes >= 1e6 ? `, ${Math.round(bytes / 1e6)} MB` : "";
  return `Saving… ${done} of ${total} files${mb}`;
}

/** Compact dropdown trigger to be placed in the toolbar. */
export function OfflineMenu({ className, row = false }: OfflineMenuProps) {
  const enabled = shouldEnableServiceWorker();
  const [busy, setBusy] = useState<null | "save" | "reload" | "clear">(null);
  const [done, setDone] = useState<null | string>(null);
  const [progress, setProgress] = useState<null | string>(null);
  const install = useSyncExternalStore(subscribeInstall, getInstallWay);
  const text = useCoverageText();

  // Hide the message after a moment; the cleanup drops the timer on unmount
  // and when a newer message replaces it.
  useEffect(() => {
    if (done === null) return;
    const timer = setTimeout(() => setDone(null), 4000);
    return () => clearTimeout(timer);
  }, [done]);

  if (!enabled) return null;

  const flash = (message: string) => setDone(message);

  const handleSave = async () => {
    setBusy("save");
    setProgress("Saving…");
    const result = await saveWholeAtlas((p) => setProgress(progressText(p)));
    setProgress(null);
    setBusy(null);
    flash(result.ok ? "The whole atlas is saved here" : SAVE_MESSAGES[result.reason]);
  };
  const handleReload = async () => {
    setBusy("reload");
    const result = await reloadLatestAtlas();
    setBusy(null);
    // The page is reloading on success; this state rarely paints. Set it
    // anyway so the menu is never left looking stuck if the reload is slow.
    flash(result.ok ? "Getting the latest atlas…" : "You're offline. Reconnect to get the latest");
  };
  const handleClear = async () => {
    setBusy("clear");
    await clearOfflineCache();
    setBusy(null);
    flash("Removed from this device");
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && void refreshOfflineCoverage()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={row ? "default" : "icon"}
          aria-label={row ? undefined : "Offline and install"}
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
                Offline and install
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
          <div className="px-2 pb-1.5 pl-[1.875rem] text-[0.6875rem] text-muted-foreground">
            {text.note}
          </div>
        )}
        <DropdownMenuSeparator />
        {text.canSave && (
          <DropdownMenuItem
            className="flex-col items-start gap-0.5"
            // Stays open: the progress shows here.
            onSelect={(e) => {
              e.preventDefault();
              void handleSave();
            }}
            disabled={busy !== null}
          >
            <span className="flex items-center">
              <Download className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Save the whole atlas
            </span>
            <span className="pl-[1.375rem] text-[0.6875rem] text-muted-foreground">
              Every map and picture, for a table with no signal
            </span>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className="atlas-phone-target"
          onClick={handleReload}
          disabled={busy !== null}
        >
          <RefreshCw className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Get the latest atlas
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleClear}
          disabled={busy !== null}
          className="flex-col items-start gap-0.5"
        >
          <span className="flex items-center">
            <Trash2 className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Remove the saved copy
          </span>
          <span className="pl-[1.375rem] text-[0.6875rem] text-muted-foreground">
            Frees the space. Your own notes and visited places stay
          </span>
        </DropdownMenuItem>
        {install === "prompt" && (
          <DropdownMenuItem className="atlas-phone-target" onClick={() => void promptInstall()}>
            <Smartphone className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Install as an app
          </DropdownMenuItem>
        )}
        {install === "ios" && (
          <div className="flex items-start gap-2 px-2 py-1.5 text-[0.6875rem] text-muted-foreground">
            <Smartphone className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
            <span>To install: tap Share in your browser, then Add to Home Screen.</span>
          </div>
        )}
        {(progress ?? done) && (
          <>
            <DropdownMenuSeparator />
            <div role="status" className="px-2 py-1.5 text-[0.6875rem] text-muted-foreground">
              {progress ?? done}
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
