import type { AstronomySnapshot } from "../../../../shared/ipc-types";
import type { AstronomyViewMode } from "../../hooks/useAstronomyConfig";

export type AstronomyPresentation = "small" | "medium" | "large";
export type AstronomySection =
  | "horizon"
  | "moon"
  | "next-phase"
  | "events"
  | "sky-arc"
  | "lunar-detail"
  | "planets"
  | "timetable";

export interface AstronomyContentPolicyInput {
  size: "small" | "medium" | "large";
  savedViewMode: AstronomyViewMode;
  availableWidth: number | null;
  snapshot: AstronomySnapshot | null;
}

export interface AstronomyContentPolicy {
  presentation: AstronomyPresentation;
  effectiveViewMode: AstronomyViewMode;
  visibleSections: AstronomySection[];
  eventLimit: number | null;
  planetLimit: number | null;
  isCapped: boolean;
  stacked: boolean;
  verticalOverflow: "none" | "content" | "viewport";
  measureRuntimeRows: boolean;
}

export function getAstronomyContentPolicy(
  input: AstronomyContentPolicyInput,
): AstronomyContentPolicy {
  const presentation = input.size;
  const stacked =
    presentation === "medium" && (input.availableWidth ?? 0) < 560;
  const detailed =
    presentation === "large" && input.savedViewMode === "detailed";

  if (presentation === "small") {
    return {
      presentation,
      effectiveViewMode: "summary",
      visibleSections: ["horizon", "moon"],
      eventLimit: 0,
      planetLimit: 0,
      isCapped: true,
      stacked: false,
      verticalOverflow: "none",
      measureRuntimeRows: false,
    };
  }

  if (presentation === "medium") {
    return {
      presentation,
      effectiveViewMode: "summary",
      visibleSections: [
        "horizon",
        "moon",
        "next-phase",
        "sky-arc",
        "timetable",
        "events",
      ],
      eventLimit: 5,
      planetLimit: 0,
      isCapped: true,
      stacked,
      verticalOverflow: "none",
      measureRuntimeRows: true,
    };
  }

  if (detailed) {
    return {
      presentation,
      effectiveViewMode: "detailed",
      visibleSections: [
        "horizon",
        "moon",
        "next-phase",
        "sky-arc",
        "timetable",
        "planets",
        "events",
      ],
      eventLimit: null,
      planetLimit: 7,
      isCapped: false,
      stacked: false,
      verticalOverflow: "content",
      measureRuntimeRows: true,
    };
  }

  return {
    presentation,
    effectiveViewMode: "summary",
    visibleSections: ["horizon", "moon", "next-phase", "events"],
    eventLimit: 5,
    planetLimit: 0,
    isCapped: false,
    stacked: false,
    verticalOverflow: "content",
    measureRuntimeRows: false,
  };
}
