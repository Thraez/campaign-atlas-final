/** R-120: a reader on any page is asked when another tab has taken the new version. */
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const pwa = vi.hoisted(() => ({ tell: new Set<() => void>() }));
vi.mock("@/pwa", async (original) => ({
  ...(await original<typeof import("@/pwa")>()),
  shouldEnableServiceWorker: () => true,
  onUpdateAvailable: (fn: () => void) => {
    pwa.tell.add(fn);
    return () => pwa.tell.delete(fn);
  },
}));
vi.mock("@/pages/AtlasViewer.tsx", () => ({ default: () => <p>the page</p> }));
vi.mock("@/pages/AtlasBrowse.tsx", () => ({ default: () => <p>the page</p> }));
vi.mock("@/pages/AtlasTimeline.tsx", () => ({ default: () => <p>the page</p> }));
vi.mock("@/pages/AtlasCredits.tsx", () => ({ default: () => <p>the page</p> }));
vi.mock("@/atlas/secrets/CharacterSecretsPage.tsx", () => ({ default: () => <p>the page</p> }));

import App from "@/App";

afterEach(() => window.history.replaceState(null, "", "/"));

const open = async (path: string) => {
  window.history.replaceState(null, "", path);
  render(<App />);
  await screen.findByText("the page");
};
const newVersionTaken = () => act(() => pwa.tell.forEach((fn) => fn()));

it.each([
  "/atlas/browse",
  "/atlas/type/npc",
  "/atlas/timeline",
  "/atlas/credits",
  "/atlas/secrets",
])("asks on %s", async (path) => {
  await open(path);
  expect(screen.queryByText(/The atlas has changed/)).toBeNull();
  newVersionTaken();
  expect(await screen.findByText(/The atlas has changed/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
});

it("leaves it to the map's own notices on the map", async () => {
  await open("/atlas/");
  newVersionTaken();
  await waitFor(() => expect(screen.queryByText(/The atlas has changed/)).toBeNull());
});
