import React, { useState } from "react";
import { AlertTriangle, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { cn } from "../../lib/utils";
import {
  IPC,
  type RedditDigestExportResult,
} from "../../../../shared/ipc-types";

interface RedditDigestDeprecationBannerProps {
  className?: string;
}

export function RedditDigestDeprecationBanner({
  className,
}: RedditDigestDeprecationBannerProps): React.ReactElement {
  const [exporting, setExporting] = useState(false);

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    try {
      const result = (await window.api.invoke(
        IPC.REDDIT_DIGEST_EXPORT,
      )) as RedditDigestExportResult;
      if (result.ok) {
        toast.success(
          result.postCount === 1
            ? "Exported 1 digest post."
            : `Exported ${result.postCount ?? 0} digest posts.`,
        );
      } else if (result.error) {
        toast.error(result.error);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to export Reddit Digest data.",
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertTriangle
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium text-foreground">
            Reddit Digest is deprecated and will be removed in the next release.
          </p>
          <p className="text-xs text-muted-foreground">
            Export your saved digest posts and subreddit list now if you want to
            keep a copy. Saved Posts is not affected.
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void handleExport();
        }}
        disabled={exporting}
        className="shrink-0"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {exporting ? "Exporting..." : "Export saved data"}
      </Button>
    </div>
  );
}
