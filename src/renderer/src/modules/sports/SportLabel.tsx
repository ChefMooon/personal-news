import React from "react";
import { Trophy } from "lucide-react";
import {
  getSportLabel,
  isSupportedSport,
  type SupportedSport,
} from "../../../../shared/sports";
import {
  BaseballIcon,
  BasketballIcon,
  HockeyIcon,
} from "../../components/icons/sports/SportIcons";
import { cn } from "../../lib/utils";

const SPORT_ICONS = {
  Baseball: BaseballIcon,
  Basketball: BasketballIcon,
  "Ice Hockey": HockeyIcon,
} satisfies Record<
  SupportedSport,
  React.ComponentType<React.SVGProps<SVGSVGElement>>
>;

export function SportIcon({
  sport,
  className,
}: {
  sport: string;
  className?: string;
}): React.ReactElement {
  const Icon = isSupportedSport(sport) ? SPORT_ICONS[sport] : Trophy;
  return <Icon aria-hidden="true" className={className} />;
}

export function SportLabel({
  sport,
  size,
}: {
  sport: string;
  size: "compact" | "dense" | "default";
}): React.ReactElement | null {
  if (!sport) {
    return null;
  }

  const label = getSportLabel(sport);

  return (
    <span
      data-sports-sport-label
      title={label}
      className={cn(
        "inline-flex min-w-[1.75rem] shrink-[4] items-center gap-1 overflow-hidden rounded-full border border-border/60 px-2 py-0.5 leading-4 text-muted-foreground",
        size === "compact" ? "text-[11px]" : "text-xs",
      )}
    >
      <SportIcon
        sport={sport}
        className={cn(
          "shrink-0",
          size === "compact" ? "h-3 w-3" : "h-3.5 w-3.5",
        )}
      />
      <span className="truncate">{label}</span>
    </span>
  );
}
