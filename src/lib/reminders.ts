// Shared by the in-tab reminder (browser) and the push sender (server), so
// both agree on which lead times exist and when a reminder is due.

export const REMINDER_MINUTES = [15, 30, 60] as const;
export type ReminderMinutes = (typeof REMINDER_MINUTES)[number];
export const DEFAULT_REMINDER_MINUTES: ReminderMinutes = 30;

export function isReminderMinutes(value: unknown): value is ReminderMinutes {
    return REMINDER_MINUTES.includes(value as ReminderMinutes);
}

// Due once we're inside the lead window and shkia hasn't passed yet. Callers
// remember which shkia they already notified for, so this firing on every
// check inside the window is fine.
export function isReminderDue(shkia: Date, now: Date, minutesBefore: number): boolean {
    const msLeft = shkia.getTime() - now.getTime();
    return msLeft > 0 && msLeft <= minutesBefore * 60 * 1000;
}

export function reminderTitle(): string {
    return "Time to daven Shachris";
}

// Says how long is actually left, not the chosen lead time: the page may be
// opened (or the scheduler may run) partway into the window.
export function reminderBody(shkia: Date, timeZone: string, locationName: string, now: Date): string {
    const at = shkia.toLocaleTimeString("en-US", { hour: "numeric", hour12: true, minute: "2-digit", timeZone });
    const minutesLeft = Math.max(1, Math.round((shkia.getTime() - now.getTime()) / 60000));
    return `Shkia in ${locationName} is at ${at}, ${minutesLeft} ${minutesLeft === 1 ? "minute" : "minutes"} from now.`;
}

// How the latest daily reminder fared on this device, from its delivery receipt.
export type DeliveryVerdict =
    | { kind: "ok"; at: Date }
    | { kind: "late"; at: Date; minutesLate: number }
    | { kind: "missed"; shkia: Date }
    | { kind: "unknown" };

// Arriving more than this long after it was sent counts as late.
const LATE_AFTER_MS = 2 * 60 * 1000;
// How long a reminder may still be in flight before we call it missed.
const MISSED_AFTER_MS = 10 * 60 * 1000;

export function reminderVerdict(
    reminder: { shkia: string; firstSentAt: string | null; deliveredAt: string | null } | null | undefined,
    // The phone has sent a receipt before. Without that, a missing receipt
    // may only mean its service worker is an older one that doesn't send them.
    phoneSendsReceipts: boolean,
    now: Date,
): DeliveryVerdict {
    if (!reminder?.firstSentAt) return { kind: "unknown" };
    const sent = new Date(reminder.firstSentAt).getTime();
    if (reminder.deliveredAt) {
        const at = new Date(reminder.deliveredAt);
        const lag = at.getTime() - sent;
        return lag > LATE_AFTER_MS ? { kind: "late", at, minutesLate: Math.round(lag / 60000) } : { kind: "ok", at };
    }
    const shkia = new Date(reminder.shkia);
    if (!phoneSendsReceipts) return { kind: "unknown" };
    if (now.getTime() - sent < MISSED_AFTER_MS && now.getTime() < shkia.getTime()) return { kind: "unknown" };
    return { kind: "missed", shkia };
}
