/** The tips, the list of what passed, and the check as a report to keep (R-73). */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Hint } from "../panels/fields";
import { Findings, type ShowInEditor } from "./JobParts";
import { plural, reportText } from "./report";
import type { CheckResult, Job } from "./types";

const FEW = 5;

export function Tips({ tips, ...show }: { tips: CheckResult["tips"] } & ShowInEditor) {
  if (tips.length === 0) return null;
  return (
    <section aria-label="Tips">
      <details open={tips.length <= FEW}>
        <summary className="cursor-pointer font-display text-lg">Tips ({tips.length})</summary>
        <div className="mt-3 space-y-3">
          <Hint>Small things that would make the atlas better. You can publish without them.</Hint>
          <Findings findings={tips} {...show} />
        </div>
      </details>
    </section>
  );
}

export function Passed({ passed }: { passed: CheckResult["passed"] }) {
  if (passed.length === 0) return null;
  return (
    <section aria-label="Passed">
      <details>
        <summary className="cursor-pointer text-sm">
          {plural(passed.length, "kind of safety check", "kinds of safety check")} passed
        </summary>
        <ul className="mt-2 space-y-1.5 text-xs">
          {passed.map((p) => (
            <li key={p.what}>
              {p.what}
              {p.campaigns.length > 0 && (
                <span className="block text-muted-foreground">{p.campaigns.join(", ")}</span>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Copy or download one finished check. */
export function KeepReport({ job }: { job: Job }) {
  const copy = () =>
    navigator.clipboard.writeText(reportText(job)).then(
      () => toast("Report copied."),
      () => toast.error("The browser didn't allow copying. Download it instead."),
    );
  const day = (job.endedAt ?? new Date().toISOString()).slice(0, 10);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => void copy()}>
          Copy report
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => download(reportText(job), `publish-check-${day}.md`)}
        >
          Download report
        </Button>
      </div>
      <Hint>For you, not for players: it can name hidden things.</Hint>
    </div>
  );
}

/** The check before this one, still to be read while the new one runs or after it. */
export function LastReport({ job }: { job: Job }) {
  const [open, setOpen] = useState(false);
  const when = job.endedAt ? new Date(job.endedAt).toLocaleString() : "before";
  return (
    <section aria-label="Last check" className="space-y-2 border-t pt-4 text-sm">
      <p>
        The check before this one: {when},{" "}
        {job.state === "done" ? "everything passed" : "something was wrong"}.
      </p>
      <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide its report" : "Show its report"}
      </Button>
      {open && (
        <>
          <pre
            tabIndex={0}
            aria-label="Report of the last check"
            className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs"
          >
            {reportText(job)}
          </pre>
          <KeepReport job={job} />
        </>
      )}
    </section>
  );
}
