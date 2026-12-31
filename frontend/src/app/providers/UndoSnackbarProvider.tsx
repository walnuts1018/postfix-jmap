import { SnackbarHost, useSnackbarHostState } from "@kyralabs/m3exp-web/react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

export interface UndoActionOptions {
  message: string;
  durationMs?: number;
  /** Runs immediately to update UI optimistically (or synchronously before queueing). */
  onOptimistic?: () => void;
  /** Runs if the user clicks Undo within the timeout window. */
  onUndo: () => void;
  /** Runs after timeout expires or page unloads (flushed immediately). */
  onCommit: () => Promise<void> | void;
}

interface PendingCommit {
  id: number;
  timer: number;
  onCommit: () => Promise<void> | void;
}

interface UndoSnackbarContextValue {
  showMessage: (message: string) => void;
  scheduleUndoableAction: (options: UndoActionOptions) => void;
}

const UndoSnackbarContext = createContext<UndoSnackbarContextValue | null>(null);

const emptySubscribe = () => () => {};

export function UndoSnackbarProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const hostState = useSnackbarHostState();
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const pendingRef = useRef<Map<number, PendingCommit>>(new Map());
  const nextIdRef = useRef(1);

  const flushCommit = useCallback(
    (id: number) => {
      const entry = pendingRef.current.get(id);
      if (!entry) return;
      window.clearTimeout(entry.timer);
      pendingRef.current.delete(id);
      void Promise.resolve(entry.onCommit()).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Operation failed";
        void hostState.showSnackbar({ message: msg, duration: "short" });
      });
    },
    [hostState],
  );

  const flushAll = useCallback(() => {
    const ids = [...pendingRef.current.keys()];
    for (const id of ids) {
      flushCommit(id);
    }
  }, [flushCommit]);

  useEffect(() => {
    const handleUnload = () => flushAll();
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushAll();
      }
    };
    window.addEventListener("beforeunload", handleUnload);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      document.removeEventListener("visibilitychange", handleVisibility);
      flushAll();
    };
  }, [flushAll]);

  const showMessage = useCallback(
    (message: string) => {
      void hostState.showSnackbar({
        message,
        duration: "short",
        withDismissAction: true,
      });
    },
    [hostState],
  );

  const scheduleUndoableAction = useCallback(
    (options: UndoActionOptions) => {
      // Flush prior pending commits before taking the next optimistic snapshot so
      // an undo on a later action cannot revert an earlier committed change.
      flushAll();

      const durationMs = options.durationMs ?? 5000;
      options.onOptimistic?.();

      const id = nextIdRef.current;
      nextIdRef.current += 1;

      const timer = window.setTimeout(() => {
        flushCommit(id);
      }, durationMs);

      pendingRef.current.set(id, { id, timer, onCommit: options.onCommit });

      void hostState
        .showSnackbar({
          message: options.message,
          actionLabel: t("common.undo"),
          duration: "short",
          withDismissAction: true,
        })
        .then((result) => {
          const entry = pendingRef.current.get(id);
          if (!entry) return;
          if (result === "action-performed") {
            window.clearTimeout(entry.timer);
            pendingRef.current.delete(id);
            options.onUndo();
          } else {
            flushCommit(id);
          }
        });
    },
    [flushAll, flushCommit, hostState, t],
  );

  const value = useMemo<UndoSnackbarContextValue>(
    () => ({ showMessage, scheduleUndoableAction }),
    [showMessage, scheduleUndoableAction],
  );

  return (
    <UndoSnackbarContext.Provider value={value}>
      {children}
      {isClient ? <SnackbarHost hostState={hostState} dismissLabel={t("common.dismiss")} /> : null}
    </UndoSnackbarContext.Provider>
  );
}

export function useUndoSnackbar(): UndoSnackbarContextValue {
  const ctx = useContext(UndoSnackbarContext);
  if (!ctx) {
    throw new Error("useUndoSnackbar must be used within UndoSnackbarProvider");
  }
  return ctx;
}
