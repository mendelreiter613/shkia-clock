"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Send } from "lucide-react";
import { DeviceSupport } from "@/lib/pushClient";
import { RemindersState } from "@/hooks/useReminders";

// A test still on its way after this long has been held back or dropped.
const TEST_GIVE_UP_MS = 3 * 60 * 1000;
// A test that took longer than this to show up was held back by the phone.
const TEST_SLOW_MS = 30 * 1000;

function clock(iso: string | Date): string {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", hour12: true, minute: "2-digit" });
}

// Shows whether daily reminders really reach this phone, lets the user send a
// test, and explains how to stop the phone from holding reminders back.
export default function DeliveryCheck({ reminders, platform }: {
    reminders: RemindersState; platform: DeviceSupport["platform"];
}) {
    const { delivery, verdict, busy, sendTest, refreshDelivery } = reminders;
    const [now, setNow] = useState(() => Date.now());
    const [showHelp, setShowHelp] = useState(false);

    const test = delivery?.test;
    const testSentAt = test?.sentAt ? new Date(test.sentAt).getTime() : null;
    const testDeliveredAt = test?.deliveredAt ? new Date(test.deliveredAt).getTime() : null;
    const testWaiting = !!delivery?.testDueAt
        || (testSentAt !== null && testDeliveredAt === null && now - testSentAt < TEST_GIVE_UP_MS);

    // While a test is on its way, keep checking for its receipt.
    useEffect(() => {
        if (!testWaiting) return;
        const id = setInterval(() => { setNow(Date.now()); refreshDelivery(); }, 5000);
        return () => clearInterval(id);
    }, [testWaiting, refreshDelivery]);

    let testLine: React.ReactNode = null;
    let testProblem = false;
    if (delivery?.testDueAt) {
        testLine = <Line icon="wait">Test coming in a minute or two. Lock your phone now and wait for it.</Line>;
    } else if (testSentAt !== null && testDeliveredAt !== null) {
        const seconds = Math.max(0, Math.round((testDeliveredAt - testSentAt) / 1000));
        testProblem = testDeliveredAt - testSentAt > TEST_SLOW_MS;
        testLine = testProblem
            ? <Line icon="warn">The test reached this phone {Math.max(1, Math.round(seconds / 60))} min after it was sent. Your phone is holding notifications back.</Line>
            : <Line icon="ok">The test reached this phone {seconds} {seconds === 1 ? "second" : "seconds"} after it was sent.</Line>;
    } else if (testSentAt !== null && testWaiting) {
        testLine = <Line icon="wait">Test sent. Waiting for it to show up on this phone…</Line>;
    } else if (testSentAt !== null) {
        testProblem = true;
        testLine = <Line icon="warn">The test never showed up on this phone. Your phone is blocking notifications from the app.</Line>;
    }

    const reminderProblem = verdict.kind === "late" || verdict.kind === "missed";
    const helpOpen = showHelp || reminderProblem || testProblem;

    return (
        <div className="mb-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm space-y-3">
            {verdict.kind === "ok" && (
                <Line icon="ok">Your last reminder reached this phone on time, at {clock(verdict.at)}.</Line>
            )}
            {verdict.kind === "late" && (
                <Line icon="warn">Your last reminder reached this phone {verdict.minutesLate} min late, at {clock(verdict.at)}.</Line>
            )}
            {verdict.kind === "missed" && (
                <Line icon="warn">Your last reminder, for shkia at {clock(verdict.shkia)}, never showed up on this phone.</Line>
            )}
            {verdict.kind === "unknown" && !testLine && (
                <p className="text-white/60">Send a test to make sure reminders get through to this phone.</p>
            )}
            {testLine}

            <button
                onClick={() => { setNow(Date.now()); sendTest(); }}
                disabled={busy || testWaiting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-white/10 hover:bg-white/15 disabled:opacity-50 transition-colors"
            >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Send a test reminder
            </button>

            {helpOpen ? (
                <FixSteps platform={platform} />
            ) : (
                <button onClick={() => setShowHelp(true)} className="block text-white/60 underline underline-offset-4 hover:text-white">
                    Reminders late or not coming?
                </button>
            )}
        </div>
    );
}

function Line({ icon, children }: { icon: "ok" | "warn" | "wait"; children: React.ReactNode }) {
    return (
        <p className={`flex gap-2 ${icon === "ok" ? "text-emerald-300" : icon === "warn" ? "text-amber-300" : "text-white/70"}`}>
            {icon === "ok" ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                : icon === "warn" ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                : <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin" />}
            <span>{children}</span>
        </p>
    );
}

function FixSteps({ platform }: { platform: DeviceSupport["platform"] }) {
    const steps =
        platform === "android" ? [
            <>Open <b>Settings → Apps → Chrome → Battery</b> and choose <b>Unrestricted</b>.</>,
            <>On a Samsung, also open <b>Settings → Battery → Background usage limits</b>: take Chrome out of <b>Sleeping apps</b> and <b>Deep sleeping apps</b>, and turn off <b>Put unused apps to sleep</b>.</>,
            <>Open <b>Settings → Apps → Chrome → Notifications</b> and make sure they&apos;re on, including for Shkia Trusher.</>,
            <>Don&apos;t force-stop Chrome. A stopped Chrome can&apos;t receive reminders until you open it again.</>,
        ]
        : platform === "ios" ? [
            <>Open <b>Settings → Notifications → Shkia Trusher</b> and make sure <b>Allow Notifications</b> is on.</>,
            <>Check that a <b>Focus</b> mode or <b>Do Not Disturb</b> isn&apos;t holding them back.</>,
            <><b>Low Power Mode</b> can delay notifications. Turn it off around shkia.</>,
        ]
        : [
            <>Allow notifications for <b>www.shkiatrusher.com</b> in your browser&apos;s site settings and in your computer&apos;s notification settings.</>,
            <>Your browser has to be running to get reminders. Let it run in the background after you close its windows.</>,
        ];
    return (
        <div className="space-y-2 text-white/80">
            <p className="font-semibold text-white">To get reminders on time:</p>
            {steps.map((step, i) => (
                <p key={i} className="flex gap-2.5">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-white/10 text-xs flex items-center justify-center font-semibold">{i + 1}</span>
                    <span>{step}</span>
                </p>
            ))}
            <p className="text-white/60">Then send another test.</p>
        </div>
    );
}
