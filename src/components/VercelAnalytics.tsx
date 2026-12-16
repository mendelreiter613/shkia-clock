"use client";

import { Analytics } from "@vercel/analytics/next";
import { isAdminDevice } from "@/lib/analytics";

// Vercel Web Analytics page views. Like our own tracking, it skips a device
// that signed in to /admin.
export default function VercelAnalytics() {
    return <Analytics beforeSend={(event) => (isAdminDevice() ? null : event)} />;
}
