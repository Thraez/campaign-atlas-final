import { Link, useLocation } from "react-router";
import { useEffect } from "react";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/atlas/shell/PageHeader";
import { useAtlasContent } from "@/atlas/content/useAtlasContent";
import { usePageTitle } from "@/hooks/use-page-title";
import { logger } from "@/lib/logger";

const NotFound = () => {
  const location = useLocation();
  usePageTitle("Page not found");
  // Only for the bar on top: the page says its piece without the atlas too.
  const { project } = useAtlasContent();

  useEffect(() => {
    logger.warn("No page at", location.pathname);
  }, [location.pathname]);

  return (
    <div className="atlas-page flex min-h-screen flex-col bg-background">
      {project && <PageHeader project={project} title="Lost" page="none" />}
      <main className="flex flex-1 items-center justify-center p-6 text-center">
        <div className="space-y-4">
          <Compass className="mx-auto h-10 w-10 text-primary opacity-70" aria-hidden="true" />
          <h2 className="font-display text-2xl text-primary">Off the edge of the map</h2>
          <p className="font-prose text-base text-muted-foreground">
            There is no page at this address.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to="/atlas">Open the map</Link>
            </Button>
            {/* On a campaign's site home is the map: one button is enough. */}
            {!__CAMPAIGN_SITE__ && (
              <Button asChild variant="secondary">
                <Link to="/">Home</Link>
              </Button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default NotFound;
