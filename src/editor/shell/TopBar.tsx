/** The top bar (ADR-0006, E0): where you are, whose view, saved or not, undo and redo. */
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Eye,
  Loader2,
  Redo2,
  Search,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BreadcrumbItem } from "@/atlas/ocean/mapTree";
import type { SaveState } from "../store";
import { selectOf } from "../panels/fields";

export function TopBar({
  crumbs,
  campaigns,
  campaign,
  save,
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
  onPreview,
  onPublish,
}: {
  crumbs: BreadcrumbItem[];
  campaigns: { id: string; name: string }[];
  /** "" shows everything as is. */
  campaign: string;
  save: SaveState;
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
  onPreview: () => void;
  onPublish: () => void;
}) {
  return (
    <header className="z-chrome flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-card px-3 py-1">
      <nav aria-label="Where you are" className="flex min-w-40 flex-1 items-center">
        <ol className="flex min-w-0 items-center">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            const id = c.kind === "ocean" ? null : c.map.id;
            return (
              <li
                key={id ?? " ocean"}
                className="flex min-w-0 items-center"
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
          })}
        </ol>
      </nav>
      <SaveChip save={save} onRetry={onRetry} onReload={onReload} onKeepMine={onKeepMine} />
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
          title={redo ? `Redo: ${redo} (Ctrl+Shift+Z)` : "Nothing to redo"}
        >
          <Redo2 />
        </Button>
      </div>
      <Button variant="secondary" size="sm" onClick={onFind} title="Find (Ctrl+K)">
        <Search /> Find
        <kbd className="hidden rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground xl:inline">
          Ctrl K
        </kbd>
      </Button>
      <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        <Eye className={`h-4 w-4 ${campaign ? "text-primary" : ""}`} aria-hidden />
        <span className="hidden xl:inline" aria-hidden>
          Show
        </span>
        <select
          aria-label="Show what a campaign can see"
          className={`${selectOf("w-44 xl:w-52")} text-foreground ${campaign ? "border-primary" : ""}`}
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
    </header>
  );
}

function SaveChip({
  save,
  onRetry,
  onReload,
  onKeepMine,
}: {
  save: SaveState;
  onRetry: () => void;
  onReload: () => void;
  onKeepMine: () => void;
}) {
  const quiet = "flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground";
  const loud =
    "flex min-w-0 items-center gap-2 rounded border border-destructive bg-destructive/20 px-2 py-1 text-xs";
  return (
    <div role="status" className="flex min-w-0">
      {save.kind === "saved" && (
        <span className={quiet}>
          <Check className="h-4 w-4" aria-hidden /> Saved
        </span>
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
      {save.kind === "conflict" && (
        <span className={loud}>
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate" title={save.paths.join(", ")}>
            Changed on disk by something else
          </span>
          <Button size="sm" variant="secondary" className="h-7 px-2" onClick={onReload}>
            Reload
          </Button>
          <Button size="sm" className="h-7 px-2" onClick={onKeepMine}>
            Keep mine
          </Button>
        </span>
      )}
    </div>
  );
}
