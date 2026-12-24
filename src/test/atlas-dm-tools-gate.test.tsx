/**
 * DM-tools gate tests.
 *
 * Verifies that the editor route (/atlas/edit) and visible
 * "Edit pins" / "Placements" links are gated behind `isDmToolsEnabled()`. Production
 * default (DEV=false, flag missing) MUST be locked. Setting
 * VITE_ENABLE_DM_TOOLS=true must unlock both link + route. Dev default
 * stays unlocked for editor convenience.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import fs from "node:fs";
import path from "node:path";
import React from "react";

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
vi.mock("@/editor/EditorPage.tsx", () => ({
  default: () => <div data-testid="editor-mounted">EDITOR</div>,
}));
vi.mock("@/pages/NotFound.tsx", () => ({
  default: () => <div data-testid="not-found">NOT FOUND</div>,
}));

/** The app's own route, not a copy. */
describe("/atlas/edit in the app itself", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.pushState({}, "", "/");
  });

  async function renderApp() {
    window.history.pushState({}, "", "/atlas/edit");
    const { default: App } = await import("@/App");
    render(<App />);
  }

  it("the page mocked above is there", () => {
    // A mock would outlive its file.
    expect(fs.existsSync(path.resolve(__dirname, "../editor/EditorPage.tsx"))).toBe(true);
  });

  it("production with flag missing → NotFound, not the editor", async () => {
    setEnv({ dev: false });
    await renderApp();
    expect(await screen.findByTestId("not-found")).toBeInTheDocument();
    expect(screen.queryByTestId("editor-mounted")).toBeNull();
  });

  it.each([
    ["production with VITE_ENABLE_DM_TOOLS=true", { dev: false, flag: "true" }],
    ["dev default", { dev: true }],
  ])("%s → the editor", async (_name, env) => {
    setEnv(env);
    await renderApp();
    expect(await screen.findByTestId("editor-mounted")).toBeInTheDocument();
    expect(screen.queryByTestId("not-found")).toBeNull();
  });

  it("isn't there in a build without the editor, whatever the flag says", async () => {
    vi.stubGlobal("__INCLUDE_EDITOR__", false);
    setEnv({ dev: false, flag: "true" });
    await renderApp();
    expect(await screen.findByTestId("not-found")).toBeInTheDocument();
    expect(screen.queryByTestId("editor-mounted")).toBeNull();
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
