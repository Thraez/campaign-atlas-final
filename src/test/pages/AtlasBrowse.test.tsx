import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import AtlasBrowse, { ONE_LIST_MAX } from "@/pages/AtlasBrowse";
import { saveNote, _resetNotesForTests } from "@/atlas/notes/playerNotes";
import { loadAtlasContent } from "@/atlas/content/loader";
import type { AtlasProject, Entity } from "@/atlas/content/schema";

vi.mock("@/atlas/content/loader", () => ({
  loadAtlasContent: vi.fn(),
}));

function makeEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: "tideshore",
    title: "Tideshore",
    type: "location",
    visibility: "player",
    aliases: [],
    tags: [],
    images: [],
    body: "",
    bodyHtml: "",
    frontmatter: {},
    sourcePath: "content/places/tideshore.md",
    summary: "A coastal city.",
    links: [],
    backlinks: [],
    relationships: [],
    profile: {},
    ...overrides,
  } as unknown as Entity;
}

function makeProject(entities: Entity[]): AtlasProject {
  return {
    version: 1,
    publishedAt: null,
    worlds: [{ id: "w1", name: "Arcadia", maps: [] }],
    maps: [],
    entities,
    placements: [],
    assets: [],
  } as unknown as AtlasProject;
}

function renderBrowse(initialUrl: string, project: AtlasProject) {
  vi.mocked(loadAtlasContent).mockResolvedValue(project);
  return render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <AtlasBrowse mode="browse" />
    </MemoryRouter>,
  );
}

/** Enough entries (all under Z) for a section per letter and the jump rail. */
const makeBigProject = (entities: Entity[]) =>
  makeProject([
    ...entities,
    ...Array.from({ length: ONE_LIST_MAX }, (_, i) =>
      makeEntity({ id: `z${i}`, title: `Zeal ${i}` }),
    ),
  ]);

describe("AtlasBrowse — A–Z jump rail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom doesn't implement scrollIntoView; stub it so click tests don't throw
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders an enabled button for letters that have entries", async () => {
    const project = makeBigProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
    ]);
    renderBrowse("/atlas/browse", project);
    await screen.findByText("Tideshore");
    // T is present → button enabled
    const tBtn = screen.getByRole("button", { name: "Jump to T" });
    expect(tBtn).not.toBeDisabled();
  });

  it("renders a disabled button for letters that have no entries", async () => {
    const project = makeBigProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
    ]);
    renderBrowse("/atlas/browse", project);
    await screen.findByText("Tideshore");
    // A is absent → button disabled
    const aBtn = screen.getByRole("button", { name: "Jump to A" });
    expect(aBtn).toBeDisabled();
  });

  it("clicking an active letter calls scrollIntoView on the matching section", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const project = makeBigProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
    ]);
    renderBrowse("/atlas/browse", project);
    await screen.findByText("Tideshore");
    fireEvent.click(screen.getByRole("button", { name: "Jump to T" }));
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("renders the # bucket as active when entries start with non-letters", async () => {
    const project = makeBigProject([
      makeEntity({ id: "area51", title: "1st Legion", type: "faction" }),
    ]);
    renderBrowse("/atlas/browse", project);
    await screen.findByText("1st Legion");
    const hashBtn = screen.getByRole("button", { name: "Jump to #" });
    expect(hashBtn).not.toBeDisabled();
    // A should be absent
    const aBtn = screen.getByRole("button", { name: "Jump to A" });
    expect(aBtn).toBeDisabled();
  });

  it("sections carry the expected id attributes", async () => {
    const project = makeBigProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
    ]);
    renderBrowse("/atlas/browse", project);
    await screen.findByText("Tideshore");
    expect(document.getElementById("section-T")).not.toBeNull();
  });
});

describe("AtlasBrowse: places (R-78)", () => {
  it("shows where an entry is and finds it by that place", async () => {
    const project = {
      ...makeProject([
        makeEntity({ id: "gilda", title: "Gilda", type: "npc" }),
        makeEntity({ id: "tideshore", title: "Tideshore" }),
      ]),
      maps: [{ id: "town", name: "Brindlecross" }],
      placements: [{ id: "p", entityId: "gilda", mapId: "town", x: 1, y: 1 }],
    } as unknown as AtlasProject;
    renderBrowse("/atlas/browse?q=person+brindlecross", project);
    expect(await screen.findByText("Gilda")).toBeInTheDocument();
    expect(screen.getByText("Brindlecross")).toBeInTheDocument();
    expect(screen.queryByText("Tideshore")).not.toBeInTheDocument();
  });
});

describe("AtlasBrowse — URL filter state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("restores the query filter from ?q= on mount", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "goblin", title: "Goblin Cave", type: "location" }),
    ]);
    renderBrowse("/atlas/browse?q=Tide", project);
    const input = await screen.findByPlaceholderText("Search entries…");
    expect((input as HTMLInputElement).value).toBe("Tide");
    expect(screen.getByText("Tideshore")).toBeTruthy();
    expect(screen.queryByText("Goblin Cave")).toBeNull();
  });

  it("updates the URL without disrupting the filter when query changes", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "goblin", title: "Goblin Cave", type: "location" }),
    ]);
    renderBrowse("/atlas/browse", project);
    const input = await screen.findByPlaceholderText("Search entries…");
    fireEvent.change(input, { target: { value: "Goblin" } });
    expect((input as HTMLInputElement).value).toBe("Goblin");
    expect(screen.getByText("Goblin Cave")).toBeTruthy();
    expect(screen.queryByText("Tideshore")).toBeNull();
  });

  it("restores the type filter from ?type= on mount", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
    ]);
    renderBrowse("/atlas/browse?type=npc", project);
    await screen.findByText("Mira");
    expect(screen.queryByText("Tideshore")).toBeNull();
  });

  it("counts people under one filter, however their type is written", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
      makeEntity({ id: "osk", title: "Osk", type: "person" }),
    ]);
    renderBrowse("/atlas/browse?type=person", project);
    expect(await screen.findByText("Osk")).toBeInTheDocument();
    expect(screen.getByText("Mira")).toBeInTheDocument();
    expect(screen.queryByText("Tideshore")).toBeNull();
    const chips = screen.getAllByRole("button", { name: /^Person/ });
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent("2");
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
  });

  it("clears type filter when clicking the 'all' chip", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
    ]);
    renderBrowse("/atlas/browse?type=npc", project);
    await screen.findByText("Mira");
    const allBtn = screen.getByText(/^all/i, { selector: "button" });
    fireEvent.click(allBtn);
    await screen.findByText("Tideshore");
    expect(screen.getByText("Mira")).toBeTruthy();
  });
});

describe("AtlasBrowse — N119: chip counts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the 'all' count at the unfiltered-by-type total when a type is selected", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "goblin", title: "Goblin Cave", type: "location" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
    ]);
    renderBrowse("/atlas/browse?type=npc", project);
    await screen.findByText("Mira");
    const allBtn = screen.getByText(/^all/i, { selector: "button" });
    expect(allBtn).toHaveTextContent("all 3");
  });

  it("makes type chip counts reflect the active text query", async () => {
    const project = makeProject([
      makeEntity({
        id: "tideshore",
        title: "Tideshore",
        type: "location",
        summary: "xyzzy waterfront",
      }),
      makeEntity({ id: "goblin", title: "Goblin Cave", type: "location", summary: "unrelated" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc", summary: "xyzzy merchant" }),
    ]);
    renderBrowse("/atlas/browse?q=xyzzy", project);
    await screen.findByText("Tideshore");
    const locationBtn = screen.getByText(/location/i, { selector: "button" });
    expect(locationBtn).toHaveTextContent("Location 1");
    const allBtn = screen.getByText(/^all/i, { selector: "button" });
    expect(allBtn).toHaveTextContent("all 2");
  });
});

describe("AtlasBrowse — N121: empty state blames the right cause", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderFacet(
    mode: "tag" | "type",
    facetValue: string,
    url: string,
    project: AtlasProject,
  ) {
    vi.mocked(loadAtlasContent).mockResolvedValue(project);
    const path = mode === "tag" ? "/atlas/tag/:tag" : "/atlas/type/:type";
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={<AtlasBrowse mode={mode} />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("blames the tag facet when truly nothing carries that tag", async () => {
    const project = makeProject([makeEntity({ id: "e1", title: "Alpha", tags: ["other"] })]);
    renderFacet("tag", "empty-tag", "/atlas/tag/empty-tag", project);
    expect(await screen.findByText(/No entries tagged/)).toBeInTheDocument();
    expect(screen.queryByText(/Clear filters/i)).toBeNull();
  });

  it("blames the filter, not the tag, when the tag has entries but the text query hides them", async () => {
    const project = makeProject([makeEntity({ id: "e1", title: "Alpha", tags: ["goblin"] })]);
    renderFacet("tag", "goblin", "/atlas/tag/goblin?q=nomatch", project);
    expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
    expect(screen.queryByText(/No entries tagged/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
  });

  it("blames the type facet when truly nothing carries that type", async () => {
    const project = makeProject([makeEntity({ id: "e1", title: "Alpha", type: "location" })]);
    renderFacet("type", "npc", "/atlas/type/npc", project);
    expect(await screen.findByText(/No entries of type/)).toBeInTheDocument();
    expect(screen.queryByText(/Clear filters/i)).toBeNull();
  });

  it("blames the filter, not the type, when the type has entries but the text query hides them", async () => {
    const project = makeProject([makeEntity({ id: "e1", title: "Alpha", type: "npc" })]);
    renderFacet("type", "npc", "/atlas/type/npc?q=nomatch", project);
    expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
    expect(screen.queryByText(/No entries of type/)).toBeNull();
  });
});

describe("AtlasBrowse — skip link and main landmark", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders a <main id='browse-main'> landmark", async () => {
    renderBrowse("/atlas/browse", makeProject([makeEntity()]));
    await screen.findByText("Tideshore");
    const main = screen.getByRole("main");
    expect(main).toBeInTheDocument();
    expect(main.id).toBe("browse-main");
  });

  it("renders a skip link targeting #browse-main", async () => {
    renderBrowse("/atlas/browse", makeProject([makeEntity()]));
    await screen.findByText("Tideshore");
    const skipLink = document.querySelector('a[href="#browse-main"]');
    expect(skipLink).not.toBeNull();
    expect(skipLink).toHaveClass("skip-to-main");
  });
});

describe("AtlasBrowse — N124: Timeline link in the toolbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders a Timeline link alongside the Map link", async () => {
    renderBrowse("/atlas/browse", makeProject([makeEntity({ dateValue: 1 })]));
    await screen.findByText("Tideshore");
    const timelineLink = screen.getByRole("link", { name: "Timeline" });
    expect(timelineLink).toHaveAttribute("href", "/atlas/timeline");
    const mapLink = screen.getByRole("link", { name: /Map/ });
    expect(mapLink).toHaveAttribute("href", "/atlas");
  });

  it("leaves the Timeline link out when nothing has a date", async () => {
    renderBrowse("/atlas/browse", makeProject([makeEntity()]));
    await screen.findByText("Tideshore");
    expect(screen.queryByRole("link", { name: "Timeline" })).toBeNull();
  });
});

describe("AtlasBrowse — type chips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("expose their pressed state, not just a colour", async () => {
    const project = makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore", type: "location" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
    ]);
    renderBrowse("/atlas/browse?type=npc", project);
    await screen.findByText("Mira");
    const pressed = screen.getAllByRole("button", { pressed: true });
    expect(pressed).toHaveLength(1);
    expect(pressed[0].textContent).toMatch(/person/i);
    const all = screen.getByText(/^all/i, { selector: "button" });
    expect(all.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(all);
    expect(all.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("AtlasBrowse — a small atlas is one list", () => {
  it("puts each letter beside its first entry, with no jump rail", async () => {
    renderBrowse(
      "/atlas/browse",
      makeProject([
        makeEntity({ id: "a", title: "Arch" }),
        makeEntity({ id: "b", title: "Anvil" }),
        makeEntity({ id: "c", title: "Cove" }),
      ]),
    );
    await screen.findByText("Arch");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "A",
      "C",
    ]);
    expect(screen.queryByRole("navigation", { name: "Jump to letter" })).toBeNull();
  });

  it("introduces an entry with no summary by its note's first sentence", async () => {
    renderBrowse(
      "/atlas/browse",
      makeProject([
        makeEntity({
          summary: undefined,
          body: "# Tideshore\n\nA town on [[Low Rock|the rock]]. It floods.",
        }),
      ]),
    );
    expect(await screen.findByText("A town on the rock.")).toBeTruthy();
  });
});

describe("AtlasBrowse — my notes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetNotesForTests();
  });

  const project = () =>
    makeProject([
      makeEntity({ id: "tideshore", title: "Tideshore" }),
      makeEntity({ id: "mira", title: "Mira", type: "npc" }),
      makeEntity({ id: "cove", title: "Cove" }),
    ]);

  it("shows only what I wrote on, the last written first, with my words", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
    saveNote("tideshore", "Owes us a boat.");
    vi.setSystemTime(new Date("2026-01-02T10:00:00Z"));
    saveNote("mira", "Do not trust.");
    vi.useRealTimers();
    renderBrowse("/atlas/browse?mine=1", project());
    await screen.findByText("Owes us a boat.");
    const titles = Array.from(
      document.querySelectorAll('a[href*="entity="]'),
      (a) => a.textContent,
    );
    expect(titles).toEqual(["Mira", "Tideshore"]);
    fireEvent.change(screen.getByLabelText("Search entries"), { target: { value: "boat" } });
    expect(screen.queryByText("Mira")).toBeNull();
    expect(screen.getByText("Tideshore")).toBeTruthy();
  });

  it("says nothing of a note whose entry the atlas no longer has", async () => {
    saveNote("the-gone-one", "I wrote this.");
    const { container } = renderBrowse("/atlas/browse?mine=1", project());
    await screen.findByText("Your notes gather here");
    expect(container.textContent).not.toMatch(/gone|I wrote this/);
    fireEvent.click(screen.getByRole("button", { name: "Pick an entry" }));
    expect(await screen.findByText("Cove")).toBeTruthy();
  });
});
