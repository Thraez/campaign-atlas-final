/** R-79: a campaign's own link opens its ocean; v1 and editor builds keep the menu page. */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/pages/AtlasViewer.tsx", () => ({ default: () => <p>the ocean</p> }));
vi.mock("@/pages/Landing.tsx", () => ({ default: () => <p>the menu page</p> }));

import App from "@/App";
import { AtlasLoadState } from "@/atlas/content/AtlasLoadState";
import NotFound from "@/pages/NotFound";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const here = () => window.location.pathname + window.location.search + window.location.hash;

describe("the home page", () => {
  it("on a campaign site is the ocean, with the query and hash kept and no Back entry", async () => {
    vi.stubGlobal("__CAMPAIGN_SITE__", true);
    window.history.replaceState(null, "", "/credits-before");
    window.history.pushState(null, "", "/?map=oskmark&c=main#x");
    const len = window.history.length;
    render(<App />);
    expect(await screen.findByText("the ocean")).toBeInTheDocument();
    expect(here()).toBe("/atlas?map=oskmark&c=main#x");
    expect(window.history.length).toBe(len);
    // Back leaves for the page before; it does not bounce to the map again.
    act(() => window.history.back());
    await waitFor(() => expect(here()).toBe("/credits-before"));
    expect(await screen.findByText("Off the edge of the map")).toBeInTheDocument();
  });

  it("in v1 and editor builds is still the menu page", async () => {
    window.history.replaceState(null, "", "/?a=1");
    render(<App />);
    expect(await screen.findByText("the menu page")).toBeInTheDocument();
    expect(here()).toBe("/?a=1");
  });
});

describe("links back to the home page on a campaign site", () => {
  const hrefs = () => screen.queryAllByRole("link").map((a) => a.getAttribute("href"));

  it.each([
    [true, ["/atlas"]],
    [false, ["/atlas", "/"]],
  ])("the not-found page (campaign site: %s) links to %s", (site, links) => {
    vi.stubGlobal("__CAMPAIGN_SITE__", site);
    render(<NotFound />, { wrapper: MemoryRouter });
    expect(hrefs()).toEqual(links);
  });

  it("a map that failed to load offers a retry and no link to itself", () => {
    render(<AtlasLoadState error="x" loading={false} backHref={null} onRetry={() => {}} />, {
      wrapper: MemoryRouter,
    });
    expect(hrefs()).toEqual([]);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
