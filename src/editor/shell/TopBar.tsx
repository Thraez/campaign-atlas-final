/** The top bar (ADR-0006, E0): where you are, whose view, saved or not, undo and redo. */
import {
  AlertTriangle,
  Check,
  ChevronRight,
  ListTree,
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
  onTree,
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
  onTree: () => void;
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
    <header className="z-chrome flex h-14 shrink-0 items-center gap-3 border-b bg-card px-3">
      <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center">
        <ol className="flex min-w-0 items-center">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            const id = c.kind === "ocean" ? null : c.map.id;
            return (
              <li key={id ?? " ocean"} className="flex min-w-0 items-center">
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
        <Button
          variant="ghost"
          size="icon"
          className="ml-1 h-8 w-8 shrink-0"
          onClick={onTree}
          aria-label="Open the map tree"
          title="Map tree"
        >
          <ListTree />
        </Button>
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onFind} title="Ctrl+K">
          <Search /> Find
        </Button>
      </nav>
      <SaveChip save={save} onRetry={onRetry} onReload={onReload} onKeepMine={onKeepMine} />
      <select
        aria-label="Show what a campaign can see"
        className={selectOf("w-56")}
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
      <div className="flex">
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
      <Button variant="secondary" size="sm" onClick={onPreview}>
        Preview as players
      </Button>
      <Button size="sm" onClick={onPublish}>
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
