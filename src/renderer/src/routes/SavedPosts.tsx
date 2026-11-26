import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { IPC } from "../../../shared/ipc-types";
import { formatStoppedNote, type SyncCancelFields } from "../../../shared/sync";
import type {
  SavedPost,
  LinkSource,
  ViewedAnalytics,
  DeleteSavedPostsResult,
  SavedPostsBulkSetViewedResult,
  IpcMutationResult,
} from "../../../shared/ipc-types";
import { useSavedPosts } from "../hooks/useSavedPosts";
import { useNtfyStaleness } from "../hooks/useNtfyStaleness";
import { useSavedPostsEnabled } from "../contexts/SavedPostsEnabledContext";
import { StaleWarning } from "../modules/saved-posts/StaleWarning";
import { NtfyOnboardingWizard } from "../modules/saved-posts/NtfyOnboardingWizard";
import { SavedPostItemActions } from "../modules/saved-posts/SavedPostItemActions";
import { TagManagementModal } from "../modules/saved-posts/TagManagementModal";
import { AddSavedPostModal } from "../modules/saved-posts/AddSavedPostModal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { SyncButton } from "../components/ui/sync-button";
import { useSyncButton } from "../hooks/useSyncState";
import { Input } from "../components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import {
  Bookmark,
  Search,
  Tags,
  Plus,
  X,
  Trash2,
  ExternalLink,
  Eye,
  EyeOff,
} from "lucide-react";
import { SavedTimeLabel } from "../components/SavedTimeLabel";
import { toRedditPostUrl } from "../lib/utils";
import {
  getNtfyWarningVisibilityState,
  setDismissedNtfyWarningKey,
} from "../lib/ntfyWarningDismissal";
import {
  getManagedTagSuggestions,
  normalizeTags,
} from "../modules/saved-posts/tag-utils";

function PostTagEditor({
  post,
  allTags,
  onUpdate,
}: {
  post: SavedPost;
  allTags: string[];
  onUpdate: () => void;
}): React.ReactElement {
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [saving, setSaving] = useState(false);

  const closeEditor = (): void => {
    setAdding(false);
    setNewTag("");
  };

  const updateTags = async (tags: string[]): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    try {
      const result = (await window.api.invoke(
        IPC.REDDIT_UPDATE_POST_TAGS,
        post.post_id,
        normalizeTags(tags),
      )) as IpcMutationResult;
      if (!result.ok) {
        toast.error(result.error ?? "Failed to update tags.");
        return false;
      }
      onUpdate();
      return true;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update tags.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddTag = async (): Promise<void> => {
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (await updateTags([...post.tags, trimmed])) closeEditor();
  };

  const handlePickSuggestion = async (tag: string): Promise<void> => {
    if (await updateTags([...post.tags, tag])) closeEditor();
  };

  const handleRemoveTag = async (tag: string): Promise<void> => {
    const updated = post.tags.filter((t) => t !== tag);
    await updateTags(updated);
  };

  const managedTagSuggestions = getManagedTagSuggestions(
    allTags,
    post.tags,
    newTag,
  );
  const suggestionsId = `managed-tags-${post.post_id}`;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {post.tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="text-xs gap-1">
          {tag}
          <button
            type="button"
            onClick={() => void handleRemoveTag(tag)}
            className="rounded-sm hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Remove tag ${tag}`}
            disabled={saving}
          >
            <X className="h-3 w-3" />
          </button>
        </Badge>
      ))}
      {adding ? (
        <div className="space-y-2">
          <div className="flex items-start gap-1">
            <Input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              className="h-7 w-28 text-xs"
              placeholder="tag name"
              aria-label="New tag name"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleAddTag();
                }
                if (e.key === "Escape") closeEditor();
              }}
              autoFocus
              disabled={saving}
            />
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 shrink-0 p-0"
              onClick={() => void handleAddTag()}
              aria-label="Add tag"
              disabled={saving}
            >
              <Plus className="h-3 w-3" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 shrink-0 p-0"
              onClick={closeEditor}
              aria-label="Close tag editor"
              disabled={saving}
            >
              <X className="h-3 w-3" />
            </Button>
          </div>
          {managedTagSuggestions.length > 0 ? (
            <div
              id={suggestionsId}
              className="rounded-md border bg-background p-2 shadow-sm"
              aria-label="Managed tag suggestions"
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Managed tags</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-5 w-5 p-0"
                  onClick={closeEditor}
                  aria-label="Close managed tag suggestions"
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                {managedTagSuggestions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => void handlePickSuggestion(tag)}
                    className="rounded-full border border-border bg-muted px-2 py-1 text-[11px] text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    disabled={saving}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => {
                setNewTag("");
                setAdding(true);
              }}
              className="rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-expanded={adding}
              aria-controls={suggestionsId}
            >
              + tag
            </button>
          </TooltipTrigger>
          <TooltipContent>Add a tag to this post</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

const SOURCE_LABELS: Record<LinkSource, string> = {
  reddit: "Reddit",
  x: "X",
  bsky: "Bluesky",
  generic: "Link",
};

const NO_TAGS_FILTER_VALUE = "__no_tags__";

export default function SavedPosts(): React.ReactElement {
  const { enabled } = useSavedPostsEnabled();

  if (!enabled) {
    return (
      <div className="flex flex-col h-full px-6 py-4">
        <h1 className="text-xl font-semibold mb-4">Saved Posts</h1>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-3 max-w-sm">
            <p className="text-muted-foreground">Saved Posts is disabled.</p>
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

  return <SavedPostsContent />;
}

function SavedPostsContent(): React.ReactElement {
  const [source, setSource] = useState<string | null>(null);
  const [hideViewed, setHideViewed] = useState(false);
  const [analytics, setAnalytics] = useState<ViewedAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const savedPostsOptions = useMemo(
    () => ({
      source_filter: source ? [source as LinkSource] : undefined,
      hide_viewed: hideViewed,
    }),
    [hideViewed, source],
  );
  const {
    posts,
    total,
    loading,
    search,
    setSearch,
    subreddit,
    setSubreddit,
    tag,
    setTag,
    offset,
    setOffset,
    refetch,
  } = useSavedPosts(savedPostsOptions);
  const staleness = useNtfyStaleness();
  const navigate = useNavigate();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showTagManager, setShowTagManager] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [dismissedStale, setDismissedStale] = useState(false);
  const [staleWarningVisible, setStaleWarningVisible] = useState(false);
  const [selectedPostIds, setSelectedPostIds] = useState<Set<string>>(
    new Set(),
  );
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [subreddits, setSubreddits] = useState<string[]>([]);
  const showSubredditFilter = source === null || source === "reddit";

  const analyticsScope = useMemo(() => {
    return {
      search: search || undefined,
      subreddit_filter: subreddit ? [subreddit] : undefined,
      tag_filter: tag && tag !== NO_TAGS_FILTER_VALUE ? [tag] : undefined,
      no_tags_only: tag === NO_TAGS_FILTER_VALUE ? true : undefined,
      source_filter: source ? [source as LinkSource] : undefined,
    };
  }, [search, subreddit, tag, source]);

  const refreshAnalytics = useCallback(
    (options?: { silent?: boolean }): void => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setAnalyticsLoading(true);
      }
      window.api
        .invoke(IPC.REDDIT_GET_SAVED_VIEWED_ANALYTICS, analyticsScope)
        .then((data) => setAnalytics(data as ViewedAnalytics))
        .catch((err) => {
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed to load Saved Posts analytics.",
          );
        })
        .finally(() => {
          if (!silent) {
            setAnalyticsLoading(false);
          }
        });
    },
    [analyticsScope],
  );

  useEffect(() => {
    if (!staleness.loading && !staleness.topicConfigured) {
      setShowOnboarding(true);
    }
  }, [staleness.loading, staleness.topicConfigured]);

  useEffect(() => {
    const { shouldShow } = getNtfyWarningVisibilityState(
      staleness,
      window.localStorage,
    );
    setStaleWarningVisible(shouldShow);
  }, [staleness.isStale, staleness.lastPolledAt, staleness.summary]);

  useEffect(() => {
    window.api
      .invoke(IPC.REDDIT_GET_ALL_TAGS)
      .then((result) => setAllTags(result as string[]))
      .catch((err) => {
        toast.error(
          err instanceof Error ? err.message : "Failed to load tags.",
        );
      });
  }, [posts]);

  useEffect(() => {
    // Derive unique subreddits from all posts
    const subs = new Set<string>();
    posts.forEach((p) => {
      if (p.subreddit) subs.add(p.subreddit);
    });
    setSubreddits(Array.from(subs).sort());
  }, [posts]);

  useEffect(() => {
    if (!showSubredditFilter && subreddit) {
      setSubreddit(null);
    }
  }, [showSubredditFilter, subreddit]);

  useEffect(() => {
    refreshAnalytics();
  }, [refreshAnalytics]);

  useEffect(() => {
    setSelectedPostIds(new Set());
  }, [search, source, subreddit, tag, hideViewed, offset]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && selectedPostIds.size > 0) {
        setSelectedPostIds(new Set());
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [selectedPostIds.size]);

  const syncButton = useSyncButton({
    keys: ["saved_posts"],
    start: () => window.api.invoke(IPC.REDDIT_POLL_NTFY) as Promise<SyncCancelFields>,
    onSettled: async (result) => {
      try {
        await refetch();
        staleness.refetch();
        if (result.cancelled) {
          toast.info(formatStoppedNote(result.progress ?? { completed: 0, total: 0 }));
          return;
        }
        setSelectedPostIds(new Set());
        setDismissedStale(true);
        setStaleWarningVisible(false);
        setDismissedNtfyWarningKey(null, window.localStorage);
        toast.success("Saved Posts sync completed.");
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to sync Saved Posts. Check your ntfy settings.",
        );
      }
    },
  });
  const handleSyncNow = (): Promise<void> => syncButton.onClick();

  const handleOnboardingComplete = (): void => {
    setShowOnboarding(false);
    staleness.refetch();
    void refetch();
  };

  const handleOpenSyncDetails = (): void => {
    navigate("/settings?tab=saved-posts&section=sync-details");
  };

  const limit = 50;
  const hasMore = offset + limit < total;

  const setPostViewed = (postId: string, viewed: boolean): void => {
    window.api
      .invoke(IPC.REDDIT_SET_SAVED_POST_VIEWED, postId, viewed)
      .then((result) => {
        const payload = result as { ok: boolean; error: string | null };
        if (!payload.ok) {
          toast.error(payload.error ?? "Failed to update viewed state.");
          return;
        }
        refreshAnalytics({ silent: true });
      })
      .catch((err) => {
        toast.error(
          err instanceof Error ? err.message : "Failed to update viewed state.",
        );
      });
  };

  const handleSourceChange = (value: string): void => {
    setSource(value === "_all" ? null : value);
    setOffset(0);
  };

  const handleBulkSetViewed = (viewed: boolean): void => {
    setBulkLoading(true);
    window.api
      .invoke(IPC.REDDIT_BULK_SET_SELECTED_SAVED_VIEWED, {
        post_ids: Array.from(selectedPostIds),
        viewed,
      })
      .then(async (result) => {
        const payload = result as SavedPostsBulkSetViewedResult;
        if (!payload.ok) {
          toast.error(
            payload.error ??
              `Failed to mark posts as ${viewed ? "viewed" : "unviewed"}.`,
          );
          return;
        }
        toast.success(
          `Marked ${payload.updatedCount} posts as ${viewed ? "viewed" : "unviewed"}.`,
        );
        setSelectedPostIds(new Set());
        await refetch();
        refreshAnalytics({ silent: true });
      })
      .catch((err) => {
        toast.error(
          err instanceof Error
            ? err.message
            : `Failed to mark posts as ${viewed ? "viewed" : "unviewed"}.`,
        );
      })
      .finally(() => setBulkLoading(false));
  };

  const handleOpenSelected = async (): Promise<void> => {
    const selectedPosts = posts.filter((post) =>
      selectedPostIds.has(post.post_id),
    );
    const results = await Promise.allSettled(
      selectedPosts.map((post) => {
        const url =
          post.source === "reddit"
            ? toRedditPostUrl(post.metadata_status === "link_only" ? post.url : post.permalink)
            : post.url;
        return window.api.invoke(IPC.SHELL_OPEN_EXTERNAL, url);
      }),
    );
    const failed = results.filter((result) => result.status === "rejected");
    if (failed.length > 0) {
      toast.error(
        failed.length === selectedPosts.length
          ? "Failed to open selected links."
          : `Failed to open ${failed.length} selected link${failed.length === 1 ? "" : "s"}.`,
      );
      return;
    }
    handleBulkSetViewed(true);
  };

  const handleDeleteSelected = (): void => {
    setDeleting(true);
    window.api
      .invoke(IPC.REDDIT_DELETE_SAVED_POSTS, {
        post_ids: Array.from(selectedPostIds),
      })
      .then((result) => {
        const payload = result as DeleteSavedPostsResult;
        if (!payload.ok) {
          toast.error(payload.error ?? "Failed to delete posts.");
          return;
        }
        toast.success(
          `Deleted ${payload.deletedCount} post${payload.deletedCount === 1 ? "" : "s"}.`,
        );
        setSelectedPostIds(new Set());
        void refetch();
        refreshAnalytics({ silent: true });
      })
      .catch((err) => {
        toast.error(
          err instanceof Error ? err.message : "Failed to delete posts.",
        );
      })
      .finally(() => {
        setDeleting(false);
        setShowDeleteConfirm(false);
      });
  };

  const handleSavedPostMutation = useCallback(async (): Promise<void> => {
    refreshAnalytics({ silent: true });
  }, [refreshAnalytics]);

  return (
    <div className="flex flex-col h-full px-6 py-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Bookmark className="h-5 w-5" />
          Saved Posts
          {total > 0 && (
            <span className="text-sm font-normal text-muted-foreground">
              ({total})
            </span>
          )}
        </h1>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowAddModal(true)}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Post
          </Button>
          <Button
            variant={hideViewed ? "default" : "outline"}
            size="sm"
            onClick={() => setHideViewed((prev) => !prev)}
          >
            {hideViewed ? "Showing Unviewed Only" : "Hide Viewed"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowTagManager(true)}
          >
            <Tags className="h-3.5 w-3.5 mr-1" />
            Manage Tags
          </Button>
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

      <div className="mb-3 p-2 rounded-md border bg-muted/20 text-xs">
        {!analytics ? (
          <span
            className="text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            Loading analytics...
          </span>
        ) : (
          <div
            className="flex items-center gap-4 flex-wrap"
            role="status"
            aria-live="polite"
            aria-busy={analyticsLoading}
          >
            <span>Total: {analytics.total}</span>
            <span>Viewed: {analytics.viewed}</span>
            <span>Unviewed: {analytics.unviewed}</span>
            <span>
              Viewed Rate: {(analytics.viewed_rate * 100).toFixed(1)}%
            </span>
            <span className="text-muted-foreground">
              7d trend:{" "}
              {analytics.trend
                .map((point) => `${point.day.slice(5)} ${point.viewed_count}`)
                .join(" | ") || "No viewed activity"}
            </span>
          </div>
        )}
      </div>

      {!dismissedStale && staleWarningVisible && (
        <StaleWarning
          lastPolledAt={staleness.lastPolledAt}
          isStale={staleness.isStale}
          summary={staleness.summary}
          onDismiss={() => {
            setDismissedStale(true);
            const { warningKey } = getNtfyWarningVisibilityState(
              staleness,
              window.localStorage,
            );
            setDismissedNtfyWarningKey(warningKey, window.localStorage);
            setStaleWarningVisible(false);
          }}
          onSyncNow={handleSyncNow}
          onOpenDetails={handleOpenSyncDetails}
          syncStatus={syncButton.status}
        />
      )}

      {/* Filters */}
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-xs">
          <label htmlFor="saved-posts-search" className="sr-only">
            Search posts
          </label>
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id="saved-posts-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts..."
            className="pl-9 h-9"
          />
        </div>
        <Select value={source ?? "_all"} onValueChange={handleSourceChange}>
          <SelectTrigger
            className="w-[140px] h-9"
            aria-label="Filter by source"
          >
            <SelectValue placeholder="All sources" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_all">All sources</SelectItem>
            <SelectItem value="reddit">Reddit</SelectItem>
            <SelectItem value="x">X (Twitter)</SelectItem>
            <SelectItem value="bsky">Bluesky</SelectItem>
            <SelectItem value="generic">Other Links</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={tag ?? "_all"}
          onValueChange={(val) => setTag(val === "_all" ? null : val)}
        >
          <SelectTrigger className="w-[140px] h-9" aria-label="Filter by tag">
            <SelectValue placeholder="All tags" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_all">All tags</SelectItem>
            <SelectItem value={NO_TAGS_FILTER_VALUE}>No tags</SelectItem>
            {allTags.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showSubredditFilter && (
          <Select
            value={subreddit ?? "_all"}
            onValueChange={(val) => setSubreddit(val === "_all" ? null : val)}
          >
            <SelectTrigger
              className="w-[160px] h-9"
              aria-label="Filter by subreddit"
            >
              <SelectValue placeholder="All subreddits" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All subreddits</SelectItem>
              {subreddits.map((s) => (
                <SelectItem key={s} value={s}>
                  r/{s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {selectedPostIds.size > 0 && (
        <div className="flex items-center gap-2 flex-wrap mb-4 p-2 rounded-md border bg-muted/30 text-sm">
          <span className="text-muted-foreground mr-1">
            {selectedPostIds.size} selected
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (selectedPostIds.size === posts.length) {
                setSelectedPostIds(new Set());
              } else {
                setSelectedPostIds(new Set(posts.map((post) => post.post_id)));
              }
            }}
          >
            {selectedPostIds.size === posts.length
              ? "Deselect All"
              : "Select All Visible"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleOpenSelected()}
            disabled={bulkLoading}
          >
            <ExternalLink className="h-3.5 w-3.5 mr-1" />
            Open Links
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleBulkSetViewed(true)}
            disabled={bulkLoading}
          >
            <Eye className="h-3.5 w-3.5 mr-1" />
            Mark Viewed
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleBulkSetViewed(false)}
            disabled={bulkLoading}
          >
            <EyeOff className="h-3.5 w-3.5 mr-1" />
            Mark Unviewed
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setShowDeleteConfirm(true)}
            disabled={bulkLoading}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            Delete
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedPostIds(new Set())}
          >
            Clear
          </Button>
        </div>
      )}

      {/* Post list */}
      <div className="flex-1 overflow-auto">
        {loading && posts.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Loading...
          </p>
        ) : posts.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-muted-foreground text-sm">
              No saved posts found.
            </p>
            {!staleness.topicConfigured && (
              <Button
                variant="outline"
                className="mt-3"
                onClick={() => setShowOnboarding(true)}
              >
                Set Up Mobile Saving
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {posts.map((post) => (
              <SavedPostItemActions
                key={post.post_id}
                post={post}
                allTags={allTags}
                onPeekPost={(currentPost) => {
                  const url =
                    currentPost.source === "reddit"
                      ? toRedditPostUrl(currentPost.metadata_status === "link_only" ? currentPost.url : currentPost.permalink)
                      : currentPost.url;
                  window.api
                    .invoke(IPC.SHELL_OPEN_EXTERNAL, url)
                    .catch((err) => {
                      toast.error(
                        err instanceof Error
                          ? err.message
                          : "Failed to open link.",
                      );
                    });
                }}
                onOpenPost={(currentPost) => {
                  if (currentPost.viewed_at === null) {
                    setPostViewed(currentPost.post_id, true);
                  }
                  const url =
                    currentPost.source === "reddit"
                      ? toRedditPostUrl(currentPost.metadata_status === "link_only" ? currentPost.url : currentPost.permalink)
                      : currentPost.url;
                  window.api
                    .invoke(IPC.SHELL_OPEN_EXTERNAL, url)
                    .catch((err) => {
                      toast.error(
                        err instanceof Error
                          ? err.message
                          : "Failed to open link.",
                      );
                    });
                }}
                onSetViewed={(currentPost, viewed) =>
                  setPostViewed(currentPost.post_id, viewed)
                }
                onAfterMutation={handleSavedPostMutation}
              >
                {({ onContextMenu, trigger, peekButton, viewedToggle }) => (
                  <div
                    className={`flex items-start gap-3 py-3 px-3 rounded-md border-b last:border-0 ${selectedPostIds.has(post.post_id) ? "bg-primary/10" : "hover:bg-muted/50"}`}
                    onContextMenu={onContextMenu}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-border cursor-pointer accent-primary mt-1 shrink-0"
                      checked={selectedPostIds.has(post.post_id)}
                      onChange={() => {
                        setSelectedPostIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(post.post_id)) {
                            next.delete(post.post_id);
                          } else {
                            next.add(post.post_id);
                          }
                          return next;
                        });
                      }}
                      aria-label={`Select post: ${post.title}`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <Badge variant="outline" className="text-xs shrink-0">
                          {SOURCE_LABELS[post.source]}
                        </Badge>
                        {post.source === "reddit" && post.subreddit && (
                          <Badge
                            variant="secondary"
                            className="text-xs shrink-0"
                          >
                            r/{post.subreddit}
                          </Badge>
                        )}
                        {post.metadata_status === "link_only" && (
                          <Badge variant="secondary" className="text-xs shrink-0">Link only · metadata unavailable</Badge>
                        )}
                        {post.author && (
                          <span className="text-xs text-muted-foreground">
                            {post.source === "reddit"
                              ? `u/${post.author}`
                              : post.source === "x"
                                ? `@${post.author}`
                                : post.author}
                          </span>
                        )}
                        {post.score != null && (
                          <span className="text-xs text-muted-foreground">
                            {post.score} pts
                          </span>
                        )}
                        <SavedTimeLabel
                          unixTimestamp={post.saved_at}
                          className="text-xs text-muted-foreground"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (post.viewed_at === null) {
                            setPostViewed(post.post_id, true);
                          }
                          const url =
                            post.source === "reddit"
                              ? toRedditPostUrl(post.metadata_status === "link_only" ? post.url : post.permalink)
                              : post.url;
                          window.api
                            .invoke(IPC.SHELL_OPEN_EXTERNAL, url)
                            .catch((err) => {
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Failed to open link.",
                              );
                            });
                        }}
                        className={`text-sm font-medium text-left hover:text-primary transition-colors line-clamp-2 w-full ${
                          post.viewed_at ? "text-foreground/70" : ""
                        }`}
                        aria-label={`Open saved post: ${post.title}`}
                      >
                        {post.title}
                      </button>
                      {post.body && (
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                          {post.body}
                        </p>
                      )}
                      {post.note && (
                        <p className="text-xs text-muted-foreground italic mt-1 line-clamp-2">
                          <span className="font-medium not-italic">Note: </span>{post.note}
                        </p>
                      )}
                      <div className="mt-1.5">
                        <PostTagEditor
                          post={post}
                          allTags={allTags}
                          onUpdate={() => void handleSavedPostMutation()}
                        />
                      </div>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 shrink-0">
                      {viewedToggle}
                      {peekButton}
                      {trigger}
                    </div>
                  </div>
                )}
              </SavedPostItemActions>
            ))}

            {hasMore && (
              <div className="py-4 text-center">
                <Button
                  variant="outline"
                  onClick={() => setOffset(offset + limit)}
                >
                  Load More
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <AddSavedPostModal
        open={showAddModal}
        onOpenChange={setShowAddModal}
        onSaved={() => {
          void refetch();
          refreshAnalytics({ silent: true });
        }}
      />
      <NtfyOnboardingWizard
        isOpen={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        onComplete={handleOnboardingComplete}
      />
      <TagManagementModal
        isOpen={showTagManager}
        onClose={() => setShowTagManager(false)}
        onTagUpdated={() => void refetch()}
      />
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selectedPostIds.size} post
              {selectedPostIds.size === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the selected posts and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteSelected}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
