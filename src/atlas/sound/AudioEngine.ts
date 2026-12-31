import { normalizeAtlasAssetUrl } from "@/atlas/url";

export interface AudioDeps {
  createContext: () => AudioContext;
  fetchAudio: (url: string) => Promise<ArrayBuffer>;
  /** true if the browser can decode the given src extension (Ogg probe etc.). */
  canPlay: (src: string) => boolean;
}

/** What to play: the file, and how loud in the end (0 to 1; the player's volume comes on top). */
export interface PlayBed {
  src: string;
  /** For a browser that can't play `src`. */
  srcFallback?: string;
  gain: number;
}

/**
 * What crossfadeTo did:
 * - "playing": the bed is set up and the AudioContext is running.
 * - "paused": the bed is set up but the context is suspended (muted, or the
 *   tab is hidden); it plays as soon as the context resumes.
 * - "locked": no AudioContext yet (unlock() hasn't run); nothing happened.
 * - "silence": faded out to no bed.
 * - "failed": the bed could not be fetched or decoded; what played goes on.
 * - "superseded": a newer crossfade (to another bed, or to silence) was asked
 *   for while this one decoded; this one started nothing.
 */
export type CrossfadeResult = "playing" | "paused" | "locked" | "silence" | "failed" | "superseded";

const CROSSFADE_S = 1.0;
const MASTER_RAMP_S = 0.2;
/** Just long enough not to click. */
const CUT_S = 0.015;
const BUFFER_CAP = 4;
/** Unpacked audio is large (4 minutes is about 90 MB): so much is kept besides the bed that plays. */
const IDLE_BYTES = 64 * 1024 * 1024;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const bytesOf = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;

/**
 * Fades of one gain node. Web Audio's ramp runs from the *previous scheduled event*, not from now, so
 * a fade a minute later would start almost at its end. This remembers its last fade and starts the
 * next from the value that has now. Not read from `param.value`, nor held by `cancelAndHoldAtTime`:
 * browsers differ in both.
 */
class Fade {
  private last: { from: number; to: number; start: number; end: number };

  constructor(
    private param: AudioParam,
    value: number,
  ) {
    param.value = value;
    this.last = { from: value, to: value, start: 0, end: 0 };
  }

  private at(t: number): number {
    const { from, to, start, end } = this.last;
    if (t >= end) return to;
    return t <= start ? from : from + ((to - from) * (t - start)) / (end - start);
  }

  to(value: number, now: number, seconds: number): void {
    const from = this.at(now);
    this.last = { from, to: value, start: now, end: now + seconds };
    this.param.cancelScheduledValues(now);
    this.param.setValueAtTime(from, now);
    this.param.linearRampToValueAtTime(value, now + seconds);
  }
}

interface ActiveBed {
  /** Its `src`: the same file is the same sound, whichever place asks for it. */
  key: string;
  peak: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
  fade: Fade;
  /** Stops it once it has faded out. */
  end?: ReturnType<typeof setTimeout>;
}

const AUDIO_DIR_PREFIX = "atlas/assets/audio/";

/** Resolve a bed's URL with the same rule as images (`normalizeAtlasAssetUrl`):
 * a bare filename goes under the audio dir, then the site base path is
 * prefixed, so it resolves the same at `/atlas` and `/atlas/`. Remote URLs
 * pass through. */
function audioUrl(src: string): string {
  const path = src.replace(/^\/+/, "");
  const withDir =
    /^(https?:|data:|blob:)/i.test(src) || path.includes("/") ? src : `${AUDIO_DIR_PREFIX}${path}`;
  return normalizeAtlasAssetUrl(withDir);
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private masterFade: Fade | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private lru: string[] = [];
  private active: ActiveBed | null = null;
  /** What fades out. There is never a second one: a newer one cuts it short. */
  private leaving: ActiveBed | null = null;
  private muted = false;
  private masterGain = 0.6;
  private decoding = new Map<string, Promise<AudioBuffer | null>>();
  /** Request counter: bumped by every crossfadeTo, so a call can tell it is stale. */
  private requests = 0;
  /** What the newest crossfadeTo asked for (null for silence). */
  private newest: PlayBed | null = null;

  constructor(private deps: AudioDeps) {}

  /**
   * Must be called from a user-gesture handler. Idempotent. Resolves true
   * when the AudioContext is running afterwards; false when the browser kept
   * it suspended (the gesture didn't count). Rejects when Web Audio can't start.
   */
  async unlock(): Promise<boolean> {
    if (!this.ctx) {
      this.ctx = this.deps.createContext();
      this.master = this.ctx.createGain();
      this.masterFade = new Fade(this.master.gain, this.muted ? 0 : this.masterGain);
      this.master.connect(this.ctx.destination);
    }
    await this.resume();
    return this.running;
  }

  private get running(): boolean {
    return this.ctx?.state === "running";
  }

  async resume(): Promise<void> {
    // Not only "suspended": an iPhone says "interrupted" after a phone call.
    if (this.ctx && !this.running && this.ctx.state !== "closed") await this.ctx.resume();
  }

  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === "running") await this.ctx.suspend();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx)
      this.masterFade?.to(muted ? 0 : this.masterGain, this.ctx.currentTime, MASTER_RAMP_S);
  }

  setMasterGain(g: number): void {
    this.masterGain = clamp01(g);
    if (!this.muted) this.setMuted(false);
  }

  private bedResult(): CrossfadeResult {
    return this.running ? "playing" : "paused";
  }

  /** Whether a bed is set up, also while the context is suspended. */
  get hasBed(): boolean {
    return this.active !== null;
  }

  /**
   * Crossfade to the bed, or fade to silence for null. What plays goes on until the new file is
   * ready, and for good when that can't be had. The file that plays already isn't started again;
   * only its loudness glides, and one that still fades out comes back up.
   */
  async crossfadeTo(bed: PlayBed | null): Promise<CrossfadeResult> {
    if (!this.ctx || !this.master) return "locked";
    const request = ++this.requests;
    this.newest = bed;

    if (!bed) {
      this.leaveActive(this.ctx.currentTime);
      this.trim();
      return "silence";
    }
    if (this.active?.key === bed.src) return this.glide(this.active, bed.gain);
    if (this.leaving?.key === bed.src) return this.turnBack(this.leaving, bed.gain);

    const src = this.deps.canPlay(bed.src) || !bed.srcFallback ? bed.src : bed.srcFallback;
    const buffer = await this.loadBuffer(src);
    // Only the newest request may start a bed. A stale call for the same file as
    // the newest one goes on: both share one decode, and whichever resumes
    // first starts the bed for both.
    if (request !== this.requests && this.newest?.src !== bed.src) {
      this.trim();
      return "superseded";
    }
    if (!buffer || !this.ctx || !this.master) return "failed";
    const { gain: loudness } = this.newest ?? bed;
    // A call for this same file already started it while we decoded.
    if (this.active?.key === bed.src) return this.glide(this.active, loudness);

    const now = this.ctx.currentTime;
    this.leaveActive(now);
    const peak = clamp01(loudness);
    const gain = this.ctx.createGain();
    const fade = new Fade(gain.gain, 0);
    gain.connect(this.master);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buffer.duration;
    source.connect(gain);
    source.start();
    fade.to(peak, now, CROSSFADE_S);
    this.active = { key: bed.src, peak, source, gain, fade };
    this.trim();
    return this.bedResult();
  }

  private glide(bed: ActiveBed, loudness: number): CrossfadeResult {
    const peak = clamp01(loudness);
    if (this.ctx && peak !== bed.peak) {
      bed.peak = peak;
      bed.fade.to(peak, this.ctx.currentTime, CROSSFADE_S);
    }
    return this.bedResult();
  }

  private turnBack(bed: ActiveBed, loudness: number): CrossfadeResult {
    clearTimeout(bed.end);
    this.leaving = null;
    const now = this.ctx!.currentTime;
    this.leaveActive(now);
    bed.peak = clamp01(loudness);
    bed.fade.to(bed.peak, now, CROSSFADE_S);
    this.active = bed;
    this.trim();
    return this.bedResult();
  }

  private leaveActive(now: number): void {
    const bed = this.active;
    if (!bed) return;
    if (this.leaving) this.endIn(this.leaving, now, CUT_S);
    this.active = null;
    this.leaving = bed;
    this.endIn(bed, now, CROSSFADE_S);
  }

  /** Fade out and stop. By a timer, not `source.stop(later)`: that can't be taken back. */
  private endIn(bed: ActiveBed, now: number, seconds: number): void {
    clearTimeout(bed.end);
    bed.fade.to(0, now, seconds);
    bed.end = setTimeout(() => this.drop(bed), seconds * 1000 + 20);
  }

  private drop(bed: ActiveBed): void {
    clearTimeout(bed.end);
    if (this.leaving === bed) this.leaving = null;
    try {
      bed.source.stop();
      bed.source.disconnect();
      bed.gain.disconnect();
    } catch {
      /* already stopped */
    }
  }

  private async loadBuffer(src: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(src);
    if (cached) {
      this.touch(src);
      return cached;
    }
    const inflight = this.decoding.get(src);
    if (inflight) return inflight;
    const p = (async () => {
      try {
        const bytes = await this.deps.fetchAudio(audioUrl(src));
        const buf = await this.ctx!.decodeAudioData(bytes.slice(0));
        if (!this.ctx) return null;
        this.buffers.set(src, buf);
        this.touch(src);
        return buf;
      } catch {
        return null;
      } finally {
        this.decoding.delete(src);
      }
    })();
    this.decoding.set(src, p);
    return p;
  }

  private touch(src: string): void {
    this.lru = this.lru.filter((s) => s !== src);
    this.lru.push(src);
    this.trim(src);
  }

  /** Drops the oldest unused files over the limits; never the one that plays, nor `keep`. */
  private trim(keep?: string): void {
    const playing = this.active?.source.buffer;
    const idle = this.lru.filter((s) => s !== keep && this.buffers.get(s) !== playing);
    let bytes = idle.reduce((sum, s) => sum + bytesOf(this.buffers.get(s)!), 0);
    for (const src of idle) {
      if (!(this.lru.length > BUFFER_CAP || bytes > IDLE_BYTES)) return;
      bytes -= bytesOf(this.buffers.get(src)!);
      this.buffers.delete(src);
      this.lru = this.lru.filter((s) => s !== src);
    }
  }

  dispose(): void {
    for (const bed of [this.active, this.leaving]) if (bed) this.drop(bed);
    this.active = null;
    this.buffers.clear();
    this.lru = [];
    this.requests++;
    this.newest = null;
    void this.ctx?.close?.();
    this.ctx = null;
    this.master = null;
    this.masterFade = null;
  }
}
