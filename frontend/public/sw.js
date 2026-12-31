self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      if (event.data) {
        try {
          data = event.data.json();
        } catch {
          data = {};
        }
      }

      const unread =
        typeof data.unread === "number"
          ? data.unread
          : typeof data.unreadCount === "number"
            ? data.unreadCount
            : null;
      if (unread !== null) {
        try {
          if (unread > 0 && typeof self.navigator.setAppBadge === "function") {
            await self.navigator.setAppBadge(unread);
          } else if (unread === 0 && typeof self.navigator.clearAppBadge === "function") {
            await self.navigator.clearAppBadge();
          }
        } catch {
          // Badging API is optional and may be unsupported or blocked in the browser context.
        }
      }

      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (clients.some((client) => client.focused === true)) {
        return;
      }

      const accountId = typeof data.accountId === "string" ? data.accountId : "";
      const mailboxId = typeof data.mailboxId === "string" ? data.mailboxId : "";
      const threadId = typeof data.threadId === "string" ? data.threadId : "";
      const emailId = typeof data.emailId === "string" ? data.emailId : "";
      const sender = typeof data.sender === "string" && data.sender ? data.sender : "walnuts-mail";
      const subject =
        typeof data.subject === "string" && data.subject ? data.subject : "(No subject)";

      const targetId = threadId || emailId;
      const url =
        accountId && mailboxId && targetId
          ? `/mail/${encodeURIComponent(accountId)}/${encodeURIComponent(mailboxId)}/${encodeURIComponent(targetId)}`
          : "/mail/all/inbox";

      await self.registration.showNotification(sender, {
        body: subject,
        tag: emailId || undefined,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/mail/all/inbox";

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if ("navigate" in client && "focus" in client) {
          await client.navigate(targetUrl);
          await client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});
