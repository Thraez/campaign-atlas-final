/**
 * The viewer's breadcrumb (R-33): "Ocean > <map> > <child>", each crumb but the
 * last a button that goes back to that level. v2 output only; a v1 atlas has no
 * ocean and no breadcrumb.
 *
 * On a phone bar (`compact`, R-38) a trail longer than three levels folds its
 * earlier levels into a "…" menu, and the buttons are 40 px tall. With large text
 * more levels fold, until the name of the map in view can be read.
 *
 * PLAYER-SAFE: reads only the map tree.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { breadcrumb, type BreadcrumbItem, type MapTree } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { collapseCrumbs } from "./collapseCrumbs";

const labelOf = (c: BreadcrumbItem) => (c.kind === "ocean" ? "Ocean" : c.map.name);
const targetOf = (c: BreadcrumbItem): TreeView =>
  c.kind === "ocean" ? c : { kind: "map", mapId: c.map.id };
const keyOf = (c: BreadcrumbItem) => (c.kind === "ocean" ? "ocean" : c.map.id);

export const COMPACT_MAX_CRUMBS = 3;

/** A name cut to less than this many root font sizes can't be read. */
const READABLE_REM = 5;

const rootFontPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

export function MapBreadcrumb({
  tree,
  view,
  onGo,
  compact = false,
}: {
  tree: MapTree;
  view: TreeView;
  onGo: (view: TreeView) => void;
  compact?: boolean;
}) {
  const crumbs = view.kind === "map" ? breadcrumb(tree, view.mapId) : [{ kind: "ocean" as const }];
  const viewKey = view.kind === "map" ? view.mapId : "ocean";
  /** Levels folded on top of the usual ones, for one map and one screen width. */
  const [extra, setExtra] = useState({ viewKey, levels: 0 });
  const levels = extra.viewKey === viewKey ? extra.levels : 0;
  const { hidden, shown } = compact
    ? collapseCrumbs(crumbs, COMPACT_MAX_CRUMBS - levels)
    : { hidden: [], shown: crumbs };
  const lastRef = useRef<HTMLSpanElement>(null);
  const canFold = compact && shown.length > 1;
  useLayoutEffect(() => {
    const el = lastRef.current;
    if (!el || !canFold) return;
    const cut = el.scrollWidth > el.clientWidth && el.clientWidth < READABLE_REM * rootFontPx();
    if (cut) setExtra({ viewKey, levels: levels + 1 });
    // `extra`: a new one asks to look again, though it may say the same.
  }, [viewKey, levels, canFold, extra]);
  useEffect(() => {
    if (!compact) return;
    const again = () => setExtra({ viewKey: "", levels: 0 });
    window.addEventListener("resize", again);
    // Larger text without a new screen size: the trail grows with it.
    const el = navRef.current;
    let text: number | null = null;
    const observer =
      el && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const now = rootFontPx();
            if (text !== null && text !== now) again();
            text = now;
          })
        : null;
    if (el) observer?.observe(el);
    return () => {
      window.removeEventListener("resize", again);
      observer?.disconnect();
    };
  }, [compact]);
  const tap = compact ? "min-h-10 min-w-10 px-1" : "";
  const navRef = useRef<HTMLElement>(null);
  const sep = (
    <span aria-hidden="true" className="shrink-0 text-muted-foreground">
      &gt;
    </span>
  );
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 text-sm" ref={navRef} tabIndex={-1}>
      {/* Room inside the clip for the 4px focus ring. Above, below and on the
          left the clip grows by 4px (nothing overflows that way). On the right
          it stays at the nav's edge, so a trail too long for the nav is still
          cut there: the room comes out of the inside instead (pr-1). */}
      <ol className="flex items-center gap-1 min-w-0 overflow-hidden whitespace-nowrap py-1 -my-1 pl-1 -ml-1 pr-1">
        {hidden.length > 0 && (
          <li className="flex items-center gap-1 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Earlier levels"
                  className="atlas-focus-ring flex min-h-10 min-w-[40px] items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={(e) => {
                  // The chosen level re-renders the trail; keep focus in it.
                  e.preventDefault();
                  navRef.current?.focus();
                }}
              >
                {hidden.map((c) => (
                  <DropdownMenuItem
                    key={keyOf(c)}
                    className="min-h-10"
                    onSelect={() => onGo(targetOf(c))}
                  >
                    {labelOf(c)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        )}
        {shown.map((c, i) => {
          const last = i === shown.length - 1;
          return (
            <li
              key={keyOf(c)}
              className={`flex items-center gap-1 min-w-0 ${
                // Too long for the bar: the earlier levels give up all their room
                // before the last one shortens, and every cut ends in an ellipsis.
                last ? "" : "min-w-10 shrink-[9999]"
              }`}
            >
              {(i > 0 || hidden.length > 0) && sep}
              {last ? (
                <span
                  ref={lastRef}
                  aria-current="page"
                  className={`font-medium text-foreground ${
                    // Alone in the bar and still too long: a second line before a cut.
                    compact && shown.length === 1 ? "line-clamp-2 whitespace-normal" : "truncate"
                  }`}
                >
                  {labelOf(c)}
                </span>
              ) : (
                <button
                  type="button"
                  title={labelOf(c)}
                  onClick={() => onGo(targetOf(c))}
                  className={`atlas-focus-ring rounded-sm truncate text-muted-foreground hover:text-foreground underline-offset-2 hover:underline ${tap}`}
                >
                  {labelOf(c)}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
