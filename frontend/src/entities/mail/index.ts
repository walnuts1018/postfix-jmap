import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { JMAPEmail } from "#/shared/api";

export const THREADS_QUERY_KEY = ["threads"] as const;
export const THREAD_DETAIL_QUERY_KEY = ["thread-detail"] as const;

export function buildReplyHeaders(email: Pick<JMAPEmail, "messageId" | "references">): {
  inReplyTo?: string[];
  references?: string[];
} {
  const messageIds = (email.messageId ?? []).filter((id) => id.trim().length > 0);
  const refsSet = new Set<string>();
  for (const id of email.references ?? []) {
    if (id.trim().length > 0) refsSet.add(id);
  }
  for (const id of messageIds) {
    refsSet.add(id);
  }
  const references = [...refsSet];
  return {
    ...(messageIds.length > 0 ? { inReplyTo: messageIds } : {}),
    ...(references.length > 0 ? { references } : {}),
  };
}

export function allInboxesQueryKey(filterKey: string) {
  return ["threads", "all", "inbox", filterKey] as const;
}

export function mailboxThreadsQueryKey(accountId: string, mailboxId: string, filterKey: string) {
  return ["threads", accountId, mailboxId, filterKey] as const;
}

export function searchThreadsQueryKey(scope: string, queryKey: string) {
  return ["threads", "search", scope, queryKey] as const;
}

export function threadMessagesQueryKey(accountId: string, threadId: string) {
  return ["thread-detail", accountId, threadId] as const;
}

/**
 * Connects to the BFF SSE proxy (/proxy/jmap/eventsource) and invalidates
 * relevant TanStack Query caches on StateChange events with exponential backoff.
 */
export function useJmapEventSource(enabled = true) {
  const queryClient = useQueryClient();
  const retryRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    let source: EventSource | null = null;
    let timer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      source = new EventSource("/proxy/jmap/eventsource?types=Email,Mailbox,Thread&ping=30");

      source.addEventListener("open", () => {
        retryRef.current = 0;
      });

      source.addEventListener("state", () => {
        void queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
        void queryClient.invalidateQueries({ queryKey: THREAD_DETAIL_QUERY_KEY });
      });

      source.addEventListener("error", () => {
        source?.close();
        source = null;
        if (disposed) return;
        const delay = Math.min(30_000, 1000 * 2 ** retryRef.current);
        retryRef.current += 1;
        timer = window.setTimeout(connect, delay);
      });
    };

    connect();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void queryClient.invalidateQueries({ queryKey: THREADS_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["mailboxes"] });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      disposed = true;
      source?.close();
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [enabled, queryClient]);
}
