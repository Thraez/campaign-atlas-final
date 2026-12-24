import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, CalendarClock, Compass, Filter, X } from "lucide-react";
import { hasCredits } from "@/atlas/content/hasCredits";
import { hasDatedEntries } from "@/atlas/content/hasDatedEntries";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { AtlasNavMenu } from "@/atlas/AtlasNavMenu";
import { FilterChip } from "@/atlas/FilterChip";
import { isDmToolsEnabled } from "@/atlas/dmTools";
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

interface YearGroup {
  key: string;
  label: string;
  entries: Entity[];
}

export default function AtlasTimeline() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { project, error } = useAtlasContent();
  usePageTitle("Timeline");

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

  const allDated = useMemo(
    () => (project?.entities ?? []).filter((e) => typeof e.dateValue === "number"),
    [project],
  );
  // Each world counts its own years, so an atlas with several dated worlds
  // shows one at a time.
  const datedWorlds = useMemo(
    () => (project?.worlds ?? []).filter((w) => allDated.some((e) => e.world === w.id)),
    [project, allDated],
  );
  const world =
    datedWorlds.length > 1
      ? (datedWorlds.find((w) => w.id === worldParam) ?? datedWorlds[0])
      : datedWorlds[0];
  const worldId = datedWorlds.length > 1 ? world?.id : undefined;
  // With several worlds each has its own or none: `project.calendar` is the first one's.
  const ownOnly = !!project?.ocean && project.worlds.length > 1;
  const calendar = world?.calendar ?? (ownOnly ? undefined : project?.calendar);
  const dated = useMemo(
    () => (worldId ? allDated.filter((e) => e.world === worldId) : allDated),
    [allDated, worldId],
  );

  const allTypes = useMemo(() => {
    const m = new Map<string, number>();
    dated.forEach((e) => m.set(e.type, (m.get(e.type) ?? 0) + 1));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [dated]);

  const groups = useMemo<YearGroup[]>(() => {
    const q = compileQuery(query);
    const filtered = dated.filter((e) => {
      if (activeType && e.type !== activeType) return false;
      return searchMatches(entitySearchDoc(e), q);
    });
    const sorted = [...filtered].sort((a, b) => a.dateValue! - b.dateValue!);
    // Group by year, then order the groups by year: a dateValue override can
    // sort an event ahead of an earlier year's events, which must not drag its
    // year's group out of order. Events with no year (the date didn't parse)
    // go last under "Undated", never under year 0.
    const byYear = new Map<number, Entity[]>();
    const undated: YearGroup = { key: "undated", label: "Undated", entries: [] };
    sorted.forEach((e) => {
      if (typeof e.dateYear !== "number") {
        undated.entries.push(e);
        return;
      }
      if (!byYear.has(e.dateYear)) byYear.set(e.dateYear, []);
      byYear.get(e.dateYear)!.push(e);
    });
    const epoch = calendar?.epochName ? ` ${calendar.epochName}` : "";
    const years: YearGroup[] = Array.from(byYear.entries())
      .sort(([a], [b]) => a - b)
      .map(([year, entries]) => ({ key: String(year), label: `${year}${epoch}`, entries }));
    return undated.entries.length > 0 ? [...years, undated] : years;
  }, [dated, query, activeType, calendar]);

  if (error || !project) {
    return (
      <AtlasLoadState
        error={error}
        loading={!project}
        errorTitle="Timeline unavailable"
        loadingLabel="Loading timeline…"
      />
    );
  }

  const worldName = atlasName(project);
  // Dated entries exist but no month names to render them with. Only the DM can
  // act on this, and only the editor build can reach the calendar panel.
  // __INCLUDE_EDITOR__ must come first: it is a build-time define, so a player
  // build folds this to `false` and drops the `/atlas/edit` link entirely.
  // isDmToolsEnabled() alone is a runtime check — the URL string would survive
  // into the player bundle and trip check-secrets' editor-fingerprint scan.
  const needsCalendar =
    __INCLUDE_EDITOR__ &&
    isDmToolsEnabled() &&
    dated.length > 0 &&
    !(calendar?.months?.length ?? 0);

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      <a href="#timeline-main" className="skip-to-main">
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
        <h1 className="flex items-center gap-1.5 text-sm font-medium">
          <CalendarClock className="h-4 w-4 max-sm:hidden" aria-hidden="true" /> Timeline
        </h1>
        <div className="relative min-w-0 ml-auto flex-1 basis-20 sm:max-w-64">
          <Input
            placeholder="Filter…"
            aria-label="Filter events"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 max-md:h-10 text-sm pr-7 max-md:pr-10"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-0 top-1/2 flex h-8 w-8 max-md:h-10 max-md:w-10 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label="Clear filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
          <Link to="/atlas/browse">Browse</Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/atlas">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Map
          </Link>
        </Button>
      </header>

      <WorldChips
        worlds={datedWorlds}
        active={worldId ?? null}
        onPick={setWorld}
        allowAll={false}
      />

      {allTypes.length > 1 && (
        <div className="flex flex-wrap gap-1 px-3 md:px-4 py-2 border-b border-border/50 bg-muted/20 items-center">
          <Filter className="h-3.5 w-3.5 text-muted-foreground mr-1" aria-hidden="true" />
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
        </div>
      )}

      <main id="timeline-main" className="flex-1 min-h-0" aria-label="Timeline events">
        <ScrollArea className="h-full">
          <div className="max-w-3xl mx-auto px-4 md:px-6 py-6">
            {calendar?.name && (
              <p className="text-xs text-muted-foreground mb-4">
                Calendar: <span className="text-foreground">{calendar.name}</span>
                {calendar.epochName ? ` · epoch ${calendar.epochName}` : ""}
              </p>
            )}

            {/* No months named yet, so every date here reads as plain numbers.
              DM-only: a player can't fix this and shouldn't be asked to. */}
            {needsCalendar && (
              <div className="mb-4 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                <p className="font-medium text-foreground">
                  Your months don&rsquo;t have names yet.
                </p>
                <p className="text-muted-foreground">
                  Name them once and every date in the atlas reads the way your world does, instead
                  of as a number.
                </p>
                <Button asChild size="sm" variant="secondary" className="h-7 text-xs">
                  <Link to={`/atlas/edit?panel=calendar${world ? `&world=${world.id}` : ""}`}>
                    Name your months
                  </Link>
                </Button>
              </div>
            )}

            {groups.length === 0 && dated.length > 0 ? (
              <div className="text-center text-sm text-muted-foreground py-16 space-y-3">
                <p>No events match your filter.</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setSearchParams(
                      serializeBrowseFilterParams({ q: "", type: null, world: worldParam }),
                      {
                        replace: true,
                      },
                    )
                  }
                >
                  Clear filter
                </Button>
              </div>
            ) : groups.length === 0 ? (
              <div className="text-center text-sm text-muted-foreground py-16">
                No dated entries yet.
                {__INCLUDE_EDITOR__ && isDmToolsEnabled() && (
                  <>
                    {" "}
                    Add <code className="px-1 py-0.5 rounded bg-muted">atlas.date</code> to a
                    note&rsquo;s frontmatter.
                  </>
                )}
              </div>
            ) : (
              <ol className="relative border-l-2 border-border pl-5 space-y-6">
                {groups.map((g) => (
                  <li key={g.key} className="space-y-3">
                    <div className="flex items-center gap-2 -ml-7">
                      <span className="w-3 h-3 rounded-full bg-primary border-2 border-background" />
                      <h2 className="font-display text-lg text-primary">{g.label}</h2>
                    </div>
                    <div className="space-y-2">
                      {g.entries.map((e) => (
                        <Link
                          key={e.id}
                          to={entityHref(e.id, project.campaign?.id)}
                          className="block rounded border border-border bg-card hover:bg-accent/40 transition px-3 py-2"
                        >
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {e.dateLabel}
                            </span>
                            <span className="font-medium text-sm">{e.title}</span>
                            {playerTypeLabel(e.type) && (
                              <Badge variant="outline" className="text-[10px] uppercase">
                                {playerTypeLabel(e.type)}
                              </Badge>
                            )}
                          </div>
                          {e.summary && (
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                              {e.summary}
                            </p>
                          )}
                          {e.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {e.tags.slice(0, 5).map((t) => (
                                <span key={t} className="text-[10px] text-muted-foreground">
                                  #{t}
                                </span>
                              ))}
                            </div>
                          )}
                        </Link>
                      ))}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </ScrollArea>
      </main>
    </div>
  );
}
