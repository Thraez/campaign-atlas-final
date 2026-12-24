// How long the slow test files take, and what is done with it:
//   - the shards get about the same work each (vitest itself deals by a hash of
//     the name, so the slowest files could all land in one shard);
//   - the slowest files of a shard start first, so none is left running alone;
//   - a file far over its time is named at the end of a run. It never fails one:
//     a busy computer is twice as slow.
import path from "node:path";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/**
 * Rough seconds, imports included, of each file that takes over ten on a quiet
 * computer. Add a file when a run names it and it can't be made faster.
 */
export const SLOW_FILES: Record<string, number> = {
  "src/test/editor/editor-preview.test.ts": 45,
  "src/test/editor/editor-publish.test.ts": 35,
  "src/test/editor/editor-publish-attacks.test.ts": 35,
  "src/test/editor/editor-notes.test.tsx": 25,
  "scripts/atlas/migrate/migrateV2.test.ts": 20,
  "scripts/atlas/runPublishPush.integration.test.ts": 18,
  "src/test/editor/editor-page.test.tsx": 16,
  "src/test/build/holds-at-size.test.ts": 15,
  "src/test/scan-fast-way.test.ts": 15,
  "src/test/editor/editor-note-secrets.test.tsx": 14,
  "src/test/editor/editor-import-attacks.test.ts": 13,
  "src/test/build/campaign-stores.test.ts": 12,
  "src/test/editor/editor-unsaved-work.test.tsx": 12,
  "src/test/sync/sync-v2-cli.test.ts": 12,
  "src/test/sync/sync-v2-notes.test.ts": 12,
  "src/test/editor/editor-import-routes.test.ts": 11,
  "src/test/v2/build-v2.test.ts": 11,
  "src/test/v2/publish-push-v2.test.ts": 10,
};

/** Seconds a file takes, more or less. Component tests start a browser page in the program. */
export const secondsOf = (file: string): number =>
  SLOW_FILES[file] ?? (file.endsWith(".tsx") ? 3 : 1.5);

/** Deal `files` into `count` shards of about the same seconds: each file, longest first, to the shard with least. */
export function dealShards(files: readonly string[], count: number): string[][] {
  const shards = Array.from({ length: count }, () => ({ seconds: 0, files: [] as string[] }));
  const byTime = [...files].sort((a, b) => secondsOf(b) - secondsOf(a) || (a < b ? -1 : 1));
  for (const f of byTime) {
    const least = shards.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.seconds += secondsOf(f);
    least.files.push(f);
  }
  return shards.map((s) => s.files);
}

export class ShardsBySeconds extends BaseSequencer {
  private nameOf = (spec: TestSpecification) =>
    path.relative(this.ctx.config.root, spec.moduleId).split(path.sep).join("/");

  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const mine = new Set(dealShards(files.map(this.nameOf), count)[index - 1]);
    return files.filter((f) => mine.has(this.nameOf(f)));
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const slow = (f: TestSpecification) => SLOW_FILES[this.nameOf(f)] ?? 0;
    return (await super.sort(files)).sort((a, b) => slow(b) - slow(a));
  }
}

const limitOf = (file: string) => Math.max(30, 2 * (SLOW_FILES[file] ?? 0));

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;

/** Of a run's output, the files that took far longer than they should, as lines to print. */
export function overTime(output: string): string[] {
  const lines = output.replace(ANSI, "").split(/\r?\n/);
  return lines.flatMap((line) => {
    const m = /^ [✓❯×].*?(\S+\.test\.tsx?) \(\d+ tests?\b.*\) (\d+)ms\s*$/.exec(line);
    if (!m) return [];
    const [, file, ms] = m;
    const seconds = Math.round(Number(ms) / 1000);
    return seconds > limitOf(file) ? [`${file}: ${seconds} s, over ${limitOf(file)} s`] : [];
  });
}
