import { useCallback, useEffect, useRef, useState } from "react";

import {
  getVapidPublicKey,
  registerPushSubscription,
  unregisterPushSubscription,
} from "#/shared/api";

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

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification === "undefined" ? "default" : Notification.permission,
  );
  const [pushSupported] = useState<boolean>(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const swRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (!pushSupported) return;
    const controller = new AbortController();
    void navigator.serviceWorker
      .register("/sw.js")
      .then(async (registration) => {
        if (controller.signal.aborted) return;
        swRef.current = registration;
        const existing = await registration.pushManager.getSubscription();
        if (!controller.signal.aborted) {
          setPushSubscribed(existing !== null);
        }
      })
      .catch(() => {
        // ignore SW registration failure in unsupported contexts
      });
    return () => controller.abort();
  }, [pushSupported]);

  const enable = useCallback(async () => {
    if (!pushSupported) return;
    setBusy(true);
    setError(null);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== "granted") return;

      const vapid = await getVapidPublicKey();
      if (!vapid.enabled || !vapid.publicKey) {
        setError("Web Push is not configured on the server.");
        return;
      }

      const registration = swRef.current ?? (await navigator.serviceWorker.register("/sw.js"));
      swRef.current = registration;

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.publicKey),
      });
      const json = subscription.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys.auth) {
        await registerPushSubscription({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        });
        setPushSubscribed(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to enable notifications");
    } finally {
      setBusy(false);
    }
  }, [pushSupported]);

  const disable = useCallback(async () => {
    if (!pushSupported) return;
    setBusy(true);
    setError(null);
    try {
      const registration = swRef.current ?? (await navigator.serviceWorker.ready);
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe();
        await unregisterPushSubscription(existing.endpoint);
      }
      setPushSubscribed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disable notifications");
    } finally {
      setBusy(false);
    }
  }, [pushSupported]);

  return { permission, pushSupported, pushSubscribed, busy, error, enable, disable };
}
