import { describe, expect, it } from "vitest";
import type { WidgetLayout } from "../../../../shared/ipc-types";
import type { RendererModule } from "../../modules/registry";
import {
  getSelectableWidgetModules,
  getWidgetPositionOptions,
} from "../AddWidgetModal";

const DummyWidget = () => null;

const SAMPLE_MODULES: RendererModule[] = [
  { id: "youtube", displayName: "YouTube", widget: DummyWidget },
  { id: "reddit_digest", displayName: "Reddit Digest", widget: DummyWidget },
  { id: "saved_posts", displayName: "Saved Posts", widget: DummyWidget },
  { id: "sports", displayName: "Sports", widget: DummyWidget },
  { id: "weather", displayName: "Weather", widget: DummyWidget },
  { id: "astronomy", displayName: "Astronomy", widget: DummyWidget },
  { id: "legacy_widget", displayName: "Legacy", widget: DummyWidget },
];

describe("getSelectableWidgetModules", () => {
  it("excludes deprecated reddit_digest even when all features are enabled", () => {
    const modules = getSelectableWidgetModules(() => true, SAMPLE_MODULES);
    const ids = modules.map((mod) => mod.id);

    expect(ids).not.toContain("reddit_digest");
    expect(ids).toEqual([
      "youtube",
      "saved_posts",
      "sports",
      "weather",
      "astronomy",
      "legacy_widget",
    ]);
  });

  it("also excludes disabled non-deprecated features", () => {
    const modules = getSelectableWidgetModules(
      (featureId) => featureId !== "youtube",
      SAMPLE_MODULES,
    );
    const ids = modules.map((mod) => mod.id);

    expect(ids).not.toContain("reddit_digest");
    expect(ids).not.toContain("youtube");
    expect(ids).toContain("weather");
    expect(ids).toContain("legacy_widget");
  });
});

describe("getWidgetPositionOptions", () => {
  it("omits disabled and hidden feature widgets but keeps enabled and non-feature widgets", () => {
    const layout: WidgetLayout = {
      layout_version: 2,
      widget_order: [
        "disabled_youtube",
        "enabled_weather",
        "legacy",
        "hidden_sports",
      ],
      widget_visibility: {
        disabled_youtube: true,
        enabled_weather: true,
        legacy: true,
        hidden_sports: false,
      },
      widget_instances: {
        disabled_youtube: {
          instanceId: "disabled_youtube",
          moduleId: "youtube",
          label: "YouTube",
          size: "small",
        },
        enabled_weather: {
          instanceId: "enabled_weather",
          moduleId: "weather",
          label: "Weather",
          size: "small",
        },
        legacy: {
          instanceId: "legacy",
          moduleId: "legacy_widget",
          label: "Legacy widget",
          size: "small",
        },
        hidden_sports: {
          instanceId: "hidden_sports",
          moduleId: "sports",
          label: "Sports",
          size: "small",
        },
      },
      widget_geometry: {},
    };

    const options = getWidgetPositionOptions(
      layout,
      (featureId) => featureId !== "youtube",
    );

    expect(options).toEqual([
      { value: "top", label: "Top of dashboard" },
      { value: "after:enabled_weather", label: 'After "Weather"' },
      { value: "after:legacy", label: 'After "Legacy widget"' },
      { value: "bottom", label: "Bottom of dashboard" },
    ]);
  });
});
