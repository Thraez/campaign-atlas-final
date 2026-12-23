import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Compass, Hash, LayoutGrid, MapPin, Tag } from "lucide-react";
import { hasCredits } from "@/atlas/content/hasCredits";
import { hasDatedEntries } from "@/atlas/content/hasDatedEntries";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { AtlasNavMenu } from "@/atlas/AtlasNavMenu";
import { FilterChip } from "@/atlas/FilterChip";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import { usePageTitle } from "@/hooks/use-page-title";
import { compileQuery, entitySearchDoc, searchMatches } from "@/atlas/search/search";
import {
  parseBrowseFilterParams,
  serializeBrowseFilterParams,
} from "@/atlas/browse/browseFilterParams";
import { entityHref } from "@/atlas/deepLink";
import { atlasName } from "@/atlas/content/atlasName";
import { WorldChips } from "@/atlas/browse/WorldChips";

type Mode = "browse" | "tag" | "type";

const ALL_LETTERS = [...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)), "#"];

const TAG_FACET_CAP = 15;
const TAG_FACET_INITIAL = 8;

function sectionId(letter: string) {
  return letter === "#" ? "section-hash" : `section-${letter}`;
}

export default function AtlasBrowse({ mode = "browse" }: { mode?: Mode }) {
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const facet = (mode === "tag" ? params.tag : mode === "type" ? params.type : undefined) ?? "";
  const facetDecoded = decodeURIComponent(facet);

  const { project, error } = useAtlasContent();
  const [showAllTags, setShowAllTags] = useState(false);
  const reduceMotion = useReduceMotion();

  const { q: query, type: activeType, world: worldParam } = parseBrowseFilterParams(searchParams);

  const setQuery = (v: string) =>
    setSearchParams(
      (prev) => serializeBrowseFilterParams({ ...parseBrowseFilterParams(prev), q: v }),
      { replace: true },
    );

  const setActiveType = (t: string | null) =>
    setSearchParams(
      (prev) => serializeBrowseFilterParams({ ...parseBrowseFilterParams(prev), type: t }),
      { replace: true },
    );

  const setWorld = (id: string | null) =>
    setSearchParams(
      (prev) => serializeBrowseFilterParams({ ...parseBrowseFilterParams(prev), world: id }),
      { replace: true },
    );

  // A world the atlas doesn't have (an old link) filters nothing.
  const activeWorld = project?.worlds.some((w) => w.id === worldParam) ? worldParam! : null;

  const facetFilteredEntries = useMemo(() => {
    const all = project?.entities ?? [];
    const q = compileQuery(query);
    return all.filter((e) => {
      if (activeWorld && e.world !== activeWorld) return false;
      if (mode === "tag" && !e.tags.includes(facetDecoded)) return false;
      if (mode === "type" && e.type !== facetDecoded) return false;
      return searchMatches(entitySearchDoc(e), q);
    });
  }, [project, mode, facetDecoded, query, activeWorld]);

  const entries = useMemo(
    () => facetFilteredEntries.filter((e) => !activeType || e.type === activeType),
    [facetFilteredEntries, activeType],
  );

  const facetOnlyCount = useMemo(() => {
    const all = project?.entities ?? [];
    if (mode === "tag") return all.filter((e) => e.tags.includes(facetDecoded)).length;
    if (mode === "type") return all.filter((e) => e.type === facetDecoded).length;
    return all.length;
  }, [project, mode, facetDecoded]);

  const allTypes = useMemo(() => {
    const m = new Map<string, number>();
    facetFilteredEntries.forEach((e) => {
      m.set(e.type, (m.get(e.type) ?? 0) + 1);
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
    return Array.from(groups.entries());
  }, [entries]);

  const activeLetters = useMemo(() => new Set(grouped.map(([l]) => l)), [grouped]);

  const placedIds = useMemo(
    () => new Set((project?.placements ?? []).map((p) => p.entityId)),
    [project],
  );

  const heading =
    mode === "tag"
      ? `#${facetDecoded}`
      : mode === "type"
        ? playerTypeLabel(facetDecoded) || facetDecoded
        : "Browse";

  usePageTitle(heading);

  const headingIcon =
    mode === "tag" ? (
      <Hash className="h-5 w-5 max-sm:hidden" aria-hidden="true" />
    ) : mode === "type" ? (
      <Tag className="h-5 w-5 max-sm:hidden" aria-hidden="true" />
    ) : (
      <LayoutGrid className="h-5 w-5 max-sm:hidden" aria-hidden="true" />
    );

  const scrollToSection = (letter: string) => {
    document
      .getElementById(sectionId(letter))
      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  if (error || !project) {
    return <AtlasLoadState error={error} loading={!project} />;
  }

  const worldName = atlasName(project);

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      <a href="#browse-main" className="skip-to-main">
        Skip to content
      </a>
      <header className="atlas-toolbar flex flex-wrap items-center gap-2 px-3 md:px-4 py-2.5 border-b border-border">
        <AtlasNavMenu
          publishedAt={project.publishedAt}
          worldName={worldName}
          showTimeline={hasDatedEntries(project)}
          showCredits={hasCredits(project)}
        />
        <Link
          to="/atlas"
          className="font-display text-lg text-primary hover:opacity-80 flex items-center gap-2 min-w-0 max-sm:-mx-2 max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center max-sm:shrink-0"
        >
          <Compass className="h-5 w-5 shrink-0" aria-hidden="true" />
          {/* On a phone the menu names the world, and the filter needs the room. */}
          <span className="sr-only sm:not-sr-only sm:truncate">{worldName}</span>
        </Link>
        <span className="text-muted-foreground max-sm:hidden" aria-hidden="true">
          /
        </span>
        <h1 className="flex items-center gap-1.5 text-sm font-medium min-w-0">
          {headingIcon} <span className="truncate">{heading}</span>
        </h1>
        <Input
          placeholder="Filter…"
          aria-label="Filter entries"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // On a phone it takes the room the hidden links leave.
          className="h-8 max-md:h-10 min-w-0 ml-auto flex-1 basis-20 sm:max-w-64 text-sm"
        />
        {hasDatedEntries(project) && (
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link to="/atlas/timeline">Timeline</Link>
          </Button>
        )}
        <Button asChild variant="ghost" size="sm">
          <Link to="/atlas">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Map
          </Link>
        </Button>
      </header>

      <WorldChips worlds={project.worlds} active={activeWorld} onPick={setWorld} />

      {mode !== "type" && allTypes.length > 1 && (
        <div className="flex flex-wrap gap-1 px-3 md:px-4 py-2 border-b border-border/50 bg-muted/20">
          <FilterChip pressed={activeType === null} onClick={() => setActiveType(null)}>
            all <span className="opacity-80">{facetFilteredEntries.length}</span>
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
        </div>
      )}

      {mode === "browse" && allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-3 md:px-4 py-2 border-b border-border/50">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1 shrink-0">
            Tags:
          </span>
          {(showAllTags ? allTags : allTags.slice(0, TAG_FACET_INITIAL)).map((t) => (
            <Link
              key={t}
              to={`/atlas/tag/${encodeURIComponent(t)}`}
              className="text-[10px] uppercase tracking-wider filter-chip px-2 py-0.5 rounded bg-muted hover:bg-accent"
            >
              #{t}
            </Link>
          ))}
          {!showAllTags && allTags.length > TAG_FACET_INITIAL && (
            <button
              onClick={() => setShowAllTags(true)}
              className="text-[10px] uppercase tracking-wider filter-chip px-2 py-0.5 rounded bg-muted hover:bg-accent text-muted-foreground"
            >
              +{allTags.length - TAG_FACET_INITIAL} more
            </button>
          )}
        </div>
      )}

      <main id="browse-main" className="flex-1 min-h-0" aria-label="Browse entities">
        <ScrollArea className="h-full">
          <div className="max-w-4xl mx-auto px-4 md:px-6 py-6">
            {grouped.length === 0 ? (
              <div className="text-center text-sm text-muted-foreground py-16">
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
                ) : (
                  <div className="space-y-3">
                    <p>No entries match your filters.</p>
                    {(query || activeType || activeWorld) && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setSearchParams(serializeBrowseFilterParams({ q: "", type: null }), {
                            replace: true,
                          })
                        }
                      >
                        Clear filters
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex gap-2 items-start">
                <div className="flex-1 min-w-0 space-y-6">
                  {grouped.map(([letter, list]) => (
                    <section key={letter} id={sectionId(letter)}>
                      <h2 className="font-display text-2xl text-primary border-b border-border pb-1 mb-3">
                        {letter}
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {list.map((e) => (
                          <div
                            key={e.id}
                            className="relative rounded border border-border bg-card hover:bg-accent/40 transition px-3 py-2 max-md:py-2.5"
                          >
                            <div className="flex items-baseline gap-2">
                              {/* Stretched link: the title link's ::after overlay makes
                                the whole card navigate to the entity, while the type
                                and tag chips below stay as separate, non-nested links
                                (z-10 lifts them above the overlay). Nesting <a> in <a>
                                is invalid HTML and breaks the chip clicks. */}
                              <Link
                                to={entityHref(e.id, project.campaign?.id)}
                                className="font-medium text-sm truncate after:absolute after:inset-0 after:content-['']"
                              >
                                {e.title}
                              </Link>
                              {playerTypeLabel(e.type) && (
                                <Link
                                  to={`/atlas/type/${encodeURIComponent(e.type)}`}
                                  className="relative z-10 text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground max-md:-my-3 max-md:-ml-2 max-md:p-3 max-md:pl-2"
                                >
                                  {playerTypeLabel(e.type)}
                                </Link>
                              )}
                              {placedIds.has(e.id) && (
                                <MapPin
                                  className="h-3 w-3 text-primary ml-auto flex-shrink-0"
                                  role="img"
                                  aria-label="On the map"
                                />
                              )}
                            </div>
                            {e.summary && (
                              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                {e.summary}
                              </p>
                            )}
                            {e.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {e.tags.slice(0, 5).map((t) => (
                                  <Link
                                    key={t}
                                    to={`/atlas/tag/${encodeURIComponent(t)}`}
                                    className="relative z-10"
                                  >
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] hover:bg-accent"
                                    >
                                      #{t}
                                    </Badge>
                                  </Link>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>

                <nav
                  aria-label="Jump to letter"
                  className="sticky top-6 self-start hidden sm:flex flex-col items-center gap-0.5 text-[10px] select-none"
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
                            ? "text-primary hover:bg-accent cursor-pointer"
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
