// Service worker: receives daily Shachris reminder pushes and shows them, and
// lets the in-tab reminder show notifications on Android (which requires a
// service worker). No offline caching on purpose; the app needs live times.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch {
        data = { body: event.data ? event.data.text() : "" };
    }
    let title = data.title || "Time to daven Shachris";
    let body = data.body || "Shkia is coming up soon.";
    // The phone can hold a push back while it sleeps, so word a reminder by
    // when it actually shows up: the real minutes left, or that shkia passed.
    const shkia = data.kind !== "test" && data.shkia ? new Date(data.shkia) : null;
    if (shkia && !isNaN(shkia.getTime())) {
        let at = "";
        try {
            at = shkia.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: data.timeZone });
        } catch {
            at = shkia.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
        }
        const place = data.locationName || "your location";
        const minutesLeft = Math.round((shkia.getTime() - Date.now()) / 60000);
        if (Date.now() >= shkia.getTime()) {
            title = "Shkia has passed";
            body = `This reminder came late: shkia in ${place} was at ${at}.`;
        } else {
            const m = Math.max(1, minutesLeft);
            body = `Shkia in ${place} is at ${at}, ${m} ${m === 1 ? "minute" : "minutes"} from now.`;
        }
    }
    // Tell the server the phone really showed it, so it knows whether reminders
    // get through to this device and can resend one that didn't.
    const receipt = data.receipt
        ? fetch("/api/reminders/delivered", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data.receipt),
        }).catch(() => {})
        : Promise.resolve();
    event.waitUntil(Promise.all([
        self.registration.showNotification(title, {
            body,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            tag: data.kind === "test" ? "shkia-test" : "shkia-reminder",
            data: { url: data.url || "/" },
        }),
        receipt,
    ]));
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || "/";
    event.waitUntil(
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
            const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
            return open ? open.focus() : self.clients.openWindow(url);
        })
    );
});
