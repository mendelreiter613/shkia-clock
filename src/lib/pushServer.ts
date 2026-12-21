import "server-only";
import { rpc } from "@/lib/supabaseServer";

// Sending happens inside Supabase (edge function shkia-send-reminders), where
// the push keys live. This server only adds and removes subscriptions.

export interface NewSubscription {
    endpoint: string;
    p256dh: string;
    auth: string;
    lat: number;
    lng: number;
    timeZone: string;
    locationName: string;
    minutesBefore: number;
}

export async function upsertSubscription(s: NewSubscription) {
    await rpc("shkia_upsert_subscription", {
        p_endpoint: s.endpoint,
        p_p256dh: s.p256dh,
        p_auth: s.auth,
        p_lat: s.lat,
        p_lng: s.lng,
        p_time_zone: s.timeZone,
        p_location_name: s.locationName,
        p_minutes_before: s.minutesBefore,
    });
}

export async function deleteSubscription(endpoint: string) {
    await rpc("shkia_delete_subscription", { p_endpoint: endpoint });
}

// Receipt from the service worker that a push was shown on the phone.
export async function markDelivered(id: number, token: string) {
    await rpc("shkia_mark_delivered", { p_id: id, p_token: token });
}

// Schedules a test reminder for this device about a minute from now; null if
// one was asked for too recently.
export async function requestTest(endpoint: string): Promise<string | null> {
    return rpc<string | null>("shkia_request_test", { p_endpoint: endpoint });
}

export async function deliveryStatus(endpoint: string): Promise<unknown> {
    return rpc("shkia_delivery_status", { p_endpoint: endpoint });
}
