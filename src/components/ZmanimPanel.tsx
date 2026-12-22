"use client";

import { useEffect, useMemo } from "react";
import { motion } from "framer-motion";
import { CalendarClock, X } from "lucide-react";
import { getDayZmanim } from "@/lib/dayZmanim";

interface ZmanimPanelProps {
    lat: number;
    lng: number;
    candleMinutes?: number;
    timeZone: string;
    locationName: string;
    now: Date;
    onClose: () => void;
}

export default function ZmanimPanel({ lat, lng, candleMinutes, timeZone, locationName, now, onClose }: ZmanimPanelProps) {
    // `now` ticks every second; the times only change when the location's date does.
    const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone });
    const day = useMemo(
        () => getDayZmanim(lat, lng, timeZone, new Date(), candleMinutes),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- dateLabel recomputes at midnight
        [lat, lng, candleMinutes, timeZone, dateLabel],
    );
    const nextId = day.zmanim.find((z) => z.time && z.time.getTime() > now.getTime())?.id;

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
                aria-labelledby="zmanim-title"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-3xl bg-slate-900/95 border border-white/10 shadow-2xl text-white overflow-hidden"
            >
                <div className="flex items-start justify-between gap-3 p-6 pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-blue-500/15 shrink-0">
                            <CalendarClock className="w-5 h-5 text-blue-300" />
                        </div>
                        <div className="min-w-0">
                            <h2 id="zmanim-title" className="text-lg font-semibold">Today&apos;s zmanim</h2>
                            <p className="text-sm text-white/60">{dateLabel}</p>
                            <p className="text-sm text-white/60 truncate">{locationName}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10 transition-colors shrink-0" aria-label="Close">
                        <X className="w-5 h-5 text-white/60" />
                    </button>
                </div>

                <div className="overflow-y-auto px-3 pb-6" tabIndex={0} role="region" aria-label="List of zmanim">
                    <ul>
                        {day.zmanim.map((z) => {
                            const isNext = z.id === nextId;
                            const passed = !!z.time && z.time.getTime() <= now.getTime();
                            return (
                                <li
                                    key={z.id}
                                    aria-current={isNext ? "time" : undefined}
                                    className={`flex items-center justify-between gap-4 px-3 py-2.5 rounded-xl ${isNext ? "bg-blue-500/20" : ""}`}
                                >
                                    <div className="min-w-0">
                                        <p className={`font-medium ${passed ? "text-white/60" : "text-white"}`}>
                                            {z.name}
                                            {isNext && <span className="ml-2 text-xs font-semibold text-blue-300">Next</span>}
                                        </p>
                                        <p className="text-xs text-white/55">{z.detail}</p>
                                    </div>
                                    <p className={`shrink-0 font-semibold tabular-nums ${passed ? "text-white/60" : "text-white"}`}>
                                        {z.time
                                            ? z.time.toLocaleTimeString("en-US", { hour: "numeric", hour12: true, minute: "2-digit", timeZone })
                                            : "Not today"}
                                    </p>
                                </li>
                            );
                        })}
                    </ul>

                    <div className="mt-3 mx-3 pt-4 border-t border-white/10 text-xs text-white/55 space-y-1.5">
                        {day.shaahZmanisMinutes !== null && (
                            <p>Shaah zmanis (halachic hour): {day.shaahZmanisMinutes.toFixed(1)} minutes</p>
                        )}
                        <p>
                            Calculated by the Alter Rebbe&apos;s shita, using{" "}
                            <a
                                href="https://www.chabad.org/library/article_cdo/aid/3209349"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline underline-offset-2 hover:text-white"
                            >
                                Chabad.org&apos;s definitions
                            </a>
                            . Leave a couple of minutes to spare.
                        </p>
                    </div>
                </div>
            </motion.div>
        </motion.div>
    );
}
