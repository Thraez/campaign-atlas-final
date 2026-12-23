/**
 * The scans one at a time, each with what it printed, sent to the process that
 * started this one: the editor's Publish screen and player preview show the
 * scans as they pass and name what a failed one found. `runAll` (the command
 * line) runs them together and only prints.
 */
import type { ScanId, ScanTask } from "./scanRegistry.js";

export interface ScanReport {
  label: string;
  scan: ScanId;
  /** Unset for a scan of the content folder itself. */
  campaign?: string;
  code: number;
  /** The lines a failed scan printed as errors. DM-only: they may name what is hidden. */
  lines: string[];
}

export type ScanMessage = { type: "scans"; total: number } | { type: "scan"; report: ScanReport };

const tellParent = (m: ScanMessage) =>
  new Promise<void>((resolve, reject) => {
    if (!process.send) return resolve();
    process.send(m, undefined, undefined, (e) => (e ? reject(e) : resolve()));
  });

/** Run `tasks` in order; 0 when all are clean, else 1. */
export async function runReported(
  tasks: ScanTask[],
  tell: (m: ScanMessage) => Promise<void> = tellParent,
): Promise<number> {
  await tell({ type: "scans", total: tasks.length });
  let failed = 0;
  for (const t of tasks) {
    const lines: string[] = [];
    // The scans print what they find; a task runs alone, so the lines are its own.
    const print = console.error;
    console.error = (...args: unknown[]) => {
      lines.push(...args.map(String).join(" ").split("\n"));
      print(...args);
    };
    let code: number;
    try {
      code = await t.run();
    } catch (e) {
      code = -1;
      lines.push(e instanceof Error ? e.message : String(e));
    } finally {
      console.error = print;
    }
    if (code !== 0) failed++;
    const { label, scan, campaign } = t;
    await tell({
      type: "scan",
      report: { label, scan, campaign, code, lines: code === 0 ? [] : lines },
    });
  }
  return failed === 0 ? 0 : 1;
}
