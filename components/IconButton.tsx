"use client";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  tipPosition?: "bottom" | "top" | "right";
  size?: "sm" | "md";
  showTip?: boolean;
}

/** Square icon button with an accessible label and a hover tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { label, tipPosition = "bottom", size = "md", showTip = true, className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      data-tip={showTip ? label : undefined}
      data-tip-pos={tipPosition}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors",
        "hover:bg-bg-muted hover:text-fg active:scale-95 disabled:pointer-events-none disabled:opacity-40",
        size === "md" ? "h-10 w-10" : "h-8 w-8",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
