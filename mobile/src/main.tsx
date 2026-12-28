import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@capacitor/app";
import "@fontsource-variable/inter";
import "./app.css";
import Home from "@/app/page";
import PrivacyPage from "@/app/privacy/page";
import AdminDashboard from "@/components/admin/AdminDashboard";
import { routeSiteCalls } from "./native/api";

// A test build ("vite build --mode test") doesn't count in the site's stats.
routeSiteCalls({ track: import.meta.env.MODE !== "test" });

const path = window.location.pathname.replace(/\/$/, "");

// Android's back button: close whatever is open on top of the clock, then go
// back to the clock, then leave the app. Every panel and game already closes
// on Escape.
App.addListener("backButton", () => {
    if (path) window.location.replace("/");
    else if (document.querySelector('[role="dialog"], [data-game]')) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    else App.minimizeApp();
});

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        {path === "/stats" ? <AdminDashboard mode="public" />
            : path === "/privacy" ? <PrivacyPage />
            : <Home />}
    </StrictMode>,
);
