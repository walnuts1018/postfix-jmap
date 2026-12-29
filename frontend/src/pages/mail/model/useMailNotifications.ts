import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  getVapidPublicKey,
  queryEmails,
  registerPushSubscription,
  unregisterPushSubscription,
} from "#/shared/api";

export interface MailNotificationToast {
  emailId: string;
  sender: string;
  subject: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll("-", "+").replaceAll("_", "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    typeof Notification !== "undefined"
  );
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
  const [pushSupported] = useState<boolean>(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [toast, setToast] = useState<MailNotificationToast | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const knownIds = useRef<{ accountId: string; ids: Set<string> } | null>(null);
  const { data: inboxEmails } = useQuery({
    queryKey: ["mail-notifications", accountId, inboxMailboxId],
    queryFn: () => queryEmails(accountId, { inMailbox: inboxMailboxId! }, 50, 0),
    enabled: Boolean(accountId && inboxMailboxId),
  });

  useEffect(() => {
    if (!pushSupported) return;
    const controller = new AbortController();
    void navigator.serviceWorker
      .register("/sw.js")
      .then(async (registration) => {
        if (controller.signal.aborted) return;
        swRegistrationRef.current = registration;
        const existing = await registration.pushManager.getSubscription();
        if (!controller.signal.aborted) {
          setPushSubscribed(existing !== null);
        }
      })
      .catch(() => {
        // Service worker registration can fail in unsupported browsing contexts.
      });
    return () => {
      controller.abort();
    };
  }, [pushSupported]);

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
    if (document.visibilityState === "hidden" && permission === "granted" && !pushSubscribed) {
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
  }, [accountId, inboxEmails, onOpen, permission, pushSubscribed]);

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

  const enableNotifications = useCallback(async () => {
    if (typeof Notification === "undefined") return;
    setPushBusy(true);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted" || !pushSupported) return;

      const vapid = await getVapidPublicKey();
      if (!vapid.enabled || !vapid.publicKey) return;

      const registration =
        swRegistrationRef.current ?? (await navigator.serviceWorker.register("/sw.js"));
      swRegistrationRef.current = registration;

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
      const json = subscription.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys.auth) {
        await registerPushSubscription({
          endpoint: json.endpoint,
          keys: {
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
          },
        });
        setPushSubscribed(true);
      }
    } finally {
      setPushBusy(false);
    }
  }, [pushSupported]);

  const disableNotifications = useCallback(async () => {
    if (!pushSupported) return;
    setPushBusy(true);
    try {
      const registration = swRegistrationRef.current ?? (await navigator.serviceWorker.ready);
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe();
        await unregisterPushSubscription(existing.endpoint);
      }
      setPushSubscribed(false);
    } finally {
      setPushBusy(false);
    }
  }, [pushSupported]);

  const clearToast = useCallback(() => setToast(null), []);

  return {
    permission,
    pushSupported,
    pushSubscribed,
    pushBusy,
    enableNotifications,
    disableNotifications,
    toast,
    clearToast,
  };
}
