import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "#/shared/lib";

import { Button } from "./Button.tsx";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, title, children, className }: DialogProps) {
  const { t } = useTranslation();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-40 overscroll-contain bg-ink/35 transition-opacity duration-150" />
        <DialogPrimitive.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain p-4">
          <DialogPrimitive.Popup
            className={cn(
              "w-full max-w-md overflow-hidden rounded-xl bg-surface text-ink shadow-xl",
              className,
            )}
          >
            <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3.5">
              <DialogPrimitive.Title className="text-base font-semibold text-balance text-ink">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                render={
                  <Button variant="ghost" size="icon" aria-label={t("common.close")}>
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                }
              />
            </div>
            <div className="max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain p-5">
              {children}
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
