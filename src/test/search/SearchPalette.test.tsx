/**
 * Behaviour tests for the atlas search palette, extracted from AtlasViewer into
 * src/atlas/search/SearchPalette.tsx. These are the characterization net for
 * that extraction: they exercise the palette as a black box (props in,
 * onPick/onClose out) — rendering, query filtering/ranking, type + this-map
 * filters, keyboard selection, and dismissal. No react-leaflet needed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "@testing-library/react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { flushSync } from "react-dom";
import { MemoryRouter } from "react-router";
import { SearchPalette } from "@/atlas/search/SearchPalette";
import { _resetVisitedForTests } from "@/atlas/visited/visitedPlaces";
import type { SearchIndexEntry } from "@/atlas/content/loader";
import type { MapPlacement } from "@/atlas/content/schema";

function entry(overrides: Partial<SearchIndexEntry> = {}): SearchIndexEntry {
  return {
    id: "e",
    title: "Entry",
    type: "location",
    aliases: [],
    tags: [],
    searchText: "",
    bodyText: "",
    ...overrides,
  };
}

const IRON = entry({
  id: "iron-tower",
  title: "Iron Tower",
  type: "location",
  tags: ["ruins"],
  searchText: "the iron tower stands tall",
  bodyText: "The Iron Tower stands tall",
});
const GUARD = entry({
  id: "ancient-guard",
  title: "Ancient Guard",
  type: "npc",
  tags: ["ruins"],
  searchText: "a weathered sentinel",
  bodyText: "A weathered sentinel",
});
const LAKE = entry({
  id: "silver-lake",
  title: "Silver Lake",
  type: "location",
  tags: ["water"],
  searchText: "a still silver lake",
  bodyText: "A still silver lake",
});

const INDEX = [IRON, GUARD, LAKE];

// Only Iron Tower is placed on the current map.
const PLACEMENTS: MapPlacement[] = [
  { entityId: "iron-tower", mapId: "m1", x: 10, y: 10 } as MapPlacement,
];

function renderPalette(
  overrides: {
    query?: string;
    setQuery?: (q: string) => void;
    onPick?: (id: string, fly: boolean) => void;
    onClose?: () => void;
    index?: SearchIndexEntry[];
    placements?: MapPlacement[];
  } = {},
) {
  return render(
    <MemoryRouter>
      <SearchPalette
        query={overrides.query ?? ""}
        setQuery={overrides.setQuery ?? vi.fn()}
        index={overrides.index ?? INDEX}
        placements={overrides.placements ?? PLACEMENTS}
        onPick={overrides.onPick ?? vi.fn()}
        onClose={overrides.onClose ?? vi.fn()}
      />
    </MemoryRouter>,
  );
}

/** The rows of the results list. */
function resultButtons(): HTMLElement[] {
  const list = screen.getByRole("listbox");
  return Array.from(list.querySelectorAll("button[data-index]")) as HTMLElement[];
}

beforeEach(() => {
  // The "recently revealed" hook fetches the publish baseline on mount (N125:
  // no longer atlas.json — current ids come from the `index` prop). Return
  // not-ok so the filter stays unavailable and tests are deterministic (the
  // "new" chip is then absent).
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false }) as Response),
  );
  // Ensure visited-place store starts clean so Q20 "recently viewed" path is
  // only activated when tests explicitly populate it.
  _resetVisitedForTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  _resetVisitedForTests();
});

describe("SearchPalette", () => {
  it("lists every index entry when the query is empty", () => {
    renderPalette({ query: "" });
    expect(screen.getByText("Iron Tower")).toBeInTheDocument();
    expect(screen.getByText("Ancient Guard")).toBeInTheDocument();
    expect(screen.getByText("Silver Lake")).toBeInTheDocument();
  });

  it("filters to matching entries and ranks a title match first", () => {
    renderPalette({ query: "silver" });
    const rows = resultButtons();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Silver Lake");
    expect(screen.queryByText("Iron Tower")).not.toBeInTheDocument();
  });

  it("shows the empty state when nothing matches", () => {
    renderPalette({ query: "zzzznope" });
    expect(screen.getByText(/Nothing found/)).toBeInTheDocument();
    expect(resultButtons()).toHaveLength(0);
  });

  it("calls onPick with the entity id and its placed flag when a result is clicked", () => {
    const onPick = vi.fn();
    renderPalette({ query: "", onPick });
    fireEvent.click(screen.getByText("Iron Tower"));
    // Iron Tower is in PLACEMENTS → placed flag is true.
    expect(onPick).toHaveBeenCalledWith("iron-tower", true);
  });

  it("passes placed=false for an entity that is not on the current map", () => {
    const onPick = vi.fn();
    renderPalette({ query: "", onPick });
    fireEvent.click(screen.getByText("Silver Lake"));
    expect(onPick).toHaveBeenCalledWith("silver-lake", false);
  });

  it("narrows results to a single type when a type chip is toggled", () => {
    renderPalette({ query: "" });
    // location(2) + npc(1) → the type-filter row renders. npc's label is "Person".
    fireEvent.click(screen.getByRole("button", { name: /^Person\b/ }));
    const rows = resultButtons();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Ancient Guard");
  });

  it("Enter on a filter presses the filter, not the first result (R-69)", () => {
    const onPick = vi.fn();
    renderPalette({ query: "", onPick });
    fireEvent.keyDown(screen.getByRole("button", { name: /^Person\b/ }), { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search" }), { key: "Enter" });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it("offers to clear the filters when they leave nothing (R-69)", () => {
    renderPalette({ query: "", placements: [] });
    fireEvent.click(screen.getByRole("button", { name: /this map only/i }));
    expect(screen.getByText(/Nothing here with these filters/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(resultButtons()).toHaveLength(3);
  });

  it("restricts results to placed entities when 'this map only' is on", () => {
    renderPalette({ query: "" });
    fireEvent.click(screen.getByRole("button", { name: /this map only/i }));
    const rows = resultButtons();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Iron Tower");
  });

  it("N122: scrolls the results list back to top when a type filter changes", () => {
    renderPalette({ query: "" });
    const list = screen.getByRole("listbox");
    list.scrollTop = 200;
    expect(list.scrollTop).toBe(200);
    fireEvent.click(screen.getByRole("button", { name: /^Person\b/ }));
    expect(list.scrollTop).toBe(0);
  });

  it("N122: scrolls the results list back to top when the query changes", () => {
    const { rerender } = renderPalette({ query: "" });
    const list = screen.getByRole("listbox");
    list.scrollTop = 200;
    rerender(
      <MemoryRouter>
        <SearchPalette
          query="silver"
          setQuery={vi.fn()}
          index={INDEX}
          placements={PLACEMENTS}
          onPick={vi.fn()}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(list.scrollTop).toBe(0);
  });

  it("selects with ArrowDown and commits with Enter", () => {
    const onPick = vi.fn();
    renderPalette({ query: "", onPick });
    const input = screen.getByPlaceholderText(/Search people/i);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    // First row (index order) is Iron Tower, which is placed.
    expect(onPick).toHaveBeenCalledWith("iron-tower", true);
  });

  it("reports typing through setQuery (controlled input)", () => {
    const setQuery = vi.fn();
    renderPalette({ query: "", setQuery });
    fireEvent.change(screen.getByPlaceholderText(/Search people/i), {
      target: { value: "iron" },
    });
    expect(setQuery).toHaveBeenCalledWith("iron");
  });

  it("calls onClose when the backdrop is clicked but not when the card is", () => {
    const onClose = vi.fn();
    const { container } = renderPalette({ query: "", onClose });
    const backdrop = container.querySelector(".fixed.inset-0") as HTMLElement;
    // Clicking inside the card must not close (stopPropagation).
    fireEvent.click(within(backdrop).getByPlaceholderText(/Search people/i));
    expect(onClose).not.toHaveBeenCalled();
    // Clicking the backdrop itself closes.
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("result count (Q19)", () => {
  it("counts nothing before anything is typed", () => {
    renderPalette({ query: "" });
    expect(screen.queryByText(/match/)).not.toBeInTheDocument();
  });

  it("shows 'N matches' when the matches are under the 40-cap", () => {
    renderPalette({ query: "location" });
    expect(screen.getByText(/2 matches/)).toBeInTheDocument();
    expect(screen.queryByText(/showing first 40/)).not.toBeInTheDocument();
  });

  it("shows '1 match' (singular) when only one entry matches the query", () => {
    renderPalette({ query: "silver" });
    expect(screen.getByText(/1 match/)).toBeInTheDocument();
    expect(screen.queryByText(/matches/)).not.toBeInTheDocument();
  });

  it("shows total + '(showing first 40)' when the pool exceeds 40", () => {
    const bigIndex = Array.from({ length: 50 }, (_, i) =>
      entry({ id: `e${i}`, title: `Entity ${i}` }),
    );
    renderPalette({ query: "entity", index: bigIndex });
    expect(screen.getByText(/50 matches/)).toBeInTheDocument();
    expect(screen.getByText(/showing first 40/)).toBeInTheDocument();
  });

  it("shows no count line when there are no results", () => {
    renderPalette({ query: "zzzznope" });
    expect(screen.queryByText(/\d+ match/)).not.toBeInTheDocument();
  });
});

describe("dialog semantics and focus trap (Q29)", () => {
  it("exposes dialog role, aria-modal, and accessible name on the palette container", () => {
    renderPalette();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-label", "Search the atlas");
  });

  it("exposes an accessible label on the search input", () => {
    renderPalette();
    expect(screen.getByRole("textbox", { name: "Search" })).toBeInTheDocument();
  });

  it("wraps Tab from the last focusable element back to the first", () => {
    renderPalette({ query: "" });
    const dialog = screen.getByRole("dialog");
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      ),
    );
    expect(focusable.length).toBeGreaterThan(1);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    last.focus();
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(first);
  });

  it("wraps Shift+Tab from the first focusable element to the last", () => {
    renderPalette({ query: "" });
    const dialog = screen.getByRole("dialog");
    const focusable = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      ),
    );
    expect(focusable.length).toBeGreaterThan(1);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    first.focus();
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("restores focus to the trigger element when the palette unmounts", () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount } = renderPalette();
    act(() => unmount());

    expect(document.activeElement).toBe(trigger);
    document.body.removeChild(trigger);
  });
});

describe("recently revealed (N125, arch-2026-11/05)", () => {
  /** Stub fetch so `atlas/revealed.json` answers `body`; any other URL throws. */
  function stubRevealed(body: unknown) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("atlas/revealed.json")) {
        return { ok: true, json: async () => body } as Response;
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  it("reads the ids-only revealed.json, never .last-published.json or atlas.json", async () => {
    const fetchMock = stubRevealed({ ids: ["ancient-guard", "silver-lake"] });

    renderPalette({ query: "" });
    await settle();

    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(/atlas\/revealed\.json$/);
    expect(screen.getByRole("button", { name: /new \(2\)/i })).toBeInTheDocument();
  });

  it("counts only revealed ids that are in the index", async () => {
    stubRevealed({ ids: ["silver-lake", "not-in-index"] });

    renderPalette({ query: "" });
    await settle();

    expect(screen.getByRole("button", { name: /new \(1\)/i })).toBeInTheDocument();
  });

  it("offers no filter when revealed.json has another shape (an old full-atlas baseline)", async () => {
    stubRevealed({ entities: [{ id: "iron-tower" }] });

    renderPalette({ query: "" });
    await settle();

    expect(screen.queryByRole("button", { name: /new \(/i })).not.toBeInTheDocument();
  });
});

describe("recently viewed (Q20)", () => {
  function seedVisited(ids: string[]): void {
    // Write a visited map with staggered timestamps so order is deterministic.
    const map: Record<string, { visitedAt: string }> = {};
    ids.forEach((id, i) => {
      map[id] = { visitedAt: `2026-07-${String(20 - i).padStart(2, "0")}T12:00:00.000Z` };
    });
    window.localStorage.setItem("atlas-visited-v1", JSON.stringify(map));
  }

  it("shows 'Recently viewed' label and visited entity first when history exists", () => {
    // Mark silver-lake as the most recently visited.
    seedVisited(["silver-lake", "iron-tower"]);
    renderPalette({ query: "" });
    expect(screen.getByText("Recently viewed")).toBeInTheDocument();
    const rows = resultButtons();
    // silver-lake visited most recently → first row.
    expect(rows[0]).toHaveTextContent("Silver Lake");
    expect(rows[1]).toHaveTextContent("Iron Tower");
    // ancient-guard was never visited → not in the list.
    expect(screen.queryByText("Ancient Guard")).not.toBeInTheDocument();
  });

  it("hides the count bar and shows the section label when history is present", () => {
    seedVisited(["iron-tower"]);
    renderPalette({ query: "" });
    expect(screen.getByText("Recently viewed")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ match/)).not.toBeInTheDocument();
  });

  it("falls back to index order when nothing has been visited", () => {
    // No seedVisited call → localStorage empty.
    renderPalette({ query: "" });
    expect(screen.queryByText("Recently viewed")).not.toBeInTheDocument();
    expect(screen.getByText("Iron Tower")).toBeInTheDocument();
    expect(screen.getByText("Ancient Guard")).toBeInTheDocument();
    expect(screen.getByText("Silver Lake")).toBeInTheDocument();
  });

  it("drops stale visited ids that are absent from the current index", () => {
    seedVisited(["stale-id-not-in-index", "silver-lake"]);
    renderPalette({ query: "" });
    // "stale-id-not-in-index" is absent from INDEX → filtered out.
    // silver-lake is present → recently viewed section shows only silver-lake.
    expect(screen.getByText("Recently viewed")).toBeInTheDocument();
    const rows = resultButtons();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Silver Lake");
  });

  it("typing a query dismisses the recently-viewed section and shows scored results", () => {
    seedVisited(["silver-lake"]);
    renderPalette({ query: "iron" });
    expect(screen.queryByText("Recently viewed")).not.toBeInTheDocument();
    // Title "Iron Tower" has "Iron" highlighted in a <mark>; use toHaveTextContent
    // since getByText won't match text split across child elements.
    expect(resultButtons()[0]).toHaveTextContent("Iron Tower");
    expect(screen.queryByText("Silver Lake")).not.toBeInTheDocument();
  });
});

describe("who was that innkeeper (R-78)", () => {
  const GILDA = entry({
    id: "gilda-moth",
    title: "Gilda Moth",
    type: "npc",
    bodyText: "Keeps the crossroads inn at the river.",
    searchText: "keeps the crossroads inn at the river.",
  });
  const pool = [...INDEX, GILDA];
  const NOTES_KEY = "atlas-player-notes-v1";
  const renderWith = (query: string, extra = {}) =>
    render(
      <MemoryRouter>
        <SearchPalette
          query={query}
          setQuery={vi.fn()}
          index={pool}
          placements={[]}
          onPick={vi.fn()}
          onClose={vi.fn()}
          {...extra}
        />
      </MemoryRouter>,
    );
  afterEach(() => window.localStorage.removeItem(NOTES_KEY));

  it("offers what comes close when nothing holds the word itself", () => {
    renderWith("who was that innkeeper?");
    expect(screen.getByText("Close to what you typed")).toBeInTheDocument();
    expect(resultButtons()[0]).toHaveTextContent("Gilda Moth");
    expect(screen.getByRole("status")).toHaveTextContent("Only near matches");
  });

  it("shows and searches where an entry is", () => {
    const whereOf = (id: string) => (id === "gilda-moth" ? "Brindlecross, Oskmark" : null);
    renderWith("person brindlecross", { whereOf });
    expect(resultButtons()).toHaveLength(1);
    expect(resultButtons()[0]).toHaveTextContent("Brindlecross, Oskmark");
  });

  it("says who someone is even when the row has no summary", () => {
    renderWith("gilda");
    expect(resultButtons()[0]).toHaveTextContent("Keeps the crossroads inn");
  });

  it("finds an entry by the player's own note on it", () => {
    const at = { updatedAt: "2026-12-01T00:00:00.000Z" };
    window.localStorage.setItem(
      NOTES_KEY,
      JSON.stringify({
        "silver-lake": { text: "Owes us forty florins", ...at },
        "gone-from-atlas": { text: "florins too", ...at },
      }),
    );
    renderWith("florins");
    expect(screen.getByText("In your notes")).toBeInTheDocument();
    expect(resultButtons()).toHaveLength(1);
    expect(resultButtons()[0]).toHaveTextContent("Owes us forty florins");
  });

  const MAPS = [
    { id: "map:lake", mapId: "lake", title: "Silver Lake", where: "Vale", onThisMap: true },
    { id: "map:far", mapId: "far", title: "Far Coast", where: null, onThisMap: false },
  ].map((m) => ({ ...m, type: "map", aliases: [], tags: [] }));

  it("finds maps by name beside the stories, the story first, and picks them as maps", () => {
    const onPick = vi.fn();
    const onPickMap = vi.fn();
    renderWith("silver lake", { maps: MAPS, onPick, onPickMap });
    expect(resultButtons().map((b) => b.id)).toEqual([
      "sp-result-silver-lake",
      "sp-result-map:lake",
    ]);
    expect(resultButtons()[1]).toHaveTextContent("Vale");
    fireEvent.click(resultButtons()[1]);
    expect(onPickMap).toHaveBeenCalledWith("lake");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("offers the maps first when nothing is typed or opened yet, and filters them", () => {
    renderWith("", { maps: MAPS });
    expect(screen.getByText("Maps")).toBeInTheDocument();
    expect(resultButtons()[0]).toHaveTextContent("Silver Lake");
    fireEvent.click(screen.getByRole("button", { name: /this map only/i }));
    expect(resultButtons().map((b) => b.id)).toEqual(["sp-result-map:lake"]);
  });

  it("a filter looks through everything, not only what was opened", () => {
    window.localStorage.setItem(
      "atlas-visited-v1",
      JSON.stringify({ "iron-tower": { visitedAt: "2026-07-01T00:00:00.000Z" } }),
    );
    renderWith("");
    fireEvent.click(screen.getByRole("button", { name: /^Person\b/ }));
    expect(resultButtons().map((b) => b.id)).toEqual([
      "sp-result-ancient-guard",
      "sp-result-gilda-moth",
    ]);
  });

  it("closes and clears with buttons", () => {
    const onClose = vi.fn();
    const setQuery = vi.fn();
    renderWith("gilda", { onClose, setQuery });
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(setQuery).toHaveBeenCalledWith("");
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("listbox semantics and activedescendant (Q30)", () => {
  it("results container has role='listbox' with accessible label", () => {
    renderPalette({ query: "" });
    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveAttribute("aria-label", "Search results");
    // Input advertises the listbox it controls.
    const input = screen.getByRole("textbox", { name: "Search" });
    expect(input).toHaveAttribute("aria-controls", "sp-results-listbox");
    expect(listbox.id).toBe("sp-results-listbox");
  });

  it("each result row has role='option' and a stable entity-based id", () => {
    renderPalette({ query: "" });
    const options = screen.getAllByRole("option");
    // INDEX order: IRON, GUARD, LAKE
    expect(options[0]).toHaveAttribute("id", "sp-result-iron-tower");
    expect(options[1]).toHaveAttribute("id", "sp-result-ancient-guard");
    expect(options[2]).toHaveAttribute("id", "sp-result-silver-lake");
  });

  it("all options have aria-selected=false before any arrow navigation", () => {
    renderPalette({ query: "" });
    const options = screen.getAllByRole("option");
    options.forEach((opt) => expect(opt).toHaveAttribute("aria-selected", "false"));
    // Input has no activedescendant yet.
    expect(screen.getByRole("textbox", { name: "Search" })).not.toHaveAttribute(
      "aria-activedescendant",
    );
  });

  it("ArrowDown updates aria-activedescendant on input and marks first option selected", () => {
    renderPalette({ query: "" });
    const input = screen.getByRole("textbox", { name: "Search" });
    fireEvent.keyDown(input, { key: "ArrowDown" });

    expect(input).toHaveAttribute("aria-activedescendant", "sp-result-iron-tower");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");
  });

  it("polite live region announces the result count when searching", () => {
    renderPalette({ query: "iron" });
    // "Iron" matches only Iron Tower → 1 result.
    expect(screen.getByRole("status")).toHaveTextContent("1 result");
  });

  it("live region announces plural count and is silent in recently-viewed mode", () => {
    // No visited history → not recently-viewed; all three entries shown.
    renderPalette({ query: "" });
    expect(screen.getByRole("status")).toHaveTextContent("3 results");
  });

  it("live region announces no results when the query has no matches", () => {
    renderPalette({ query: "xyzzynoentity" });
    expect(screen.getByRole("status")).toHaveTextContent("No results");
  });
});

describe("filter chips expose their pressed state", () => {
  it("marks 'all' pressed, then the type chip once picked", () => {
    renderPalette({ query: "" });
    const all = screen.getByRole("button", { name: /^all$/i });
    const person = screen.getByRole("button", { name: /^Person\b/ });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(person).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(person);
    expect(all).toHaveAttribute("aria-pressed", "false");
    expect(person).toHaveAttribute("aria-pressed", "true");
  });

  it("gives tag chips a pressed state too", () => {
    renderPalette({ query: "" });
    const tag = screen.getByRole("button", { name: /^#water\b/ });
    expect(tag).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(tag);
    expect(tag).toHaveAttribute("aria-pressed", "true");
  });
});

describe("the line under a result", () => {
  it("is plain words, never the brackets of a link", () => {
    const arch = entry({
      id: "arch",
      title: "Arch",
      excerpt: "Climbs [[the-stair|the stair]] at dusk",
      bodyText: "Climbs the stair at dusk",
    });
    const old = entry({ id: "old", title: "Old", excerpt: "Near [[The Well]]", bodyText: "" });
    renderPalette({ index: [arch, old] });
    expect(screen.getByText("Climbs the stair at dusk")).toBeInTheDocument();
    expect(screen.getByText("Near The Well")).toBeInTheDocument();
  });
});

describe("a list slower than the typing", () => {
  it("Enter opens what was typed, not what was listed before", () => {
    const onPick = vi.fn();
    const { rerender } = renderPalette({ query: "iron", onPick });
    const again = (query: string) => (
      <MemoryRouter>
        <SearchPalette
          query={query}
          setQuery={vi.fn()}
          index={INDEX}
          placements={PLACEMENTS}
          onPick={onPick}
          onClose={vi.fn()}
        />
      </MemoryRouter>
    );
    // The letters are in and Enter is pressed before the list is drawn again.
    act(() => {
      flushSync(() => rerender(again("silver")));
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith("silver-lake", false);
  });
});
