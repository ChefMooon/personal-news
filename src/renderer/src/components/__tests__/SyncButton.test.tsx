import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";
import { progressAnnouncement, SyncButton } from "../ui/sync-button";

describe("SyncButton", () => {
  beforeEach(() => vi.clearAllMocks());

  it("announces actual counts when the quartile or total changes", () => {
    expect(progressAnnouncement(null).text).toBe("Syncing");
    expect(progressAnnouncement({ completed: 0, total: 0 }).text).toBe(
      "Syncing",
    );
    let announcement = progressAnnouncement({ completed: 1, total: 16 });
    expect(announcement.text).toBe("Syncing, 1 of 16");
    announcement = progressAnnouncement(
      { completed: 2, total: 16 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 1 of 16");
    announcement = progressAnnouncement(
      { completed: 4, total: 16 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 4 of 16");
    announcement = progressAnnouncement(
      { completed: 5, total: 16 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 4 of 16");
    announcement = progressAnnouncement(
      { completed: 8, total: 16 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 8 of 16");
    announcement = progressAnnouncement(
      { completed: 5, total: 10 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 5 of 10");
    announcement = progressAnnouncement(
      { completed: 8, total: 10 },
      announcement.state,
    );
    expect(announcement.text).toBe("Syncing, 8 of 10");
  });

  it("keeps the trigger ancestry stable, exposes the idle icon tooltip, and ignores stopping clicks", () => {
    const onClick = vi.fn();
    const trees = (["idle", "syncing", "stopping"] as const).map((status) =>
      SyncButton({
        status,
        onClick,
        variant: "icon",
        idleLabel: "Sync weather",
      }),
    );
    const getParts = (tree: ReactElement) => {
      const children = tree.props.children as ReactElement[];
      const tooltip = children[0];
      const trigger = (tooltip.props.children as ReactElement[])[0];
      const button = trigger.props.children as ReactElement;
      const tooltipContent = (
        tooltip.props.children as ReactElement[]
      )[1] as ReactElement;
      const status = children[1] as ReactElement;
      return {
        rootType: tree.type,
        triggerType: trigger.type,
        buttonType: button.type,
        button,
        tooltipContent,
        status,
      };
    };
    const parts = trees.map((tree) => getParts(tree as ReactElement));

    expect(parts[0].rootType).toBe(parts[1].rootType);
    expect(parts[1].rootType).toBe(parts[2].rootType);
    expect(parts[0].triggerType).toBe(parts[1].triggerType);
    expect(parts[1].triggerType).toBe(parts[2].triggerType);
    expect(parts[0].buttonType).toBe(parts[1].buttonType);
    expect(parts[1].buttonType).toBe(parts[2].buttonType);
    expect(parts[0].tooltipContent.props.children).toBe("Sync weather");
    expect(parts[1].status.props.role).toBe("status");
    expect(parts[1].status.props.className).toBe("sr-only");

    const preventDefault = vi.fn();
    parts[2].button.props.onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each(["icon", "button"] as const)(
    "renders all states with the same button contract in %s mode",
    (variant) => {
      const results = (["idle", "syncing", "stopping"] as const).map((status) =>
        renderToStaticMarkup(
          <TooltipProvider>
            <SyncButton
              status={status}
              onClick={vi.fn()}
              variant={variant}
              idleLabel="Sync now"
              buttonVariant="outline"
              className="test-class"
            >
              Sync now
            </SyncButton>
          </TooltipProvider>,
        ),
      );

      expect(results[0]).toContain('aria-label="Sync now"');
      expect(results[1]).toContain('aria-label="Stop sync"');
      expect(results[2]).toContain('aria-label="Stopping sync"');
      expect(results[2]).toContain('aria-disabled="true"');
      expect(results[2]).toContain("cursor-wait opacity-60");
      expect(results[1]).toContain("group-hover/sync:opacity-0");
      expect(results[1]).toContain("group-focus-visible/sync:opacity-0");
      expect(results[1]).toContain("group-hover/sync:opacity-100");
      expect(results[1]).toContain("group-focus-visible/sync:opacity-100");
      expect(results[1]).toContain("motion-reduce:animate-none");
      expect(results[1].match(/<button\b/g)).toHaveLength(1);
      expect(results[1]).toContain("<button");
      expect(results[1].indexOf("</button>")).toBeLessThan(
        results[1].indexOf('role="status"'),
      );
      if (variant === "icon") {
        const buttonClass =
          results[0].match(/<button class="([^"]+)/)?.[1] ?? "";
        expect(buttonClass).toContain("shrink-0");
      }
      expect(results[1]).toContain("Syncing");
      expect(results[2]).toContain("Stopping sync</span>");
      expect(results[1]).toContain("lucide-loader-circle");
      expect(results[1]).toContain("lucide-x");
      expect(results[1]).toContain("test-class");
      expect(results[1]).toContain("border-input");
      if (variant === "button") expect(results[1]).toContain("Sync now");
    },
  );

  it("renders a clamped progress ring and matching tooltip detail when known", () => {
    const markup = renderToStaticMarkup(
      <TooltipProvider>
        <SyncButton
          status="syncing"
          progress={{ completed: 9, total: 4 }}
          onClick={vi.fn()}
        />
      </TooltipProvider>,
    );
    expect(markup).toContain('viewBox="0 0 24 24"');
    expect(markup).toContain('r="10"');
    expect(markup).toContain('stroke-width="2"');
    expect(markup).toContain('stroke-dashoffset="0"');
    expect(markup).toContain("duration-300 motion-reduce:transition-none");
    expect(markup).toContain(
      "group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0",
    );
    expect(markup).toContain('aria-label="Stop sync"');
    expect(markup).toContain("Syncing, 9 of 4");
    const tree = SyncButton({
      status: "syncing",
      progress: { completed: 9, total: 4 },
      onClick: vi.fn(),
    }) as ReactElement;
    const tooltip = (tree.props.children as ReactElement[])[0];
    const tooltipContent = (
      tooltip.props.children as ReactElement[]
    )[1] as ReactElement;
    expect(
      (tooltipContent.props.children as ReactElement[])[1].props.children,
    ).toBe("Syncing 9 of 4");
    expect(markup).not.toContain("lucide-loader-circle");
  });

  it("renders progress before the orbiting activity segment at expected offsets", () => {
    const renderRing = (completed: number, total: number) =>
      renderToStaticMarkup(
        <TooltipProvider>
          <SyncButton
            status="syncing"
            progress={{ completed, total }}
            onClick={vi.fn()}
          />
        </TooltipProvider>,
      );
    const markup = renderRing(0, 8);
    const trackIndex = markup.indexOf('class="text-current opacity-25"');
    const progressIndex = markup.indexOf('data-sync-ring-part="progress"');
    const activityIndex = markup.indexOf('data-sync-ring-part="activity"');
    expect(trackIndex).toBeGreaterThanOrEqual(0);
    expect(progressIndex).toBeGreaterThan(trackIndex);
    expect(activityIndex).toBeGreaterThan(progressIndex);
    expect(markup).toContain('stroke-dashoffset="62.83185307179586"');
    expect(markup).toContain(
      'stroke-dasharray="12.566370614359172 50.26548245743669"',
    );
    expect(markup).toContain(
      "origin-[12px_12px] text-foreground opacity-65 motion-safe:animate-[spin_1.8s_linear_infinite] motion-reduce:hidden",
    );
    expect(markup).toContain(
      "group-hover/sync:opacity-0 group-focus-visible/sync:opacity-0",
    );

    expect(renderRing(7, 8)).toContain('stroke-dashoffset="7.853981633974483"');
    expect(renderRing(8, 8)).toContain('stroke-dashoffset="0"');
    expect(renderRing(9, 4)).toContain('stroke-dashoffset="0"');
  });

  it("keeps the unknown progress spinner markup unchanged", () => {
    const markup = renderToStaticMarkup(
      <TooltipProvider>
        <SyncButton status="syncing" onClick={vi.fn()} />
      </TooltipProvider>,
    );
    expect(markup).toContain("lucide-loader-circle");
    expect(markup).toContain('aria-label="Stop sync"');
    expect(markup).toContain("Syncing</span>");
    expect(markup).not.toContain('<circle cx="12" cy="12" r="10"');
  });
});
