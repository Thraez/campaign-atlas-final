import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Entity } from "@/atlas/content/schema";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FilterChip } from "@/atlas/FilterChip";
import { isDmToolsEnabled } from "@/atlas/dmTools";
import { playerTypeLabel, typeGroup } from "@/atlas/content/typeLabel";
import { usePageTitle } from "@/hooks/use-page-title";
import { compileQuery, entitySearchDoc, searchMatches } from "@/atlas/search/search";
import {
  parseBrowseFilterParams,
  serializeBrowseFilterParams,
} from "@/atlas/browse/browseFilterParams";
import { entityHref } from "@/atlas/deepLink";
import { WorldChips } from "@/atlas/browse/WorldChips";
import { FILTER_GROUP, FilterRow } from "@/atlas/browse/FilterRow";
import { SearchBox } from "@/atlas/browse/SearchBox";
import { leadLine } from "@/atlas/browse/leadLine";
import { pinNamesOf } from "@/atlas/pins/pinName";
import { PinNames } from "@/atlas/pins/PinNames";
import { shortDate } from "@/atlas/browse/shortDate";
import { AtlasImage } from "@/atlas/content/AtlasImage";
import { PageHeader } from "@/atlas/shell/PageHeader";
import { normalizeAtlasAssetUrl } from "@/atlas/url";

interface YearGroup {
  key: string;
  label: string;
  /** The year as the entries' own dates write it. */
  date?: string;
  entries: Entity[];
}

export default function AtlasTimeline() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { project, error, retry } = useAtlasContent();
  usePageTitle("Timeline");

  const { q: query, type, world: worldParam } = parseBrowseFilterParams(searchParams);
  const activeType = type && typeGroup(type);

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
    for (const e of dated) m.set(typeGroup(e.type), (m.get(typeGroup(e.type)) ?? 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [dated]);

  const groups = useMemo<YearGroup[]>(() => {
    const q = compileQuery(query);
    const filtered = dated.filter((e) => {
      if (activeType && typeGroup(e.type) !== activeType) return false;
      const pinNames = project ? pinNamesOf(project, e.id) : undefined;
      return searchMatches(entitySearchDoc(e, { pinNames }), q);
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
      .map(([year, entries]) => ({
        key: String(year), // A bare number says nothing to a new player; an epoch name does.
        label: epoch ? `${year}${epoch}` : `Year ${year}`,
        date: `${year}${epoch}`,
        entries,
      }));
    return undated.entries.length > 0 ? [...years, undated] : years;
  }, [project, dated, query, activeType, calendar]);

  if (error || !project) {
    return (
      <AtlasLoadState
        error={error}
        loading={!project}
        onRetry={retry}
        loadingLabel="Loading timeline…"
      />
    );
  }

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
    <div className="atlas-page h-screen w-screen flex flex-col bg-background overflow-hidden">
      <a href="#timeline-main" className="skip-to-main">
        Skip to content
      </a>
      <PageHeader project={project} title="Timeline" page="timeline">
        <SearchBox label="Search events" value={query} onChange={setQuery} />
      </PageHeader>

      {(datedWorlds.length > 1 || allTypes.length > 1) && (
        <FilterRow>
          <WorldChips
            worlds={datedWorlds}
            active={worldId ?? null}
            onPick={setWorld}
            allowAll={false}
          />
          {allTypes.length > 1 && (
            <div role="group" aria-label="Kind" className={FILTER_GROUP}>
              <FilterChip
                className="shrink-0"
                pressed={activeType === null}
                onClick={() => setActiveType(null)}
              >
                all
              </FilterChip>
              {allTypes.map(([t, n]) => {
                const label = playerTypeLabel(t);
                if (!label) return null;
                return (
                  <FilterChip
                    key={t}
                    className="shrink-0"
                    pressed={activeType === t}
                    onClick={() => setActiveType(activeType === t ? null : t)}
                  >
                    {label} <span className="opacity-80">{n}</span>
                  </FilterChip>
                );
              })}
            </div>
          )}
        </FilterRow>
      )}

      <main id="timeline-main" className="flex-1 min-h-0" aria-label="Timeline events">
        {/* Radix lays its content out as a table, which grows past the page with large text. */}
        <ScrollArea className="h-full [&_[data-radix-scroll-area-viewport]>div]:!block">
          <div className="max-w-3xl mx-auto px-4 md:px-6 py-6">
            {calendar?.name && (
              <p className="mb-6 font-prose text-sm italic text-muted-foreground">
                Years in the {calendar.name}
                {calendar.epochName ? ` (${calendar.epochName})` : ""}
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
                <p>Nothing on the timeline matches.</p>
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
              <ol className="space-y-8">
                {groups.map((g) => (
                  <li key={g.key}>
                    <h2 className="flex items-center gap-3 font-display text-xl text-primary">
                      <span
                        className="h-3 w-3 shrink-0 rotate-45 border-2 border-primary bg-background"
                        aria-hidden="true"
                      />
                      {g.label}
                    </h2>
                    <ol className="ml-[5px] mt-2 space-y-1 border-l-2 border-border pl-3 sm:pl-5">
                      {g.entries.map((e) => {
                        const date = shortDate(e.dateLabel, g.date ?? g.label);
                        const lead = leadLine(e);
                        return (
                          <li key={e.id}>
                            <Link
                              to={entityHref(e.id, project.campaign?.id)}
                              className="group flex gap-3 rounded-lg p-2.5 transition hover:bg-secondary/60"
                            >
                              <span className="block min-w-0 flex-1">
                                {date && (
                                  <span className="block text-xs text-primary/90">{date}</span>
                                )}
                                <span className="flex flex-wrap items-baseline gap-x-2">
                                  <span className="min-w-0 break-words font-medium font-prose text-lg leading-snug group-hover:text-primary">
                                    {e.title}
                                  </span>
                                  {query && <PinNames names={pinNamesOf(project, e.id)} />}
                                  {playerTypeLabel(e.type) && (
                                    <span className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                                      {playerTypeLabel(e.type)}
                                    </span>
                                  )}
                                </span>
                                {lead && (
                                  <span className="mt-0.5 line-clamp-3 font-prose text-sm leading-normal text-muted-foreground">
                                    {lead}
                                  </span>
                                )}
                              </span>
                              {e.images[0] && (
                                <AtlasImage
                                  src={normalizeAtlasAssetUrl(e.images[0])}
                                  alt=""
                                  loading="lazy"
                                  className="h-16 w-20 shrink-0 rounded border border-border object-cover sm:h-20 sm:w-28"
                                  fallbackClassName="hidden"
                                />
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ol>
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
