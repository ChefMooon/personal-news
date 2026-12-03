import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { IPC, type IpcMutationResult } from "../../../../shared/ipc-types";
import {
  formatStoppedNote,
  type SyncCancelFields,
} from "../../../../shared/sync";
import { useSyncButton } from "../../hooks/useSyncState";

type WeatherRefreshResult = IpcMutationResult & {
  refreshedCount: number;
} & SyncCancelFields;

interface LocationRefreshError {
  locationId: string;
  message: string;
}

export function useWeatherRefresh(
  locationId: string | null,
  options: { cooldown?: boolean } = {},
): {
  status: ReturnType<typeof useSyncButton<WeatherRefreshResult>>["status"];
  onSyncClick: () => Promise<void>;
  error: string | null;
  refreshNow: () => Promise<void>;
} {
  const [refreshError, setRefreshError] = useState<LocationRefreshError | null>(
    null,
  );
  const lastManualRefreshAt = useRef<number | null>(null);
  const cooldownEnabled = options.cooldown ?? true;
  const error =
    locationId != null && refreshError?.locationId === locationId
      ? refreshError.message
      : null;

  const startRefresh = useCallback(async (): Promise<WeatherRefreshResult> => {
    const previousRefreshAt = lastManualRefreshAt.current;
    const now = Date.now();
    lastManualRefreshAt.current = now;
    try {
      const result = (await window.api.invoke(
        IPC.WEATHER_REFRESH,
        locationId,
      )) as WeatherRefreshResult;
      if (result.cancelled) {
        lastManualRefreshAt.current = previousRefreshAt;
        toast.info(
          formatStoppedNote(result.progress ?? { completed: 0, total: 0 }),
        );
      } else if (!result.ok) {
        const message = result.error ?? "Failed to refresh weather data.";
        setRefreshError({ locationId: locationId ?? "", message });
        toast.error(message);
      } else {
        setRefreshError(null);
        toast.success("Weather data refreshed.");
      }
      return result;
    } catch (refreshError) {
      const message =
        refreshError instanceof Error
          ? refreshError.message
          : "Failed to refresh weather data.";
      setRefreshError({ locationId: locationId ?? "", message });
      toast.error(message);
      return { ok: false, error: message, refreshedCount: 0 };
    }
  }, [locationId]);

  const { status, onClick } = useSyncButton({
    keys: ["weather"],
    start: startRefresh,
  });
  const checkCooldown = useCallback(() => {
    const previousRefreshAt = lastManualRefreshAt.current;
    const now = Date.now();
    if (
      !cooldownEnabled ||
      previousRefreshAt == null ||
      now - previousRefreshAt >= 60_000
    )
      return false;
    toast.warning(
      `Please wait ${Math.ceil((60_000 - (now - previousRefreshAt)) / 1000)}s before refreshing again.`,
    );
    return true;
  }, [cooldownEnabled]);
  const onSyncClick = useCallback(async () => {
    if (status === "idle" && checkCooldown()) return;
    await onClick();
  }, [checkCooldown, onClick, status]);
  const refreshNow = useCallback(async () => {
    if (checkCooldown()) return;
    await startRefresh();
  }, [checkCooldown, startRefresh]);

  return { status, onSyncClick, error, refreshNow };
}
