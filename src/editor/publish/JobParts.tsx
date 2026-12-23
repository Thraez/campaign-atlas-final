/** What the preview and Publish screens share: the full screen, the steps, the findings. */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Circle, Loader2, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useFocusBack } from "../shell/focusBack";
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

export function Findings({
  findings,
  quiet = false,
  canShow,
  onShow,
}: {
  findings: Finding[];
  /** Tips: the technical part starts folded. What stops a publish shows it. */
  quiet?: boolean;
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
