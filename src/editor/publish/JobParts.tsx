/** What the preview and Publish screens share: the full screen, the steps, the findings. */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Circle, Loader2, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useFocusBack } from "../shell/focusBack";
import { RemoveVaultNotes } from "./RemoveVaultNotes";
import type { Finding, Job, JobStep, Target } from "./types";

/** Covers the editor, which stays as it was underneath. */
export function FullScreen({
  title,
  status,
  actions,
  canLeave = true,
  onBack,
  children,
}: {
  title: string;
  status?: ReactNode;
  actions?: ReactNode;
  canLeave?: boolean;
  onBack: () => void;
  children: ReactNode;
}) {
  const back = useFocusBack();
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && canLeave && onBack()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onCloseAutoFocus={back}
          className="fixed inset-0 z-50 flex flex-col bg-background text-foreground [color-scheme:dark] focus:outline-none"
        >
          <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-card px-3">
            <Button size="sm" variant="secondary" disabled={!canLeave} onClick={onBack}>
              Back to editing
            </Button>
            <DialogPrimitive.Title className="truncate font-display text-base">
              {title}
            </DialogPrimitive.Title>
            <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{status}</div>
            {actions}
          </header>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

const ICON: Record<JobStep["state"], ReactNode> = {
  waiting: <Circle className="h-4 w-4 opacity-40" aria-hidden />,
  running: <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />,
  done: <Check className="h-4 w-4" aria-hidden />,
  failed: <X className="h-4 w-4 text-destructive" aria-hidden />,
};
const STATE: Record<JobStep["state"], string> = {
  waiting: "to do",
  running: "running",
  done: "done",
  failed: "failed",
};

export function Steps({ job }: { job: Job }) {
  const now = job.steps.find((s) => s.state === "running");
  return (
    <div className="space-y-3">
      <progress
        aria-label="Progress"
        className="editor-progress"
        max={job.steps.length || 1}
        value={job.steps.filter((s) => s.state === "done").length}
      />
      <p role="status" className="sr-only">
        {now ? `${now.label}, running` : ""}
      </p>
      <ol className="space-y-1.5 text-sm">
        {job.steps.map((s) => (
          <li
            key={s.label}
            className={`flex items-center gap-2 ${s.state === "waiting" ? "text-muted-foreground" : ""}`}
          >
            {ICON[s.state]}
            <span>
              {s.label}
              <span className="sr-only">, {STATE[s.state]}</span>
            </span>
            {s.detail && <span className="text-xs text-muted-foreground">{s.detail}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export interface ShowInEditor {
  /** Whether it is on a map, so there is something to show. */
  canShow: (t: Target) => boolean;
  onShow: (t: Target) => void;
}

/** Sets a note to DM only for one campaign from the list; null while that can't be done. */
export interface HideNotes {
  isHidden: (note: string, campaign: string) => boolean;
  hide: ((note: string, campaign: string) => void) | null;
}

const FEW_NOTES = 5;

function FoundNotes({
  notes: { campaign, list },
  name,
  hiding,
  canShow,
  onShow,
}: {
  notes: NonNullable<Finding["notes"]>;
  /** The campaign's name. */
  name: string;
  hiding?: HideNotes;
} & ShowInEditor) {
  const rows = (
    <ul className="mt-1 divide-y">
      {list.map(({ note, title, where }) => {
        const target = { kind: "note", note } as const;
        return (
          <li key={note} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="min-w-0 flex-1 basis-40 break-words">
              {title}
              <span className="block text-xs text-muted-foreground">{where}</span>
            </span>
            {canShow(target) && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Show ${title} in editor`}
                onClick={() => onShow(target)}
              >
                Show in editor
              </Button>
            )}
            {hiding?.isHidden(note, campaign) ? (
              <span role="status" className="text-xs text-primary">
                DM only now
              </span>
            ) : (
              hiding && (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Set ${title} to DM only for ${name}`}
                  disabled={!hiding.hide}
                  onClick={() => hiding.hide?.(note, campaign)}
                >
                  Set to DM only
                </Button>
              )
            )}
          </li>
        );
      })}
    </ul>
  );
  if (list.length <= FEW_NOTES) return rows;
  return (
    <details>
      <summary className="cursor-pointer text-xs">Show the {list.length} notes</summary>
      {rows}
    </details>
  );
}

function Names({ of }: { of: readonly string[] }) {
  if (of.length === 0) return null;
  return (
    <ul className="max-h-60 list-disc overflow-y-auto pl-4 text-xs">
      {of.map((name, i) => (
        <li key={i} className="break-words">
          {name}
        </li>
      ))}
    </ul>
  );
}

export function Findings({
  findings,
  quiet = false,
  hiding,
  onRemoveVault,
  canShow,
  onShow,
}: {
  findings: Finding[];
  /** Tips: the technical part starts folded. What stops a publish shows it. */
  quiet?: boolean;
  /** For findings that list notes. */
  hiding?: HideNotes;
  /** For a finding that lists the vault's notes: takes them out. Null while that can't be done. */
  onRemoveVault?: ((notes: NonNullable<Finding["vaultNotes"]>) => Promise<string | null>) | null;
} & ShowInEditor) {
  return (
    <ul className="space-y-2">
      {findings.map((f, i) => (
        <li key={i} className="flex items-start gap-3 rounded border bg-card p-3 text-sm">
          <div className="min-w-0 flex-1 space-y-1">
            <p>
              {f.campaign && <strong>{f.campaign}: </strong>}
              {f.message}
            </p>
            {f.file && (
              <p className="break-all text-xs text-muted-foreground">
                {f.file}
                {f.line ? `, line ${f.line}` : ""}
              </p>
            )}
            {f.notes && (
              <FoundNotes
                notes={f.notes}
                name={f.campaign ?? f.notes.campaign}
                hiding={hiding}
                canShow={canShow}
                onShow={onShow}
              />
            )}
            <Names of={[...(f.names ?? []), ...(f.vaultNotes ?? []).map((n) => n.title)]} />
            {f.vaultNotes && onRemoveVault !== undefined && (
              <RemoveVaultNotes
                notes={f.vaultNotes}
                onRemove={onRemoveVault && (() => onRemoveVault(f.vaultNotes!))}
              />
            )}
            {f.detail && (
              <details open={!quiet} className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Technical details</summary>
                <p className="mt-1 whitespace-pre-wrap break-words font-mono">{f.detail}</p>
              </details>
            )}
          </div>
          {f.target && canShow(f.target) && (
            <Button size="sm" variant="secondary" onClick={() => onShow(f.target!)}>
              Show in editor
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
