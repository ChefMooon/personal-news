import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ClearableInput } from "../ui/clearable-input";
import { TooltipProvider } from "../ui/tooltip";
import { Search } from "lucide-react";

function renderInput(
  props: Partial<React.ComponentProps<typeof ClearableInput>>,
) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <ClearableInput value="" onValueChange={vi.fn()} {...props} />
    </TooltipProvider>,
  );
}

describe("ClearableInput", () => {
  it("omits the button for an empty value and always reserves right padding", () => {
    const markup = renderInput({});
    expect(markup).not.toContain("<button");
    expect(markup).toContain("pr-9");
  });

  it("renders a named button with tooltip for non-empty values, including spaces", () => {
    const markup = renderInput({ value: "  " });
    expect(markup).toMatch(/<button[^>]*type="button"/);
    expect(markup).toContain('aria-label="Clear text"');
    expect(markup).toContain("pr-9");
  });

  it("uses a custom clear label", () => {
    const markup = renderInput({ value: "text", clearLabel: "Clear search" });
    expect(markup).toContain('aria-label="Clear search"');
  });

  it.each([{ disabled: true }, { readOnly: true }])(
    "omits the button for non-editable fields (%o)",
    (props) => {
      const markup = renderInput({ value: "text", ...props });
      expect(markup).not.toContain("<button");
      expect(markup).toContain("pr-9");
    },
  );

  it("defaults to text and adds the leading icon and padding only when supplied", () => {
    const plain = renderInput({});
    const withIcon = renderInput({ leadingIcon: Search });
    expect(plain).toContain('type="text"');
    expect(plain).not.toContain("pl-9");
    expect(withIcon).toContain("pl-9");
    expect(withIcon).toContain('aria-hidden="true"');
  });
});
