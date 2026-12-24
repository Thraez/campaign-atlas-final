/**
 * Whose eyes the map is seen through, and what its marks mean, beside the zoom
 * buttons: the same corner as the player site's own key.
 */
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";

export function MapKey({
  campaign,
  onMap,
  onShowAll,
}: {
  /** The chosen campaign's name, or null while everything is shown. */
  campaign: string | null;
  /** A map is on screen, not the ocean. */
  onMap: boolean;
  onShowAll: () => void;
}) {
  if (campaign === null && !onMap) return null;
  return (
    <div className="pointer-events-none absolute left-[56px] right-3 top-3 z-map-control flex">
      <div
        className={`pointer-events-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-card/95 px-3 py-1.5 text-xs ${campaign === null ? "text-muted-foreground" : "border-primary/60"}`}
      >
        {campaign === null ? (
          <span className="flex flex-wrap items-center gap-x-1.5">
            <Dashed /> or <Striped /> hidden from players
          </span>
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <Eye className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                As <strong className="font-semibold">{campaign}</strong> sees it. Faded or striped:
                hidden from them.
              </span>
            </span>
            <Button variant="link" size="sm" className="h-6 min-h-0 px-0" onClick={onShowAll}>
              Show everything
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

const Dashed = () => (
  <span className="inline-flex items-center gap-1.5">
    <span
      aria-hidden
      className="inline-block h-3.5 w-3.5 rounded-full border border-dashed border-foreground"
    />
    Dashed ring
  </span>
);

const Striped = () => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className="editor-striped inline-block h-3.5 w-5 rounded-sm border" />
    stripes:
  </span>
);
