import { useCallback, useEffect, useState } from "react";
import { registerPlugin } from "@capacitor/core";

// Android's own "keep screen on", in place of src/hooks/useWakeLock.ts. The
// app's side of it is KeepScreenOnPlugin.java.
const KeepScreenOn = registerPlugin<{ set(options: { on: boolean }): Promise<void> }>("KeepScreenOn");

const KEEP_SCREEN_ON_KEY = "shkia-keep-screen-on";

export function useWakeLock() {
    const [enabled, setEnabled] = useState(() => localStorage.getItem(KEEP_SCREEN_ON_KEY) === "1");

    useEffect(() => {
        if (!enabled) return;
        KeepScreenOn.set({ on: true }).catch(() => {});
        return () => { KeepScreenOn.set({ on: false }).catch(() => {}); };
    }, [enabled]);

    const toggle = useCallback(() => {
        const next = !enabled;
        setEnabled(next);
        if (next) localStorage.setItem(KEEP_SCREEN_ON_KEY, "1");
        else localStorage.removeItem(KEEP_SCREEN_ON_KEY);
    }, [enabled]);

    return { supported: true, enabled, active: enabled, blocked: false, toggle };
}
