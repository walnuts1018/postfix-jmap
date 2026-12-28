import { type HTMLAttributes } from "react";

import { cn } from "#/shared/lib";

export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-muted tabular-nums",
        className,
      )}
      {...props}
    />
  );
}
