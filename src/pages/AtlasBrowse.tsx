import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { MapPin, NotebookPen } from "lucide-react";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { AtlasImage } from "@/atlas/content/AtlasImage";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterChip } from "@/atlas/FilterChip";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { playerTypeLabel, typeGroup } from "@/atlas/content/typeLabel";
import { usePageTitle } from "@/hooks/use-page-title";
import { compileQuery, entitySearchDoc, searchMatches, toSearchText } from "@/atlas/search/search";
import {
  parseBrowseFilterParams,
  serializeBrowseFilterParams,
  type BrowseFilterState,
} from "@/atlas/browse/browseFilterParams";
import { entityHref } from "@/atlas/deepLink";
import { CARD_GRID, CardList, EAGER_CARDS } from "@/atlas/browse/CardList";
import { FILTER_GROUP, FilterRow } from "@/atlas/browse/FilterRow";
import { SearchBox } from "@/atlas/browse/SearchBox";
import { WorldChips } from "@/atlas/browse/WorldChips";
import { leadLine, noteStart } from "@/atlas/browse/leadLine";
import { loadAllNotes } from "@/atlas/notes/playerNotes";
import { PageHeader } from "@/atlas/shell/PageHeader";
import { pinNamesOf } from "@/atlas/pins/pinName";
import { PinNames } from "@/atlas/pins/PinNames";
import { whereIs } from "@/atlas/story/whereIs";
import { normalizeAtlasAssetUrl } from "@/atlas/url";

type Mode = "browse" | "tag" | "type";

const ALL_LETTERS = [...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)), "#"];

const TAG_FACET_CAP = 15;
const TAG_FACET_INITIAL = 8;

/** Up to this many entries are one list, each letter beside its first entry. More get a section per letter. */
export const ONE_LIST_MAX = 60;

const WRITTEN = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long" });

function sectionId(letter: string) {
  return letter === "#" ? "section-hash" : `section-${letter}`;
}

export default function AtlasBrowse({ mode = "browse" }: { mode?: Mode }) {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const facet = (mode === "tag" ? params.tag : mode === "type" ? params.type : undefined) ?? "";
  const facetDecoded = decodeURIComponent(facet);

  const { project, error, retry } = useAtlasContent();
  const [showAllTags, setShowAllTags] = useState(false);
  const reduceMotion = useReduceMotion();

  const filters = parseBrowseFilterParams(searchParams);
  const { q: query, world: worldParam } = filters;
  const activeType = filters.type && typeGroup(filters.type);
  const mine = mode === "browse" && !!filters.mine;
  const setFilter = (change: Partial<BrowseFilterState>) =>
    setSearchParams(
      (prev) => serializeBrowseFilterParams({ ...parseBrowseFilterParams(prev), ...change }),
      { replace: true },
    );

  // A world the atlas doesn't have (an old link) filters nothing.
  const activeWorld = project?.worlds.some((w) => w.id === worldParam) ? worldParam! : null;

  // The player's own notes, read once the atlas has named its campaign.
  const notes = useMemo(() => (project ? loadAllNotes() : {}), [project]);

  const facetFilteredEntries = useMemo(() => {
    if (!project) return [];
    const q = compileQuery(query);
    return project.entities.filter((e) => {
      if (mine && !notes[e.id]?.text.trim()) return false;
      if (activeWorld && e.world !== activeWorld) return false;
      if (mode === "tag" && !e.tags.includes(facetDecoded)) return false;
      if (mode === "type" && typeGroup(e.type) !== typeGroup(facetDecoded)) return false;
      const doc = entitySearchDoc(e, {
        where: whereIs(project, e),
        pinNames: pinNamesOf(project, e.id),
      });
      if (!mine) return searchMatches(doc, q);
      // Among my notes, what I wrote counts too.
      const text = `${doc.searchText ?? ""} ${toSearchText(notes[e.id].text)}`;
      return searchMatches({ ...doc, searchText: text }, q);
    });
  }, [project, mode, facetDecoded, query, activeWorld, mine, notes]);

  const entries = useMemo(
    () => facetFilteredEntries.filter((e) => !activeType || typeGroup(e.type) === activeType),
    [facetFilteredEntries, activeType],
  );

  const facetOnlyCount = useMemo(() => {
    const all = project?.entities ?? [];
    if (mode === "tag") return all.filter((e) => e.tags.includes(facetDecoded)).length;
    if (mode === "type") {
      return all.filter((e) => typeGroup(e.type) === typeGroup(facetDecoded)).length;
    }
    return all.length;
  }, [project, mode, facetDecoded]);

  const allTypes = useMemo(() => {
    const m = new Map<string, number>();
    facetFilteredEntries.forEach((e) => {
      const kind = typeGroup(e.type);
      m.set(kind, (m.get(kind) ?? 0) + 1);
    });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [facetFilteredEntries]);

  const allTags = useMemo(() => {
    if (mode !== "browse") return [];
    const m = new Map<string, number>();
    (project?.entities ?? []).forEach((e) => e.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return Array.from(m.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, TAG_FACET_CAP)
      .map(([t]) => t);
  }, [project, mode]);

  const grouped = useMemo(() => {
    const sorted = [...entries].sort((a, b) => a.title.localeCompare(b.title));
    const groups = new Map<string, Entity[]>();
    sorted.forEach((e) => {
      const letter = (e.title[0] || "·").toUpperCase();
      const key = /[A-Z]/.test(letter) ? letter : "#";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    });
    let before = 0;
    return Array.from(groups, ([letter, list]) => {
      before += list.length;
      return { letter, list, before: before - list.length };
    });
  }, [entries]);

  const activeLetters = useMemo(() => new Set(grouped.map((g) => g.letter)), [grouped]);

  /** My notes: the one written last first. */
  const myEntries = useMemo(
    () =>
      mine
        ? [...entries].sort((a, b) => notes[b.id].updatedAt.localeCompare(notes[a.id].updatedAt))
        : [],
    [mine, entries, notes],
  );
  const oneList = entries.length <= ONE_LIST_MAX;

  const heading =
    mode === "tag"
      ? `#${facetDecoded}`
      : mode === "type"
        ? playerTypeLabel(facetDecoded) || facetDecoded
        : mine
          ? "My notes"
          : "Browse";

  usePageTitle(heading);

  const scrollToSection = (letter: string) => {
    document
      .getElementById(sectionId(letter))
      // A long list isn't scrolled through: that would render every card on the way.
      ?.scrollIntoView({
        behavior: reduceMotion || entries.length > EAGER_CARDS ? "auto" : "smooth",
        block: "start",
      });
  };

  if (error || !project) {
    return <AtlasLoadState error={error} loading={!project} onRetry={retry} />;
  }

  const card = (e: Entity) => {
    const note = mine ? notes[e.id] : undefined;
    const lead = note ? noteStart(note.text) : leadLine(e);
    const where = whereIs(project, e);
    const type = playerTypeLabel(e.type);
    return (
      <div
        key={e.id}
        className="group relative flex h-full gap-3 rounded-lg border border-border bg-card p-3 transition hover:border-primary/50 hover:bg-secondary/40"
      >
        {e.images[0] && (
          <AtlasImage
            src={normalizeAtlasAssetUrl(e.images[0])}
            alt=""
            loading="lazy"
            className="aspect-square w-[min(4rem,18vw)] shrink-0 self-start rounded border border-border object-cover"
            fallbackClassName="hidden"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            {/* Stretched link: the title link's ::after overlay makes
                the whole card navigate to the entity, while the type
                and tag chips below stay as separate, non-nested links
                (z-10 lifts them above the overlay). Nesting <a> in <a>
                is invalid HTML and breaks the chip clicks. */}
            <Link
              to={entityHref(e.id, project.campaign?.id)}
              className="min-w-0 break-words font-prose text-base font-semibold leading-snug group-hover:text-primary after:absolute after:inset-0 after:content-['']"
            >
              {e.title}
            </Link>
            {query && <PinNames names={pinNamesOf(project, e.id)} />}
            {type && (
              <Link
                to={`/atlas/type/${encodeURIComponent(e.type)}`}
                className="relative z-10 text-[0.625rem] uppercase tracking-wider text-muted-foreground hover:text-foreground max-md:-my-3 max-md:-ml-2 max-md:p-3 max-md:pl-2"
              >
                {type}
              </Link>
            )}
          </div>
          {lead && (
            <p
              className={`mt-0.5 line-clamp-2 font-prose text-sm leading-snug ${note ? "italic text-foreground/90" : "text-muted-foreground"}`}
            >
              {lead}
            </p>
          )}
          {(where || note) && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              {where && (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                  {where}
                </span>
              )}
              {note && !Number.isNaN(Date.parse(note.updatedAt)) && (
                <span>Written {WRITTEN.format(new Date(note.updatedAt))}</span>
              )}
            </p>
          )}
          {!note && e.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-2">
              {e.tags.slice(0, 5).map((t) => (
                <Link
                  key={t}
                  to={`/atlas/tag/${encodeURIComponent(t)}`}
                  className="relative z-10 text-xs text-muted-foreground hover:text-primary hover:underline max-md:-my-2 max-md:py-2"
                >
                  #{t}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  /** About how tall `card` is: a phone's line holds some 38 letters, half a page more. */
  const cardHeight = (e: Entity) => {
    const lines = Math.min(2, Math.ceil(leadLine(e).length / 44));
    const text =
      22 + (lines && 2 + lines * 19) + (whereIs(project, e) ? 20 : 0) + (e.tags.length ? 20 : 0);
    return 26 + Math.max(text, e.images[0] ? 64 : 0);
  };

  const letterHeading = (letter: string, className: string) => (
    <h2 className={`font-display text-2xl text-primary ${className}`}>{letter}</h2>
  );
  const filtered = !!(query || activeType || activeWorld);

  return (
    <div className="atlas-page h-screen w-screen flex flex-col bg-background overflow-hidden">
      <a href="#browse-main" className="skip-to-main">
        Skip to content
      </a>
      <PageHeader project={project} title={heading} page="browse">
        <SearchBox label="Search entries" value={query} onChange={(q) => setFilter({ q })} />
      </PageHeader>

      <FilterRow>
        {mode === "browse" && (
          <div className={FILTER_GROUP}>
            <FilterChip
              className="shrink-0"
              pressed={mine}
              onClick={() => setFilter({ mine: !mine })}
              title="Entries you wrote a note on"
            >
              <NotebookPen className="h-3 w-3" aria-hidden="true" /> my notes
            </FilterChip>
          </div>
        )}
        {mode !== "type" && allTypes.length > 1 && (
          <div role="group" aria-label="Kind" className={FILTER_GROUP}>
            <FilterChip
              className="shrink-0"
              pressed={activeType === null}
              onClick={() => setFilter({ type: null })}
            >
              all <span className="opacity-80">{facetFilteredEntries.length}</span>
            </FilterChip>
            {allTypes.map(([t, n]) => {
              const label = playerTypeLabel(t);
              if (!label) return null;
              return (
                <FilterChip
                  key={t}
                  className="shrink-0"
                  pressed={activeType === t}
                  onClick={() => setFilter({ type: activeType === t ? null : t })}
                >
                  {label} <span className="opacity-80">{n}</span>
                </FilterChip>
              );
            })}
          </div>
        )}
        <WorldChips
          worlds={project.worlds}
          active={activeWorld}
          onPick={(world) => setFilter({ world })}
        />
        {mode === "browse" && !mine && allTags.length > 0 && (
          <div className={FILTER_GROUP}>
            <span className="mr-1 shrink-0 text-[0.625rem] uppercase tracking-wider text-muted-foreground">
              Tags:
            </span>
            {(showAllTags ? allTags : allTags.slice(0, TAG_FACET_INITIAL)).map((t) => (
              <Link
                key={t}
                to={`/atlas/tag/${encodeURIComponent(t)}`}
                className="filter-chip shrink-0 rounded bg-muted px-2 py-0.5 text-[0.625rem] uppercase tracking-wider hover:bg-accent hover:text-accent-foreground"
              >
                #{t}
              </Link>
            ))}
            {!showAllTags && allTags.length > TAG_FACET_INITIAL && (
              <button
                onClick={() => setShowAllTags(true)}
                className="filter-chip shrink-0 rounded bg-muted px-2 py-0.5 text-[0.625rem] uppercase tracking-wider text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              >
                +{allTags.length - TAG_FACET_INITIAL} more
              </button>
            )}
          </div>
        )}
        {mode !== "browse" && (
          <Link
            to="/atlas/browse"
            className="filter-chip shrink-0 rounded bg-muted px-2 py-0.5 text-[0.625rem] uppercase tracking-wider hover:bg-accent hover:text-accent-foreground"
          >
            everything
          </Link>
        )}
      </FilterRow>

      <main id="browse-main" className="flex-1 min-h-0" aria-label="Browse entries">
        {/* Radix lays its content out as a table, which grows past the page with large text. */}
        <ScrollArea className="h-full [&_[data-radix-scroll-area-viewport]>div]:!block">
          <div className="max-w-5xl mx-auto px-4 md:px-6 py-5">
            {entries.length === 0 ? (
              <div className="mx-auto max-w-md py-16 text-center text-sm text-muted-foreground">
                {mode !== "browse" && facetOnlyCount === 0 ? (
                  mode === "tag" ? (
                    <>
                      No entries tagged{" "}
                      <code className="px-1 py-0.5 rounded bg-muted">#{facetDecoded}</code> yet.
                    </>
                  ) : (
                    <>
                      No entries of type{" "}
                      <code className="px-1 py-0.5 rounded bg-muted">{facetDecoded}</code> yet.
                    </>
                  )
                ) : mine && !filtered ? (
                  <div className="space-y-4">
                    <NotebookPen className="mx-auto h-8 w-8 text-primary/70" aria-hidden="true" />
                    <h2 className="font-display text-xl text-foreground">Your notes gather here</h2>
                    <p className="font-prose text-base">
                      Open a person or a place and write under &ldquo;My notes&rdquo;, below its
                      story: who they are to you, what they promised, what you still owe them.
                    </p>
                    <p className="text-xs">Notes stay in this browser. Nobody else can see them.</p>
                    <Button variant="secondary" onClick={() => setFilter({ mine: false })}>
                      Pick an entry
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p>
                      {query.trim()
                        ? `Nothing found for "${query.trim()}".`
                        : "Nothing here with these filters."}
                    </p>
                    {filtered && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setFilter({ q: "", type: null, world: null })}
                      >
                        Clear filters
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : mine ? (
              <div className={CARD_GRID}>{myEntries.map(card)}</div>
            ) : oneList ? (
              <div className={CARD_GRID}>
                {grouped.flatMap(({ letter, list }) =>
                  list.map((e, i) => (
                    <div key={e.id} className="relative pl-8">
                      {i === 0 && letterHeading(letter, "absolute left-0 top-2.5 w-7 text-center")}
                      {card(e)}
                    </div>
                  )),
                )}
              </div>
            ) : (
              <div className="flex gap-2 items-start">
                <div className="flex-1 min-w-0 space-y-6">
                  {grouped.map(({ letter, list, before }) => (
                    <section key={letter} id={sectionId(letter)}>
                      {letterHeading(letter, "border-b border-border pb-1 mb-3")}
                      <CardList list={list} before={before} card={card} height={cardHeight} />
                    </section>
                  ))}
                </div>

                <nav
                  aria-label="Jump to letter"
                  className="sticky top-6 self-start hidden sm:flex flex-col items-center gap-0.5 text-[0.625rem] select-none"
                >
                  {ALL_LETTERS.map((letter) => {
                    const isActive = activeLetters.has(letter);
                    return (
                      <button
                        key={letter}
                        disabled={!isActive}
                        aria-label={`Jump to ${letter}`}
                        onClick={() => scrollToSection(letter)}
                        className={`w-6 h-5 flex items-center justify-center rounded font-mono ${
                          isActive
                            ? "text-primary hover:bg-secondary cursor-pointer"
                            : "text-muted-foreground/30 cursor-default"
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </nav>
              </div>
            )}
          </div>
        </ScrollArea>
      </main>
    </div>
  );
}
