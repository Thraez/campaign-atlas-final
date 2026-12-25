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
import type { CampaignChanges, Job, PushResult } from "./types";
import { useJob } from "./useJob";

export function PublishScreen({
  save,
  hosting,
  campaigns,
  onBack,
  onHideNote,
  api = jobApi,
  ...show
}: {
  /** Save what isn't saved; why it couldn't, or null. */
  save: () => Promise<string | null>;
  hosting: "public" | "private";
  campaigns: { id: string; name: string }[];
  onBack: () => void;
  /** Set a note to DM only for one campaign; whether that was done. */
  onHideNote: (note: string, campaign: string) => boolean;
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

  /** Notes set to DM only here since the check: it says nothing of the atlas as it is now. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const keyOf = (note: string, campaign: string) => JSON.stringify([campaign, note]);

  const run = useCallback(() => {
    forget(null);
    setHidden(new Set());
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

  const isPrivate = hosting === "private";
  const running = check.job?.state === "running";
  const sending = push.job?.state === "running";
  const changed = hidden.size > 0;
  const passed = check.job?.state === "done";
  const green = passed && !changed;
  const result = check.job?.check;
  const sent = push.job?.state === "done" ? push.job.push : undefined;
  const leave = (then: () => void) => {
    if (!passed) void api.stop("check").catch(() => {});
    then();
  };
  const findings = {
    // Leaving stops the check, so not while it runs.
    canShow: (t: Parameters<ShowInEditor["canShow"]>[0]) => !running && !sending && show.canShow(t),
    onShow: (t: Parameters<ShowInEditor["onShow"]>[0]) => leave(() => show.onShow(t)),
  };

  const hiding = {
    isHidden: (note: string, campaign: string) => hidden.has(keyOf(note, campaign)),
    // The check reads the files, so not while it runs.
    hide:
      running || sending
        ? null
        : (note: string, campaign: string) => {
            if (onHideNote(note, campaign)) setHidden(new Set(hidden).add(keyOf(note, campaign)));
          },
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
          {result?.behind && (
            <Problem>
              This copy of the atlas is behind: main on GitHub has newer changes to it. The list
              below shows only what you changed, and merging keeps both. If you both changed the
              same file, GitHub will ask which one to keep. To avoid that, update this copy first
              (git pull), then check again.
            </Problem>
          )}
          {result && (
            <section aria-label="What changes for players" className="space-y-3">
              <h2 className="font-display text-lg">What changes for players</h2>
              {isPrivate && result.campaigns && (
                <Hint>
                  Compared with main on GitHub. Something merged there but not sent yet isn&apos;t
                  listed, though players don&apos;t have it.
                </Hint>
              )}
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
              <Findings quiet findings={result.warnings} hiding={hiding} {...findings} />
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
          {check.job && (passed || check.job.state === "failed") && <KeepReport job={check.job} />}
          <section aria-label="Send" className="space-y-3 border-t pt-4">
            {green && !sent && <p role="status">Every check passed.</p>}
            {changed && (
              <p role="status">
                You changed the atlas since. Press Check again before you publish.
              </p>
            )}
            <Button
              className="w-full"
              disabled={!green || sending}
              onClick={() => void push.start(async () => null)}
            >
              Commit and push for publishing
            </Button>
            <Hint>
              This saves the atlas&apos;s content folder, and nothing else, as a commit on a branch
              of its own and sends it to GitHub.{" "}
              {isPrivate
                ? "Players get it after two more steps: merge the pull request, then send each campaign's site."
                : "Players get it when you merge the pull request."}
            </Hint>
            {push.problem && <Problem>{push.problem}</Problem>}
            {push.job && !sent && <Steps job={push.job} />}
            {push.job && <Findings findings={push.job.findings} {...findings} />}
            {sent && <Sent {...sent} sites={isPrivate ? campaigns : null} />}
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
  sendUrl,
  sites,
}: PushResult & {
  /** The campaigns whose private sites are sent by hand; null while the hosting is public. */
  sites: { id: string; name: string }[] | null;
}) {
  if (!sent) {
    return (
      <div role="status" className="space-y-2 text-sm">
        <p>
          {sites
            ? "Nothing to merge: main has all of this already."
            : "Nothing to send: everything here is published already. Changed only a player key? Give it to GitHub, then on GitHub open Actions, Publish Atlas, Run workflow."}
        </p>
        {sites && <SendSites sites={sites} sendUrl={sendUrl} />}
      </div>
    );
  }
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
      {sites && <SendSites sites={sites} sendUrl={sendUrl} />}
    </div>
  );
}

/** With private hosting, merging alone changes nothing for players (ADR-0007). */
function SendSites({
  sites,
  sendUrl,
}: {
  sites: { id: string; name: string }[];
  sendUrl: string | null;
}) {
  return (
    <div className="space-y-2">
      <p>
        Once it is merged, players get it when you send it: on GitHub under Actions, open &quot;Send
        a private site&quot;, press Run workflow and choose <strong>send</strong>. Do that once for
        each campaign, with its id:
      </p>
      <ul className="list-disc pl-5">
        {sites.map((c) => (
          <li key={c.id}>
            {c.name}: <code>{c.id}</code>
          </li>
        ))}
      </ul>
      {sendUrl && (
        <a className="underline" href={sendUrl} target="_blank" rel="noopener noreferrer">
          Open &quot;Send a private site&quot; on GitHub
        </a>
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
          ? count === 0
            ? "New campaign. Its players see nothing yet."
            : "New campaign: its players get everything below."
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
