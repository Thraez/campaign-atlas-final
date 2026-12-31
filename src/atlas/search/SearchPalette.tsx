/**
 * The atlas search palette: the Cmd/Ctrl-K overlay that searches names, stories,
 * tags, kinds and places, the maps, and the player's own notes, with filters and
 * keyboard navigation. On a phone it fills the screen, with the filters on one line.
 *
 * Extracted verbatim from AtlasViewer so it lives beside its collaborators
 * (`snippet`, and `search.ts`, which owns matching and ranking) and can be tested in isolation — it takes
 * plain props and calls callbacks, with no react-leaflet dependency.
 */
import {
  Fragment,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MapPlacement } from "@/atlas/content/schema";
import type { SearchIndexEntry } from "@/atlas/content/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Map as MapIcon, MapPin, Sparkles, X } from "lucide-react";
import { Link } from "react-router";
import { playerTypeLabel, typeGroup } from "@/atlas/content/typeLabel";
import { FilterChip } from "@/atlas/FilterChip";
import { snippet, highlightMatch } from "@/atlas/search/snippet";
import {
  closeEntries,
  compileQuery,
  highlightTerms,
  searchBodyText,
  searchEntries,
  toSearchText,
} from "@/atlas/search/search";
import type { MapEntry } from "@/atlas/search/mapEntries";
import { PinNames } from "@/atlas/pins/PinNames";
import { sanitizeAtlasHtml } from "@/atlas/sanitizeHtml";
import { loadVisitedOrdered } from "@/atlas/visited/visitedPlaces";
import { loadAllNotes } from "@/atlas/notes/playerNotes";
import { AtlasImage } from "@/atlas/content/AtlasImage";
import { normalizeAtlasAssetUrl } from "@/atlas/url";

interface SearchPaletteProps {
  /** False when nothing in the atlas has a date. */
  showTimeline?: boolean;
  query: string;
  setQuery: (q: string) => void;
  index: SearchIndexEntry[];
  placements: MapPlacement[];
  /** False on the ocean: there is no "this map" to keep to. */
  onMap?: boolean;
  /** Where an entry is, in words (`whereIs`); shown in its row and searched. */
  whereOf?: (id: string) => string | null;
  /** An entry's first picture, as in atlas.json. Without it rows have no pictures. */
  imageOf?: (id: string) => string | undefined;
  /** The maps this atlas shows, found by name beside the entries. */
  maps?: MapEntry[];
  onPick: (id: string, fly: boolean) => void;
  onPickMap?: (mapId: string) => void;
  onClose: () => void;
}

/** A row's entry: a note, or a map (`mapId`). */
type Found = SearchIndexEntry & Partial<Pick<MapEntry, "mapId" | "where" | "onThisMap">>;

/** One row: the entry, and what to show of it when a query found it. */
interface Row {
  e: Found;
  /** Heading above the first row that has it; rows of one group stand together. */
  group?: string;
  titleHtml?: string | null;
  /** Marks what was found in a pin's name. */
  mark?: (name: string) => string | null;
  textHtml?: string | null;
}

const MAX_ROWS = 40;
const RECENT_ROWS = 8;
/** Maps offered before anything is typed. */
const MAP_ROWS = 6;
const NO_MAPS: MapEntry[] = [];
/** With fewer exact matches than this, near misses are offered too. */
const FEW = 3;

const IN_NOTES = "In your notes";

/** The line under a title when no found text goes there. */
function blurb(e: Found): string {
  // The excerpt is markdown, `[[links]]` and all: only for an index without the plain text.
  return (
    e.summary?.trim() || (e.bodyText ?? "").slice(0, 160).trim() || searchBodyText(e.excerpt ?? "")
  );
}

/** Mark what was found in the title and in the line under it. */
function foundRow(e: Found, terms: string[]): Row {
  const titleHtml = highlightMatch(e.title, terms);
  const mark = (name: string) => highlightMatch(name, terms);
  const named = titleHtml || e.pinNames?.some(mark);
  const inSummary = e.summary ? highlightMatch(e.summary, terms) : null;
  // The summary says who someone is: only a hit the reader can't see yet replaces it.
  const textHtml = inSummary ?? (named && blurb(e) ? null : snippet(e.bodyText, terms));
  return { e, titleHtml, mark, textHtml };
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
  whereOf,
  imageOf,
  maps = NO_MAPS,
  onPickMap,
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
    for (const e of [...index, ...maps]) {
      const kind = typeGroup(e.type);
      m.set(kind, (m.get(kind) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [index, maps]);

  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    index.forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return Array.from(m.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [index]);

  /** The index with each entry's place, so "brindlecross innkeeper" finds her. */
  const placed = useMemo(
    (): Found[] => (whereOf ? index.map((e) => ({ ...e, where: whereOf(e.id) })) : index),
    [index, whereOf],
  );
  /** The player's own notes as docs, for the entries there are. Read once per opening. */
  const [notes] = useState(loadAllNotes);
  const noted = useMemo(
    () =>
      placed
        .filter((e) => Object.hasOwn(notes, e.id) && notes[e.id].text.trim())
        .map((e) => {
          const noteText = searchBodyText(notes[e.id].text);
          const searchText = `${e.searchText ?? ""} ${toSearchText(noteText)}`;
          return { ...e, searchText, noteText, plain: e };
        }),
    [placed, notes],
  );

  /** What the list shows: on a slow phone it comes a moment after the letters. */
  const listed = useDeferredValue(query);
  const filtered = !!activeType || !!activeTag || thisMapOnly || recentOnly;

  const {
    rows: results,
    total: resultTotal,
    exact,
  } = useMemo((): { rows: Row[]; total: number; exact: boolean } => {
    const passes = (e: Found) =>
      (!activeType || typeGroup(e.type) === activeType) &&
      (!activeTag || e.tags.includes(activeTag)) &&
      (!thisMapOnly || (e.mapId ? !!e.onThisMap : placedIds.has(e.id))) &&
      (!recentOnly || !recentlyRevealed || recentlyRevealed.has(e.id));
    // Maps last: of a town's story and its map by the same name, the story comes first.
    const all: Found[] = [...placed, ...maps];
    const pool = filtered ? all.filter(passes) : all;

    // Matching and ranking belong to the shared search module (same rule as
    // Browse and Timeline); the palette adds the player's notes, near misses,
    // snippets and marks.
    const q = compileQuery(listed);
    // Nothing typed (or only empty quotes): what was opened last, what is new, and the maps;
    // for a reader who has opened nothing yet, the maps and then everything.
    if (q.isEmpty) {
      if (!filtered) {
        const byId = new Map(pool.map((e) => [e.id, e]));
        const recent = loadVisitedOrdered()
          .flatMap((id) => byId.get(id) ?? [])
          .slice(0, RECENT_ROWS);
        const fresh = pool.filter((e) => recentlyRevealed?.has(e.id) && !recent.includes(e));
        const rows: Row[] = [
          ...recent.map((e) => ({ e, group: "Recently viewed" })),
          ...fresh.slice(0, MAX_ROWS).map((e) => ({ e, group: "New in the atlas" })),
        ];
        const mapRows = maps.slice(0, MAP_ROWS).map((e): Row => ({ e, group: "Maps" }));
        if (rows.length > 0) {
          return { rows: [...rows, ...mapRows], total: rows.length, exact: false };
        }
        if (mapRows.length > 0) {
          const stories = placed.slice(0, MAX_ROWS).map((e): Row => ({ e, group: "Stories" }));
          return { rows: [...mapRows, ...stories], total: pool.length, exact: false };
        }
      }
      return { rows: pool.slice(0, MAX_ROWS).map((e) => ({ e })), total: pool.length, exact: true };
    }

    const terms = highlightTerms(q);
    const found = searchEntries(pool, q);
    const rows = found.slice(0, MAX_ROWS).map((e) => foundRow(e, terms));
    const have = new Set(found.map((e) => e.id));
    const own = searchEntries(filtered ? noted.filter(passes) : noted, q).filter(
      (n) => !have.has(n.id),
    );
    for (const n of own) {
      have.add(n.id);
      rows.push({
        e: n.plain,
        group: IN_NOTES,
        titleHtml: highlightMatch(n.title, terms),
        textHtml: snippet(n.noteText, terms),
      });
    }
    const total = have.size;
    if (total < FEW) {
      for (const { e, marks } of closeEntries(pool, q, { all: total > 0 })) {
        if (!have.has(e.id)) rows.push({ ...foundRow(e, marks), group: "Close to what you typed" });
      }
    }
    return { rows, total, exact: true };
  }, [
    listed,
    placed,
    maps,
    noted,
    filtered,
    activeType,
    activeTag,
    thisMapOnly,
    placedIds,
    recentOnly,
    recentlyRevealed,
  ]);
  const typed = listed.trim() !== "";
  const pick = (e: Found) => {
    if (e.mapId) onPickMap?.(e.mapId);
    else onPick(e.id, placedIds.has(e.id));
  };

  // The rows keep one function, so a letter typed doesn't draw them all again.
  const latestPick = useRef(pick);
  useEffect(() => {
    latestPick.current = pick;
  });
  const pickRow = useCallback((e: Found) => latestPick.current(e), []);

  // Enter pressed before the list had caught up with the letters: open the first of
  // the new list, never of the old one.
  const enterWaits = useRef(false);
  useEffect(() => {
    if (!enterWaits.current || listed !== query) return;
    enterWaits.current = false;
    if (results[0]) pick(results[0].e);
  });

  // Reset selection and scroll position when filters or query change.
  useEffect(() => {
    setActiveIndex(-1);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [listed, activeType, activeTag, thisMapOnly, recentOnly]);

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
    // Enter on a filter, a result or the Timeline link presses that.
    if (e.key === "Enter" && !(e.target instanceof HTMLInputElement)) return;
    if (e.key === "Enter" && listed !== query) {
      e.preventDefault();
      enterWaits.current = true;
      return;
    }
    if (results.length === 0) return;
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
      if (r) pick(r.e);
    }
  };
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
      className="fixed inset-0 z-50 flex items-start justify-center bg-background/70 backdrop-blur-sm md:px-4 md:pt-[10vh]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search the atlas"
        className="flex w-full flex-col overflow-hidden bg-card max-md:h-[100dvh] max-md:pb-[env(safe-area-inset-bottom)] max-md:pl-[env(safe-area-inset-left)] max-md:pr-[env(safe-area-inset-right)] max-md:pt-[env(safe-area-inset-top)] md:max-w-2xl md:rounded-xl md:border md:border-border md:shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border py-2 pl-4 pr-2 max-md:gap-1">
          <Search className="mr-1 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <Input
            autoFocus
            aria-label="Search"
            aria-activedescendant={activeResultId}
            aria-controls="sp-results-listbox"
            placeholder="Search people, places, maps…"
            title='"Quotes" find an exact phrase'
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            // 16px on every screen: below that an iPhone zooms the page in.
            className="h-10 min-w-0 flex-1 border-0 bg-transparent p-0 text-base focus-visible:ring-0 focus-visible:ring-offset-0 md:text-base"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                dialogRef.current?.querySelector("input")?.focus();
              }}
              className="flex h-10 w-[40px] shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-label="Close search"
            onClick={onClose}
            className="flex min-h-10 min-w-[40px] shrink-0 items-center justify-center rounded px-[8px] text-sm text-muted-foreground hover:text-foreground"
          >
            <span className="md:hidden">Close</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[0.625rem] max-md:hidden">
              Esc
            </kbd>
          </button>
        </div>

        {/* On a phone the filters are one line to swipe along, so what was found
            starts near the top, above the keyboard. */}
        <div
          data-search-filters=""
          className="flex shrink-0 gap-1 border-b border-border/50 bg-muted/20 px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 max-md:overflow-x-auto md:flex-wrap md:py-2"
        >
          {recentlyRevealed && recentlyRevealed.size > 0 && (
            <FilterChip
              pressed={recentOnly}
              onClick={() => setRecentOnly((v) => !v)}
              title="New since the last update"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" /> new ({recentlyRevealed.size})
            </FilterChip>
          )}
          {onMap && (
            <FilterChip
              pressed={thisMapOnly}
              onClick={() => setThisMapOnly((v) => !v)}
              title="Only what is on the map in view"
            >
              <MapPin className="h-3 w-3" aria-hidden="true" /> this map only
            </FilterChip>
          )}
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
              {allTags.length > 0 && <span className="h-0 w-full max-md:hidden" />}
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
          {showTimeline && (
            <Link
              to="/atlas/timeline"
              onClick={onClose}
              className="atlas-phone-target ml-auto inline-flex items-center whitespace-nowrap px-2 text-[0.6875rem] text-muted-foreground hover:text-foreground"
            >
              Timeline →
            </Link>
          )}
        </div>

        {typed && resultTotal > 0 && (
          <div className="shrink-0 px-4 pt-2 text-[0.6875rem] text-muted-foreground">
            {countLabel}
            {resultTotal > MAX_ROWS && <span className="ml-1">(showing first {MAX_ROWS})</span>}
          </div>
        )}

        {/* Polite live region announces result count to screen readers when the query changes.
            Uses "result/results" (not "match/matches") to keep text distinct from the visible
            count label, so tests can target each element unambiguously. */}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {!exact
            ? ""
            : results.length === 0
              ? "No results"
              : resultTotal === 0
                ? "Only near matches"
                : `${resultTotal} ${resultTotal === 1 ? "result" : "results"}`}
        </div>

        <div
          ref={listRef}
          id="sp-results-listbox"
          role="listbox"
          aria-label="Search results"
          className="atlas-thin-scroll min-h-0 overflow-y-auto overscroll-contain py-1 max-md:flex-1 md:max-h-[60vh]"
        >
          {results.length === 0 ? (
            <div className="space-y-3 p-6 text-center text-sm text-muted-foreground">
              <p>
                {typed
                  ? `Nothing found for "${listed.trim()}".`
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
            results.map((row, i) => (
              <Fragment key={row.e.id}>
                {row.group && row.group !== results[i - 1]?.group && (
                  <div
                    role="presentation"
                    className="px-4 pb-1 pt-3 text-[0.6875rem] uppercase tracking-wider text-muted-foreground"
                  >
                    {row.group}
                  </div>
                )}
                <ResultRow
                  row={row}
                  index={i}
                  active={i === activeIndex}
                  placed={placedIds.has(row.e.id)}
                  where={row.e.where ?? null}
                  image={imageOf && !row.e.mapId ? (imageOf(row.e.id) ?? null) : undefined}
                  onPick={pickRow}
                  onPoint={setActiveIndex}
                />
              </Fragment>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/** Kept as drawn until its own row changes: cleaning the marked text is slow on a phone. */
const ResultRow = memo(function ResultRow({
  row: { e, titleHtml, mark, textHtml },
  index,
  active,
  placed,
  where,
  image,
  onPick,
  onPoint,
}: {
  row: Row;
  index: number;
  active: boolean;
  placed: boolean;
  where: string | null;
  /** Absent: rows have no pictures. Null: this entry has none. */
  image?: string | null;
  onPick: (e: Found) => void;
  onPoint: (index: number) => void;
}) {
  const type = playerTypeLabel(e.type);
  const text = blurb(e);
  const tile =
    "h-11 w-11 shrink-0 rounded border border-border bg-muted/40 flex items-center justify-center";
  return (
    <button
      type="button"
      id={`sp-result-${e.id}`}
      role="option"
      aria-selected={active}
      data-index={index}
      onClick={() => onPick(e)}
      onMouseEnter={() => onPoint(index)}
      className={`flex w-full items-start gap-3 px-4 py-2.5 text-left ${
        active ? "bg-primary/15" : "hover:bg-primary/10"
      }`}
    >
      {e.mapId ? (
        <span className={tile} aria-hidden="true">
          <MapIcon className="h-5 w-5 text-primary/80" />
        </span>
      ) : image ? (
        <AtlasImage
          src={normalizeAtlasAssetUrl(image)}
          alt=""
          loading="lazy"
          className={`${tile} object-cover`}
          fallbackClassName={tile}
        />
      ) : (
        image === null && (
          <span className={`${tile} font-display text-lg text-primary/70`} aria-hidden="true">
            {e.title.charAt(0)}
          </span>
        )
      )}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          {titleHtml ? (
            <span
              className="text-[0.9375rem] font-medium"
              dangerouslySetInnerHTML={{ __html: sanitizeAtlasHtml(titleHtml) }}
            />
          ) : (
            <span className="text-[0.9375rem] font-medium">{e.title}</span>
          )}
          {e.pinNames && <PinNames names={e.pinNames} mark={mark} />}
          {type && (
            <span className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              {type}
            </span>
          )}
          {e.dateLabel && (
            <span className="text-[0.6875rem] text-muted-foreground">{e.dateLabel}</span>
          )}
        </span>
        {where && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{where}</span>
          </span>
        )}
        {textHtml ? (
          <span
            className="line-clamp-2 font-prose text-sm leading-snug text-foreground/85"
            dangerouslySetInnerHTML={{ __html: sanitizeAtlasHtml(textHtml) }}
          />
        ) : (
          text && (
            <span className="line-clamp-2 font-prose text-sm leading-snug text-foreground/85">
              {text}
            </span>
          )
        )}
      </span>
      {!where && placed && (
        <MapPin className="mt-1 h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
      )}
    </button>
  );
});
