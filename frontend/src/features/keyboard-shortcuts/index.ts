import { useEffect } from "react";

export { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog.tsx";

export interface MailShortcutHandlers {
  enabled: boolean;
  onNext?: () => void;
  onPrev?: () => void;
  onOpen?: () => void;
  onBack?: () => void;
  onToggleSelect?: () => void;
  onCompose?: () => void;
  onReply?: () => void;
  onReplyAll?: () => void;
  onForward?: () => void;
  onArchive?: () => void;
  onTrash?: () => void;
  onToggleStar?: () => void;
  onMarkRead?: () => void;
  onMarkUnread?: () => void;
  onFocusSearch?: () => void;
  onOpenHelp?: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  if (target.closest("[contenteditable='true']")) return true;
  return false;
}

export function useMailKeyboardShortcuts(handlers: MailShortcutHandlers) {
  useEffect(() => {
    if (!handlers.enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const { key, shiftKey } = event;
      if (key === "j") {
        event.preventDefault();
        handlers.onNext?.();
      } else if (key === "k") {
        event.preventDefault();
        handlers.onPrev?.();
      } else if (key === "Enter" || key === "o") {
        if (
          event.target instanceof HTMLButtonElement ||
          event.target instanceof HTMLAnchorElement
        ) {
          return;
        }
        event.preventDefault();
        handlers.onOpen?.();
      } else if (key === "Escape" || key === "u") {
        handlers.onBack?.();
      } else if (key === "x") {
        event.preventDefault();
        handlers.onToggleSelect?.();
      } else if (key === "c") {
        event.preventDefault();
        handlers.onCompose?.();
      } else if (key === "r") {
        event.preventDefault();
        handlers.onReply?.();
      } else if (key === "a") {
        event.preventDefault();
        handlers.onReplyAll?.();
      } else if (key === "f") {
        event.preventDefault();
        handlers.onForward?.();
      } else if (key === "e") {
        event.preventDefault();
        handlers.onArchive?.();
      } else if (key === "#") {
        event.preventDefault();
        handlers.onTrash?.();
      } else if (key === "s") {
        event.preventDefault();
        handlers.onToggleStar?.();
      } else if (shiftKey && (key === "I" || key === "i")) {
        event.preventDefault();
        handlers.onMarkRead?.();
      } else if (shiftKey && (key === "U" || key === "u")) {
        event.preventDefault();
        handlers.onMarkUnread?.();
      } else if (key === "/") {
        event.preventDefault();
        handlers.onFocusSearch?.();
      } else if (key === "?") {
        event.preventDefault();
        handlers.onOpenHelp?.();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
