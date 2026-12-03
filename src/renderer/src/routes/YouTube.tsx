import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import {
  IPC,
  type MediaType,
  type YtChannel,
  type YtVideo,
  type IpcMutationResult,
} from "../../../shared/ipc-types";
import { Button } from "../components/ui/button";
import { SyncButton } from "../components/ui/sync-button";
import { useSyncButton } from "../hooks/useSyncState";
import { formatStoppedNote, type SyncCancelFields } from "../../../shared/sync";
import { Input } from "../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { useYouTubeChannels } from "../hooks/useYouTubeChannels";
import { useYouTubeVideos } from "../hooks/useYouTubeVideos";
import { useYouTubeVideosFiltered } from "../hooks/useYouTubeVideosFiltered";
import { useYouTubeEnabled } from "../contexts/YouTubeEnabledContext";
import { StreamPanel } from "../modules/youtube/StreamPanel";
import { VideoCard } from "../modules/youtube/VideoCard";
import { VideoCarousel } from "../modules/youtube/VideoCarousel";
import { CheckCheck, Search, Youtube } from "lucide-react";
import {
  getYouTubeLifecycleSortTime,
  inferMediaType,
  isActiveLivestream,
} from "../modules/youtube/video-lifecycle";

const YOUTUBE_PAGE_VIEW_MODE_KEY = "youtube_page_view_mode";
const YOUTUBE_PAGE_DENSITY_KEY = "youtube_page_density_by_mode";
const YOUTUBE_PAGE_HIDE_WATCHED_KEY = "youtube_page_hide_watched";
const FLAT_PAGE_SIZE = 50;

type PageViewMode = "flat" | "carousel" | "grouped";
type CardDensity = "compact" | "detailed";

interface DensityByMode {
  flat: CardDensity;
  carousel: CardDensity;
  grouped: CardDensity;
}

const DEFAULT_DENSITY_BY_MODE: DensityByMode = {
  flat: "detailed",
  carousel: "detailed",
  grouped: "detailed",
};

interface PageMediaTypeOption {
  id: MediaType;
  label: string;
}

const MEDIA_TYPE_OPTIONS: PageMediaTypeOption[] = [
  { id: "video", label: "Videos" },
  { id: "short", label: "Shorts" },
  { id: "upcoming_stream", label: "Upcoming" },
  { id: "live", label: "Live / Past Live" },
];

function matchesMediaTypes(
  video: YtVideo,
  selectedMediaTypes: Set<MediaType>,
): boolean {
  if (selectedMediaTypes.size === 0) {
    return true;
  }

  const mediaType = inferMediaType(video);
  return selectedMediaTypes.has(mediaType);
}

function matchesSearch(video: YtVideo, searchQuery: string): boolean {
  if (!searchQuery.trim()) {
    return true;
  }
  return video.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
}

function filterVideos(
  videos: YtVideo[],
  searchQuery: string,
  selectedMediaTypes: Set<MediaType>,
  hideWatched: boolean,
): YtVideo[] {
  return videos.filter((video) => {
    if (hideWatched && video.watched_at != null) {
      return false;
    }
    return (
      matchesMediaTypes(video, selectedMediaTypes) &&
      matchesSearch(video, searchQuery)
    );
  });
}

function computeDisplayedChannels(
  allChannels: YtChannel[],
  selectedChannelId: string | null,
): YtChannel[] {
  const enabledChannels = allChannels.filter(
    (channel) => channel.enabled === 1,
  );
  if (!selectedChannelId) {
    return enabledChannels;
  }
  return enabledChannels.filter(
    (channel) => channel.channel_id === selectedChannelId,
  );
}

function ChannelCarouselSection({
  channel,
  selectedMediaTypes,
  searchQuery,
  sortDir,
  density,
  hideWatched,
}: {
  channel: YtChannel;
  selectedMediaTypes: Set<MediaType>;
  searchQuery: string;
  sortDir: "asc" | "desc";
  density: CardDensity;
  hideWatched: boolean;
}): React.ReactElement | null {
  const { videos, loading } = useYouTubeVideos(channel.channel_id);

  const watchedCount = videos.filter(
    (video) => video.watched_at != null,
  ).length;
  const totalCount = videos.length;

  const handleMarkAllWatched = (): void => {
    window.api
      .invoke(IPC.YOUTUBE_MARK_CHANNEL_WATCHED, channel.channel_id)
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to mark channel videos as watched.",
        );
      });
  };

  const filteredVideos = useMemo(
    () => filterVideos(videos, searchQuery, selectedMediaTypes, hideWatched),
    [hideWatched, videos, searchQuery, selectedMediaTypes],
  );

  const streams = filteredVideos.filter((video) => isActiveLivestream(video));
  const regularVideos = filteredVideos.filter(
    (video) => !isActiveLivestream(video),
  );

  if (!loading && filteredVideos.length === 0) {
    return null;
  }

  return (
    <section className="rounded-md border p-3">
      <div className="mb-3 flex items-center gap-2">
        {channel.thumbnail_url ? (
          <img
            src={channel.thumbnail_url}
            alt={channel.name}
            className="h-7 w-7 rounded-full object-cover bg-muted"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        ) : null}
        <h2 className="text-sm font-semibold">{channel.name}</h2>
        <span className="text-xs text-muted-foreground">
          {watchedCount}/{totalCount} watched
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto h-7 px-2"
          onClick={handleMarkAllWatched}
          title="Mark all videos in this channel as watched"
        >
          <CheckCheck className="mr-1 h-3.5 w-3.5" />
          Mark all
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading videos...</p>
      ) : (
        <div className="flex gap-4">
          <StreamPanel streams={streams} />
          <div className="min-w-0 flex-1">
            <VideoCarousel
              videos={regularVideos}
              maxItems={0}
              sortDirection={sortDir === "asc" ? "oldest" : "newest"}
              density={density}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function ChannelGroupedSection({
  channel,
  selectedMediaTypes,
  searchQuery,
  sortDir,
  density,
  hideWatched,
}: {
  channel: YtChannel;
  selectedMediaTypes: Set<MediaType>;
  searchQuery: string;
  sortDir: "asc" | "desc";
  density: CardDensity;
  hideWatched: boolean;
}): React.ReactElement | null {
  const { videos, loading } = useYouTubeVideos(channel.channel_id);

  const watchedCount = videos.filter(
    (video) => video.watched_at != null,
  ).length;
  const totalCount = videos.length;

  const handleMarkAllWatched = (): void => {
    window.api
      .invoke(IPC.YOUTUBE_MARK_CHANNEL_WATCHED, channel.channel_id)
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to mark channel videos as watched.",
        );
      });
  };

  const filteredVideos = useMemo(() => {
    const base = filterVideos(
      videos,
      searchQuery,
      selectedMediaTypes,
      hideWatched,
    );
    const sorted = [...base].sort(
      (a, b) => getYouTubeLifecycleSortTime(a) - getYouTubeLifecycleSortTime(b),
    );
    return sortDir === "asc" ? sorted : sorted.reverse();
  }, [videos, searchQuery, selectedMediaTypes, hideWatched, sortDir]);

  if (!loading && filteredVideos.length === 0) {
    return null;
  }

  return (
    <section className="rounded-md border p-3">
      <div className="mb-3 flex items-center gap-2">
        {channel.thumbnail_url ? (
          <img
            src={channel.thumbnail_url}
            alt={channel.name}
            className="h-7 w-7 rounded-full object-cover bg-muted"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
        ) : null}
        <h2 className="text-sm font-semibold">{channel.name}</h2>
        <span className="text-xs text-muted-foreground">
          {watchedCount}/{totalCount} watched
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto h-7 px-2"
          onClick={handleMarkAllWatched}
          title="Mark all videos in this channel as watched"
        >
          <CheckCheck className="mr-1 h-3.5 w-3.5" />
          Mark all
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading videos...</p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {filteredVideos.map((video) => (
            <VideoCard key={video.video_id} video={video} density={density} />
          ))}
        </div>
      )}
    </section>
  );
}

function YouTubePageContent(): React.ReactElement {
  const { channels, loading: loadingChannels } = useYouTubeChannels();
  const [viewMode, setViewMode] = useState<PageViewMode>("flat");
  const [densityByMode, setDensityByMode] = useState<DensityByMode>(
    DEFAULT_DENSITY_BY_MODE,
  );

  const {
    videos,
    total,
    loading,
    error,
    refetch,
    channelId,
    setChannelId,
    mediaTypes,
    setMediaTypes,
    search,
    setSearch,
    sortDir,
    setSortDir,
    hideWatched,
    setHideWatched,
    offset,
    setOffset,
  } = useYouTubeVideosFiltered({
    limit: FLAT_PAGE_SIZE,
    sortDir: "desc",
    hideWatched: false,
  });

  const enabledChannels = useMemo(
    () => channels.filter((channel) => channel.enabled === 1),
    [channels],
  );

  const channelNameById = useMemo(() => {
    const map = new Map<string, string>();
    enabledChannels.forEach((channel) => {
      map.set(channel.channel_id, channel.name);
    });
    return map;
  }, [enabledChannels]);

  const selectedMediaTypeSet = useMemo(() => new Set(mediaTypes), [mediaTypes]);

  const displayedChannels = useMemo(
    () => computeDisplayedChannels(enabledChannels, channelId),
    [enabledChannels, channelId],
  );

  useEffect(() => {
    window.api
      .invoke(IPC.SETTINGS_GET, YOUTUBE_PAGE_VIEW_MODE_KEY)
      .then((saved) => {
        if (saved === "flat" || saved === "carousel" || saved === "grouped") {
          setViewMode(saved);
        }
      })
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to load YouTube page view mode.",
        );
      });
  }, []);

  useEffect(() => {
    window.api
      .invoke(IPC.SETTINGS_GET, YOUTUBE_PAGE_DENSITY_KEY)
      .then((saved) => {
        if (typeof saved !== "string" || saved.trim().length === 0) {
          return;
        }

        const parsed = JSON.parse(saved) as Partial<DensityByMode>;
        setDensityByMode({
          flat: parsed.flat === "compact" ? "compact" : "detailed",
          carousel: parsed.carousel === "compact" ? "compact" : "detailed",
          grouped: parsed.grouped === "compact" ? "compact" : "detailed",
        });
      })
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to load YouTube card density preference.",
        );
      });
  }, []);

  useEffect(() => {
    window.api
      .invoke(IPC.SETTINGS_SET, YOUTUBE_PAGE_VIEW_MODE_KEY, viewMode)
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to save YouTube page view mode.",
        );
      });
  }, [viewMode]);

  useEffect(() => {
    window.api
      .invoke(
        IPC.SETTINGS_SET,
        YOUTUBE_PAGE_DENSITY_KEY,
        JSON.stringify(densityByMode),
      )
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to save YouTube card density preference.",
        );
      });
  }, [densityByMode]);

  useEffect(() => {
    window.api
      .invoke(IPC.SETTINGS_GET, YOUTUBE_PAGE_HIDE_WATCHED_KEY)
      .then((saved) => {
        setHideWatched(saved === "true");
      })
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to load hide-watched preference.",
        );
      });
  }, [setHideWatched]);

  useEffect(() => {
    window.api
      .invoke(
        IPC.SETTINGS_SET,
        YOUTUBE_PAGE_HIDE_WATCHED_KEY,
        hideWatched ? "true" : "false",
      )
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to save hide-watched preference.",
        );
      });
  }, [hideWatched]);

  const hasMore = offset + FLAT_PAGE_SIZE < total;

  const handleSearchChange = (value: string): void => {
    setSearch(value);
    setOffset(0);
  };

  const handleChannelChange = (value: string): void => {
    setChannelId(value === "_all" ? null : value);
    setOffset(0);
  };

  const handleSortChange = (value: string): void => {
    setSortDir(value === "asc" ? "asc" : "desc");
    setOffset(0);
  };

  const toggleMediaType = (mediaType: MediaType): void => {
    if (selectedMediaTypeSet.has(mediaType)) {
      setMediaTypes(mediaTypes.filter((item) => item !== mediaType));
    } else {
      setMediaTypes([...mediaTypes, mediaType]);
    }
    setOffset(0);
  };

  const handleDensityChange = (value: string): void => {
    const nextDensity: CardDensity =
      value === "compact" ? "compact" : "detailed";
    setDensityByMode((prev) => ({ ...prev, [viewMode]: nextDensity }));
  };

  const syncButton = useSyncButton({
    keys: ["youtube"],
    start: () =>
      window.api.invoke(IPC.YOUTUBE_POLL_NOW) as Promise<
        IpcMutationResult & SyncCancelFields
      >,
    onSettled: async (result) => {
      try {
        if (result.cancelled) {
          await refetch();
          toast.info(
            formatStoppedNote(result.progress ?? { completed: 0, total: 0 }),
          );
        } else if (!result.ok) {
          toast.error(result.error ?? "YouTube sync failed.");
        } else {
          await refetch();
          toast.success("YouTube sync complete.");
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "YouTube sync failed.",
        );
      }
    },
  });

  return (
    <div className="flex h-full flex-col px-6 py-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Youtube className="h-5 w-5 text-destructive" />
          YouTube
          {viewMode === "flat" && total > 0 ? (
            <span className="text-sm font-normal text-muted-foreground">
              ({total})
            </span>
          ) : null}
        </h1>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5">
            <Button
              type="button"
              size="sm"
              variant={viewMode === "flat" ? "default" : "ghost"}
              onClick={() => setViewMode("flat")}
            >
              Flat
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === "carousel" ? "default" : "ghost"}
              onClick={() => setViewMode("carousel")}
            >
              Carousel
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === "grouped" ? "default" : "ghost"}
              onClick={() => setViewMode("grouped")}
            >
              Grouped
            </Button>
          </div>
          <SyncButton
            status={syncButton.status}
            onClick={() => void syncButton.onClick()}
            variant="button"
            buttonVariant="outline"
            size="sm"
            idleLabel="Sync"
          />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-md">
          <label htmlFor="youtube-search" className="sr-only">
            Search videos
          </label>
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="youtube-search"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search videos..."
            className="h-9 pl-9"
          />
        </div>

        <Select value={channelId ?? "_all"} onValueChange={handleChannelChange}>
          <SelectTrigger
            className="h-9 w-[240px]"
            aria-label="Filter by channel"
          >
            <SelectValue placeholder="All channels" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_all">All channels</SelectItem>
            {enabledChannels.map((channel) => (
              <SelectItem key={channel.channel_id} value={channel.channel_id}>
                {channel.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sortDir} onValueChange={handleSortChange}>
          <SelectTrigger className="h-9 w-[140px]" aria-label="Sort order">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="desc">Newest</SelectItem>
            <SelectItem value="asc">Oldest</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={densityByMode[viewMode]}
          onValueChange={handleDensityChange}
        >
          <SelectTrigger className="h-9 w-[140px]" aria-label="Card density">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="detailed">Detailed</SelectItem>
            <SelectItem value="compact">Compact</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={hideWatched ? "default" : "outline"}
          onClick={() => {
            setHideWatched(!hideWatched);
            setOffset(0);
          }}
          aria-pressed={hideWatched}
        >
          Hide watched
        </Button>
        {MEDIA_TYPE_OPTIONS.map((option) => {
          const selected = selectedMediaTypeSet.has(option.id);
          return (
            <Button
              key={option.id}
              type="button"
              size="sm"
              variant={selected ? "default" : "outline"}
              onClick={() => toggleMediaType(option.id)}
            >
              {option.label}
            </Button>
          );
        })}
      </div>

      <div className="flex-1 overflow-auto">
        {loadingChannels ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Loading channels...
          </p>
        ) : enabledChannels.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No channels configured.
          </p>
        ) : viewMode === "flat" ? (
          <div>
            {loading && videos.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Loading videos...
              </p>
            ) : error ? (
              <p className="py-8 text-center text-sm text-destructive">
                {error}
              </p>
            ) : videos.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No videos found.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-3">
                  {videos.map((video) => (
                    <VideoCard
                      key={video.video_id}
                      video={video}
                      density={densityByMode.flat}
                      channelName={
                        channelNameById.get(video.channel_id) ?? undefined
                      }
                    />
                  ))}
                </div>

                {hasMore ? (
                  <div className="py-4 text-center">
                    <Button
                      variant="outline"
                      onClick={() => setOffset(offset + FLAT_PAGE_SIZE)}
                    >
                      Load More
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : viewMode === "carousel" ? (
          <div className="space-y-3">
            {!loading && total === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No channels have videos matching your current filters.
              </p>
            ) : null}
            {displayedChannels.map((channel) => (
              <ChannelCarouselSection
                key={channel.channel_id}
                channel={channel}
                selectedMediaTypes={selectedMediaTypeSet}
                searchQuery={search}
                sortDir={sortDir}
                density={densityByMode.carousel}
                hideWatched={hideWatched}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {!loading && total === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No channels have videos matching your current filters.
              </p>
            ) : null}
            {displayedChannels.map((channel) => (
              <ChannelGroupedSection
                key={channel.channel_id}
                channel={channel}
                selectedMediaTypes={selectedMediaTypeSet}
                searchQuery={search}
                sortDir={sortDir}
                density={densityByMode.grouped}
                hideWatched={hideWatched}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function YouTubePage(): React.ReactElement {
  const { enabled, loading } = useYouTubeEnabled();

  if (loading) {
    return (
      <div className="flex h-full flex-col px-6 py-4">
        <h1 className="mb-4 text-xl font-semibold">YouTube</h1>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-muted-foreground">
            Loading YouTube settings...
          </p>
        </div>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="flex flex-col h-full px-6 py-4">
        <h1 className="text-xl font-semibold mb-4">YouTube</h1>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-3 max-w-sm">
            <p className="text-muted-foreground">YouTube is disabled.</p>
            <p className="text-sm text-muted-foreground">
              Enable it in{" "}
              <Link
                to="/settings?tab=features"
                className="underline hover:text-foreground"
              >
                Settings → Features
              </Link>
            </p>
          </div>
        </div>
      </div>
    );
  }

  return <YouTubePageContent />;
}
