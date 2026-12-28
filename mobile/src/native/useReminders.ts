import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { DEFAULT_PREFS, loadPrefs, locationKey, ReminderLocation, ReminderPrefs, savePrefs } from "@/lib/pushClient";
import { DeliveryVerdict, ReminderMinutes } from "@/lib/reminders";
import { ZmanimData } from "@/lib/zmanim";
import { track } from "@/lib/analytics";
import { askToNotify, canBeExact, canNotify, cancelReminders, openExactSettings, scheduleReminders, scheduleTest } from "./reminders";

const BLOCKED_MESSAGE = "Notifications are turned off for Shkia Trusher. Turn them on in your phone's settings under Apps, then try again.";
// Nothing here can tell whether a reminder came late, so never claim one did.
const NO_VERDICT: DeliveryVerdict = { kind: "unknown" };

// Reminders set on the phone itself, in place of src/hooks/useReminders.ts.
// "push" is what the website calls daily reminders; the app has only those.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same arguments as the website's version
export function useReminders(location: ReminderLocation, _zmanim: ZmanimData, _now: Date) {
    const [prefs, setPrefsState] = useState<ReminderPrefs>(DEFAULT_PREFS);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [exact, setExact] = useState(true);
    const [allowed, setAllowed] = useState(true);
    const [testAt, setTestAt] = useState<number | null>(null);

    useEffect(() => { setPrefsState(loadPrefs()); }, []);

    const setPrefs = useCallback((next: ReminderPrefs) => {
        setPrefsState(next);
        savePrefs(next);
    }, []);

    const on = prefs.mode !== "off";
    const { minutes } = prefs;
    const { lat, lng, name } = location;
    const spot = locationKey(location);

    // Write the phone's list again when the app opens or comes back, and when
    // the location or the minutes change. `lat` and `lng` can jitter by a few
    // metres, so follow the rounded spot instead.
    const latest = useRef({ lat, lng, name });
    latest.current = { lat, lng, name };
    const refresh = useCallback(async () => {
        setExact(await canBeExact());
        setAllowed(await canNotify());
        if (on) await scheduleReminders(latest.current, minutes);
    }, [on, minutes]);

    useEffect(() => {
        refresh().catch(() => {});
        const listener = App.addListener("resume", () => { refresh().catch(() => {}); });
        return () => { listener.then((l) => l.remove()); };
    }, [refresh, spot, name]);

    const run = useCallback(async (job: () => Promise<void>) => {
        setBusy(true);
        setError(null);
        try {
            await job();
        } catch (e) {
            setError(e instanceof Error && e.message === BLOCKED_MESSAGE ? e.message : "Something went wrong. Please try again.");
        } finally {
            setBusy(false);
        }
    }, []);

    const enablePush = () => run(async () => {
        if (!(await askToNotify())) throw new Error(BLOCKED_MESSAGE);
        await scheduleReminders(location, minutes);
        setAllowed(true);
        setPrefs({ mode: "push", minutes });
        track({ event: "reminder_on", mode: "push", minutes });
    });

    const disable = () => run(async () => {
        setPrefs({ mode: "off", minutes });
        await cancelReminders();
        track({ event: "reminder_off" });
    });

    // The effect above moves the reminders to the new time.
    const setMinutes = (next: ReminderMinutes) => setPrefs({ ...prefs, minutes: next });

    const sendTest = () => run(async () => {
        if (!(await askToNotify())) throw new Error(BLOCKED_MESSAGE);
        await scheduleTest();
        setTestAt(Date.now());
    });

    // Reminders are set again by the resume listener once the user comes back.
    const allowExact = () => run(async () => {
        await openExactSettings();
        await refresh();
    });

    return { prefs, busy, error, enablePush, disable, setMinutes, sendTest, testAt, exact, allowed, allowExact, verdict: NO_VERDICT };
}

export type RemindersState = ReturnType<typeof useReminders>;
