import React from "react";
import { Switch } from "../../components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import type { SportsViewConfig } from "../../../../shared/ipc-types";
import { SPORTS_WIDGET_OPTIONS } from "../../../../shared/sports";
import { SportIcon } from "./SportLabel";

export function SportsSettingsPanel({
  config,
  setConfig,
  sizeControl,
}: {
  config: SportsViewConfig;
  setConfig: (config: SportsViewConfig) => void;
  sizeControl?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex w-full flex-col gap-4 overflow-y-auto pr-1">
      {sizeControl}
      <div>
        <h3 className="text-sm font-medium">Widget Settings</h3>
        <p className="text-xs text-muted-foreground">
          Controls for this Sports widget instance.
        </p>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">Sport</label>
        <Select
          value={config.sport}
          onValueChange={(value) => setConfig({ ...config, sport: value })}
        >
          <SelectTrigger className="h-9">
            <SelectValue>
              <span className="flex items-center gap-2">
                {config.sport === "all" ? null : (
                  <SportIcon
                    sport={config.sport}
                    className="h-4 w-4 shrink-0"
                  />
                )}
                {SPORTS_WIDGET_OPTIONS.find(
                  (sport) => sport.id === config.sport,
                )?.label ?? config.sport}
              </span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent align="start" side="bottom">
            {SPORTS_WIDGET_OPTIONS.map((sport) => (
              <SelectItem key={sport.id} value={sport.id}>
                <span className="flex items-center gap-2">
                  {sport.id === "all" ? null : (
                    <SportIcon sport={sport.id} className="h-4 w-4 shrink-0" />
                  )}
                  {sport.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium">View</label>
        <Select
          value={config.viewMode}
          onValueChange={(value) =>
            setConfig({
              ...config,
              viewMode: value as SportsViewConfig["viewMode"],
            })
          }
        >
          <SelectTrigger className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" side="bottom">
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="summarized">Summarized</SelectItem>
            <SelectItem value="standard">Standard</SelectItem>
            <SelectItem value="detailed">Detailed</SelectItem>
            <SelectItem value="all_games">All Games</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between rounded-md border px-3 py-2">
        <div>
          <p className="text-sm">Show local game times</p>
          <p className="text-xs text-muted-foreground">
            Use your local timezone for scheduled games.
          </p>
        </div>
        <Switch
          checked={config.showTime}
          onCheckedChange={(checked) =>
            setConfig({ ...config, showTime: checked })
          }
        />
      </div>

      <div className="flex items-center justify-between rounded-md border px-3 py-2">
        <div>
          <p className="text-sm">Show venue &amp; location</p>
          <p className="text-xs text-muted-foreground">
            Include venue and city when available.
          </p>
        </div>
        <Switch
          checked={config.showVenue}
          onCheckedChange={(checked) =>
            setConfig({ ...config, showVenue: checked })
          }
        />
      </div>

      <div className="flex items-center justify-between rounded-md border px-3 py-2">
        <div>
          <p className="text-sm">Show live game start time</p>
          <p className="text-xs text-muted-foreground">
            Display scheduled start time when games are live.
          </p>
        </div>
        <Switch
          checked={config.showLiveStartTime}
          onCheckedChange={(checked) =>
            setConfig({ ...config, showLiveStartTime: checked })
          }
        />
      </div>
    </div>
  );
}

export default SportsSettingsPanel;
