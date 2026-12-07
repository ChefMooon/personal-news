import { useRef, type ReactNode } from "react";
import { LoaderCircle, RefreshCw, X } from "lucide-react";
import { Button, type ButtonProps } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import type { SyncStatus } from "../../hooks/useSyncState";
import type { SyncProgress } from "../../../../shared/sync";

export interface SyncButtonProps extends Omit<
  ButtonProps,
  "onClick" | "children" | "variant"
> {
  status: SyncStatus;
  onClick: ButtonProps["onClick"];
  idleLabel?: string;
  variant?: "icon" | "button";
  buttonVariant?: ButtonProps["variant"];
  children?: ReactNode;
  progress?: SyncProgress | null;
}

export interface ProgressAnnouncementState {
  bucket: number;
  total: number;
  text: string;
}

export function progressAnnouncement(
  progress: SyncProgress | null | undefined,
  previous: ProgressAnnouncementState | null = null,
): { text: string; state: ProgressAnnouncementState | null } {
  if (!progress || progress.total <= 0) return { text: "Syncing", state: null };
  const bucket = Math.max(
    0,
    Math.min(4, Math.floor((progress.completed / progress.total) * 4)),
  );
  if (previous?.bucket === bucket && previous.total === progress.total) {
    return { text: previous.text, state: previous };
  }
  const text = `Syncing, ${progress.completed} of ${progress.total}`;
  return { text, state: { bucket, total: progress.total, text } };
}

function stateLabels(
  status: SyncStatus,
  idleLabel: string,
  progress?: SyncProgress | null,
) {
  if (status === "stopping")
    return { name: "Stopping sync", tooltip: "Stopping…", detail: null };
  if (status === "syncing") {
    const detail =
      progress && progress.total > 0
        ? `Syncing ${progress.completed} of ${progress.total}`
        : null;
    return { name: "Stop sync", tooltip: "Stop sync", detail };
  }
  return { name: idleLabel, tooltip: null, detail: null };
}

function ProgressRing({ progress }: { progress: SyncProgress }) {
  const ratio = Math.max(0, Math.min(1, progress.completed / progress.total));
  const circumference = 2 * Math.PI * 10;
  return (
    <svg
      viewBox="0 0 24 24"
      className="absolute inset-0 h-4 w-4 -rotate-90 transition-opacity group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-current opacity-25"
      />
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - ratio)}
        data-sync-ring-part="progress"
        className="text-primary transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none"
      />
      <circle
        cx="12"
        cy="12"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${circumference * 0.2} ${circumference * 0.8}`}
        data-sync-ring-part="activity"
        className="origin-[12px_12px] text-foreground opacity-65 motion-safe:animate-[spin_1.8s_linear_infinite] motion-reduce:hidden"
      />
    </svg>
  );
}

function ProgressStatus({
  status,
  progress,
  role,
  className,
}: {
  status: SyncStatus;
  progress: SyncProgress | null;
  role: "status";
  className: string;
}) {
  const previous = useRef<ProgressAnnouncementState | null>(null);
  if (status !== "syncing") {
    previous.current = null;
    return (
      <span role={role} className={className}>
        {status === "stopping" ? "Stopping sync" : ""}
      </span>
    );
  }
  const announcement = progressAnnouncement(progress, previous.current);
  previous.current = announcement.state;
  return (
    <span role={role} className={className}>
      {announcement.text}
    </span>
  );
}

export function SyncButton({
  status,
  onClick,
  idleLabel = "Sync",
  variant = "icon",
  buttonVariant,
  className,
  children,
  progress = null,
  ...buttonProps
}: SyncButtonProps) {
  const copy = stateLabels(status, idleLabel, progress);
  const iconOnly = variant === "icon";
  const button = (
    <Button
      {...buttonProps}
      type="button"
      variant={buttonVariant ?? (iconOnly ? "ghost" : "default")}
      size={buttonProps.size ?? (iconOnly ? "icon" : "default")}
      className={[
        "group/sync",
        iconOnly
          ? "h-6 w-6 shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          : "focus-visible:ring-2 focus-visible:ring-ring",
        status === "stopping" ? "cursor-wait opacity-60" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={copy.name}
      aria-disabled={status === "stopping" || undefined}
      onClick={(event) => {
        if (status === "stopping") {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {status === "idle" ? (
        <RefreshCw
          aria-hidden="true"
          className={iconOnly ? "h-4 w-4 shrink-0" : undefined}
        />
      ) : (
        <span
          className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          {status === "syncing" && progress && progress.total > 0 ? (
            <ProgressRing progress={progress} />
          ) : (
            <LoaderCircle
              className={`h-4 w-4 animate-spin motion-reduce:animate-none${status === "syncing" ? " transition-opacity group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0" : ""}`}
            />
          )}
          {status === "syncing" && (
            <X className="absolute h-4 w-4 opacity-0 transition-opacity group-hover/sync:opacity-100 group-focus-visible/sync:opacity-100" />
          )}
        </span>
      )}
      {!iconOnly && (children ?? idleLabel)}
    </Button>
  );

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        {(copy.tooltip || iconOnly) &&
          (copy.detail ? (
            <TooltipContent>
              <span>{copy.tooltip ?? idleLabel}</span>
              <span className="block text-muted-foreground">{copy.detail}</span>
            </TooltipContent>
          ) : (
            <TooltipContent>{copy.tooltip ?? idleLabel}</TooltipContent>
          ))}
      </Tooltip>
      <ProgressStatus
        status={status}
        progress={progress}
        role="status"
        className="sr-only"
      />
    </>
  );
}
