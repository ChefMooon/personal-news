import { useState, type ReactNode } from "react";
import {
  CircleCheck,
  Download,
  Loader2,
  PackageCheck,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./ui/tooltip";

export type UpdateToastKind =
  "available" | "ready" | "install-requested" | "up-to-date" | "error";

export interface UpdateToastOptions {
  kind: UpdateToastKind;
  title: string;
  description?: ReactNode;
  action?: { label: string; onClick: () => void | Promise<void> };
  link?: { label: string; onClick: () => void };
  duration?: number;
}

export interface UpdateToastProps extends UpdateToastOptions {
  id: string | number;
}

export const TOAST_CLOSE_LABEL = "Close notification";

const icons = {
  available: Download,
  ready: PackageCheck,
  "install-requested": RefreshCw,
  "up-to-date": CircleCheck,
  error: TriangleAlert,
} satisfies Record<UpdateToastKind, typeof Download>;

export function showUpdateToast(options: UpdateToastOptions): string | number {
  const { duration, ...toastOptions } = options;
  return toast.custom((id) => <UpdateToast id={id} {...toastOptions} />, {
    duration,
    className: "w-[min(420px,calc(100vw-1.5rem))]",
  });
}

export function UpdateToast({
  id,
  kind,
  title,
  description,
  action,
  link,
}: UpdateToastProps) {
  const [pending, setPending] = useState(false);
  const Icon = icons[kind];

  const handleAction = async () => {
    if (!action || pending) return;
    setPending(true);
    try {
      await action.onClick();
    } catch (error) {
      console.error("Failed to run update toast action:", error);
    } finally {
      setPending(false);
    }
  };

  return (
    <Card
      data-update-toast={kind}
      className="flex w-full items-start gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-lg"
    >
      <div
        data-update-toast-icon="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
      >
        <Icon aria-hidden="true" className="size-4" />
      </div>
      <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        <div
          data-update-toast-title="true"
          className="text-sm font-semibold leading-snug"
        >
          {title}
        </div>
        {description != null && (
          <div
            data-update-toast-description="true"
            className="mt-1 text-sm leading-relaxed text-muted-foreground"
          >
            {description}
          </div>
        )}
        {(action || link) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            {action && (
              <Button
                type="button"
                size="sm"
                disabled={pending}
                aria-busy={pending}
                onClick={() => void handleAction()}
                className="focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {pending && (
                  <Loader2
                    aria-hidden="true"
                    className="size-4 motion-safe:animate-spin"
                  />
                )}
                {action.label}
              </Button>
            )}
            {link && (
              <Button
                type="button"
                variant="link"
                onClick={link.onClick}
                className="h-auto p-0 text-card-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {link.label}
              </Button>
            )}
          </div>
        )}
      </div>
      <TooltipProvider delayDuration={120}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={TOAST_CLOSE_LABEL}
              onClick={() => toast.dismiss(id)}
              className="size-8 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          </TooltipTrigger>
          {/* Sonner's toast stack uses z-index 999999999, above TooltipContent's default z-[70]. */}
          <TooltipContent className="z-[2147483647]">Close</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </Card>
  );
}
