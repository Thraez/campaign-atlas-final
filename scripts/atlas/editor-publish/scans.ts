/** A process that runs scans and tells of each (`scanReport.ts`), followed step by step. */
import type { ScanMessage, ScanReport } from "../scanReport";
import { runChild, type RunChild } from "./child";
import { explainScan } from "./explain";
import type { Content } from "./content";
import { JobFailure, type JobControl } from "./jobs";

/** Run it; the scans that passed. Fails the job with what the others found. */
export async function runScans(
  c: Pick<JobControl, "signal" | "detail">,
  content: Content,
  argv: string[],
  run: RunChild = runChild,
  /** Told of each scan as it ends. */
  onReport: (r: ScanReport) => void = () => {},
): Promise<ScanReport[]> {
  const reports: ScanReport[] = [];
  let total = 0;
  const { code, lines } = await run(argv, {
    cwd: content.root,
    signal: c.signal,
    onMessage: (raw) => {
      // tsx sends messages of its own on this channel.
      const m = raw as Partial<ScanMessage> | null;
      if (m?.type === "scans") total = m.total!;
      else if (m?.type === "scan") {
        reports.push(m.report!);
        onReport(m.report!);
      } else return;
      c.detail(`${reports.length} of ${total}`);
    },
  });
  const failed = reports.filter((r) => r.code !== 0);
  if (failed.length > 0) throw new JobFailure(failed.flatMap((r) => explainScan(content, r)));
  // Exit 0 with a scan unheard of proves nothing.
  if (code !== 0 || total === 0 || reports.length !== total) {
    throw new JobFailure([
      {
        message: "The safety checks didn't finish, so nothing is known to be safe.",
        detail: lines.slice(-10).join("\n").trim(),
      },
    ]);
  }
  return reports;
}
