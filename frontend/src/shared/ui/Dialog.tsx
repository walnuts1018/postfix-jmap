import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

import { cn } from "#/shared/lib";

import { Button } from "./Button.tsx";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}

/**
 * Native modal <dialog> wrapper following modern-web-guidance:
 * browser handles top layer, focus containment, Esc dismissal, and focus restoration.
 */
export function Dialog({ open, onClose, title, children, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) {
      return;
    }
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={() => {
        if (ref.current) {
          ref.current.returnValue = "";
        }
        onClose();
      }}
      className={cn(
        "m-auto w-full max-w-md rounded-lg border border-border bg-surface p-0 text-ink shadow-lg",
        className,
      )}
    >
      <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
        <h1 id={titleId} className="text-base font-semibold text-balance text-ink">
          {title}
        </h1>
        <Button variant="ghost" size="icon" aria-label="Close dialog" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
