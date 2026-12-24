/**
 * Player preview (ADR-0006, E11): what one campaign's players get, in the real
 * player app, in a frame with an address of its own.
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Hint, Problem } from "../panels/fields";
import { jobApi, type JobApi } from "./api";
import { Findings, FullScreen, Steps, type ShowInEditor } from "./JobParts";
import { useJob } from "./useJob";

export function PreviewScreen({
  campaigns,
  campaign,
  map,
  getsMap,
  save,
  onBack,
  api = jobApi,
  ...show
}: {
  campaigns: { id: string; name: string }[];
  /** "" asks which. */
  campaign: string;
  /** The map the DM was on, and whether a campaign's players get it: the preview opens there. */
  map?: { id: string; name: string } | null;
  getsMap?: (campaign: string) => boolean;
  /** Save what isn't saved; why it couldn't, or null. */
  save: () => Promise<string | null>;
  onBack: () => void;
  api?: JobApi;
} & ShowInEditor) {
  const [chosen, setChosen] = useState(campaign || (campaigns.length === 1 ? campaigns[0].id : ""));
  const { job, problem, start } = useJob(api, "preview");
  const name = campaigns.find((c) => c.id === chosen)?.name ?? "";

  const build = useCallback(
    () =>
      start(async () => {
        const why = await save();
        // One left running by a page that was closed.
        if (!why) await api.stop("preview");
        return why;
      }, chosen),
    // `save` is new on every render of the editor; the one from the click will do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [start, api, chosen],
  );
  useEffect(() => {
    if (chosen) void build();
  }, [chosen, build]);

  const leave = (then: () => void) => {
    // Its processes end and its address closes; nothing to wait for here.
    if (chosen) void api.stop("preview").catch(() => {});
    then();
  };
  const shown = job?.state === "done" ? job.preview : undefined;
  // Nobody chosen yet: there are no players to ask about.
  const onMap = map && chosen && getsMap?.(chosen) ? map : null;
  const at = shown && new Date(shown.builtAt);

  return (
    <FullScreen
      title={name ? `What ${name} sees` : "Preview as players"}
      status={
        shown &&
        at && (
          <span role="status">
            Built {at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} from the saved
            atlas. All {shown.scans} safety checks passed.
            {map && !onMap && ` These players don't get ${map.name}, so it opens at the start.`}
          </span>
        )
      }
      actions={
        chosen && (
          <Button
            size="sm"
            variant="secondary"
            disabled={!problem && (!job || job.state === "running")}
            onClick={() => void build()}
          >
            Build again
          </Button>
        )
      }
      onBack={() => leave(onBack)}
    >
      {shown ? (
        <iframe
          key={shown.url}
          src={onMap ? `${shown.url}?map=${encodeURIComponent(onMap.id)}` : shown.url}
          title={`The atlas as ${shown.name} sees it`}
          className="min-h-0 w-full flex-1 border-0"
          // Its own origin, and it can't take the editor's tab elsewhere.
          sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
          allow="fullscreen"
        />
      ) : (
        <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 overflow-y-auto p-6">
          {!chosen && (
            <>
              <h2 className="font-display text-lg">Whose players?</h2>
              {campaigns.length === 0 && <Hint>There is no campaign yet. Add one first.</Hint>}
              <div className="flex flex-col items-start gap-2">
                {campaigns.map((c) => (
                  <Button key={c.id} variant="secondary" onClick={() => setChosen(c.id)}>
                    {c.name}
                  </Button>
                ))}
              </div>
            </>
          )}
          {problem && <Problem>{problem}</Problem>}
          {chosen && !job && !problem && <p role="status">Saving first.</p>}
          {job?.state === "stopped" && <p role="status">Stopped.</p>}
          {job?.state === "failed" && (
            <Problem>
              This can&apos;t be shown: the publish would refuse it too. Players see nothing of it.
            </Problem>
          )}
          {job && (
            <Findings
              findings={job.findings}
              canShow={show.canShow}
              onShow={(t) => leave(() => show.onShow(t))}
            />
          )}
          {job && <Steps job={job} />}
          {job?.state === "running" && (
            <Hint>
              This takes a few seconds. The first time after the app itself changed it takes longer.
            </Hint>
          )}
        </main>
      )}
    </FullScreen>
  );
}
