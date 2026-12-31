import { useEffect, useRef } from "react";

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
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    if (!handlers.enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const current = handlersRef.current;
      const { key, shiftKey } = event;
      if (key === "j") {
        event.preventDefault();
        current.onNext?.();
      } else if (key === "k") {
        event.preventDefault();
        current.onPrev?.();
      } else if (key === "Enter" || key === "o") {
        if (
          event.target instanceof HTMLButtonElement ||
          event.target instanceof HTMLAnchorElement
        ) {
          return;
        }
        event.preventDefault();
        current.onOpen?.();
      } else if (key === "Escape" || key === "u") {
        current.onBack?.();
      } else if (key === "x") {
        event.preventDefault();
        current.onToggleSelect?.();
      } else if (key === "c") {
        event.preventDefault();
        current.onCompose?.();
      } else if (key === "r") {
        event.preventDefault();
        current.onReply?.();
      } else if (key === "a") {
        event.preventDefault();
        current.onReplyAll?.();
      } else if (key === "f") {
        event.preventDefault();
        current.onForward?.();
      } else if (key === "e") {
        event.preventDefault();
        current.onArchive?.();
      } else if (key === "#") {
        event.preventDefault();
        current.onTrash?.();
      } else if (key === "s") {
        event.preventDefault();
        current.onToggleStar?.();
      } else if (shiftKey && (key === "I" || key === "i")) {
        event.preventDefault();
        current.onMarkRead?.();
      } else if (shiftKey && (key === "U" || key === "u")) {
        event.preventDefault();
        current.onMarkUnread?.();
      } else if (key === "/") {
        event.preventDefault();
        current.onFocusSearch?.();
      } else if (key === "?") {
        event.preventDefault();
        current.onOpenHelp?.();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers.enabled]);
}
