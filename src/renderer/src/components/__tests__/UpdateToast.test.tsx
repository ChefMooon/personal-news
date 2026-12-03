import { renderToStaticMarkup } from "react-dom/server";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: vi.fn(actual.useState),
  };
});

vi.mock("sonner", () => ({
  toast: {
    custom: vi.fn(),
    dismiss: vi.fn(),
  },
}));

import { toast } from "sonner";
import { useState } from "react";
import {
  showUpdateToast,
  UpdateToast,
  type UpdateToastKind,
} from "../UpdateToast";

describe("UpdateToast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function getElements(node: ReactNode): ReactElement[] {
    if (Array.isArray(node)) return node.flatMap(getElements);
    if (!isValidElement(node)) return [];
    return [node, ...getElements(node.props.children)];
  }

  function renderElement(props: Parameters<typeof UpdateToast>[0]) {
    vi.mocked(useState).mockReturnValueOnce([false, vi.fn()]);
    return UpdateToast(props);
  }

  it("logs rejected actions and clears the pending state", async () => {
    const error = new Error("Install failed");
    const action = {
      label: "Install and restart",
      onClick: vi.fn().mockRejectedValue(error),
    };
    const setPending = vi.fn();
    vi.mocked(useState).mockReturnValueOnce([false, setPending]);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const tree = UpdateToast({
      id: "toast-id",
      kind: "ready",
      title: "Update is ready.",
      action,
    });

    const actionButton = getElements(tree).find(
      (element) =>
        element.props.disabled === false &&
        typeof element.props.onClick === "function",
    );
    expect(actionButton).toBeDefined();
    await actionButton?.props.onClick();

    expect(action.onClick).toHaveBeenCalledOnce();
    expect(errorLog).toHaveBeenCalledWith(
      "Failed to run update toast action:",
      error,
    );
    expect(setPending.mock.calls).toEqual([[true], [false]]);
    errorLog.mockRestore();
  });

  it("dismisses the toast from its close button", () => {
    const tree = renderElement({
      id: "toast-close-id",
      kind: "available",
      title: "Update is available.",
    });
    const closeButton = getElements(tree).find(
      (element) => element.props["aria-label"] === "Close notification",
    );

    closeButton?.props.onClick();

    expect(toast.dismiss).toHaveBeenCalledWith("toast-close-id");
  });

  it("passes the duration and constrained width to Sonner", () => {
    const action = { label: "Install and restart", onClick: vi.fn() };

    showUpdateToast({
      kind: "ready",
      title: "Update is ready.",
      duration: Infinity,
      action,
    });

    expect(toast.custom).toHaveBeenCalledOnce();
    const [renderToast, options] = vi.mocked(toast.custom).mock.calls[0];
    expect(options).toEqual({
      duration: Infinity,
      className: "w-[min(420px,calc(100vw-1.5rem))]",
    });
    expect(renderToStaticMarkup(renderToast("toast-contract-id"))).toContain(
      'data-update-toast="ready"',
    );
  });

  it.each<UpdateToastKind>([
    "available",
    "ready",
    "install-requested",
    "up-to-date",
    "error",
  ])("renders the %s state with themed card markup", (kind) => {
    const markup = renderToStaticMarkup(
      <UpdateToast
        id="update-toast-id"
        kind={kind}
        title={kind === "error" ? "Update error" : "Update is ready."}
        description="A useful update message."
      />,
    );

    expect(markup).toContain(`data-update-toast="${kind}"`);
    expect(markup).toContain('aria-label="Close notification"');
    expect(markup).toContain(
      kind === "error" ? "Update error" : "Update is ready.",
    );
    expect(markup).not.toMatch(/(?:green|emerald)/i);
  });

  it("renders the what's-new link and install action only when provided", () => {
    const withoutActions = renderToStaticMarkup(
      <UpdateToast
        id="toast-id"
        kind="available"
        title="Update is available."
      />,
    );
    expect(withoutActions).not.toContain("See what's new");
    expect(withoutActions).not.toContain("Install and restart");

    const withActions = renderToStaticMarkup(
      <UpdateToast
        id="toast-id"
        kind="ready"
        title="Update is ready."
        action={{ label: "Install and restart", onClick: vi.fn() }}
        link={{ label: "See what's new", onClick: vi.fn() }}
      />,
    );
    expect(withActions).toContain("See what&#x27;s new");
    expect(withActions).toContain("Install and restart");
  });
});
