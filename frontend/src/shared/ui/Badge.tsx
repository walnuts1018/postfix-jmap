import { type HTMLAttributes } from "react";

import { cn } from "#/shared/lib";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: "neutral" | "accent";
}

export function Badge({ className, variant = "neutral", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
        variant === "accent" ? "bg-accent-soft text-accent-ink" : "bg-surface-muted text-ink-muted",
        className,
      )}
      {...props}
    />
  );
}
