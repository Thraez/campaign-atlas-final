import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useEffect } from "react";
import { render, screen, act, fireEvent, cleanup } from "@testing-library/react";
import { SoundSettingsProvider, useSoundSettings } from "@/atlas/sound/SoundSettingsProvider";
import { SoundControl, INVITE_FADE_MS, INVITE_VISIBLE_MS } from "@/atlas/sound/SoundControl";
import { setCalmMode, _resetCalmModeForTests } from "@/hooks/use-reduce-motion";
import { _resetSoundPrefsForTests, loadSoundPrefs } from "@/atlas/sound/soundPrefs";

const stubDeps = {
  createContext: () => {
    const ctx: any = {
      state: "suspended",
      currentTime: 0,
      destination: {},
      createGain: () => ({
        gain: {
          value: 0,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
        disconnect() {},
      }),
      resume: async () => {
        ctx.state = "running";
      },
      suspend: async () => {
        ctx.state = "suspended";
      },
    };
    return ctx;
  },
  fetchAudio: async () => new ArrayBuffer(8),
  canPlay: () => true,
};

/** Click the invite; enabling waits for the AudioContext to reach running. */
async function enable() {
  await act(async () => {
    screen.getByRole("button", { name: /hear the sounds of this place/i }).click();
  });
}

const renderControl = (props: { hasSoundscape?: boolean; inviteHere?: boolean } = {}) =>
  render(
    <SoundSettingsProvider deps={stubDeps as any} audioAvailable={true}>
      <SoundControl {...props} />
    </SoundSettingsProvider>,
  );

function SimulateAmbience({ playing }: { playing: boolean }) {
  const { setAmbiencePlaying } = useSoundSettings();
  useEffect(() => {
    setAmbiencePlaying(playing);
  }, [setAmbiencePlaying, playing]);
  return null;
}

const renderWithAmbience = (playing: boolean) =>
  render(
    <SoundSettingsProvider deps={stubDeps as any} audioAvailable={true}>
      <SoundControl />
      <SimulateAmbience playing={playing} />
    </SoundSettingsProvider>,
  );

describe("SoundControl", () => {
  beforeEach(() => _resetSoundPrefsForTests());
  afterEach(() => cleanup());

  it("shows the invite first, then the speaker after enabling", async () => {
    renderControl();
    const invite = screen.getByRole("button", { name: /hear the sounds of this place/i });
    expect(invite).toBeTruthy();
    await act(async () => invite.click());
    expect(screen.getByRole("button", { name: /mute|sound/i })).toBeTruthy();
  });

  it("dismiss button hides the invite without enabling sound", () => {
    renderControl();
    expect(screen.getByRole("button", { name: /hear the sounds of this place/i })).toBeTruthy();
    act(() => screen.getByRole("button", { name: /dismiss/i }).click());
    expect(screen.queryByRole("button", { name: /hear the sounds of this place/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /mute sound|unmute sound/i })).toBeNull();
  });

  it("mute button starts with aria-label 'Mute sound' and toggles to 'Unmute sound'", async () => {
    renderControl();
    await enable();
    const muteBtn = screen.getByRole("button", { name: "Mute sound" });
    expect(muteBtn).toBeTruthy();
    act(() => muteBtn.click());
    expect(screen.getByRole("button", { name: "Unmute sound" })).toBeTruthy();
  });

  it("is placed by the map's notice dock, not pinned over the minimap (P-01)", () => {
    const { container } = renderControl();
    const root = container.querySelector("[data-sound-control]")!;
    expect(root.className).not.toMatch(/\babsolute\b|\bbottom-|\bright-|z-\[/);
  });

  it("the invite's buttons are 40px tap targets (P-01)", () => {
    renderControl();
    expect(
      screen.getByRole("button", { name: /hear the sounds of this place/i }).className,
    ).toMatch(/\bh-10\b/);
    expect(screen.getByRole("button", { name: /dismiss/i }).className).toMatch(/\bh-10\b/);
  });

  it("has no calm-mode switch (it lives in the toolbar's view toggles)", () => {
    renderControl();
    expect(screen.queryByRole("button", { name: /calm mode/i })).toBeNull();
  });

  it("invite is hidden when sound is enabled, even if dismiss was not clicked", async () => {
    renderControl();
    await enable();
    expect(screen.queryByRole("button", { name: /hear the sounds of this place/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /dismiss/i })).toBeNull();
  });

  it("volume slider is absent before enabling sound", () => {
    renderControl();
    expect(screen.queryByRole("slider", { name: /volume/i })).toBeNull();
  });

  it("volume slider appears after enabling sound with default value 0.8", async () => {
    renderControl();
    await enable();
    const slider = screen.getByRole("slider", { name: /volume/i });
    expect(slider).toBeTruthy();
    expect(Number((slider as HTMLInputElement).value)).toBeCloseTo(0.8);
  });

  it("dragging the volume slider persists the new value", async () => {
    renderControl();
    await enable();
    const slider = screen.getByRole("slider", { name: /volume/i }) as HTMLInputElement;
    act(() => {
      fireEvent.change(slider, { target: { value: "0.3" } });
    });
    expect(Number(slider.value)).toBeCloseTo(0.3);
    expect(loadSoundPrefs().volume).toBeCloseTo(0.3);
  });
});

describe("Q35 — ambience playing indicator", () => {
  beforeEach(() => _resetSoundPrefsForTests());
  afterEach(() => cleanup());

  it("live region announces 'Ambience playing' when a bed is active and sound is enabled", async () => {
    renderWithAmbience(true);
    await enable();
    expect(screen.getByRole("status").textContent).toBe("Ambience playing");
  });

  it("live region is empty when muted (indicator hidden)", async () => {
    renderWithAmbience(true);
    await enable();
    act(() => screen.getByRole("button", { name: "Mute sound" }).click());
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("live region is empty before sound is enabled even if a bed would be active", () => {
    renderWithAmbience(true);
    // sound not yet enabled — indicator must not show
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("no area name appears — only the generic label", async () => {
    renderWithAmbience(true);
    await enable();
    // The live region contains only the hardcoded generic string, no area name derived from soundscape
    expect(screen.getByRole("status").textContent).toBe("Ambience playing");
    expect(screen.queryByText(/area-\d/i)).toBeNull();
  });
});

describe("Q37 — graceful fallback when Web Audio is unavailable", () => {
  beforeEach(() => _resetSoundPrefsForTests());
  afterEach(() => cleanup());

  const renderWithAudioAvailable = (audioAvailable: boolean) =>
    render(
      <SoundSettingsProvider deps={stubDeps as any} audioAvailable={audioAvailable}>
        <SoundControl hasSoundscape={true} />
      </SoundSettingsProvider>,
    );

  it("invite is hidden when audioAvailable is false", () => {
    renderWithAudioAvailable(false);
    expect(screen.queryByRole("button", { name: /hear the sounds of this place/i })).toBeNull();
  });

  it("mute and volume controls are hidden when audioAvailable is false", () => {
    renderWithAudioAvailable(false);
    expect(screen.queryByRole("button", { name: /mute sound|unmute sound/i })).toBeNull();
    expect(screen.queryByRole("slider", { name: /volume/i })).toBeNull();
  });
});

describe("Q36 — hide sound controls when map has no soundscape", () => {
  beforeEach(() => _resetSoundPrefsForTests());
  afterEach(() => cleanup());

  it("invite and mute controls are hidden when hasSoundscape is false", () => {
    renderControl({ hasSoundscape: false });
    expect(screen.queryByRole("button", { name: /hear the sounds of this place/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /mute sound|unmute sound/i })).toBeNull();
    expect(screen.queryByRole("slider", { name: /volume/i })).toBeNull();
  });

  it("where nothing can sound there is no invite, but one can mute what is on (R-123)", async () => {
    const page = (inviteHere: boolean) => (
      <SoundSettingsProvider deps={stubDeps as any} audioAvailable={true}>
        <SoundControl inviteHere={inviteHere} />
      </SoundSettingsProvider>
    );
    const { rerender } = render(page(false));
    expect(screen.queryByRole("button")).toBeNull();
    rerender(page(true));
    await enable();
    rerender(page(false));
    expect(screen.getByRole("button", { name: "Mute sound" })).toBeTruthy();
    // The next visit: sound is on, but waits for a tap.
    cleanup();
    render(page(false));
    expect(screen.queryByRole("button", { name: /turn the sound back on/i })).toBeNull();
  });

  it("all controls render when hasSoundscape is true", () => {
    renderControl({ hasSoundscape: true });
    expect(screen.getByRole("button", { name: /hear the sounds of this place/i })).toBeTruthy();
  });
});

describe("Q-04 — the welcome invite folds to its speaker button", () => {
  beforeEach(() => {
    _resetSoundPrefsForTests();
    _resetCalmModeForTests();
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    _resetCalmModeForTests();
  });

  const invite = () => screen.queryByRole("button", { name: /hear the sounds of this place/i });
  const speaker = () => screen.queryByRole("button", { name: "Turn on sound" });
  const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  // Two steps: the fade timer starts once the first one has rendered.
  const fold = () => {
    advance(INVITE_VISIBLE_MS);
    advance(INVITE_FADE_MS);
  };

  it("shows in full until the wait is over, fades, then leaves only the speaker", () => {
    renderControl();
    advance(INVITE_VISIBLE_MS - 1);
    expect(invite()).not.toBeNull();
    expect(screen.getByText(/hear the sounds of this place/i).className).not.toMatch(/opacity-0/);
    advance(1);
    // Fading: still there, text going transparent.
    expect(invite()).not.toBeNull();
    expect(screen.getByText(/hear the sounds of this place/i).className).toMatch(/opacity-0/);
    advance(INVITE_FADE_MS);
    expect(invite()).toBeNull();
    expect(screen.queryByRole("button", { name: /dismiss/i })).toBeNull();
    expect(speaker()).not.toBeNull();
  });

  it("the speaker still turns sound on, and folding never does", async () => {
    renderControl();
    fold();
    expect(loadSoundPrefs().soundEnabled).toBe(false);
    await act(async () => speaker()!.click());
    expect(loadSoundPrefs().soundEnabled).toBe(true);
    expect(screen.getByRole("button", { name: "Mute sound" })).toBeTruthy();
  });

  it("calm mode keeps the atlas silent, so it offers no sound", () => {
    setCalmMode(true);
    renderControl();
    expect(invite()).toBeNull();
    fold();
    expect(speaker()).toBeNull();
  });

  it("a pointer over it or focus inside holds it open", () => {
    renderControl();
    const pill = invite()!.closest("[data-sound-invite]")!;
    fireEvent.pointerEnter(pill);
    fold();
    expect(invite()).not.toBeNull();
    fireEvent.pointerLeave(pill);
    act(() => invite()!.focus());
    fold();
    expect(invite()).not.toBeNull();
    act(() => invite()!.blur());
    fold();
    expect(speaker()).not.toBeNull();
  });

  it("a pointer leaving doesn't release focus's hold", () => {
    renderControl();
    const pill = invite()!.closest("[data-sound-invite]")!;
    act(() => invite()!.focus());
    fireEvent.pointerEnter(pill);
    fireEvent.pointerLeave(pill);
    fold();
    expect(invite()).not.toBeNull();
    expect(screen.getByText(/hear the sounds of this place/i).className).not.toMatch(/opacity-0/);
    expect(document.activeElement).toBe(invite());
    // And the other way round: focus leaving while the pointer is still over it.
    fireEvent.pointerEnter(pill);
    act(() => invite()!.blur());
    fold();
    expect(invite()).not.toBeNull();
    expect(screen.getByText(/hear the sounds of this place/i).className).not.toMatch(/opacity-0/);
    fireEvent.pointerLeave(pill);
    fold();
    expect(speaker()).not.toBeNull();
  });

  it("an invite that comes back after a failed enable isn't stuck held", async () => {
    let fail: (e: Error) => void = () => {};
    const failing = {
      ...stubDeps,
      createContext: () => ({
        ...stubDeps.createContext(),
        resume: () => new Promise<void>((_, reject) => (fail = reject)),
      }),
    };
    render(
      <SoundSettingsProvider deps={failing as any} audioAvailable={true}>
        <SoundControl />
      </SoundSettingsProvider>,
    );
    const pill = invite()!.closest("[data-sound-invite]")!;
    fireEvent.pointerEnter(pill);
    act(() => invite()!.focus());
    await act(async () => invite()!.click());
    // Enabling is under way: the invite is gone (no pointerleave or blur reaches it).
    expect(invite()).toBeNull();
    await act(async () => fail(new Error("no Web Audio")));
    // Enabling failed, so soundEnabled rolled back and the invite is back, unheld.
    expect(loadSoundPrefs().soundEnabled).toBe(false);
    expect(invite()).not.toBeNull();
    fold();
    expect(invite()).toBeNull();
    expect(speaker()).not.toBeNull();
  });

  it("dismissing still removes it entirely", () => {
    renderControl();
    act(() => screen.getByRole("button", { name: /dismiss/i }).click());
    fold();
    expect(invite()).toBeNull();
    expect(speaker()).toBeNull();
  });
});
