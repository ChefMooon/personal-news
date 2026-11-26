import type { ReactElement } from "react";
import type { TrackedTeam } from "../../../../shared/ipc-types";
import { SportIcon } from "./SportLabel";
import { getTrackedTeamMeta, type LeaguesById } from "./league-display";

export function TrackedTeamMeta({
  team,
  leaguesById,
  showSportLabels,
}: {
  team: TrackedTeam;
  leaguesById: LeaguesById;
  showSportLabels: boolean;
}): ReactElement {
  const meta = getTrackedTeamMeta(team, leaguesById, showSportLabels);
  if (!showSportLabels) {
    return <>{meta}</>;
  }

  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <SportIcon sport={team.sport} className="h-3 w-3" />
      <span className="truncate">{meta}</span>
    </span>
  );
}
