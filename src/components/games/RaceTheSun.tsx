"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bus, Coffee, Magnet, Star, Sun, Volume2, VolumeX } from "lucide-react";
import { ZmanimData } from "@/lib/zmanim";
import { RACE_BEST_KEY, gameSeconds, getGameClock, readBest, writeBest } from "@/lib/games";
import { track } from "@/lib/analytics";
import { GameShell } from "./GameShell";
import {
    BOOST_SECONDS, BUMP_COST, GameEvent, MAGNET_SECONDS, MAX_SUN_SECONDS, MIN_SUN_SECONDS, SHUL_AT, TRIP_COST, World,
    clamp01, jump, moveLane, newWorld, progress, slide, step, sunLeft,
} from "./race/logic";
import type { RaceScene } from "./race/scene";
import { Sounds, writeMuted } from "./race/sounds";

const SWIPE = 22;               // px a finger moves before it counts
const TICK = 1 / 90;            // the longest step the rules take at once
const HUD_EVERY = 0.08;         // seconds between updates of the panels on top
const ENDING_SECONDS = 1.7;     // watch the ending before the score card covers it

type Phase = "intro" | "countdown" | "playing" | "ending" | "won" | "lost";

interface Result {
    won: boolean; sunLeft: number; metersLeft: number; suns: number; trips: number; coffees: number;
    stars: number; best: number | null; newBest: boolean;
}

const buzz = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* no vibration here */ } };

export default function RaceTheSun({ zmanim, onExit }: { zmanim: ZmanimData; onExit: () => void }) {
    const [phase, setPhaseState] = useState<Phase>("intro");
    const [count, setCount] = useState(3);
    const [result, setResult] = useState<Result | null>(null);
    const [toast, setToast] = useState<{ id: number; text: string; bad: boolean } | null>(null);
    const [budget, setBudget] = useState(() => gameSeconds(getGameClock(zmanim), MIN_SUN_SECONDS, MAX_SUN_SECONDS));
    const [afterShkia] = useState(() => getGameClock(zmanim).afterShkia);
    const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
    const [engine, setEngine] = useState<"loading" | "ready" | "failed">("loading");
    const [sounds] = useState(() => new Sounds());
    const [muted, setMuted] = useState(sounds.muted);

    const wrapRef = useRef<HTMLDivElement>(null);
    const sceneRef = useRef<RaceScene | null>(null);
    const worldRef = useRef<World | null>(null);
    const phaseRef = useRef<Phase>("intro");
    const countRef = useRef(-1);
    const pointerRef = useRef<{ id: number; x: number; y: number; swiped: boolean } | null>(null);

    // HUD nodes, written directly every frame
    const sunFillRef = useRef<HTMLDivElement>(null);
    const sunTextRef = useRef<HTMLSpanElement>(null);
    const hudSunRef = useRef<HTMLDivElement>(null);
    const progFillRef = useRef<HTMLDivElement>(null);
    const progDotRef = useRef<HTMLDivElement>(null);
    const sunsRef = useRef<HTMLSpanElement>(null);
    const coffeeRef = useRef<HTMLDivElement>(null);
    const magnetRef = useRef<HTMLDivElement>(null);
    const flashRef = useRef<HTMLDivElement>(null);

    const setPhase = useCallback((p: Phase) => {
        phaseRef.current = p;
        setPhaseState(p);
    }, []);

    const start = useCallback(() => {
        const b = gameSeconds(getGameClock(zmanim), MIN_SUN_SECONDS, MAX_SUN_SECONDS);
        setBudget(b);
        worldRef.current = newWorld(b);
        countRef.current = 3;
        setCount(3);
        setResult(null);
        setToast(null);
        setPhase("countdown");
        sceneRef.current?.setMode("run");
        sounds.unlock();
        sounds.play("count");
        track({ event: "game_start", game: "race-the-sun" });
    }, [zmanim, setPhase, sounds]);

    const toggleMute = useCallback(() => {
        sounds.muted = !sounds.muted;
        writeMuted(sounds.muted);
        setMuted(sounds.muted);
    }, [sounds]);

    // ---- controls

    const act = useCallback((move: "left" | "right" | "jump" | "slide") => {
        const w = worldRef.current;
        if (!w || phaseRef.current !== "playing") return;
        if (move === "left") moveLane(w, -1);
        else if (move === "right") moveLane(w, 1);
        else if (move === "jump") jump(w);
        else slide(w);
    }, []);

    useEffect(() => {
        const keys: Record<string, "left" | "right" | "jump" | "slide"> = {
            ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
            ArrowUp: "jump", KeyW: "jump", Space: "jump", ArrowDown: "slide", KeyS: "slide",
        };
        const down = (e: KeyboardEvent) => {
            const move = keys[e.code];
            if (!move || phaseRef.current !== "playing") return;
            e.preventDefault();
            if (!e.repeat) act(move);
        };
        window.addEventListener("keydown", down);
        return () => window.removeEventListener("keydown", down);
    }, [act]);

    // ---- the 3D engine loads only once the game is opened, then runs the main loop

    useEffect(() => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let raf = 0, gone = false, last = performance.now(), toastId = 0, ending = 0, flash = 0;
        let scene: RaceScene | null = null;
        let observer: ResizeObserver | null = null;
        const world = () => (worldRef.current ??= newWorld(MAX_SUN_SECONDS));

        const say = (text: string, bad = false) => setToast({ id: ++toastId, text, bad });

        const onEvent = (ev: GameEvent, w: World) => {
            scene?.onEvent(ev, w);
            switch (ev.type) {
                case "sun":
                    sounds.play("sun");
                    if (w.suns % 50 === 0) say(`${w.suns} suns!`);
                    break;
                case "coffee": sounds.play("power"); say("Coffee rush! Smash through everything"); break;
                case "magnet": sounds.play("power"); say("Sun magnet!"); break;
                case "jump": case "slide": sounds.play(ev.type); break;
                case "smash": sounds.play("smash"); buzz(25); break;
                case "trip": sounds.play("trip"); buzz(90); flash = 1; say(`−${TRIP_COST}s of sun`, true); break;
                case "bump": sounds.play("trip"); buzz(40); flash = 0.5; say(`−${BUMP_COST}s of sun`, true); break;
            }
        };

        const finish = (w: World, won: boolean) => {
            const left = sunLeft(w), rounded = Math.round(left * 10) / 10;
            const prev = readBest(RACE_BEST_KEY);
            const newBest = won && (prev === null || rounded > prev);
            if (newBest) writeBest(RACE_BEST_KEY, rounded);
            track({ event: "game_end", game: "race-the-sun", won, score: won ? rounded : 0 });
            setResult({
                won, sunLeft: left, metersLeft: Math.max(1, Math.round(SHUL_AT - w.d)),
                suns: w.suns, trips: w.trips, coffees: w.coffees,
                stars: !won ? 0 : left >= 9 ? 3 : left >= 4 ? 2 : 1,
                best: newBest ? rounded : prev, newBest,
            });
            setToast(null);
            ending = 0;
            scene?.setMode(won ? "won" : "lost");
            sounds.play(won ? "win" : "lose");
            setPhase("ending");
        };

        const hud = (w: World) => {
            const left = sunLeft(w), prog = progress(w) * 100;
            if (sunFillRef.current) sunFillRef.current.style.width = `${clamp01(left / w.budget) * 100}%`;
            if (sunTextRef.current) sunTextRef.current.textContent = `${left.toFixed(1)}s`;
            if (hudSunRef.current) hudSunRef.current.dataset.low = left < 10 ? "1" : "0";
            if (progFillRef.current) progFillRef.current.style.width = `${prog}%`;
            if (progDotRef.current) progDotRef.current.style.left = `${prog}%`;
            if (sunsRef.current) sunsRef.current.textContent = String(w.suns);
            for (const [node, share] of [[coffeeRef.current, w.boost / BOOST_SECONDS], [magnetRef.current, w.magnet / MAGNET_SECONDS]] as const) {
                if (!node) continue;
                node.style.opacity = share > 0 ? "1" : "0";
                node.style.setProperty("--left", `${share * 100}%`);
            }
            if (flashRef.current) flashRef.current.style.opacity = String(flash * 0.45);
        };

        let hudAge = 1;
        const loop = (now: number) => {
            raf = requestAnimationFrame(loop);
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const w = world();
            const ph = phaseRef.current;
            // 3, 2, 1, then "GO!" stays up for a moment once running starts
            if ((ph === "countdown" || ph === "playing") && countRef.current > -0.6) {
                const before = Math.ceil(countRef.current);
                countRef.current -= dt * 1.4;
                const shown = countRef.current <= -0.6 ? -1 : Math.max(0, Math.ceil(countRef.current));
                if (ph === "countdown" && shown !== before && shown > 0) sounds.play("count");
                setCount((c) => (c !== shown ? shown : c));
                if (ph === "countdown" && countRef.current <= 0) { sounds.play("go"); setPhase("playing"); }
            }
            if (phaseRef.current === "playing") {
                const steps = Math.max(1, Math.ceil(dt / TICK));
                for (let i = 0; i < steps && phaseRef.current === "playing"; i++) {
                    step(w, dt / steps);
                    if (w.d >= SHUL_AT) finish(w, true);
                    else if (sunLeft(w) <= 0) finish(w, false);
                }
                for (const ev of w.events) onEvent(ev, w);
                w.events.length = 0;
            } else if (phaseRef.current === "ending") {
                ending += dt;
                if (ending > ENDING_SECONDS) setPhase(w.d >= SHUL_AT ? "won" : "lost");
            }
            flash = Math.max(0, flash - dt * 2.4);
            scene?.render(w, dt, now / 1000);
            hudAge += dt;
            if (hudAge >= HUD_EVERY || flash > 0) { hudAge = 0; hud(w); }
        };

        // Leaving the app mid-run pauses it, with a fresh countdown on the way back.
        const onHide = () => {
            if (!document.hidden || phaseRef.current !== "playing") return;
            countRef.current = 3;
            setCount(3);
            setPhase("countdown");
        };
        document.addEventListener("visibilitychange", onHide);

        import("./race/scene").then(({ RaceScene }) => {
            if (gone) return;
            scene = new RaceScene(wrap, calm);
            sceneRef.current = scene;
            observer = new ResizeObserver(() => scene?.resize());
            observer.observe(wrap);
            last = performance.now();
            raf = requestAnimationFrame(loop);
            setEngine("ready");
        }).catch((e) => {
            console.error("Race the Sun could not start:", e);
            if (!gone) setEngine("failed");
        });

        return () => {
            gone = true;
            cancelAnimationFrame(raf);
            document.removeEventListener("visibilitychange", onHide);
            observer?.disconnect();
            scene?.dispose();
            sceneRef.current = null;
            sounds.close();
        };
    }, [setPhase, sounds]);

    // toasts fade on their own
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => setToast(null), 1300);
        return () => clearTimeout(id);
    }, [toast]);

    const best = readBest(RACE_BEST_KEY);
    const showHud = phase === "countdown" || phase === "playing";

    return (
        <GameShell title="Race the Sun" zmanim={zmanim} onExit={onExit}>
            <div
                className="absolute inset-0 overflow-hidden bg-sky-300 touch-none select-none"
                onPointerDown={(e) => {
                    if (phaseRef.current !== "playing" || pointerRef.current) return;
                    e.preventDefault();
                    pointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, swiped: false };
                }}
                onPointerMove={(e) => {
                    const p = pointerRef.current;
                    if (!p || p.id !== e.pointerId || p.swiped) return;
                    const dx = e.clientX - p.x, dy = e.clientY - p.y;
                    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
                    p.swiped = true;
                    act(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "jump" : "slide");
                }}
                onPointerUp={(e) => {
                    const p = pointerRef.current;
                    if (!p || p.id !== e.pointerId) return;
                    pointerRef.current = null;
                    if (!p.swiped) act("jump");
                }}
                onPointerCancel={() => { pointerRef.current = null; }}
            >
                {/* the 3D canvas goes in here */}
                <div ref={wrapRef} className="absolute inset-0" />
                <div ref={flashRef} className="pointer-events-none absolute inset-0 opacity-0 bg-[radial-gradient(circle,transparent_35%,#ef4444_110%)]" />

                {/* HUD */}
                <div className={`pointer-events-none absolute inset-x-0 top-0 p-3 sm:p-4 flex items-start justify-between gap-3 transition-opacity duration-300 ${showHud ? "opacity-100" : "opacity-0"}`}>
                    <div className="flex flex-col items-start gap-2">
                        <div ref={hudSunRef} className="flex items-center gap-2.5 rounded-2xl bg-slate-950/65 border border-white/15 pl-2.5 pr-3.5 py-2 shadow-lg data-[low=1]:border-rose-400 data-[low=1]:animate-pulse">
                            <div className="grid place-items-center w-8 h-8 rounded-xl bg-gradient-to-br from-amber-300 to-orange-500 shadow-[0_0_18px_rgba(251,191,36,0.6)]">
                                <Sun className="w-4.5 h-4.5 text-white" strokeWidth={2.5} />
                            </div>
                            <div className="flex flex-col gap-1">
                                <div className="w-24 sm:w-36 h-2 rounded-full bg-white/20 overflow-hidden">
                                    <div ref={sunFillRef} className="h-full rounded-full bg-gradient-to-r from-rose-500 via-orange-400 to-amber-200" style={{ width: "100%" }} />
                                </div>
                                <span className="text-[11px] font-semibold text-white/85 tracking-wide">
                                    <span ref={sunTextRef} className="font-clock text-white">{budget.toFixed(1)}s</span> of sun
                                </span>
                            </div>
                        </div>
                        <PowerBar innerRef={coffeeRef} icon={<Coffee className="w-3.5 h-3.5 text-amber-200" />} color="bg-amber-300" />
                        <PowerBar innerRef={magnetRef} icon={<Magnet className="w-3.5 h-3.5 text-rose-300" />} color="bg-rose-400" />
                    </div>

                    <div className="flex-1 max-w-[17rem] flex flex-col items-end gap-2">
                        <div className="w-full rounded-2xl bg-slate-950/65 border border-white/15 px-3.5 py-2.5 shadow-lg">
                            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.18em] text-white/70 mb-1.5">
                                <span>Home</span><span>Shul</span>
                            </div>
                            <div className="relative h-2 rounded-full bg-white/20">
                                <div ref={progFillRef} className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-sky-400 to-emerald-300" style={{ width: "0%" }} />
                                <div ref={progDotRef} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.9)]" style={{ left: "0%" }} />
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1.5 rounded-full bg-slate-950/65 border border-white/15 px-3 py-1.5 text-sm font-extrabold text-amber-200">
                                <Sun className="w-4 h-4 fill-amber-300 text-amber-300" />
                                <span ref={sunsRef}>0</span>
                            </div>
                            <button
                                onClick={toggleMute}
                                onPointerDown={(e) => e.stopPropagation()}
                                tabIndex={showHud ? 0 : -1}
                                className={`${showHud ? "pointer-events-auto" : ""} grid place-items-center w-9 h-9 rounded-full bg-slate-950/65 border border-white/15 text-white/85`}
                                aria-label={muted ? "Turn sound on" : "Turn sound off"}
                            >
                                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>
                </div>

                <AnimatePresence>
                    {toast && (
                        <motion.div
                            key={toast.id}
                            initial={{ opacity: 0, y: -10, scale: 0.8 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -10 }}
                            transition={{ duration: 0.18 }}
                            className="pointer-events-none absolute inset-x-0 top-[25%] flex justify-center"
                        >
                            <span className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-extrabold shadow-lg ${toast.bad ? "bg-rose-500 text-white" : "bg-gradient-to-r from-amber-200 via-yellow-300 to-orange-300 text-slate-950"}`}>
                                {toast.text}
                            </span>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* 3, 2, 1 */}
                <AnimatePresence>
                    {showHud && count >= 0 && (
                        <motion.div key={count} initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}
                            transition={{ duration: 0.25, ease: "easeOut" }}
                            className="pointer-events-none absolute inset-0 grid place-items-center">
                            <span className="text-8xl font-black italic text-white drop-shadow-[0_4px_18px_rgba(15,23,42,0.7)]">
                                {count > 0 ? count : "GO!"}
                            </span>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            <AnimatePresence>
                {phase === "intro" && (
                    <Screen key="intro">
                        <Title>Race the Sun</Title>
                        <p className="mt-2 text-sm sm:text-base text-white/80">Get to shul and daven Shachris before shkia.</p>
                        {engine === "failed" ? (
                            <p className="mt-5 rounded-2xl bg-rose-500/15 border border-rose-300/30 px-4 py-3 text-sm text-rose-100">
                                The 3D game couldn&apos;t start on this device. Check your connection, then close the game and open it again.
                            </p>
                        ) : (
                            <>
                                <div className="mt-5 grid grid-cols-3 gap-2 text-left">
                                    <Control k={touch ? "Swipe ← →" : "← →"} label="Change lanes" />
                                    <Control k={touch ? "Swipe ↑" : "↑"} label="Jump" />
                                    <Control k={touch ? "Swipe ↓" : "↓"} label="Slide" />
                                </div>
                                <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs text-white/80">
                                    <Chip icon={<Sun className="w-3.5 h-3.5 text-amber-300" />}>Grab suns or you won&apos;t make it</Chip>
                                    <Chip icon={<Coffee className="w-3.5 h-3.5 text-amber-200" />}>Coffee smashes through</Chip>
                                    <Chip icon={<Bus className="w-3.5 h-3.5 text-sky-300" />}>Run up onto the buses</Chip>
                                </div>
                                <p className="mt-5 text-sm">
                                    <b className="text-amber-200">{budget} seconds of sun.</b>{" "}
                                    <span className="text-white/65">
                                        {afterShkia ? "Shkia already passed today, so this is a practice round." : "The later it really is, the less you get."}
                                    </span>
                                </p>
                                {best !== null && <p className="mt-2 text-xs text-white/60">Your best: {best.toFixed(1)}s of sun to spare</p>}
                            </>
                        )}
                        <div className="mt-6 flex flex-col gap-2">
                            {engine !== "failed" && <BigButton key={engine} onClick={start} disabled={engine === "loading"}>{engine === "loading" ? "Loading…" : "Start running"}</BigButton>}
                            <GhostButton onClick={onExit}>Back to the clock</GhostButton>
                        </div>
                    </Screen>
                )}

                {(phase === "won" || phase === "lost") && result && (
                    <Screen key="end">
                        {result.won ? (
                            <>
                                <div className="flex justify-center gap-2 mb-2">
                                    {[1, 2, 3].map((i) => (
                                        <motion.div key={i} initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: 0.15 * i, type: "spring", stiffness: 300, damping: 14 }}>
                                            <Star className={`w-10 h-10 ${i <= result.stars ? "text-amber-300 fill-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.8)]" : "text-white/20"}`} />
                                        </motion.div>
                                    ))}
                                </div>
                                <Title>Made it!</Title>
                                <p className="mt-2 text-sm text-white/80">
                                    You reached shul with <b className="text-white">{result.sunLeft.toFixed(1)}s</b> of sun to spare.
                                </p>
                            </>
                        ) : (
                            <>
                                <Title tone="red">Shkia!</Title>
                                <p className="mt-2 text-sm text-white/80">
                                    The sun set <b className="text-white">{result.metersLeft} m</b> before you reached shul.
                                </p>
                            </>
                        )}
                        <div className="mt-5 grid grid-cols-3 gap-2">
                            <Stat label="Suns" value={String(result.suns)} />
                            <Stat label="Trips" value={String(result.trips)} />
                            <Stat label="Coffees" value={String(result.coffees)} />
                        </div>
                        {result.newBest ? <p className="mt-3 text-sm font-bold text-amber-300">New personal best!</p>
                            : result.best !== null && <p className="mt-3 text-xs text-white/60">Your best: {result.best.toFixed(1)}s of sun to spare</p>}
                        <p className="mt-3 text-sm font-semibold text-emerald-300">
                            {afterShkia
                                ? "Now daven Shachris early tomorrow, and you won't have to race."
                                : result.won ? "Now go daven Shachris for real!" : "The real sun hasn't set yet. Go daven Shachris now!"}
                        </p>
                        <div className="mt-6 flex flex-col gap-2">
                            <BigButton onClick={start}>{result.won ? "Play again" : "Try again"}</BigButton>
                            <GhostButton onClick={onExit}>Back to the clock</GhostButton>
                        </div>
                    </Screen>
                )}
            </AnimatePresence>
        </GameShell>
    );
}

// How much of a power-up is left
function PowerBar({ innerRef, icon, color }: { innerRef: React.Ref<HTMLDivElement>; icon: React.ReactNode; color: string }) {
    return (
        <div ref={innerRef} className="flex items-center gap-2 rounded-full bg-slate-950/65 border border-white/15 px-2.5 py-1.5 opacity-0 transition-opacity duration-200">
            {icon}
            <div className="w-20 h-1.5 rounded-full bg-white/20 overflow-hidden"><div className={`h-full rounded-full ${color} w-[var(--left)]`} /></div>
        </div>
    );
}

// ---------------------------------------------------------------- screen pieces

function Screen({ children }: { children: React.ReactNode }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-gradient-to-b from-slate-950/40 via-slate-950/65 to-slate-950/85 backdrop-blur-[3px] p-4"
        >
            <motion.div
                initial={{ y: 24, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ y: 24, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 260, damping: 24 }}
                className="w-full max-w-md text-center rounded-[28px] border border-white/15 bg-slate-900/70 backdrop-blur-xl shadow-[0_30px_80px_rgba(0,0,0,0.55)] px-5 py-7 sm:px-8"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

function Title({ children, tone = "gold" }: { children: React.ReactNode; tone?: "gold" | "red" }) {
    const grad = tone === "gold" ? "from-amber-200 via-orange-300 to-rose-400" : "from-rose-300 via-red-400 to-orange-400";
    return (
        <h3 className={`text-4xl sm:text-5xl font-black italic uppercase tracking-tight bg-gradient-to-r ${grad} bg-clip-text text-transparent drop-shadow-[0_4px_24px_rgba(251,146,60,0.35)]`}>
            {children}
        </h3>
    );
}

function Control({ k, label }: { k: string; label: string }) {
    return (
        <div className="rounded-xl bg-white/5 border border-white/10 px-2.5 py-2 text-center">
            <div className="inline-block rounded-md bg-white/15 border border-white/20 px-1.5 py-0.5 text-[11px] font-bold text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.3)]">{k}</div>
            <div className="mt-1 text-[11px] font-medium text-white/70">{label}</div>
        </div>
    );
}

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 border border-white/10 px-2.5 py-1">{icon}{children}</span>;
}

function Stat({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-xl bg-white/5 border border-white/10 py-2.5">
            <div className="text-lg font-extrabold text-white">{value}</div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{label}</div>
        </div>
    );
}

function BigButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
    return (
        <motion.button
            onClick={onClick}
            disabled={disabled}
            autoFocus
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            className="w-full rounded-2xl py-3.5 text-lg font-black uppercase tracking-wide text-slate-950 bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400 shadow-[0_10px_30px_rgba(251,146,60,0.45)] disabled:opacity-60"
        >
            {children}
        </motion.button>
    );
}

function GhostButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
    return (
        <button onClick={onClick} className="w-full rounded-2xl py-3 text-sm font-semibold text-white/75 bg-white/5 border border-white/10 hover:bg-white/10 transition-colors">
            {children}
        </button>
    );
}
