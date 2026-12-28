import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, Plugin } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, "../src");
const native = path.resolve(here, "src/native");

// The app is the website's own screens, built from ../src, with the few files
// that lean on the browser swapped for ones that use the phone.
const SWAPS: Record<string, string> = {
    "lib/device": "device.ts",
    "lib/citySearch": "citySearch.ts",
    "hooks/useReminders": "useReminders.ts",
    "hooks/useWakeLock": "useWakeLock.ts",
    "components/ReminderPanel": "ReminderPanel.tsx",
};

function nativeSwaps(): Plugin {
    const swaps = new Map(Object.entries(SWAPS).map(([from, to]) => [path.join(site, from), path.join(native, to)]));
    const used = new Set<string>();
    return {
        name: "native-swaps",
        enforce: "pre",
        resolveId(source, importer) {
            if (!importer) return null;
            // "@/..." has already become a full path by the time it gets here.
            const target = path.isAbsolute(source) ? path.normalize(source)
                : source.startsWith(".") ? path.resolve(path.dirname(importer), source)
                : "";
            const swap = swaps.get(target);
            if (swap) used.add(target);
            return swap ?? null;
        },
        // Missing one would quietly ship the browser's version in the app.
        generateBundle() {
            const missed = [...swaps.keys()].filter((target) => !used.has(target));
            if (missed.length > 0) this.error(`Never swapped for the app: ${missed.join(", ")}`);
        },
    };
}

export default defineConfig({
    plugins: [nativeSwaps(), react(), tailwindcss()],
    resolve: {
        alias: [
            { find: /^next\/link$/, replacement: path.join(native, "Link.tsx") },
            { find: /^@\//, replacement: `${site.replaceAll("\\", "/")}/` },
        ],
    },
    define: { "process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY": '""' },
    build: { target: "chrome111", chunkSizeWarningLimit: 2000 },
});
