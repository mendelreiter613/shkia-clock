import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
    appId: "com.shkiatrusher.app",
    appName: "Shkia Trusher",
    webDir: "dist",
    backgroundColor: "#020617",
    android: { path: "android" },
    plugins: {
        // Light icons on the app's dark background.
        SystemBars: { style: "DARK" },
        LocalNotifications: { smallIcon: "ic_notification_icon", iconColor: "#FBA94C" },
    },
};

export default config;
