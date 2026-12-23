/** R-67: /atlas/edit is the old editor until the live content is schema v2, then the new one. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/pages/AtlasPlacementEditor.tsx", () => ({ default: () => <p>old editor</p> }));
vi.mock("@/editor/EditorPage.tsx", () => ({ default: () => <p>new editor</p> }));
vi.mock("@/atlas/dmTools", () => ({ isDmToolsEnabled: () => true }));

import App from "@/App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.pushState({}, "", "/");
});

describe("/atlas/edit", () => {
  it.each([
    [false, "/atlas/edit", "old editor"],
    [false, "/atlas/edit-next", "new editor"],
    [true, "/atlas/edit", "new editor"],
    [true, "/atlas/edit-next", "new editor"],
  ])("live content v2: %s, %s shows the %s", async (v2, at, shown) => {
    vi.stubGlobal("__LIVE_CONTENT_V2__", v2);
    window.history.pushState({}, "", at);
    render(<App />);
    expect(await screen.findByText(shown)).toBeInTheDocument();
  });
});
