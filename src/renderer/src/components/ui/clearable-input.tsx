import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { Button } from "./button";
import { Input, type InputProps } from "./input";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "../../lib/utils";

export interface ClearableInputProps extends Omit<
  InputProps,
  "type" | "value" | "defaultValue" | "onChange" | "children"
> {
  value: string;
  onValueChange: (value: string) => void;
  type?: "text" | "email" | "url" | "tel";
  leadingIcon?: LucideIcon;
  clearLabel?: string;
}

const ClearableInput = React.forwardRef<HTMLInputElement, ClearableInputProps>(
  (
    {
      className,
      value,
      onValueChange,
      type = "text",
      leadingIcon: LeadingIcon,
      clearLabel = "Clear text",
      disabled,
      readOnly,
      ...props
    },
    forwardedRef,
  ) => {
    const inputRef = React.useRef<HTMLInputElement>(null);
    React.useImperativeHandle(forwardedRef, () => inputRef.current!, []);

    return (
      <div className="relative">
        {LeadingIcon && (
          <LeadingIcon
            aria-hidden="true"
            className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
        )}
        <Input
          {...props}
          ref={inputRef}
          type={type}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          onChange={(event) => onValueChange(event.currentTarget.value)}
          className={cn(className, LeadingIcon && "pl-9", "pr-9")}
        />
        {value.length > 0 && !disabled && !readOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={clearLabel}
                className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground"
                onClick={() => {
                  onValueChange("");
                  inputRef.current?.focus();
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{clearLabel}</TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  },
);

ClearableInput.displayName = "ClearableInput";

export { ClearableInput };
