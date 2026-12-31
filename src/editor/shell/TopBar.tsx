/** The top bar (ADR-0006, E0): where you are, whose view, saved or not, undo and redo. */
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CircleHelp,
  Eye,
  EyeOff,
  Loader2,
  MonitorPlay,
  Redo2,
  Search,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BreadcrumbItem } from "@/atlas/ocean/mapTree";
import type { SaveState } from "../store";
import { selectOf } from "../panels/fields";
import { useIsTyping } from "../panels/typing";

type HiddenHere = () => { from: string; why: string } | null;

/** A component of its own: it asks after every campaign is worked out (R-68), not before. */
function HiddenChip({ here }: { here: HiddenHere }) {
  const hidden = here();
  if (!hidden) return null;
  return (
    <span
      title={hidden.why}
      className="ml-2 flex min-w-20 shrink-[5] items-center gap-1 rounded-full border border-primary/60 px-2 py-0.5 text-xs text-primary"
    >
      <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">Hidden from {hidden.from}</span>
      <span className="sr-only">. {hidden.why}</span>
    </span>
  );
}

/** The maps between the ocean and the one on screen, under one button. */
function FoldedTrail({
  maps,
  onOpen,
}: {
  maps: BreadcrumbItem[];
  onOpen: (mapId: string | null) => void;
}) {
  return (
    <li className="flex shrink-0 items-center 2xl:hidden">
      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="The maps in between"
          title={maps.map((c) => (c.kind === "ocean" ? "Ocean" : c.map.name)).join(" > ")}
          className="rounded px-2 py-1 text-sm text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          …
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {maps.map(
            (c) =>
              c.kind !== "ocean" && (
                <DropdownMenuItem key={c.map.id} onSelect={() => onOpen(c.map.id)}>
                  {c.map.name}
                </DropdownMenuItem>
              ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

export function TopBar({
  crumbs,
  hiddenHere,
  testWorld,
  campaigns,
  campaign,
  save,
  changedElsewhere,
  undo,
  redo,
  onOpen,
  onFind,
  onCampaign,
  onUndo,
  onRedo,
  onRetry,
  onReload,
  onKeepMine,
  onHistory,
  onHelp,
  onPreview,
  onPublish,
  onTable,
}: {
  crumbs: BreadcrumbItem[];
  /** Whose players don't get the map on screen, and why. */
  hiddenHere: HiddenHere;
  /** The invented test world is open, not the real one. */
  testWorld: boolean;
  campaigns: { id: string; name: string }[];
  /** "" shows everything as is. */
  campaign: string;
  save: SaveState;
  /** What was changed on disk meanwhile, as "The Low Bridge changed". */
  changedElsewhere: string;
  undo: string | null;
  redo: string | null;
  onOpen: (mapId: string | null) => void;
  onFind: () => void;
  onCampaign: (id: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onRetry: () => void;
  onReload: () => void;
  onKeepMine: () => void;
  /** Open Earlier versions. */
  onHistory: () => void;
  onHelp: () => void;
  onPreview: () => void;
  onPublish: () => void;
  /** Open the table window's bar. */
  onTable: () => void;
}) {
  // A deep map's trail is folded in the middle where the bar has no room for it.
  const folds = crumbs.length > 3;
  const middle = folds ? crumbs.slice(1, -1) : [];
  return (
    <>
      <header className="z-chrome flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b bg-card px-3 py-1">
        <nav
          aria-label="Where you are"
          className="flex min-w-0 max-w-full flex-1 basis-72 items-center"
        >
          <ol className="flex min-w-0 items-center">
            {crumbs.flatMap((c, i) => {
              const last = i === crumbs.length - 1;
              const id = c.kind === "ocean" ? null : c.map.id;
              const crumb = (
                <li
                  key={id ?? " ocean"}
                  className={`min-w-0 items-center ${folds && i > 0 && !last ? "hidden 2xl:flex" : "flex"} ${i === 0 ? "shrink-0" : last ? "min-w-24" : "shrink-[20]"}`}
                  title={c.kind === "ocean" ? undefined : c.map.name}
                >
                  {i > 0 && (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <button
                    type="button"
                    aria-current={last ? "page" : undefined}
                    onClick={() => onOpen(id)}
                    className={`truncate rounded px-2 py-1 text-sm hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${last ? "font-semibold" : "text-muted-foreground"}`}
                  >
                    {c.kind === "ocean" ? "Ocean" : c.map.name}
                  </button>
                </li>
              );
              return folds && last
                ? [<FoldedTrail key=" folded" maps={middle} onOpen={onOpen} />, crumb]
                : [crumb];
            })}
          </ol>
          {testWorld && (
            <span
              title="An invented world to try things in. Nothing here touches the real atlas."
              className="ml-2 shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground"
            >
              Test world
            </span>
          )}
          <HiddenChip here={hiddenHere} />
        </nav>
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <SaveChip save={save} onRetry={onRetry} onHistory={onHistory} />
          <div className="flex shrink-0">
            <Button
              variant="ghost"
              size="icon"
              disabled={!undo}
              onClick={onUndo}
              aria-label={undo ? `Undo: ${undo}` : "Undo"}
              title={undo ? `Undo: ${undo} (Ctrl+Z)` : "Nothing to undo"}
            >
              <Undo2 />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={!redo}
              onClick={onRedo}
              aria-label={redo ? `Redo: ${redo}` : "Redo"}
              title={redo ? `Redo: ${redo} (Ctrl+Y)` : "Nothing to redo"}
            >
              <Redo2 />
            </Button>
          </div>
          <Button variant="secondary" size="sm" onClick={onFind} title="Find (Ctrl+K)">
            <Search /> Find
            <kbd className="hidden rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground 2xl:inline">
              Ctrl K
            </kbd>
          </Button>
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            <Eye className={`h-4 w-4 ${campaign ? "text-primary" : ""}`} aria-hidden />
            <span className="hidden 2xl:inline" aria-hidden>
              Show
            </span>
            <select
              aria-label="Show what a campaign can see"
              className={`${selectOf("w-auto min-w-44 max-w-72")} text-foreground ${campaign ? "border-primary" : ""}`}
              value={campaign}
              onChange={(e) => onCampaign(e.target.value)}
            >
              <option value="">Everything (DM)</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  Seen by {c.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            size="sm"
            onClick={onTable}
            title="Show your players the map on a second screen"
          >
            <MonitorPlay /> Table
          </Button>
          <Button variant="secondary" size="sm" onClick={onPreview}>
            Preview as players
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-primary text-primary hover:bg-primary/15 hover:text-primary"
            onClick={onPublish}
          >
            Publish
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onHelp}
            aria-label="Keys and help"
            title="Keys and help (?)"
          >
            <CircleHelp />
          </Button>
        </div>
      </header>
      <div role="status" className="shrink-0">
        {save.kind === "conflict" && (
          <ChangedElsewhere
            what={changedElsewhere}
            paths={save.paths}
            onReload={onReload}
            onKeepMine={onKeepMine}
          />
        )}
      </div>
    </>
  );
}

/** A line of its own under the bar, so that the bar keeps its place. */
function ChangedElsewhere({
  what,
  paths,
  onReload,
  onKeepMine,
}: {
  what: string;
  paths: string[];
  onReload: () => void;
  onKeepMine: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-destructive bg-destructive/20 px-3 py-1 text-xs">
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 basis-60" title={paths.join(", ")}>
        {what} in another window or program. <strong>Reload</strong> takes that version,{" "}
        <strong>Keep mine</strong> puts yours in its place. The other one is kept under Earlier
        versions.
      </span>
      <Button
        size="sm"
        variant="secondary"
        className="h-7 px-2"
        onClick={onReload}
        title="Take what is on disk. What you hadn't saved is kept under Earlier versions."
      >
        Reload
      </Button>
      <Button
        size="sm"
        className="h-7 px-2"
        onClick={onKeepMine}
        title="Save what you have here over it. What was on disk is kept under Earlier versions."
      >
        Keep mine
      </Button>
    </div>
  );
}

/** Saved or not. A change from elsewhere has its own line (`ChangedElsewhere`). */
function SaveChip({
  save,
  onRetry,
  onHistory,
}: {
  save: SaveState;
  onRetry: () => void;
  onHistory: () => void;
}) {
  const typing = useIsTyping();
  const quiet = "flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground";
  const loud =
    "flex min-w-0 items-center gap-2 rounded border border-destructive bg-destructive/20 px-2 py-1 text-xs";
  return (
    <div role="status" className="flex min-w-0">
      {save.kind === "saved" && typing && (
        <span className={quiet} title="It is saved when you leave the field">
          Not saved yet
        </span>
      )}
      {save.kind === "saved" && !typing && (
        <button
          type="button"
          onClick={onHistory}
          title="See earlier versions"
          className={`${quiet} rounded px-1.5 py-1 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
        >
          <Check className="h-4 w-4" aria-hidden /> Saved
        </button>
      )}
      {save.kind === "saving" && (
        <span className={quiet}>
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> Saving
        </span>
      )}
      {save.kind === "failed" && (
        <span className={loud}>
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate" title={save.message}>
            Not saved: {save.message}
          </span>
          <Button size="sm" className="h-7 px-2" onClick={onRetry}>
            Retry
          </Button>
        </span>
      )}
    </div>
  );
}
