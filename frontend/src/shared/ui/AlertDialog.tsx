import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import { type ReactNode } from "react";

import { cn } from "#/shared/lib";

export interface AlertDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function AlertDialog({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: AlertDialogProps) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-40 overscroll-contain bg-ink/35 transition-opacity duration-150" />
        <AlertDialogPrimitive.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain p-4">
          <AlertDialogPrimitive.Popup
            className={cn(
              "w-full max-w-md space-y-4 rounded-xl bg-surface p-6 text-ink shadow-xl",
              className,
            )}
          >
            <div className="space-y-1.5">
              <AlertDialogPrimitive.Title className="text-base font-semibold text-balance text-ink">
                {title}
              </AlertDialogPrimitive.Title>
              {description ? (
                <AlertDialogPrimitive.Description className="text-sm leading-relaxed text-pretty text-ink-muted">
                  {description}
                </AlertDialogPrimitive.Description>
              ) : null}
            </div>
            {children}
          </AlertDialogPrimitive.Popup>
        </AlertDialogPrimitive.Viewport>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
