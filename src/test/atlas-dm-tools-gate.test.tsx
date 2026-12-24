/**
 * DM-tools gate tests.
 *
 * Verifies that the editor routes (/atlas/edit, /atlas/edit-next) and visible
 * "Edit pins" / "Placements" links are gated behind `isDmToolsEnabled()`. Production
 * default (DEV=false, flag missing) MUST be locked. Setting
 * VITE_ENABLE_DM_TOOLS=true must unlock both link + route. Dev default
 * stays unlocked for editor convenience.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import fs from "node:fs";
import path from "node:path";
import React, { Suspense } from "react";

function setEnv({ dev, flag }: { dev: boolean; flag?: string }) {
  vi.unstubAllEnvs();
  vi.stubEnv("DEV", dev);
  if (flag !== undefined) vi.stubEnv("VITE_ENABLE_DM_TOOLS", flag);
}

async function loadGate() {
  vi.resetModules();
  return await import("@/atlas/dmTools");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("isDmToolsEnabled()", () => {
  it("production with flag missing → disabled", async () => {
    setEnv({ dev: false });
    const { isDmToolsEnabled } = await loadGate();
    expect(isDmToolsEnabled()).toBe(false);
  });

  it("production with VITE_ENABLE_DM_TOOLS=true → enabled", async () => {
    setEnv({ dev: false, flag: "true" });
    const { isDmToolsEnabled } = await loadGate();
    expect(isDmToolsEnabled()).toBe(true);
  });

  it("production with VITE_ENABLE_DM_TOOLS=false → disabled", async () => {
    setEnv({ dev: false, flag: "false" });
    const { isDmToolsEnabled } = await loadGate();
    expect(isDmToolsEnabled()).toBe(false);
  });

  it("dev with flag missing → enabled (convenience default)", async () => {
    setEnv({ dev: true });
    const { isDmToolsEnabled } = await loadGate();
    expect(isDmToolsEnabled()).toBe(true);
  });

  it("dev with VITE_ENABLE_DM_TOOLS=false → disabled (explicit override wins)", async () => {
    setEnv({ dev: true, flag: "false" });
    const { isDmToolsEnabled } = await loadGate();
    expect(isDmToolsEnabled()).toBe(false);
  });
});

/**
 * Mock the heavy editor + viewer pages with cheap stand-ins. We only care
 * that the route gate decides between editor and not-found, not about the
 * full editor render path.
 */
vi.mock("@/pages/AtlasPlacementEditor.tsx", () => ({
  default: () => <div data-testid="editor-mounted">EDITOR</div>,
}));
vi.mock("@/editor/EditorPage.tsx", () => ({
  default: () => <div data-testid="new-editor-mounted">NEW EDITOR</div>,
}));
vi.mock("@/pages/NotFound.tsx", () => ({
  default: () => <div data-testid="not-found">NOT FOUND</div>,
}));

/** Tiny copy of the App route gate, importing the same dmTools module. */
async function renderEditorRoute() {
  const { isDmToolsEnabled } = await import("@/atlas/dmTools");
  const Editor = (await import("@/pages/AtlasPlacementEditor.tsx")).default;
  const NotFound = (await import("@/pages/NotFound.tsx")).default;
  const Gate = () => (isDmToolsEnabled() ? <Editor /> : <NotFound />);
  render(
    <MemoryRouter initialEntries={["/atlas/edit"]}>
      <Suspense fallback={<div>loading</div>}>
        <Routes>
          <Route path="/atlas/edit" element={<Gate />} />
        </Routes>
      </Suspense>
    </MemoryRouter>,
  );
}

describe("/atlas/edit route gate", () => {
  beforeEach(() => vi.resetModules());

  it("production with flag missing → /atlas/edit renders NotFound, not editor", async () => {
    setEnv({ dev: false });
    await renderEditorRoute();
    expect(screen.queryByTestId("editor-mounted")).toBeNull();
    expect(screen.getByTestId("not-found")).toBeInTheDocument();
  });

  it("production with VITE_ENABLE_DM_TOOLS=true → /atlas/edit renders the editor", async () => {
    setEnv({ dev: false, flag: "true" });
    await renderEditorRoute();
    expect(screen.getByTestId("editor-mounted")).toBeInTheDocument();
    expect(screen.queryByTestId("not-found")).toBeNull();
  });

  it("dev default → /atlas/edit renders the editor", async () => {
    setEnv({ dev: true });
    await renderEditorRoute();
    expect(screen.getByTestId("editor-mounted")).toBeInTheDocument();
  });
});

/** The app's own routes, not a copy: the new editor, and the old one until the content is v2. */
describe("the editor routes of the app itself", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.pushState({}, "", "/");
  });

  const routes = [
    {
      at: "/atlas/edit",
      v2: false,
      page: "editor-mounted",
      file: "pages/AtlasPlacementEditor.tsx",
    },
    { at: "/atlas/edit", v2: true, page: "new-editor-mounted", file: "editor/EditorPage.tsx" },
    { at: "/atlas/edit-next", v2: true, page: "new-editor-mounted", file: "editor/EditorPage.tsx" },
  ];

  async function renderApp({ at, v2 }: { at: string; v2: boolean }) {
    vi.stubGlobal("__LIVE_CONTENT_V2__", v2);
    window.history.pushState({}, "", at);
    const { default: App } = await import("@/App");
    render(<App />);
  }

  it.each(routes)("$at (v2: $v2) shows $file only with DM tools on", async (route) => {
    // The page is mocked above, and a mock would outlive its file.
    expect(fs.existsSync(path.resolve(__dirname, "..", route.file))).toBe(true);
    setEnv({ dev: false });
    await renderApp(route);
    expect(await screen.findByTestId("not-found")).toBeInTheDocument();
    expect(document.querySelector('[data-testid$="editor-mounted"]')).toBeNull();
    cleanup();

    setEnv({ dev: false, flag: "true" });
    vi.resetModules();
    await renderApp(route);
    expect(await screen.findByTestId(route.page)).toBeInTheDocument();
    expect(screen.queryByTestId("not-found")).toBeNull();
  });

  it.each(routes)("$at (v2: $v2) isn't there in a build without the editor", async (route) => {
    vi.stubGlobal("__INCLUDE_EDITOR__", false);
    setEnv({ dev: false, flag: "true" });
    await renderApp(route);
    expect(await screen.findByTestId("not-found")).toBeInTheDocument();
    expect(document.querySelector('[data-testid$="editor-mounted"]')).toBeNull();
  });
});

describe("Landing tile gating", () => {
  beforeEach(() => vi.resetModules());

  async function renderLanding() {
    const { default: Landing } = await import("@/pages/Landing.tsx");
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
  }

  it("production with flag missing → no editor tile or link", async () => {
    setEnv({ dev: false });
    await renderLanding();
    expect(screen.queryByText(/Open the editor/i)).toBeNull();
    // No anchor pointing at the editor route should be in the DOM.
    const editorLinks = document.querySelectorAll('a[href^="/atlas/edit"]');
    expect(editorLinks.length).toBe(0);
  });

  it("production with flag missing → the build-details disclosure leaks no editor link", async () => {
    setEnv({ dev: false });
    await renderLanding();
    // The "how this works" text is editor-gated too; opening it must not
    // introduce a route a player could follow.
    fireEvent.click(screen.getByRole("button", { name: /how this works/i }));
    expect(document.querySelectorAll('a[href^="/atlas/edit"]').length).toBe(0);
  });

  it("production with VITE_ENABLE_DM_TOOLS=true → editor tile is present", async () => {
    setEnv({ dev: false, flag: "true" });
    await renderLanding();
    expect(screen.getByText(/Open the editor/i)).toBeInTheDocument();
    const editorLinks = document.querySelectorAll('a[href="/atlas/edit"]');
    expect(editorLinks.length).toBeGreaterThan(0);
  });

  it("dev default → editor tile is present", async () => {
    setEnv({ dev: true });
    await renderLanding();
    expect(screen.getByText(/Open the editor/i)).toBeInTheDocument();
  });
});
