import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SavedTimeLabel } from "../SavedTimeLabel";
import { TooltipProvider } from "../ui/tooltip";

const formatAbsoluteTime = vi.hoisted(() =>
  vi.fn((unixTimestamp: number) => `absolute-${unixTimestamp}`),
);

vi.mock("../../lib/time", () => ({
  formatAbsoluteTime,
  formatRelativeTime: (unixTimestamp: number) => `relative-${unixTimestamp}`,
}));

describe("SavedTimeLabel", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([true, false])(
    "renders the relative time with focusable=%s",
    (focusable) => {
      const markup = renderToStaticMarkup(
        <TooltipProvider>
          <SavedTimeLabel unixTimestamp={123} focusable={focusable} />
        </TooltipProvider>,
      );

      expect(markup).toContain("relative-123");
      expect(markup).not.toContain(" title=");
      expect(markup).toContain("cursor-default");
      expect(markup.includes('tabindex="0"')).toBe(focusable);
      if (focusable) {
        expect(markup).toContain("focus-visible:ring-2");
        expect(markup).not.toContain("absolute-123");
      } else {
        expect(markup).not.toContain("focus-visible:ring");
        expect(markup).toMatch(
          />relative-123<\/span><span class="sr-only">absolute-123<\/span>$/,
        );
      }
    },
  );

  it("uses the absolute time as tooltip content", () => {
    SavedTimeLabel({ unixTimestamp: 123 });

    expect(formatAbsoluteTime).toHaveBeenCalledWith(123);
  });
});
