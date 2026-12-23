/**
 * The atlas search palette — the Cmd/Ctrl-K overlay that searches entity
 * titles, lore body, and tags, with type/tag/this-map/recently-revealed
 * filters and keyboard navigation.
 *
 * Extracted verbatim from AtlasViewer so it lives beside its collaborators
 * (`snippet`, and `search.ts`, which owns matching and ranking) and can be tested in isolation — it takes
 * plain props and calls callbacks, with no react-leaflet dependency.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapPlacement } from "@/atlas/content/schema";
import type { SearchIndexEntry } from "@/atlas/content/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, MapPin, CalendarClock } from "lucide-react";
import { Link } from "react-router";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { FilterChip } from "@/atlas/FilterChip";
import { snippet, highlightMatch } from "@/atlas/search/snippet";
import { compileQuery, highlightTerm, searchEntries } from "@/atlas/search/search";
import { sanitizeAtlasHtml } from "@/atlas/sanitizeHtml";
import { loadVisitedOrdered } from "@/atlas/visited/visitedPlaces";

interface SearchPaletteProps {
  /** False when nothing in the atlas has a date. */
  showTimeline?: boolean;
  query: string;
  setQuery: (q: string) => void;
  index: SearchIndexEntry[];
  placements: MapPlacement[];
  /** False on the ocean: there is no "this map" to keep to. */
  onMap?: boolean;
  onPick: (id: string, fly: boolean) => void;
  onClose: () => void;
}

/**
 * Hook: fetch `atlas/revealed.json` (`{ ids }`, the notes new since the
 * previous publish, written and committed by publish: see
 * `scripts/atlas/revealed.ts`) and return those ids that are in `index`.
 * Returns null while loading, or when the file is missing or of another shape
 * (the filter is then unavailable).
 *
 * `indexRef` lets the effect (which only needs to run once, at mount) read
 * the latest `index` without re-fetching on every re-render.
 */
function useRecentlyRevealedIds(index: SearchIndexEntry[]): Set<string> | null {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);
  useEffect(() => {
    let mounted = true;
    const base = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "/");
    fetch(`${base}atlas/revealed.json`, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((revealed: unknown) => {
        if (!mounted) return;
        const list = (revealed as { ids?: unknown } | null)?.ids;
        if (!Array.isArray(list)) {
          setIds(null);
          return;
        }
        const revealedIds = new Set(list.filter((id): id is string => typeof id === "string"));
        const out = new Set<string>();
        for (const e of indexRef.current) {
          if (revealedIds.has(e.id)) out.add(e.id);
        }
        setIds(out);
      })
      .catch(() => {
        if (mounted) setIds(null);
      });
    return () => {
      mounted = false;
    };
  }, []);
  return ids;
}

export function SearchPalette({
  query,
  setQuery,
  index,
  placements,
  onPick,
  onClose,
  showTimeline = true,
  onMap = true,
}: SearchPaletteProps) {
  const placedIds = useMemo(() => new Set(placements.map((p) => p.entityId)), [placements]);
  const [activeType, setActiveType] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  /** "This map only" — restricts results to entities placed on the current map. */
  const [thisMapOnly, setThisMapOnly] = useState(false);
  /** "Recently revealed" — entities not present in the previous publish snapshot. */
  const [recentOnly, setRecentOnly] = useState(false);
  const recentlyRevealed = useRecentlyRevealedIds(index);
  const listRef = useRef<HTMLDivElement>(null);
  // Capture the element that had focus before the palette opened so it can be
  // restored when the palette closes (regardless of how it closes).
  const triggerRef = useRef<HTMLElement | null>(
    typeof document !== "undefined" ? (document.activeElement as HTMLElement) : null,
  );
  const dialogRef = useRef<HTMLDivElement>(null);

  const allTypes = useMemo(() => {
    const m = new Map<string, number>();
    index.forEach((e) => m.set(e.type, (m.get(e.type) ?? 0) + 1));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [index]);

  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    index.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return Array.from(m.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [index]);

  const {
    items: results,
    total: resultTotal,
    isRecentlyViewed,
  } = useMemo(() => {
    let pool = index;
    if (activeType) pool = pool.filter((e) => e.type === activeType);
    if (activeTag) pool = pool.filter((e) => e.tags.includes(activeTag));
    if (thisMapOnly) pool = pool.filter((e) => placedIds.has(e.id));
    if (recentOnly && recentlyRevealed) pool = pool.filter((e) => recentlyRevealed.has(e.id));

    // Matching and ranking belong to the shared search module (same rule as
    // Browse and Timeline); the palette only adds snippets and highlights.
    // A blank query, or one of only empty quotes, shows recently viewed.
    const q = compileQuery(query);
    if (q.isEmpty) {
      const visitedIds = loadVisitedOrdered();
      if (visitedIds.length > 0) {
        const indexIdSet = new Set(pool.map((e) => e.id));
        const visitedInPool = visitedIds.filter((id) => indexIdSet.has(id));
        if (visitedInPool.length > 0) {
          const idMap = new Map(pool.map((e) => [e.id, e]));
          const items = visitedInPool.slice(0, 40).map((id) => ({
            e: idMap.get(id)!,
            snip: null as string | null,
            titleHtml: null as string | null,
          }));
          return { items, total: visitedInPool.length, isRecentlyViewed: true };
        }
      }
      return {
        items: pool
          .slice(0, 40)
          .map((e) => ({ e, snip: null as string | null, titleHtml: null as string | null })),
        total: pool.length,
        isRecentlyViewed: false,
      };
    }

    const scored = searchEntries(pool, q);
    const mark = highlightTerm(q);
    return {
      items: scored.slice(0, 40).map((e) => ({
        e,
        snip: snippet(e.bodyText ?? e.searchText, e.searchText, mark),
        titleHtml: highlightMatch(e.title, mark),
      })),
      total: scored.length,
      isRecentlyViewed: false,
    };
  }, [query, index, activeType, activeTag, thisMapOnly, placedIds, recentOnly, recentlyRevealed]);

  // Reset selection and scroll position when filters or query change.
  useEffect(() => {
    setActiveIndex(-1);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query, activeType, activeTag, thisMapOnly, recentOnly]);

  // Scroll active item into view.
  useEffect(() => {
    if (activeIndex < 0) return;
    const el = listRef.current?.querySelector(
      `[data-index="${activeIndex}"]`,
    ) as HTMLElement | null;
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  // Restore focus to whatever was focused before the palette opened.
  useEffect(() => {
    const trigger = triggerRef.current;
    return () => {
      trigger?.focus();
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") {
      if (!dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (results.length === 0) return;
    // Enter on a filter, a result or the Timeline link presses that.
    if (e.key === "Enter" && !(e.target instanceof HTMLInputElement)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const idx = activeIndex >= 0 ? activeIndex : 0;
      const r = results[idx];
      if (r) onPick(r.e.id, placedIds.has(r.e.id));
    }
  };
  const filtered = !!activeType || !!activeTag || thisMapOnly || recentOnly;
  const clearFilters = () => {
    setActiveType(null);
    setActiveTag(null);
    setThisMapOnly(false);
    setRecentOnly(false);
    // The button goes away: carry on typing.
    dialogRef.current?.querySelector("input")?.focus();
  };
  const countLabel = resultTotal === 1 ? "1 match" : `${resultTotal} matches`;

  // Stable option id for the currently active result — used for aria-activedescendant.
  const activeResultId =
    activeIndex >= 0 && results[activeIndex] ? `sp-result-${results[activeIndex].e.id}` : undefined;

  return (
    <div
      className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search the atlas"
        className="w-full max-w-2xl bg-card border border-border rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input
            autoFocus
            aria-label="Search"
            aria-activedescendant={activeResultId}
            aria-controls="sp-results-listbox"
            placeholder="Search titles, stories and tags…"
            title='"Quotes" find an exact phrase'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 p-0 h-auto max-md:h-10"
          />
          {showTimeline && (
            <Link
              to="/atlas/timeline"
              onClick={onClose}
              className="atlas-phone-target inline-flex items-center text-[11px] text-muted-foreground hover:text-foreground whitespace-nowrap"
            >
              Timeline →
            </Link>
          )}
        </div>

        <div className="flex flex-wrap gap-1 px-3 py-2 border-b border-border/50 bg-muted/20">
          {onMap && (
            <FilterChip
              pressed={thisMapOnly}
              onClick={() => setThisMapOnly((v) => !v)}
              title="Only what is on the map in view"
            >
              <MapPin className="h-3 w-3" aria-hidden="true" /> this map only
            </FilterChip>
          )}
          {recentlyRevealed && recentlyRevealed.size > 0 && (
            <FilterChip
              pressed={recentOnly}
              onClick={() => setRecentOnly((v) => !v)}
              title={`${recentlyRevealed.size} new since the last update`}
            >
              <CalendarClock className="h-3 w-3" /> recent ({recentlyRevealed.size})
            </FilterChip>
          )}
          <span className="w-full h-0" />
          {(allTypes.length > 1 || allTags.length > 0) && (
            <>
              <FilterChip pressed={activeType === null} onClick={() => setActiveType(null)}>
                all
              </FilterChip>
              {allTypes.map(([t, n]) => {
                const label = playerTypeLabel(t);
                if (!label) return null;
                return (
                  <FilterChip
                    key={t}
                    pressed={activeType === t}
                    onClick={() => setActiveType(activeType === t ? null : t)}
                  >
                    {label} <span className="opacity-80">{n}</span>
                  </FilterChip>
                );
              })}
              {allTags.length > 0 && <span className="w-full h-0" />}
              {allTags.map(([t, n]) => (
                <FilterChip
                  key={t}
                  variant="tag"
                  pressed={activeTag === t}
                  onClick={() => setActiveTag(activeTag === t ? null : t)}
                >
                  #{t} <span className="opacity-80">{n}</span>
                </FilterChip>
              ))}
            </>
          )}
        </div>

        {results.length > 0 && !isRecentlyViewed && (
          <div className="px-3 py-1 text-[10px] text-muted-foreground border-b border-border/50 bg-muted/10">
            {countLabel}
            {resultTotal > 40 && <span className="ml-1">(showing first 40)</span>}
          </div>
        )}

        {/* Polite live region announces result count to screen readers when the query changes.
            Uses "result/results" (not "match/matches") to keep text distinct from the visible
            count label, so tests can target each element unambiguously. */}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {!isRecentlyViewed
            ? results.length === 0
              ? "No results"
              : `${resultTotal} ${resultTotal === 1 ? "result" : "results"}`
            : ""}
        </div>

        <div
          ref={listRef}
          id="sp-results-listbox"
          role="listbox"
          aria-label="Search results"
          className="max-h-[60vh] overflow-y-auto"
        >
          {results.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground text-center space-y-3">
              <p>
                {query.trim()
                  ? `Nothing found for "${query.trim()}".`
                  : "Nothing here with these filters."}
              </p>
              {filtered ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <p className="text-xs">Try a shorter word, or part of a name.</p>
              )}
            </div>
          ) : (
            <>
              {isRecentlyViewed && (
                <div className="px-3 py-1 text-[10px] text-muted-foreground uppercase tracking-wider border-b border-border/50 bg-muted/10">
                  Recently viewed
                </div>
              )}
              {results.map(({ e: r, snip, titleHtml }, i) => {
                const placed = placedIds.has(r.id);
                const active = i === activeIndex;
                return (
                  <button
                    key={r.id}
                    id={`sp-result-${r.id}`}
                    role="option"
                    aria-selected={active}
                    data-index={i}
                    onClick={() => onPick(r.id, placed)}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={`w-full text-left px-3 py-2 border-b border-border/50 last:border-b-0 ${
                      active ? "bg-accent/60" : "hover:bg-accent/40"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {titleHtml ? (
                        <span
                          className="font-medium text-sm"
                          dangerouslySetInnerHTML={{ __html: sanitizeAtlasHtml(titleHtml) }}
                        />
                      ) : (
                        <span className="font-medium text-sm">{r.title}</span>
                      )}
                      {playerTypeLabel(r.type) && (
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          {playerTypeLabel(r.type)}
                        </span>
                      )}
                      {r.dateLabel && (
                        <span className="text-[10px] text-muted-foreground">· {r.dateLabel}</span>
                      )}
                      {placed && <MapPin className="h-3 w-3 text-primary ml-auto" />}
                    </div>
                    {snip ? (
                      <div
                        className="text-xs text-muted-foreground line-clamp-2"
                        dangerouslySetInnerHTML={{ __html: sanitizeAtlasHtml(snip) }}
                      />
                    ) : (
                      r.summary && (
                        <div className="text-xs text-muted-foreground line-clamp-1">
                          {r.summary}
                        </div>
                      )
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
