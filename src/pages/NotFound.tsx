import { Link, useLocation } from "react-router";
import { useEffect } from "react";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";
import { logger } from "@/lib/logger";

const NotFound = () => {
  const location = useLocation();
  usePageTitle("Page not found");

  useEffect(() => {
    logger.warn("No page at", location.pathname);
  }, [location.pathname]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-center">
      <div className="space-y-4">
        <Compass className="mx-auto h-10 w-10 text-primary opacity-70" aria-hidden="true" />
        <h1 className="font-display text-2xl text-primary">Off the edge of the map</h1>
        <p className="text-sm text-muted-foreground">There is no page at this address.</p>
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
  );
};

export default NotFound;
