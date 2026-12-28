import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { queryEmails } from "#/shared/api";

export interface MailNotificationToast {
  emailId: string;
  sender: string;
  subject: string;
}

export function useMailNotifications(
  accountId: string,
  inboxMailboxId: string | null,
  totalUnread: number,
  onOpen: (emailId: string) => void,
) {
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification === "undefined" ? "denied" : Notification.permission,
  );
  const [toast, setToast] = useState<MailNotificationToast | null>(null);
  const knownIds = useRef<{ accountId: string; ids: Set<string> } | null>(null);
  const { data: inboxEmails } = useQuery({
    queryKey: ["mail-notifications", accountId, inboxMailboxId],
    queryFn: () => queryEmails(accountId, { inMailbox: inboxMailboxId! }, 50, 0),
    enabled: Boolean(accountId && inboxMailboxId),
  });

  useEffect(() => {
    if (!accountId || !inboxEmails) return;
    const nextIds = new Set(inboxEmails.map((email) => email.id));
    if (knownIds.current?.accountId !== accountId) {
      knownIds.current = { accountId, ids: nextIds };
      return;
    }
    const previousIds = knownIds.current.ids;
    knownIds.current.ids = nextIds;
    const arrived = inboxEmails.filter(
      (email) => !previousIds.has(email.id) && !email.keywords["$seen"],
    );
    if (arrived.length === 0) return;
    const newest = arrived[0];
    if (!newest) return;
    if (document.visibilityState === "hidden" && permission === "granted") {
      const notification = new Notification(newest.from[0]?.name || newest.from[0]?.email || "", {
        body: newest.subject,
        tag: newest.id,
      });
      notification.onclick = () => {
        window.focus();
        onOpen(newest.id);
        notification.close();
      };
    } else if (document.visibilityState === "visible") {
      // A new email arrives through the query cache and its toast outlives that cache update.
      // oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state
      setToast({
        emailId: newest.id,
        sender: newest.from[0]?.name || newest.from[0]?.email || "",
        subject: newest.subject,
      });
    }
  }, [accountId, inboxEmails, onOpen, permission]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const badgeNavigator = navigator;
    try {
      if (totalUnread > 0 && typeof badgeNavigator.setAppBadge === "function") {
        void badgeNavigator.setAppBadge(totalUnread).catch(() => {});
      } else if (totalUnread === 0 && typeof badgeNavigator.clearAppBadge === "function") {
        void badgeNavigator.clearAppBadge().catch(() => {});
      }
    } catch {
      // Badge support can be unavailable or rejected by the browser.
    }
  }, [totalUnread]);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    const nextPermission = await Notification.requestPermission();
    setPermission(nextPermission);
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  return { permission, requestPermission, toast, clearToast };
}
