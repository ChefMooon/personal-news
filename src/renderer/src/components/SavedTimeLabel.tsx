import React from "react";
import { cn } from "../lib/utils";
import { formatAbsoluteTime } from "../lib/time";
import { RelativeTime } from "./RelativeTime";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./ui/tooltip";

interface SavedTimeLabelProps {
  unixTimestamp: number;
  className?: string;
  focusable?: boolean;
}

export function SavedTimeLabel({
  unixTimestamp,
  className,
  focusable = true,
}: SavedTimeLabelProps): React.ReactElement {
  const absoluteTime = formatAbsoluteTime(unixTimestamp);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              "cursor-default",
              className,
              focusable &&
                "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
            tabIndex={focusable ? 0 : undefined}
          >
            <RelativeTime unixTimestamp={unixTimestamp} />
          </span>
        </TooltipTrigger>
        <TooltipContent>{absoluteTime}</TooltipContent>
      </Tooltip>
      {!focusable && <span className="sr-only">{absoluteTime}</span>}
    </>
  );
}
