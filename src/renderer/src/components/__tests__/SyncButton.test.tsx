import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";
import { SyncButton } from "../ui/sync-button";

describe("SyncButton", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the trigger ancestry stable, exposes the idle icon tooltip, and ignores stopping clicks", () => {
    const onClick = vi.fn();
    const trees = (["idle", "syncing", "stopping"] as const).map((status) =>
      SyncButton({ status, onClick, variant: "icon", idleLabel: "Sync weather" }),
    );
    const getParts = (tree: ReactElement) => {
      const children = tree.props.children as ReactElement[];
      const tooltip = children[0];
      const trigger = (tooltip.props.children as ReactElement[])[0];
      const button = trigger.props.children as ReactElement;
      const tooltipContent = (tooltip.props.children as ReactElement[])[1] as ReactElement;
      const status = children[1] as ReactElement;
      return { rootType: tree.type, triggerType: trigger.type, buttonType: button.type, button, tooltipContent, status };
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

  it.each(["icon", "button"] as const)("renders all states with the same button contract in %s mode", (variant) => {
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
    expect(results[1]).toContain('<button');
    expect(results[1].indexOf('</button>')).toBeLessThan(results[1].indexOf('role="status"'));
    if (variant === "icon") {
      const buttonClass = results[0].match(/<button class="([^"]+)/)?.[1] ?? "";
      expect(buttonClass).toContain("shrink-0");
    }
    expect(results[1]).toContain("Syncing");
    expect(results[2]).toContain("Stopping sync</span>");
    expect(results[1]).toContain("lucide-loader-circle");
    expect(results[1]).toContain("lucide-x");
    expect(results[1]).toContain("test-class");
    expect(results[1]).toContain("border-input");
    if (variant === "button") expect(results[1]).toContain("Sync now");
  });
});
