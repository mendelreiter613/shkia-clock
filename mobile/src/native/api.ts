import { CapacitorHttp } from "@capacitor/core";

export const SITE = "https://www.shkiatrusher.com";

// Requests go through the phone rather than the page, since the website only
// answers its own pages.
export async function siteRequest(path: string, init?: { method?: string; body?: string; timeout?: number }) {
    const timeout = init?.timeout ?? 10_000;
    return CapacitorHttp.request({
        url: path.startsWith("/") ? SITE + path : path,
        method: init?.method ?? "GET",
        headers: { "Content-Type": "application/json", "User-Agent": navigator.userAgent },
        data: init?.body === undefined ? undefined : JSON.parse(init.body),
        connectTimeout: timeout,
        readTimeout: timeout,
    });
}

// Makes the website's own calls ("/api/stats", "/api/track") work from inside
// the app, and marks its visits as coming from the installed app.
export function routeSiteCalls(options: { track: boolean }) {
    const pageFetch = window.fetch.bind(window);

    window.fetch = async (input, init) => {
        const path = typeof input === "string" ? input : null;
        if (!path?.startsWith("/api/")) return pageFetch(input, init);
        const res = await siteRequest(path, { method: init?.method, body: typeof init?.body === "string" ? init.body : undefined });
        const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data ?? null);
        return new Response(res.status === 204 ? null : body, { status: res.status, headers: { "Content-Type": "application/json" } });
    };

    navigator.sendBeacon = (_url, data) => {
        if (!options.track || !(data instanceof Blob)) return true;
        data.text().then((text) => {
            const event = JSON.parse(text);
            if (event.event === "visit") Object.assign(event, { installed: true, referrer: "com.shkiatrusher.app" });
            return siteRequest("/api/track", { method: "POST", body: JSON.stringify(event) });
        }).catch(() => { /* offline: this one isn't counted */ });
        return true;
    };
}
