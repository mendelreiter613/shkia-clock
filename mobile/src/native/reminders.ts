import { LocalNotifications } from "@capacitor/local-notifications";
import tz from "tz-lookup";
import { ReminderLocation } from "@/lib/pushClient";
import { reminderBody, reminderTitle } from "@/lib/reminders";
import { getUpcomingShkias } from "@/lib/zmanim";

// The phone keeps its own list of reminders, one per day, worked out ahead of
// time for the current location. They fire with the app closed and with no
// internet. Every opening of the app writes the list again from today, so it
// only runs out if the app isn't opened for this long.
const DAYS_AHEAD = 60;

const CHANNEL = "shachris-reminder";
const TEST_ID = 1;
const TEST_DELAY_MS = 60_000;

export async function setUpChannel() {
    await LocalNotifications.createChannel({
        id: CHANNEL,
        name: "Shachris reminder",
        description: "Before shkia every day",
        importance: 5,
        visibility: 1,
        vibration: true,
    });
}

export async function askToNotify(): Promise<boolean> {
    let { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted") ({ display } = await LocalNotifications.requestPermissions());
    return display === "granted";
}

export async function canNotify(): Promise<boolean> {
    return (await LocalNotifications.checkPermissions()).display === "granted";
}

// Android lets an app fire at an exact minute only if the user allows "Alarms
// & reminders". Without it a reminder can come up to an hour late.
export async function canBeExact(): Promise<boolean> {
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === "granted";
}

export async function openExactSettings() {
    await LocalNotifications.changeExactNotificationSetting();
}

function bodyFor(shkia: Date, timeZone: string, name: string, at: Date, exact: boolean): string {
    if (exact) return reminderBody(shkia, timeZone, name, at);
    // It may show up late, so don't promise how long is left.
    const time = shkia.toLocaleTimeString("en-US", { hour: "numeric", hour12: true, minute: "2-digit", timeZone });
    return `Shkia in ${name} is at ${time}.`;
}

// One change to the list at a time, in order, so that turning reminders off
// can't be undone by a slower change that started before it.
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job, job);
    queue = run.catch(() => {});
    return run;
}

async function clearDaily(keep: ReadonlySet<number> = new Set()) {
    const { notifications } = await LocalNotifications.getPending();
    const stale = notifications.filter((n) => n.id !== TEST_ID && !keep.has(n.id)).map(({ id }) => ({ id }));
    if (stale.length > 0) await LocalNotifications.cancel({ notifications: stale });
}

export function cancelReminders(): Promise<void> {
    return inOrder(() => clearDaily());
}

export function scheduleReminders(location: ReminderLocation, minutes: number): Promise<void> {
    return inOrder(async () => {
        const now = new Date();
        const timeZone = tz(location.lat, location.lng);
        const exact = await canBeExact();
        const notifications = getUpcomingShkias(location.lat, location.lng, timeZone, DAYS_AHEAD, now)
            .map((shkia) => ({ shkia, at: new Date(shkia.getTime() - minutes * 60_000) }))
            .filter(({ at }) => at > now)
            .map(({ shkia, at }) => ({
                // The date, so each day's reminder has one fixed id.
                id: Number(shkia.toLocaleDateString("en-CA", { timeZone }).replaceAll("-", "")),
                title: reminderTitle(),
                body: bodyFor(shkia, timeZone, location.name, at, exact),
                channelId: CHANNEL,
                schedule: { at, allowWhileIdle: true },
                isExactNotification: exact,
            }));
        await setUpChannel();
        // Setting a day again replaces it, so clear only what's left over, and
        // last: closing the app halfway then never leaves days without one.
        if (notifications.length > 0) await LocalNotifications.schedule({ notifications });
        await clearDaily(new Set(notifications.map((n) => n.id)));
    });
}

export async function scheduleTest(): Promise<void> {
    const exact = await canBeExact();
    await setUpChannel();
    await LocalNotifications.schedule({
        notifications: [{
            id: TEST_ID,
            title: "Test reminder",
            body: "Reminders work on this phone. You'll get the real one before shkia every day.",
            channelId: CHANNEL,
            schedule: { at: new Date(Date.now() + TEST_DELAY_MS), allowWhileIdle: true },
            isExactNotification: exact,
        }],
    });
}
