import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Bell, CheckCircle2, Loader2, Send, X } from "lucide-react";
import { REMINDER_MINUTES } from "@/lib/reminders";
import { RemindersState } from "./useReminders";

// The app's reminder settings, in place of src/components/ReminderPanel.tsx,
// which is mostly about browsers and installing.
export default function ReminderPanel({ reminders, locationName, onClose }: {
    reminders: RemindersState; locationName: string; onClose: () => void;
}) {
    const { prefs, busy, error, enablePush, disable, setMinutes, sendTest, testAt, exact, allowed, allowExact } = reminders;
    const [showHelp, setShowHelp] = useState(false);
    const on = prefs.mode !== "off";

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={onClose}
        >
            <motion.div
                initial={{ y: 30, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 30, opacity: 0 }}
                transition={{ duration: 0.25, ease: "easeOut" }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="reminder-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-slate-900/95 border border-white/10 shadow-2xl p-6 text-white"
            >
                <div className="flex items-center justify-between mb-5">
                    <div className="flex items-center gap-3">
                        <div className="p-2 rounded-xl bg-blue-500/15">
                            <Bell className="w-5 h-5 text-blue-300" />
                        </div>
                        <h2 id="reminder-title" className="text-lg font-semibold">Shachris reminder</h2>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10 transition-colors" aria-label="Close">
                        <X className="w-5 h-5 text-white/60" />
                    </button>
                </div>

                <button
                    role="switch"
                    aria-checked={on}
                    disabled={busy}
                    onClick={on ? disable : enablePush}
                    className={`w-full flex items-center gap-4 rounded-2xl border p-4 mb-5 text-left transition-colors ${on ? "border-blue-400/50 bg-blue-500/10" : "border-white/10 bg-white/[0.03]"}`}
                >
                    <span className="flex-1">
                        <span className="block font-semibold">Remind me every day</span>
                        <span className="block text-sm text-white/55 mt-0.5">Works with the app closed and without internet.</span>
                    </span>
                    {busy && <Loader2 className="w-4 h-4 animate-spin text-white/60" />}
                    <span className={`shrink-0 w-12 h-7 rounded-full p-0.5 transition-colors ${on ? "bg-emerald-500" : "bg-white/20"}`}>
                        <span className={`block w-6 h-6 rounded-full bg-white transition-transform ${on ? "translate-x-5" : ""}`} />
                    </span>
                </button>

                <p className="text-sm text-white/60 mb-3">How long before shkia in {locationName}:</p>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Minutes before shkia">
                    {REMINDER_MINUTES.map((m) => (
                        <button
                            key={m}
                            role="radio"
                            aria-checked={prefs.minutes === m}
                            disabled={busy}
                            onClick={() => setMinutes(m)}
                            className={`py-2.5 rounded-xl text-sm font-semibold border transition-colors ${prefs.minutes === m
                                ? "bg-blue-500/20 border-blue-400/50 text-white"
                                : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10"
                                }`}
                        >
                            {m} min
                        </button>
                    ))}
                </div>

                {on && !allowed && (
                    <Warning>Notifications are turned off for Shkia Trusher, so reminders can&apos;t show. Turn them on in <b>Settings → Apps → Shkia Trusher → Notifications</b>.</Warning>
                )}

                {on && allowed && !exact && (
                    <Warning>
                        One more step: without <b>Alarms &amp; reminders</b>, your phone can hold a reminder back for up to an hour, even past shkia. Allow it to get reminders on the minute.
                        <button
                            onClick={allowExact}
                            disabled={busy}
                            className="mt-3 block px-4 py-2 rounded-xl text-sm font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-60 transition-colors"
                        >
                            Allow
                        </button>
                    </Warning>
                )}

                {on && allowed && (
                    <div className="mt-5 text-sm space-y-3">
                        <button
                            onClick={sendTest}
                            disabled={busy}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl font-semibold bg-white/10 hover:bg-white/15 disabled:opacity-50 transition-colors"
                        >
                            <Send className="w-4 h-4" /> Send a test reminder
                        </button>
                        {testAt !== null && (
                            <p className="flex gap-2 text-emerald-300">
                                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                                <span>It will come in 1 minute. Lock your phone now and wait for it.</span>
                            </p>
                        )}
                        {showHelp ? <FixSteps /> : (
                            <button onClick={() => setShowHelp(true)} className="block text-white/60 underline underline-offset-4 hover:text-white">
                                Reminders late or not coming?
                            </button>
                        )}
                    </div>
                )}

                {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
            </motion.div>
        </motion.div>
    );
}

function Warning({ children }: { children: React.ReactNode }) {
    return (
        <div className="mt-5 flex gap-2.5 rounded-2xl border border-amber-300/40 bg-amber-400/10 p-4 text-sm text-amber-100">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-300" />
            <div>{children}</div>
        </div>
    );
}

function FixSteps() {
    const steps = [
        <>Open <b>Settings → Apps → Shkia Trusher → Battery</b> and choose <b>Unrestricted</b>.</>,
        <>On a Samsung, also open <b>Settings → Battery → Background usage limits</b> and take Shkia Trusher out of <b>Sleeping apps</b> and <b>Deep sleeping apps</b>.</>,
        <>Don&apos;t force-stop the app. After a force-stop, reminders only start again once you open it.</>,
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
