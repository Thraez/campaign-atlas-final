/**
 * Publish (ADR-0006, E12): what changes for each campaign's players, every
 * step and safety check of the publish, and only then the button that sends it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Hint, Problem } from "../panels/fields";
import { jobApi, type JobApi } from "./api";
import { Findings, FullScreen, Steps, type ShowInEditor } from "./JobParts";
import { HOW } from "./report";
import { KeepReport, LastReport, Passed, Tips } from "./ReportParts";
import type { CampaignChanges, Job } from "./types";
import { useJob } from "./useJob";

export function PublishScreen({
  save,
  onBack,
  api = jobApi,
  ...show
}: {
  /** Save what isn't saved; why it couldn't, or null. */
  save: () => Promise<string | null>;
  onBack: () => void;
  api?: JobApi;
} & ShowInEditor) {
  const check = useJob(api, "check");
  const push = useJob(api, "push");
  const { start, follow } = check;
  const forget = push.follow;
  const saveNow = useRef(save);
  useEffect(() => {
    saveNow.current = save;
  });

  const run = useCallback(() => {
    forget(null);
    return start(() => saveNow.current());
  }, [start, forget]);
  const opened = useRef(false);
  const [last, setLast] = useState<Job | null>(null);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    // Asked for before the new check ends and takes its place.
    void api
      .report()
      .then(setLast)
      .catch(() => {});
    // One still running, from before the page was loaded again, is picked up.
    void api
      .latest("check")
      .catch(() => null)
      .then((j) => (j?.state === "running" ? follow(j) : run()));
  }, [api, follow, run]);

  const running = check.job?.state === "running";
  const sending = push.job?.state === "running";
  const green = check.job?.state === "done";
  const result = check.job?.check;
  const sent = push.job?.state === "done" ? push.job.push : undefined;
  const leave = (then: () => void) => {
    if (!green) void api.stop("check").catch(() => {});
    then();
  };
  const findings = {
    // Leaving stops the check, so not while it runs.
    canShow: (t: Parameters<ShowInEditor["canShow"]>[0]) => !running && !sending && show.canShow(t),
    onShow: (t: Parameters<ShowInEditor["onShow"]>[0]) => leave(() => show.onShow(t)),
  };

  return (
    <FullScreen
      title="Publish"
      canLeave={!sending}
      onBack={() => leave(onBack)}
      actions={
        running ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void api.stop("check").catch(() => {})}
          >
            Stop
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={sending || (!check.job && !check.problem)}
            onClick={() => void run()}
          >
            Check again
          </Button>
        )
      }
    >
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 space-y-6 overflow-y-auto p-6">
          {check.problem && <Problem>{check.problem}</Problem>}
          {!check.job && !check.problem && <p role="status">Saving first.</p>}
          {check.job?.state === "stopped" && <p role="status">Stopped. Nothing was published.</p>}
          {check.job?.state === "failed" && (
            <section aria-label="What is wrong" className="space-y-3">
              <Problem>This can&apos;t be published yet.</Problem>
              <Findings findings={check.job.findings} {...findings} />
            </section>
          )}
          {result && (
            <section aria-label="What changes for players" className="space-y-3">
              <h2 className="font-display text-lg">What changes for players</h2>
              {result.noComparison && (
                <Hint>{result.noComparison} So there is nothing to compare with.</Hint>
              )}
              {!result.campaigns && !result.noComparison && running && (
                <Hint>Known once the campaigns are built.</Hint>
              )}
              {result.campaigns?.map((c) => (
                <Changes key={c.id} of={c} />
              ))}
            </section>
          )}
          {result && result.warnings.length > 0 && (
            <section aria-label="Worth a look" className="space-y-3">
              <h2 className="font-display text-lg">Worth a look</h2>
              <Hint>None of this stops you from publishing.</Hint>
              <Findings quiet findings={result.warnings} {...findings} />
            </section>
          )}
          {result && <Tips tips={result.tips} {...findings} />}
        </main>
        <aside
          aria-label="Checks"
          className="flex w-96 shrink-0 flex-col gap-6 overflow-y-auto border-l bg-card p-4"
        >
          {check.job && <Steps job={check.job} />}
          {result && <Passed passed={result.passed} />}
          {check.job && (green || check.job.state === "failed") && <KeepReport job={check.job} />}
          <section aria-label="Send" className="space-y-3 border-t pt-4">
            {green && !sent && <p role="status">Every check passed.</p>}
            <Button
              className="w-full"
              disabled={!green || sending}
              onClick={() => void push.start(async () => null)}
            >
              Commit and push for publishing
            </Button>
            <Hint>
              This saves the atlas&apos;s content folder, and nothing else, as a commit on a branch
              of its own and sends it to GitHub. Players get it when you merge the pull request.
            </Hint>
            {push.problem && <Problem>{push.problem}</Problem>}
            {push.job && !sent && <Steps job={push.job} />}
            {push.job && <Findings findings={push.job.findings} {...findings} />}
            {sent && <Sent {...sent} />}
          </section>
          {last && <LastReport job={last} />}
        </aside>
      </div>
    </FullScreen>
  );
}

function Sent({
  sent,
  branch,
  compareUrl,
}: {
  sent: boolean;
  branch: string;
  compareUrl: string | null;
}) {
  if (!sent) return <p role="status">Nothing to send: this is what is published already.</p>;
  return (
    <div role="status" className="space-y-2 text-sm">
      <p>Sent to GitHub on the branch {branch}. It isn&apos;t live yet.</p>
      {compareUrl ? (
        <a className="underline" href={compareUrl} target="_blank" rel="noopener noreferrer">
          Open the pull request on GitHub
        </a>
      ) : (
        <p>Open a pull request for it where your repo is kept, then merge it.</p>
      )}
    </div>
  );
}

function Changes({ of: c }: { of: CampaignChanges }) {
  const count = c.changes.length;
  return (
    <details open={count > 0 && count <= 20} className="rounded border p-3">
      <summary className="cursor-pointer text-sm">
        <strong>{c.name}</strong>{" "}
        {c.isNew
          ? `New campaign: its players get all ${count} things below.`
          : count === 0
            ? "Nothing changes."
            : `${count} ${count === 1 ? "change" : "changes"}`}
      </summary>
      <ul className="mt-2 space-y-1 text-sm">
        {c.changes.map((ch, i) => (
          <li key={i}>
            <span className="text-muted-foreground">
              {HOW[ch.how]} {ch.what}:
            </span>{" "}
            {ch.name}
            {ch.on && <span className="text-muted-foreground"> on {ch.on}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
