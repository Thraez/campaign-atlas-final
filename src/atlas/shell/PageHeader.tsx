/**
 * The top bar of every reader page beside the map (Browse, Timeline, Credits,
 * Secrets, 404): the menu, the way back to the map, the page's name and, where
 * a page has one, its search box. On a phone the search box gets its own row.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { ReactNode } from "react";
import { Link } from "react-router";
import { CalendarClock, Compass, LayoutGrid, Map as MapIcon } from "lucide-react";
import { AtlasNavMenu } from "@/atlas/AtlasNavMenu";
import { atlasName } from "@/atlas/content/atlasName";
import { hasCredits } from "@/atlas/content/hasCredits";
import { hasDatedEntries } from "@/atlas/content/hasDatedEntries";
import type { AtlasProject } from "@/atlas/content/schema";
import { Button } from "@/components/ui/button";

export type ReaderPage = "browse" | "timeline" | "credits" | "secrets" | "none";

export function PageHeader({
  project,
  title,
  page,
  children,
}: {
  project: AtlasProject;
  title: string;
  /** The page on screen: no link to itself. */
  page: ReaderPage;
  /** The page's search box. */
  children?: ReactNode;
}) {
  const worldName = atlasName(project);
  const dated = hasDatedEntries(project);
  return (
    <header className="atlas-toolbar flex flex-wrap items-center gap-2 px-3 md:px-4 py-2.5">
      <AtlasNavMenu
        publishedAt={project.publishedAt}
        worldName={worldName}
        showTimeline={dated}
        showCredits={hasCredits(project)}
      />
      <Link
        to="/"
        className="font-display text-lg text-primary hover:opacity-80 flex items-center gap-2 min-w-0 max-sm:min-h-10 max-sm:min-w-10 max-sm:justify-center max-sm:shrink-0"
      >
        <Compass className="h-5 w-5 shrink-0" aria-hidden="true" />
        {/* On a phone the menu names the atlas, and the page's name needs the room. */}
        <span className="sr-only sm:not-sr-only sm:truncate">{worldName}</span>
      </Link>
      <span className="text-muted-foreground max-sm:hidden" aria-hidden="true">
        /
      </span>
      <h1 className="min-w-0 flex-auto truncate sm:flex-[1_0_auto] font-display text-lg !font-semibold !normal-case !tracking-normal">
        {title}
      </h1>
      {children && (
        <div className="relative min-w-0 max-sm:order-last max-sm:basis-full sm:w-64">
          {children}
        </div>
      )}
      {page !== "browse" && (
        <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
          <Link to="/atlas/browse">
            <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            Browse
          </Link>
        </Button>
      )}
      {page !== "timeline" && dated && (
        <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
          <Link to="/atlas/timeline">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Timeline
          </Link>
        </Button>
      )}
      <Button asChild variant="secondary" size="sm" className="max-md:min-h-10">
        <Link to="/atlas">
          <MapIcon className="h-4 w-4" aria-hidden="true" />
          Map
        </Link>
      </Button>
    </header>
  );
}
