import { describe, expect, it } from "vitest";
import { getFeatureEntry } from "../../../../shared/feature-manifest";
import type { ReadinessSnapshot } from "../../lib/onboardingReadiness";
import {
  DEPRECATED_FEATURE_NOTE,
  getFeatureDeprecationNote,
  shouldShowNeedsSetup,
} from "../FeaturesSettingsTab";

const readySnapshot: ReadinessSnapshot = {
  weatherLocationCount: 1,
  sportsTeamCount: 1,
  redditSubredditCount: 1,
  youtubeApiKeySet: true,
  youtubeChannelCount: 1,
  ntfyTopicConfigured: true,
};

describe("shouldShowNeedsSetup", () => {
  it("hides the YouTube badge when its key and channel are configured", () => {
    expect(
      shouldShowNeedsSetup(getFeatureEntry("youtube"), true, readySnapshot),
    ).toBe(false);
  });

  it("shows the YouTube badge when setup is incomplete", () => {
    expect(
      shouldShowNeedsSetup(getFeatureEntry("youtube"), true, {
        ...readySnapshot,
        youtubeApiKeySet: false,
      }),
    ).toBe(true);
  });

  it("hides the badge for a disabled feature", () => {
    expect(
      shouldShowNeedsSetup(getFeatureEntry("youtube"), false, {
        ...readySnapshot,
        youtubeApiKeySet: false,
      }),
    ).toBe(false);
  });
});

describe("getFeatureDeprecationNote", () => {
  it("returns the scheduled removal note for deprecated reddit_digest", () => {
    expect(getFeatureDeprecationNote(getFeatureEntry("reddit_digest"))).toBe(
      DEPRECATED_FEATURE_NOTE,
    );
  });

  it("returns null for non-deprecated features", () => {
    expect(getFeatureDeprecationNote(getFeatureEntry("youtube"))).toBeNull();
    expect(getFeatureDeprecationNote(getFeatureEntry("weather"))).toBeNull();
  });
});
