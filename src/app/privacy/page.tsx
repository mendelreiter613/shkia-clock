import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
    title: "Privacy · Shkia Trusher",
    description: "What Shkia Trusher collects, why, and who sees it.",
};

// Required for the Google Play listing. Keep it in step with what the app
// actually sends: src/lib/analytics.ts, src/lib/pushClient.ts and the
// outside lookups in LocationSelector and chabadLocations.
export default function PrivacyPage() {
    return (
        // The body never scrolls (globals.css), so this page scrolls itself.
        <main tabIndex={0} className="fixed inset-0 overflow-y-auto overscroll-contain bg-slate-950 text-slate-200 px-5 py-12 outline-none">
            <article className="prose prose-invert prose-slate mx-auto max-w-2xl">
                <h1>Privacy</h1>
                <p>Last updated December 22, 2026. This covers the Shkia Trusher website (shkiatrusher.com) and the Shkia Trusher Android app.</p>
                <p>Shkia Trusher has no accounts and never asks for your name, email or phone number. We don&apos;t sell or share data for advertising.</p>

                <h2>Your location</h2>
                <p>Shkia depends on where you are, so the app needs a location. You can let your device share it, or type a city. It is used to work out the day&apos;s zmanim on your device and is saved only on your device so the app remembers it.</p>
                <p>To find a city you type, or to get zmanim, the app sends the place name or coordinates to OpenStreetMap&apos;s Nominatim search and to Chabad.org&apos;s zmanim service. Their own privacy policies apply to those requests. Version 2 and up of the Android app never sends your device&apos;s location anywhere, and without internet it finds cities from a list inside the app (from GeoNames, CC BY 4.0).</p>

                <h2>Daily Shachris reminders</h2>
                <p>In version 2 and up of the Android app, reminders are set on your phone itself and nothing about them is stored by us, apart from the anonymous count below.</p>
                <p>On the website, or in an older version of the app, if you turn on daily reminders we store your device&apos;s push address (provided by your browser&apos;s push service, such as Google), your location and place name, and how many minutes before shkia you want the reminder. We also keep a record of each reminder we send and when your device showed it, for 30 days, so we can resend one that didn&apos;t arrive and tell you if your phone is blocking them. We use all of this only to deliver your reminders. Turning reminders off deletes it.</p>

                <h2>Usage statistics</h2>
                <p>To see how the app is used, it sends anonymous events: page visits, game plays and scores, reminder changes, the site that referred you, whether you use the installed app, and whether your device has a touch screen. Each device gets a random ID it makes for itself, which isn&apos;t tied to who you are. Your rough city and country come from our host, Vercel; we don&apos;t store your IP address. Page views are also counted by Vercel Web Analytics, which doesn&apos;t use cookies. Combined totals are public at <Link href="/stats">/stats</Link>.</p>

                <h2>Where it&apos;s stored</h2>
                <p>Reminder and usage data is stored with Supabase and the site is hosted on Vercel. Only the app&apos;s maintainer can access it. Usage events are kept to produce the statistics and may be deleted at any time.</p>

                <h2 id="delete-your-data">Deleting your data</h2>
                <p>Shkia Trusher has no accounts, so there is nothing to close. To delete what the app keeps:</p>
                <ol>
                    <li><strong>Reminders:</strong> open the bell on the countdown screen and turn daily reminders off. That deletes your reminder data from our server.</li>
                    <li><strong>On your device:</strong> clear the app&apos;s storage (Android: Settings → Apps → Shkia Trusher → Storage → Clear storage), or clear site data for shkiatrusher.com in your browser. That removes your saved location and your device&apos;s random ID.</li>
                    <li><strong>Usage statistics:</strong> these events are tied only to your device&apos;s random ID, so once you clear the app&apos;s storage they can no longer be linked to you. If you&apos;d still like them deleted, write to <a href="mailto:support@shkiatrusher.com">support@shkiatrusher.com</a>.</li>
                </ol>

                <h2>Children</h2>
                <p>The app isn&apos;t directed at children under 13 and doesn&apos;t knowingly collect personal information from them.</p>

                <h2>Changes and contact</h2>
                <p>If this policy changes, the new version will be posted here with a new date. For questions, or to ask us to delete data, write to <a href="mailto:support@shkiatrusher.com">support@shkiatrusher.com</a>.</p>

                <p><Link href="/">Back to the clock</Link></p>
            </article>
        </main>
    );
}
