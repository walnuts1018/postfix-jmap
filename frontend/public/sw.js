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

      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (clients.some((client) => client.focused === true)) {
        return;
      }

      const accountId = typeof data.accountId === "string" ? data.accountId : "";
      const mailboxId = typeof data.mailboxId === "string" ? data.mailboxId : "";
      const emailId = typeof data.emailId === "string" ? data.emailId : "";
      const sender = typeof data.sender === "string" && data.sender ? data.sender : "walnuts-mail";
      const subject =
        typeof data.subject === "string" && data.subject ? data.subject : "(No subject)";

      const url =
        "/?account=" +
        encodeURIComponent(accountId) +
        "&mailbox=" +
        encodeURIComponent(mailboxId) +
        "&email=" +
        encodeURIComponent(emailId) +
        "&panel=detail";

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
      : "/";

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
