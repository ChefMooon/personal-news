import type { ReactNode } from "react";
import { LoaderCircle, RefreshCw, X } from "lucide-react";
import { Button, type ButtonProps } from "./button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import type { SyncStatus } from "../../hooks/useSyncState";

export interface SyncButtonProps extends Omit<ButtonProps, "onClick" | "children" | "variant"> {
  status: SyncStatus;
  onClick: ButtonProps["onClick"];
  idleLabel?: string;
  variant?: "icon" | "button";
  buttonVariant?: ButtonProps["variant"];
  children?: ReactNode;
}

function stateLabels(status: SyncStatus, idleLabel: string) {
  if (status === "stopping") return { name: "Stopping sync", tooltip: "Stopping…", announcement: "Stopping sync" };
  if (status === "syncing") return { name: "Stop sync", tooltip: "Stop sync", announcement: "Syncing" };
  return { name: idleLabel, tooltip: null, announcement: "" };
}

export function SyncButton({
  status,
  onClick,
  idleLabel = "Sync",
  variant = "icon",
  buttonVariant,
  className,
  children,
  ...buttonProps
}: SyncButtonProps) {
  const copy = stateLabels(status, idleLabel);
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
      ].filter(Boolean).join(" ")}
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
        <RefreshCw aria-hidden="true" className={iconOnly ? "h-4 w-4 shrink-0" : undefined} />
      ) : (
        <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
          <LoaderCircle className={`h-4 w-4 animate-spin motion-reduce:animate-none${status === "syncing" ? " transition-opacity group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0" : ""}`} />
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
        {(copy.tooltip || iconOnly) && (
          <TooltipContent>{copy.tooltip ?? idleLabel}</TooltipContent>
        )}
      </Tooltip>
      <span role="status" className="sr-only">{copy.announcement}</span>
    </>
  );
}
