import { describe, it, expect, vi } from "vitest";
import { AudioEngine } from "@/atlas/sound/AudioEngine";

function makeMockCtx() {
  const gainNode = () => ({
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const ctx: any = {
    state: "suspended",
    currentTime: 0,
    destination: {},
    createGain: vi.fn(gainNode),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
    })),
    resume: vi.fn(async () => {
      ctx.state = "running";
    }),
    suspend: vi.fn(async () => {
      ctx.state = "suspended";
    }),
    decodeAudioData: vi.fn(async () => ({ duration: 30 })),
    close: vi.fn(async () => {}),
  };
  return ctx;
}

const deps = (ctx: any, canPlay = true) => ({
  createContext: () => ctx,
  fetchAudio: vi.fn(async (_url: string) => new ArrayBuffer(8)),
  canPlay: vi.fn(() => canPlay),
});

describe("AudioEngine", () => {
  it("creates no context until unlock()", () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    expect((eng as any).ctx).toBeNull();
  });

  it("unlock() creates and resumes the context", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    expect(ctx.resume).toHaveBeenCalled();
    expect(ctx.state).toBe("running");
  });

  it("crossfadeTo decodes and starts a source, and stops the previous one", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    expect(d.fetchAudio).toHaveBeenCalledTimes(1);
    await eng.crossfadeTo({ src: "b.ogg", gain: 0.7 });
    expect(d.fetchAudio).toHaveBeenCalledTimes(2);
  });

  it("caches decoded buffers (no second fetch for the same src)", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    await eng.crossfadeTo({ src: "b.ogg", gain: 0.7 });
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    expect(d.fetchAudio).toHaveBeenCalledTimes(2); // a reused
  });

  it("resume() only resumes when suspended", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    ctx.resume.mockClear();
    await eng.resume(); // already running
    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it("resume() also starts again after a phone call, when Safari says interrupted", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    ctx.state = "interrupted";
    await eng.resume();
    expect(ctx.state).toBe("running");
  });

  it("crossfadeTo(same file) is a no-op — no new fetch", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    const callsBefore = d.fetchAudio.mock.calls.length;
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    expect(d.fetchAudio).toHaveBeenCalledTimes(callsBefore); // no extra fetch
  });

  it("crossfadeTo(null) fades out the active bed without starting a new source", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    await eng.crossfadeTo(null);
    expect((eng as any).active).toBeNull();
    // no third fetch — only the initial load happened
    expect(d.fetchAudio).toHaveBeenCalledTimes(1);
  });

  it("setMuted(true) ramps master gain to 0 when context exists", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    const master = (eng as any).master;
    eng.setMuted(true);
    expect(master.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
  });

  it("setMuted(false) ramps master gain back to masterGain", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    const master = (eng as any).master;
    eng.setMuted(true);
    master.gain.linearRampToValueAtTime.mockClear();
    eng.setMuted(false);
    expect(master.gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      (eng as any).masterGain,
      expect.any(Number),
    );
  });

  it("setMasterGain() clamps to [0, 1]", () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    eng.setMasterGain(2.5);
    expect((eng as any).masterGain).toBe(1);
    eng.setMasterGain(-0.5);
    expect((eng as any).masterGain).toBe(0);
    eng.setMasterGain(0.4);
    expect((eng as any).masterGain).toBe(0.4);
  });

  it("canPlay fallback — uses srcFallback when canPlay returns false", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx, false); // canPlay always false
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", srcFallback: "a.mp3", gain: 0.7 });
    const calledUrl: string = d.fetchAudio.mock.calls[0][0];
    expect(calledUrl).toContain("a.mp3");
    expect(calledUrl).not.toContain("a.ogg");
  });

  it("audioUrl() prefixes a bare filename with the audio dir", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "ocean.ogg", gain: 0.7 });
    const calledUrl: string = d.fetchAudio.mock.calls[0][0];
    expect(calledUrl).toBe("/atlas/assets/audio/ocean.ogg");
  });

  it("audioUrl() is idempotent — does not double-prefix an already-pathed src", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    await eng.crossfadeTo({ src: "atlas/assets/audio/deadbeef.ogg", gain: 0.7 });
    const calledUrl: string = d.fetchAudio.mock.calls[0][0];
    expect(calledUrl).toBe("/atlas/assets/audio/deadbeef.ogg");
  });

  it("dispose() clears the context and buffer cache", async () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx));
    await eng.unlock();
    await eng.crossfadeTo({ src: "a.ogg", gain: 0.7 });
    eng.dispose();
    expect((eng as any).ctx).toBeNull();
    expect((eng as any).buffers.size).toBe(0);
    expect((eng as any).active).toBeNull();
    expect(ctx.close).toHaveBeenCalled();
  });

  it("LRU evicts oldest buffer when cache exceeds 4 entries", async () => {
    const ctx = makeMockCtx();
    const d = deps(ctx);
    const eng = new AudioEngine(d);
    await eng.unlock();
    // Load 5 distinct sources — the first should be evicted from cache
    for (const id of ["a", "b", "c", "d", "e"]) {
      await eng.crossfadeTo({ src: `${id}.ogg`, gain: 0.7 });
    }
    // "a.ogg" is the oldest and should have been evicted
    expect((eng as any).buffers.has("a.ogg")).toBe(false);
    // "e.ogg" (the most recent) is still in cache
    expect((eng as any).buffers.has("e.ogg")).toBe(true);
  });

  it("keeps buffers capped at BUFFER_CAP even when the active buffer would otherwise be skipped from eviction", () => {
    const ctx = makeMockCtx();
    const eng = new AudioEngine(deps(ctx)) as any;

    // Simulate an active bed whose buffer is the LEAST recently touched entry.
    const activeBuffer = { duration: 30 };
    eng.buffers.set("active.ogg", activeBuffer);
    eng.lru.push("active.ogg");
    eng.active = { key: "active.ogg", source: { buffer: activeBuffer }, gain: {} };

    // Load more distinct buffers than BUFFER_CAP (4) while the active bed is
    // never re-touched — this is what pushes it to the front of the LRU.
    for (const id of ["b", "c", "d", "e", "f", "g"]) {
      eng.buffers.set(`${id}.ogg`, { duration: 30 });
      eng.touch(`${id}.ogg`);
    }

    expect(eng.buffers.size).toBeLessThanOrEqual(4);
    expect(eng.buffers.has("active.ogg")).toBe(true);
    expect(eng.lru).toContain("active.ogg");
  });
});

describe("AudioEngine: the newest crossfade request wins", () => {
  /** An engine whose fetches stay pending until the test resolves them by src. */
  async function setup() {
    const ctx = makeMockCtx();
    const started: string[] = [];
    ctx.decodeAudioData = vi.fn(async (bytes: ArrayBuffer) => ({
      duration: 30,
      src: (bytes as any).src,
    }));
    ctx.createBufferSource = vi.fn(() => {
      const source: any = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => started.push(source.buffer.src)),
        stop: vi.fn(),
      };
      return source;
    });
    const pending = new Map<string, () => void>();
    const fetchAudio = vi.fn(
      (url: string) =>
        new Promise<ArrayBuffer>((res) => {
          const src = url.replace(/^.*atlas\/assets\/audio\//, "");
          pending.set(src, () => {
            const bytes: any = new ArrayBuffer(8);
            // slice(0) in loadBuffer copies the bytes; keep the tag on the copy.
            bytes.slice = () => Object.assign(new ArrayBuffer(8), { src });
            res(bytes);
          });
        }),
    );
    const eng = new AudioEngine({ createContext: () => ctx, fetchAudio, canPlay: () => true });
    await eng.unlock();
    const area = (id: string) => ({ src: `${id}.ogg`, gain: 0.7 });
    const resolve = (id: string) => pending.get(`${id}.ogg`)!();
    return { eng, area, resolve, started };
  }

  it("the older request resolving first never starts; the newer one plays", async () => {
    const { eng, area, resolve, started } = await setup();
    const pA = eng.crossfadeTo(area("a"));
    const pB = eng.crossfadeTo(area("b"));

    resolve("a");
    expect(await pA).toBe("superseded");
    expect(started).toEqual([]);

    resolve("b");
    expect(await pB).toBe("playing");
    expect(started).toEqual(["b.ogg"]);
    expect((eng as any).active?.key).toBe("b.ogg");
  });

  it("the newer request resolving first plays; the older one stays out", async () => {
    const { eng, area, resolve, started } = await setup();
    const pA = eng.crossfadeTo(area("a"));
    const pB = eng.crossfadeTo(area("b"));

    resolve("b");
    expect(await pB).toBe("playing");
    resolve("a");
    expect(await pA).toBe("superseded");
    expect(started).toEqual(["b.ogg"]);
    expect((eng as any).active?.key).toBe("b.ogg");
  });

  it("null arriving during a decode means nothing starts", async () => {
    const { eng, area, resolve, started } = await setup();
    const pA = eng.crossfadeTo(area("a"));
    expect(await eng.crossfadeTo(null)).toBe("silence");

    resolve("a");
    expect(await pA).toBe("superseded");
    expect(started).toEqual([]);
    expect((eng as any).active).toBeNull();
  });

  it("A, then B, then A again during decodes ends on A", async () => {
    const { eng, area, resolve, started } = await setup();
    const pA1 = eng.crossfadeTo(area("a"));
    const pB = eng.crossfadeTo(area("b"));
    const pA2 = eng.crossfadeTo(area("a"));

    resolve("b");
    expect(await pB).toBe("superseded");
    resolve("a");
    const results = await Promise.all([pA1, pA2]);
    expect(results[1]).toBe("playing");
    expect(started).toEqual(["a.ogg"]);
    expect((eng as any).active?.key).toBe("a.ogg");
  });
});

/** A gain that follows the Web Audio rules: a ramp runs from the previous event, not from now. */
class RealParam {
  private events: { t: number; v: number; ramp: boolean }[] = [];
  private base = 1;
  constructor(private now: () => number) {}
  set value(v: number) {
    if (this.now() === 0) this.base = v;
    else this.setValueAtTime(v, this.now());
  }
  setValueAtTime(v: number, t: number) {
    this.events.push({ t, v, ramp: false });
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push({ t, v, ramp: true });
  }
  cancelScheduledValues(t: number) {
    this.events = this.events.filter((e) => e.t < t);
  }
  at(t: number): number {
    let [pt, pv] = [0, this.base];
    for (const e of this.events) {
      if (e.t > t) return e.ramp ? pv + ((e.v - pv) * (t - pt)) / (e.t - pt) : pv;
      [pt, pv] = [e.t, e.v];
    }
    return pv;
  }
}

describe("AudioEngine: what one hears", () => {
  /** An engine with a clock; files come at once, but those in `held` when let go, or never (`fail`). */
  async function setup(sizes: Record<string, number> = {}) {
    const clock = { t: 0 };
    const held = new Map<string, (() => void) | null>();
    const broken = new Set<string>();
    const sources: { src: string; gain: RealParam; stop: number | null }[] = [];
    const now = () => clock.t;
    const ctx: any = {
      state: "running",
      get currentTime() {
        return clock.t;
      },
      destination: {},
      createGain: () => ({ gain: new RealParam(now), connect() {}, disconnect() {} }),
      createBufferSource: () => {
        const s: any = { src: "", gain: null, stop: null };
        const node: any = {
          buffer: null,
          connect: (g: any) => (s.gain = g.gain),
          disconnect: () => (s.stop ??= clock.t),
          start: () => {
            s.src = node.buffer.src;
            sources.push(s);
          },
          stop: (t = clock.t) => (s.stop = t),
        };
        return node;
      },
      decodeAudioData: async (bytes: any) => ({
        src: bytes.src,
        duration: 30,
        length: sizes[bytes.src] ?? 1000,
        numberOfChannels: 1,
      }),
      close: async () => {},
    };
    const fetchAudio = vi.fn(async (url: string) => {
      const src = url.split("/").pop()!;
      if (held.has(src)) await new Promise<void>((r) => held.set(src, r));
      if (broken.has(src)) throw new Error("gone");
      return { slice: () => ({ src }) } as unknown as ArrayBuffer;
    });
    const eng = new AudioEngine({ createContext: () => ctx, fetchAudio, canPlay: () => true });
    await eng.unlock();
    const play = (src: string, gain = 0.8) => eng.crossfadeTo({ src, gain });
    const master = (): RealParam => (eng as any).master.gain;
    return { eng, clock, held, broken, sources, fetchAudio, play, master };
  }

  it("keeps the old bed at full until the new file is ready, then fades both together", async () => {
    const { clock, held, sources, play } = await setup();
    await play("a.ogg");
    clock.t = 10;
    held.set("b.ogg", null);
    const b = play("b.ogg");
    await Promise.resolve();
    clock.t = 15;
    expect(sources).toHaveLength(1);
    expect(sources[0].gain.at(15)).toBeCloseTo(0.8);
    held.get("b.ogg")!();
    expect(await b).toBe("playing");
    expect(sources.map((s) => [s.src, +s.gain.at(15.5).toFixed(6)])).toEqual([
      ["a.ogg", 0.4],
      ["b.ogg", 0.4],
    ]);
    expect(sources[0].gain.at(16)).toBe(0);
    expect(sources[1].gain.at(16)).toBeCloseTo(0.8);
  });

  it("fades out from where it is: full after a minute, half when halfway in", async () => {
    const { eng, clock, sources, play } = await setup();
    await play("a.ogg");
    clock.t = 60;
    await eng.crossfadeTo(null);
    expect(eng.hasBed).toBe(false);
    expect(sources[0].gain.at(60)).toBeCloseTo(0.8);
    expect(sources[0].gain.at(60.5)).toBeCloseTo(0.4);
    clock.t = 70;
    await play("a.ogg");
    clock.t = 70.5;
    await eng.crossfadeTo(null);
    expect(sources.at(-1)!.gain.at(70.5)).toBeCloseTo(0.4);
    expect(sources.at(-1)!.gain.at(71)).toBeCloseTo(0.2);
  });

  it("never has more than two sources, and turns back to the one that fades out", async () => {
    vi.useFakeTimers();
    try {
      const { eng, clock, sources, play } = await setup();
      const pass = async (s: number) => {
        clock.t += s;
        await vi.advanceTimersByTimeAsync(s * 1000);
      };
      const live = () => sources.filter((s) => s.stop === null || s.stop > clock.t);
      await play("hum.ogg");
      await pass(5);
      for (const src of ["land.ogg", "hum.ogg", "land.ogg", "hum.ogg"]) {
        await play(src);
        await pass(0.3);
        expect(live().length).toBeLessThanOrEqual(2);
      }
      expect(sources.map((s) => s.src)).toEqual(["hum.ogg", "land.ogg"]);
      expect(sources[0].gain.at(clock.t + 1)).toBeCloseTo(0.8);
      // A third file: the older of the two that fade ends at once, by a short ramp.
      await play("town.ogg");
      const { t } = clock;
      expect(sources[1].gain.at(t)).toBeGreaterThan(0);
      expect(sources[1].gain.at(t + 0.02)).toBe(0);
      await pass(0.05);
      expect(live().map((s) => s.src)).toEqual(["hum.ogg", "town.ogg"]);
      await pass(2);
      expect(live().map((s) => s.src)).toEqual(["town.ogg"]);
      await eng.crossfadeTo(null);
      await pass(2);
      expect(live()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("mutes from the volume it has, also the first time", async () => {
    const { eng, clock, master } = await setup();
    clock.t = 60;
    eng.setMuted(true);
    expect(master().at(60.1)).toBeCloseTo(0.3);
    expect(master().at(60.2)).toBe(0);
  });

  it("goes by the file: the same one elsewhere only gets another loudness", async () => {
    const { clock, sources, fetchAudio, play } = await setup();
    await play("a.ogg", 0.8);
    clock.t = 5;
    expect(await play("a.ogg", 0.2)).toBe("playing");
    expect(sources).toHaveLength(1);
    expect(fetchAudio).toHaveBeenCalledTimes(1);
    expect(sources[0].stop).toBeNull();
    expect(sources[0].gain.at(5.5)).toBeCloseTo(0.5);
    expect(sources[0].gain.at(6)).toBeCloseTo(0.2);
    await play("a.ogg", 7);
    expect(sources[0].gain.at(9)).toBe(1);
  });

  it("keeps the old bed on when the new file can't be loaded", async () => {
    const { eng, clock, broken, sources, play } = await setup();
    await play("a.ogg");
    broken.add("b.ogg");
    clock.t = 5;
    expect(await play("b.ogg")).toBe("failed");
    expect(eng.hasBed).toBe(true);
    expect(sources).toHaveLength(1);
    expect(sources[0].stop).toBeNull();
    expect(sources[0].gain.at(9)).toBeCloseTo(0.8);
  });

  it("A, B while it loads, then A again goes on with the A that plays", async () => {
    const { eng, held, sources, play } = await setup();
    await play("a.ogg");
    held.set("b.ogg", null);
    const b = play("b.ogg");
    await Promise.resolve();
    expect(await play("a.ogg")).toBe("playing");
    held.get("b.ogg")!();
    expect(await b).toBe("superseded");
    expect(sources.map((s) => s.src)).toEqual(["a.ogg"]);
    expect(eng.hasBed).toBe(true);
  });

  it("takes the loudness asked for last when one file is asked for twice while it loads", async () => {
    const { sources, play } = await setup();
    await Promise.all([play("a.ogg", 0.2), play("a.ogg", 0.9)]);
    expect(sources).toHaveLength(1);
    expect(sources[0].gain.at(1)).toBeCloseTo(0.9);
  });

  it("keeps at most 64 MB besides the one that plays", async () => {
    const MB = (1024 * 1024) / 4;
    const { eng, play } = await setup({ "a.ogg": 90 * MB, "b.ogg": 40 * MB, "c.ogg": 40 * MB });
    const kept = () => [...(eng as any).buffers.keys()];
    await play("a.ogg");
    expect(kept()).toEqual(["a.ogg"]);
    await play("b.ogg");
    expect(kept()).toEqual(["b.ogg"]);
    await play("c.ogg");
    expect(kept()).toEqual(["b.ogg", "c.ogg"]);
    await eng.crossfadeTo(null);
    expect(kept()).toEqual(["c.ogg"]);
  });
});
