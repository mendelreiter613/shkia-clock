// Supabase Edge Function: sends the daily Shachris reminder pushes.
//
// Invoked every minute by the pg_cron job "shkia-shachris-reminders",
// which passes the cron_secret from public.shkia_settings as x-shkia-secret.
// Each run reminds everyone whose own shkia is now within their chosen lead
// time and who hasn't been reminded for that shkia yet, sends any test
// reminders that are due, and resends reminders the phone never confirmed.
//
// Every push carries a one-time receipt token that the service worker posts
// back when the phone shows it (public/sw.js), recorded in shkia_push_sends.
//
// The shkia and wording logic mirrors src/lib/zmanim.ts and
// src/lib/reminders.ts in the app. Keep them in step.

import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import webpush from "npm:web-push@3.6.7";
import { getZmanimJson, TimeZone } from "npm:kosher-zmanim@0.9.0";

// Same fix as src/lib/zmanim.ts: kosher-zmanim 0.9.0 flips the sign of the
// standard offset for daylight-saving zones, which pushed Sydney and New
// Zealand onto tomorrow's shkia so their reminders never came due.
function utcOffsetMs(timeZone: string, at: Date): number {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
            timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
            hour: "numeric", minute: "numeric", second: "numeric",
        }).formatToParts(at).map((p) => [p.type, p.value]),
    );
    const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return wallAsUtc - at.getTime();
}

TimeZone.getRawOffset = (timeZoneId: string): number => {
    const year = new Date().getUTCFullYear();
    return Math.min(
        utcOffsetMs(timeZoneId, new Date(Date.UTC(year, 0, 1))),
        utcOffsetMs(timeZoneId, new Date(Date.UTC(year, 6, 1))),
    );
};

interface SubscriptionRow {
    endpoint: string;
    p256dh: string;
    auth: string;
    lat: number;
    lng: number;
    time_zone: string;
    location_name: string;
    minutes_before: number;
    last_notified_shkia: string | null;
    test_due_at: string | null;
    last_delivered_at: string | null;
}

interface SendRow {
    endpoint: string;
    kind: "reminder" | "test";
    shkia: string | null;
    created_at: string;
    sent_at: string | null;
    delivered_at: string | null;
}

interface ZmanimResponse {
    BasicZmanim?: { Sunset?: string };
}

// A reminder the phone hasn't confirmed gets sent again this long after the
// last try, up to MAX_TRIES in all. Same notification tag on the phone, so a
// late original and its resend show as one notification, not two.
const RESEND_AFTER_MS = 3 * 60 * 1000;
const MAX_TRIES = 3;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
});

// Next shkia for a place: today's if it hasn't passed yet, else tomorrow's,
// with "today" taken in the place's own timezone.
function nextShkia(lat: number, lng: number, timeZone: string, now: Date): Date | null {
    const zonedNow = new Date(now.toLocaleString("en-US", { timeZone }));
    const base = { latitude: lat, longitude: lng, timeZoneId: timeZone };
    const today = (getZmanimJson({ ...base, date: zonedNow }) as ZmanimResponse).BasicZmanim?.Sunset;
    if (!today) return null;
    const shkia = new Date(today);
    if (now.getTime() <= shkia.getTime()) return shkia;

    const zonedTomorrow = new Date(zonedNow);
    zonedTomorrow.setDate(zonedTomorrow.getDate() + 1);
    const tomorrow = (getZmanimJson({ ...base, date: zonedTomorrow }) as ZmanimResponse).BasicZmanim?.Sunset;
    return tomorrow ? new Date(tomorrow) : null;
}

function isReminderDue(shkia: Date, now: Date, minutesBefore: number): boolean {
    const msLeft = shkia.getTime() - now.getTime();
    return msLeft > 0 && msLeft <= minutesBefore * 60 * 1000;
}

function reminderBody(shkia: Date, timeZone: string, locationName: string, now: Date): string {
    const at = shkia.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
    const minutesLeft = Math.max(1, Math.round((shkia.getTime() - now.getTime()) / 60000));
    return `Shkia in ${locationName} is at ${at}, ${minutesLeft} ${minutesLeft === 1 ? "minute" : "minutes"} from now.`;
}

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

type Outcome = "sent" | "removed" | "failed";

// Logs the push, sends it with its receipt token, and records what the push
// service said. A 404/410 means the browser dropped the subscription.
async function push(
    row: SubscriptionRow,
    kind: "reminder" | "test",
    shkia: Date | null,
    message: Record<string, unknown>,
    ttlSeconds: number,
): Promise<Outcome> {
    const token = crypto.randomUUID();
    const { data: logged, error } = await supabase.from("shkia_push_sends")
        .insert({ endpoint: row.endpoint, kind, shkia: shkia?.toISOString() ?? null, token })
        .select("id").single();
    if (error || !logged) {
        console.error("Logging push failed:", error?.message);
        return "failed";
    }
    try {
        const res = await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify({ ...message, kind, url: "/", receipt: { id: logged.id, token } }),
            {
                TTL: Math.max(60, ttlSeconds),
                // Normal priority lets Android hold the push until the phone wakes up.
                urgency: "high",
                // A resend replaces an earlier try still waiting at the push service.
                topic: kind,
            },
        );
        await supabase.from("shkia_push_sends")
            .update({ sent_at: new Date().toISOString(), push_status: res.statusCode })
            .eq("id", logged.id);
        return "sent";
    } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
            await supabase.from("shkia_push_subscriptions").delete().eq("endpoint", row.endpoint);
            return "removed";
        }
        await supabase.from("shkia_push_sends").update({ push_status: status ?? null }).eq("id", logged.id);
        console.error("Push send failed:", kind, status, e instanceof Error ? e.message : e);
        return "failed";
    }
}

Deno.serve(async (req) => {
    const { data: settingsRows, error: settingsError } = await supabase.from("shkia_settings").select("key, value");
    if (settingsError) return json({ error: "Could not load settings" }, 500);
    const settings = Object.fromEntries((settingsRows ?? []).map((r) => [r.key, r.value]));

    if (!settings.cron_secret || req.headers.get("x-shkia-secret") !== settings.cron_secret) {
        return json({ error: "Unauthorized" }, 401);
    }

    webpush.setVapidDetails(settings.vapid_subject, settings.vapid_public_key, settings.vapid_private_key);

    const now = new Date();
    // PostgREST caps responses at 1000 rows by default; page these if they grow past that.
    const [subs, recent] = await Promise.all([
        supabase.from("shkia_push_subscriptions").select("*"),
        supabase.from("shkia_push_sends").select("endpoint, kind, shkia, created_at, sent_at, delivered_at")
            .eq("kind", "reminder").gte("created_at", new Date(now.getTime() - 2 * 86400000).toISOString()),
    ]);
    if (subs.error || recent.error) return json({ error: "Could not load subscriptions" }, 500);

    const rows = (subs.data ?? []) as SubscriptionRow[];
    const sends = (recent.data ?? []) as SendRow[];
    const counts = { sent: 0, resent: 0, tests: 0, removed: 0, failed: 0 };
    const tally = (o: Outcome, key: "sent" | "resent" | "tests") => {
        if (o === "sent") counts[key]++;
        else counts[o]++;
    };

    await Promise.all(rows.map(async (row) => {
        if (row.test_due_at && new Date(row.test_due_at).getTime() <= now.getTime()) {
            await supabase.from("shkia_push_subscriptions").update({ test_due_at: null }).eq("endpoint", row.endpoint);
            const outcome = await push(row, "test", null, {
                title: "Test reminder",
                body: "Reminders reach this phone. You'll get the real one before shkia every day.",
            }, 10 * 60);
            tally(outcome, "tests");
            if (outcome === "removed") return;
        }

        const shkia = nextShkia(row.lat, row.lng, row.time_zone, now);
        if (!shkia || !isReminderDue(shkia, now, row.minutes_before)) return;

        const tries = sends.filter((s) =>
            s.endpoint === row.endpoint && s.shkia && new Date(s.shkia).getTime() === shkia.getTime());
        // Sent by the sender before receipts existed: leave it at that.
        const sentBeforeReceipts = tries.length === 0 && row.last_notified_shkia
            && new Date(row.last_notified_shkia).getTime() === shkia.getTime();
        if (sentBeforeReceipts) return;

        // Tries the push service accepted. One it turned away is retried on
        // the next run, a few times at most.
        const sent = tries.filter((s) => s.sent_at);
        if (sent.length === 0 && tries.length >= 5) return;
        let resend = false;
        if (sent.length > 0) {
            const delivered = sent.some((s) => s.delivered_at);
            const lastTry = Math.max(...sent.map((s) => new Date(s.created_at).getTime()));
            // Only phones that have sent a receipt before: an older service
            // worker never sends one, and would get every resend.
            resend = !delivered && !!row.last_delivered_at && sent.length < MAX_TRIES
                && now.getTime() - lastTry >= RESEND_AFTER_MS
                && shkia.getTime() - now.getTime() > 60 * 1000;
            if (!resend) return;
        }

        const outcome = await push(row, "reminder", shkia, {
            title: "Time to daven Shachris",
            body: reminderBody(shkia, row.time_zone, row.location_name, now),
            // Lets the phone reword the reminder by when it actually arrives (public/sw.js).
            shkia: shkia.toISOString(),
            timeZone: row.time_zone,
            locationName: row.location_name,
        }, Math.floor((shkia.getTime() - now.getTime()) / 1000));
        if (outcome === "sent" && !resend) {
            await supabase.from("shkia_push_subscriptions")
                .update({ last_notified_shkia: shkia.toISOString() })
                .eq("endpoint", row.endpoint);
        }
        tally(outcome, resend ? "resent" : "sent");
    }));

    // Keep a month of history.
    await supabase.from("shkia_push_sends").delete().lt("created_at", new Date(now.getTime() - 30 * 86400000).toISOString());

    return json({ checked: rows.length, ...counts });
});
