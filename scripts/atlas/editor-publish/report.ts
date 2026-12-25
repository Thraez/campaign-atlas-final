/** The last finished publish check, kept on this computer for the Publish screen (R-73). */
import fs from "node:fs";
import path from "node:path";
import type { Job } from "../../../src/editor/publish/types";

const fileOf = (root: string) => path.join(root, ".local-atlas", "last-publish-check.json");

export function saveReport(root: string, job: Job): void {
  if (job.state !== "done" && job.state !== "failed") return;
  fs.mkdirSync(path.dirname(fileOf(root)), { recursive: true });
  fs.writeFileSync(fileOf(root), JSON.stringify(job), "utf8");
}

export function readReport(root: string): Job | null {
  try {
    const job = JSON.parse(fs.readFileSync(fileOf(root), "utf8")) as Partial<Job> | null;
    const whole = job?.kind === "check" && Array.isArray(job.steps) && Array.isArray(job.findings);
    return whole ? (job as Job) : null;
  } catch {
    return null;
  }
}
