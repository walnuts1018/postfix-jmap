import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { type ReactNode } from "react";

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
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-ink/35" />
        <DialogPrimitive.Viewport className="fixed inset-0 z-50 grid place-items-center p-4">
          <DialogPrimitive.Popup
            className={cn(
              "w-full max-w-md rounded-lg border border-border bg-surface text-ink shadow-lg",
              className,
            )}
          >
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <DialogPrimitive.Title className="text-base font-semibold text-balance text-ink">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                render={
                  <Button variant="ghost" size="icon" aria-label="Close dialog">
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                }
              />
            </div>
            <div className="p-5">{children}</div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
