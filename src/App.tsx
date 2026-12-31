import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import Landing from "./pages/Landing.tsx";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AtlasLoader } from "@/atlas/content/AtlasLoader";
import { PageUpdateNotice } from "@/atlas/UpdateNotice";

// Lazy-load heavy/secondary routes to keep the landing bundle small.
const AtlasViewer = lazy(() => import("./pages/AtlasViewer.tsx"));
// Editor route is build-gated. In player production builds __INCLUDE_EDITOR__
// is replaced with `false` at build time, so this `import()` is dead-coded
// and AtlasPlacementEditor.tsx never enters the player bundle.
const AtlasPlacementEditor = __INCLUDE_EDITOR__
  ? lazy(() => import("./pages/AtlasPlacementEditor.tsx"))
  : null;
// The shared canvas's dev harness (R-31): same gate as the editor route.
const CanvasHarness = __INCLUDE_EDITOR__
  ? lazy(() => import("./atlas/canvas-harness/CanvasHarnessPage.tsx"))
  : null;
// The new editor (ADR-0006): same gate. At /atlas/edit-next, and at /atlas/edit
// once content/ is schema v2.
const EditorNext = __INCLUDE_EDITOR__ ? lazy(() => import("./editor/EditorPage.tsx")) : null;
const AtlasTimeline = lazy(() => import("./pages/AtlasTimeline.tsx"));
const AtlasBrowse = lazy(() => import("./pages/AtlasBrowse.tsx"));
const AtlasCredits = lazy(() => import("./pages/AtlasCredits.tsx"));
const CharacterSecretsPage = lazy(() => import("./atlas/secrets/CharacterSecretsPage.tsx"));
// The table window's page (R-123): only the DM's own preview servers have it.
const TablePage = lazy(() => import("./atlas/table/TablePage.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
import { isDmToolsEnabled } from "@/atlas/dmTools";

// Route-level gate. In editor builds, the route additionally honors the
// runtime DM-tools flag so a deployed editor build can still suppress
// the editor for non-DMs; in player builds the route isn't mounted at all.
const AtlasEditorRoute = () =>
  AtlasPlacementEditor && isDmToolsEnabled() ? <AtlasPlacementEditor /> : <NotFound />;

const EditorNextRoute = () => (EditorNext && isDmToolsEnabled() ? <EditorNext /> : <NotFound />);

// Resets the boundary whenever the route changes, so client-side navigation
// away from a crashed page recovers without a full reload.
const RouteErrorBoundary = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
  return <ErrorBoundary resetKeys={[location.pathname]}>{children}</ErrorBoundary>;
};

// The same drawn loader the reader pages show while their data loads (P-08),
// so the first load goes from one to the other without a flash.
const RouteFallback = () => <AtlasLoader />;

// A campaign's own link opens its ocean (R-79). A replace, so Back leaves the
// site instead of landing here again; the query and hash go along.
const OpenOcean = () => {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/atlas", search, hash }} replace />;
};

const App = () => (
  <TooltipProvider>
    <Sonner />
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/+$/, "") || "/"}>
      <RouteErrorBoundary>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={__CAMPAIGN_SITE__ ? <OpenOcean /> : <Landing />} />
            <Route path="/atlas" element={<AtlasViewer />} />
            {AtlasPlacementEditor && (
              <Route
                path="/atlas/edit"
                element={__LIVE_CONTENT_V2__ ? <EditorNextRoute /> : <AtlasEditorRoute />}
              />
            )}
            {EditorNext && <Route path="/atlas/edit-next" element={<EditorNextRoute />} />}
            {CanvasHarness && <Route path="/__canvas" element={<CanvasHarness />} />}
            <Route path="/atlas/timeline" element={<AtlasTimeline />} />
            <Route path="/atlas/browse" element={<AtlasBrowse mode="browse" />} />
            <Route path="/atlas/tag/:tag" element={<AtlasBrowse mode="tag" />} />
            <Route path="/atlas/type/:type" element={<AtlasBrowse mode="type" />} />
            <Route path="/atlas/credits" element={<AtlasCredits />} />
            <Route path="/atlas/secrets" element={<CharacterSecretsPage />} />
            <Route path="/atlas/table" element={<TablePage />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </RouteErrorBoundary>
      <PageUpdateNotice />
    </BrowserRouter>
  </TooltipProvider>
);

export default App;
