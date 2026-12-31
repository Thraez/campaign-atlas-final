import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import CharacterSecretsPage from "@/atlas/secrets/CharacterSecretsPage";
import { loadAtlasContent } from "@/atlas/content/loader";
import * as playerSecretsStore from "@/atlas/secrets/playerSecretsStore";
import * as collectModule from "@/atlas/secrets/collectCharacterSecrets";
import type { AtlasProject } from "@/atlas/content/schema";

vi.mock("@/atlas/content/loader", () => ({ loadAtlasContent: vi.fn() }));
// What was opened in the visit is the store's own.
vi.mock("@/atlas/secrets/playerSecretsStore", async (original) => {
  const real = await original<typeof playerSecretsStore>();
  return {
    ...real,
    getCharacterKey: vi.fn(() => null),
    setCharacterKey: vi.fn(),
    forgetAll: vi.fn(real.forgetAll),
  };
});
vi.mock("@/atlas/secrets/collectCharacterSecrets", () => ({
  collectCharacterSecrets: vi.fn(() => Promise.resolve([])),
}));

const mockLoad = vi.mocked(loadAtlasContent);
const mockGetKey = vi.mocked(playerSecretsStore.getCharacterKey);
const mockSetKey = vi.mocked(playerSecretsStore.setCharacterKey);
const mockForgetAll = vi.mocked(playerSecretsStore.forgetAll);
const mockCollect = vi.mocked(collectModule.collectCharacterSecrets);

function makeProject(): AtlasProject {
  return {
    version: 1,
    publishedAt: null,
    worlds: [],
    maps: [],
    entities: [],
    placements: [],
    assets: [],
  } as unknown as AtlasProject;
}

function renderPage() {
  mockLoad.mockResolvedValue(makeProject());
  return render(
    <MemoryRouter initialEntries={["/atlas/secrets"]}>
      <CharacterSecretsPage />
    </MemoryRouter>,
  );
}

describe("CharacterSecretsPage — SecretsBody state machine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetKey.mockReturnValue(null);
    mockCollect.mockResolvedValue([]);
  });

  it("no key: shows key input and Sign in button", async () => {
    renderPage();
    await screen.findByText("Your character's secrets");
    expect(screen.getByLabelText("Your character key")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("no key: submit with a value calls setCharacterKey", async () => {
    renderPage();
    await screen.findByText("Your character's secrets");
    const input = screen.getByLabelText("Your character key") as HTMLInputElement;
    input.value = "vesper-key";
    await act(async () => {
      fireEvent.submit(input.closest("form")!);
    });
    expect(mockSetKey).toHaveBeenCalledWith("vesper-key");
  });

  it("key present + collectCharacterSecrets pending: shows Searching…", async () => {
    mockGetKey.mockReturnValue("some-key");
    mockCollect.mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findByText("Your character's secrets");
    expect(screen.getByText("Searching…")).toBeInTheDocument();
  });

  it("key present + no secrets: shows that nothing is written yet", async () => {
    mockGetKey.mockReturnValue("some-key");
    mockCollect.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/This key opens nothing here. Check it first/);
  });

  it("key present + secrets: shows entity link for each found secret", async () => {
    mockGetKey.mockReturnValue("vesper-key");
    mockCollect.mockResolvedValue([
      { entityId: "keep", entityTitle: "The Keep", secretId: "s1", html: "<p>Treasure here</p>" },
    ]);
    renderPage();
    await screen.findByText(/On: The Keep/i);
  });

  it("links a secret to the viewer with the entity id URI-encoded", async () => {
    mockGetKey.mockReturnValue("vesper-key");
    mockCollect.mockResolvedValue([
      {
        entityId: "old keep/#1",
        entityTitle: "Old Keep",
        secretId: "s1",
        html: "<p>Treasure here</p>",
      },
    ]);
    renderPage();
    const link = await screen.findByRole("link", { name: /On: Old Keep/ });
    expect(link).toHaveAttribute("href", "/atlas?entity=old%20keep%2F%231");
  });

  it("Forget button calls forgetAll", async () => {
    mockGetKey.mockReturnValue("some-key");
    mockCollect.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/This key opens nothing here. Check it first/);
    fireEvent.click(screen.getByRole("button", { name: /forget on this device/i }));
    expect(mockForgetAll).toHaveBeenCalledOnce();
  });

  it.each(["found", "nothing found", "no key"] as const)(
    "after Forget the keyboard is in the key field (%s)",
    async (how) => {
      const secret = { id: "s1", lockType: "password", salt: "Q", iv: "Q", ciphertext: "b" };
      if (how !== "no key") mockGetKey.mockReturnValue("some-key");
      else playerSecretsStore.keepOpened(secret as never, "<p>hidden lore</p>");
      if (how === "found")
        mockCollect.mockResolvedValue([
          { entityId: "keep", entityTitle: "The Keep", secretId: "s1", html: "<p>Treasure</p>" },
        ]);
      renderPage();
      if (how === "found") await screen.findByText("Treasure");
      if (how === "nothing found") await screen.findByText(/This key opens nothing/);
      const forget = await screen.findByRole("button", { name: /forget on this device/i });
      forget.focus();
      fireEvent.click(forget);
      expect(forget).not.toBeInTheDocument();
      expect(screen.getByLabelText("Your character key")).toHaveFocus();
    },
  );

  it("key present: it can be forgotten while the search runs", async () => {
    mockGetKey.mockReturnValue("some-key");
    mockCollect.mockReturnValue(new Promise(() => {}));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /forget on this device/i }));
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(screen.queryByText("Searching…")).toBeNull();
  });

  it("no key: Forget is there once a password opened something, and seals it again", async () => {
    const secret = { id: "s1", lockType: "password", salt: "Q", iv: "Q", ciphertext: "a" } as const;
    const forget = () => screen.queryByRole("button", { name: /forget on this device/i });
    renderPage();
    await screen.findByText("Your character's secrets");
    expect(forget()).toBeNull();
    // A password that was still being tried when the player came here counts too.
    act(() => playerSecretsStore.keepOpened(secret, "<p>hidden lore</p>"));
    fireEvent.click(forget()!);
    expect(playerSecretsStore.openedInVisit(secret)).toBeUndefined();
    expect(forget()).toBeNull();
  });
});

describe("CharacterSecretsPage — insecure context / missing Web Crypto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCollect.mockResolvedValue([]);
  });

  it("shows the secure-context message and not the wrong-key copy when isSecureContext is false", async () => {
    mockGetKey.mockReturnValue("some-key");
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    try {
      renderPage();
      await screen.findByText(/only open on a secure page/i);
      expect(
        screen.queryByText(/This key opens nothing here. Check it first/),
      ).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    }
  });

  it("shows the secure-context message when crypto.subtle is missing", async () => {
    mockGetKey.mockReturnValue("some-key");
    const originalCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, "crypto", {
      value: { ...originalCrypto, subtle: undefined },
      configurable: true,
    });
    try {
      renderPage();
      await screen.findByText(/only open on a secure page/i);
    } finally {
      Object.defineProperty(globalThis, "crypto", { value: originalCrypto, configurable: true });
    }
  });

  it("shows the normal no-key form when crypto is available (secure context)", async () => {
    mockGetKey.mockReturnValue(null);
    renderPage();
    await screen.findByText("Your character's secrets");
    expect(screen.getByLabelText("Your character key")).toBeInTheDocument();
    expect(screen.queryByText(/only open on a secure page/i)).not.toBeInTheDocument();
  });
});

describe("CharacterSecretsPage — skip link and main landmark", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetKey.mockReturnValue(null);
    mockCollect.mockResolvedValue([]);
  });

  it("renders a <main id='secrets-main'> landmark", async () => {
    renderPage();
    await screen.findByText("Your character's secrets");
    const main = screen.getByRole("main");
    expect(main).toBeInTheDocument();
    expect(main.id).toBe("secrets-main");
  });

  it("renders a skip link targeting #secrets-main", async () => {
    renderPage();
    await screen.findByText("Your character's secrets");
    const skipLink = document.querySelector('a[href="#secrets-main"]');
    expect(skipLink).not.toBeNull();
    expect(skipLink).toHaveClass("skip-to-main");
  });
});

it("the heading is never wider than a phone with large text allows (R-87)", async () => {
  renderPage();
  const text = await screen.findByText("Your character's secrets");
  expect(text.closest("h2")).toHaveClass("text-[length:min(1.5rem,10vw)]");
});
