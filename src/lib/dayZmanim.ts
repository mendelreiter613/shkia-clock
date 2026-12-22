import { ComplexZmanimCalendar, GeoLocation, JewishCalendar } from "kosher-zmanim";
import { distanceKm } from "@/lib/geo";
import { getZonedDate, roundToMinute } from "@/lib/zmanim";

// The day's zmanim by the Alter Rebbe's shita, as chabad.org publishes them
// (https://www.chabad.org/library/article_cdo/aid/3209349):
// - the halachic day, and every shaah zmanis, runs from netz amiti to shkia
//   amitis (sun 1.583° below the horizon), not from visible sunrise to sunset
// - sunrise and shkia themselves are shown as the visible ones
// - alos 16.9°, misheyakir 10.2°, tzeis 6°, and 8.5° for the end of Shabbos
export interface Zman {
    id: string;
    name: string;
    detail: string;
    time: Date | null; // null where the sun never gets there (far north or south)
}

export interface DayZmanim {
    date: Date;
    zmanim: Zman[];
    shaahZmanisMinutes: number | null;
}

type Moment = { toMillis(): number } | null;

const MINUTE = 60 * 1000;
// Netz amiti and shkia amitis: 1.583° below the horizon, measured from overhead.
const AMITI_ZENITH = 90 + 1.583;

const ms = (m: Moment) => (m ? m.toMillis() : null);
const toDate = (t: number | null) => (t === null ? null : new Date(t));
const midpoint = (a: number | null, b: number | null) => (a === null || b === null ? null : (a + b) / 2);

// chabad.org rounds each zman to the minute its own way, checked against
// about 6,500 of its published times: the latest time for something rounds
// down, the earliest rounds up, and sunrise and shkia go to the nearest minute.
const down = (t: number | null) => (t === null ? null : Math.floor(t / MINUTE) * MINUTE);
const up = (t: number | null) => (t === null ? null : Math.ceil(Math.floor(t / 1000) * 1000 / MINUTE) * MINUTE);
const nearest = (t: number | null) => (t === null ? null : roundToMinute(new Date(t)).getTime());

// Minutes before shkia that candles are lit, by local custom, from
// chabad.org's settings for each city. Only needed for the device's own
// location; a city picked from its list comes with its minutes. `km` is how far around it to apply.
const CANDLE_CUSTOMS = [
    { lat: 31.789, lng: 35.201, km: 10, minutes: 40 },   // Jerusalem
    { lat: 32.0736, lng: 34.788, km: 8, minutes: 22 },   // Tel Aviv
    { lat: 31.7878, lng: 34.6432, km: 8, minutes: 22 },  // Ashdod
    { lat: 31.2439, lng: 34.794, km: 10, minutes: 20 },  // Be'er Sheva
    { lat: 41.8667, lng: -87.65, km: 45, minutes: 20 },  // Chicago
    { lat: 39.1, lng: -84.5167, km: 30, minutes: 20 },   // Cincinnati
    { lat: -23.5167, lng: -46.6333, km: 40, minutes: 20 }, // São Paulo
    { lat: -22.9664, lng: -43.2011, km: 40, minutes: 20 }, // Rio de Janeiro
    { lat: -30.05, lng: -51.2167, km: 30, minutes: 20 }, // Porto Alegre
    { lat: -15.8167, lng: -47.9167, km: 30, minutes: 20 }, // Brasília
    { lat: -12.9833, lng: -38.45, km: 30, minutes: 20 }, // Salvador
    { lat: -1.4667, lng: -48.4833, km: 30, minutes: 20 }, // Belém
];

function customaryCandleMinutes(lat: number, lng: number, inIsrael: boolean): number {
    const custom = CANDLE_CUSTOMS.find((c) => distanceKm(c, { lat, lng }) <= c.km);
    return custom?.minutes ?? (inIsrael ? 30 : 18);
}

export function getDayZmanim(lat: number, lng: number, timeZone: string, now: Date, candleMinutes?: number): DayZmanim {
    const today = getZonedDate(now, timeZone);
    const calendarFor = (dayOffset: number) => {
        const date = new Date(today);
        date.setDate(date.getDate() + dayOffset);
        const calendar = new ComplexZmanimCalendar(new GeoLocation(null, lat, lng, 0, timeZone));
        calendar.setDate(date);
        return calendar;
    };
    const cal = calendarFor(0);

    const netzAmiti = ms(cal.getSunriseOffsetByDegrees(AMITI_ZENITH));
    const shkiaAmitis = ms(cal.getSunsetOffsetByDegrees(AMITI_ZENITH));
    const shaah = netzAmiti === null || shkiaAmitis === null ? null : (shkiaAmitis - netzAmiti) / 12;

    const shkia = nearest(ms(cal.getSunset()));
    const chatzos = midpoint(netzAmiti, shkiaAmitis);
    const minchaGedola = ms(cal.getMinchaGedolaBaalHatanya());
    // Where a summer night never gets dark enough, chabad.org puts the zman at
    // the middle of the night, so dawn and nightfall both fall there.
    const HALF_DAY = 12 * 60 * MINUTE;
    const lastMidnight = chatzos === null ? null : down(chatzos - HALF_DAY);
    const nextMidnight = chatzos === null ? null : down(chatzos + HALF_DAY);
    const alos = down(ms(cal.getAlosBaalHatanya())) ?? lastMidnight;
    const misheyakir = up(ms(cal.getMisheyakir10Point2Degrees())) ?? lastMidnight;
    const tzeis = up(ms(cal.getTzaisBaalHatanya())) ?? nextMidnight;
    const shabbosEnd = nearest(ms(cal.getTzais())) ?? nextMidnight;
    const chatzosHalailah = midpoint(shkiaAmitis, ms(calendarFor(1).getSunriseOffsetByDegrees(AMITI_ZENITH)));

    const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", hour12: true, minute: "2-digit", timeZone });
    const waitForHalfHour = chatzos !== null && minchaGedola !== null && minchaGedola < chatzos + 30 * MINUTE;

    const zmanim: Zman[] = [
        { id: "alos", name: "Alos hashachar", detail: "Dawn", time: toDate(alos) },
        { id: "misheyakir", name: "Misheyakir", detail: "Earliest tallis and tefillin", time: toDate(misheyakir) },
        { id: "netz", name: "Netz hachamah", detail: "Sunrise", time: toDate(nearest(ms(cal.getSunrise()))) },
        { id: "shema", name: "Sof zman Krias Shema", detail: "Latest Shema", time: toDate(down(ms(cal.getSofZmanShmaBaalHatanya()))) },
        { id: "tefillah", name: "Sof zman tefillah", detail: "Latest Shachris in its proper time", time: toDate(down(ms(cal.getSofZmanTfilaBaalHatanya()))) },
        { id: "chatzos", name: "Chatzos", detail: "Midday", time: toDate(down(chatzos)) },
        {
            id: "mincha-gedola",
            name: "Mincha gedola",
            detail: waitForHalfHour ? `Preferably wait until ${clock(down(chatzos! + 30 * MINUTE)!)}` : "Earliest Mincha",
            time: toDate(up(minchaGedola)),
        },
        { id: "mincha-ketana", name: "Mincha ketana", detail: "9½ halachic hours into the day", time: toDate(up(ms(cal.getMinchaKetanaBaalHatanya()))) },
        { id: "plag", name: "Plag hamincha", detail: "1¼ halachic hours before day's end", time: toDate(up(ms(cal.getPlagHaminchaBaalHatanya()))) },
        { id: "shkia", name: "Shkia", detail: "Sunset", time: toDate(shkia) },
        { id: "tzeis", name: "Tzeis hakochavim", detail: "Nightfall", time: toDate(tzeis) },
        { id: "chatzos-halailah", name: "Chatzos halailah", detail: "Midnight", time: toDate(down(chatzosHalailah)) },
    ];

    // Shabbos and Yom Tov: candle lighting, and when it ends.
    const inIsrael = timeZone === "Asia/Jerusalem" || timeZone === "Asia/Hebron";
    const lightingMinutes = candleMinutes ?? customaryCandleMinutes(lat, lng, inIsrael);
    const jewish = new JewishCalendar(today);
    jewish.setInIsrael(inIsrael);
    const todayHoly = jewish.isAssurBemelacha();
    const jewishTomorrow = new JewishCalendar(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
    jewishTomorrow.setInIsrael(inIsrael);
    const tomorrowHoly = jewishTomorrow.isAssurBemelacha();

    if (tomorrowHoly) {
        // Going from one holy day into Yom Tov, candles wait for nightfall;
        // into Shabbos they're always lit before shkia.
        const afterNightfall = todayHoly && jewishTomorrow.getDayOfWeek() !== 7;
        zmanim.push({
            id: "candles",
            name: "Candle lighting",
            detail: afterNightfall ? "Not before this time, from an existing flame" : `${lightingMinutes} minutes before shkia`,
            time: toDate(afterNightfall ? shabbosEnd : shkia === null ? null : shkia - lightingMinutes * MINUTE),
        });
    } else if (todayHoly) {
        const name = jewish.getDayOfWeek() === 7 ? "Shabbos ends" : "Yom Tov ends";
        zmanim.push({ id: "ends", name, detail: "Three small stars", time: toDate(shabbosEnd) });
    }

    // Like chabad.org, on a night with a later nightfall to wait for (the end of
    // Shabbos or Yom Tov, or candles for its second night) show only that one.
    if (todayHoly && zmanim.some((z) => z.id === "ends" || (z.id === "candles" && z.time?.getTime() === shabbosEnd))) {
        zmanim.splice(zmanim.findIndex((z) => z.id === "tzeis"), 1);
    }

    // In time order; anything that doesn't happen today keeps its place at the end.
    zmanim.sort((a, b) => (a.time?.getTime() ?? Infinity) - (b.time?.getTime() ?? Infinity) || 0);

    return { date: now, zmanim, shaahZmanisMinutes: shaah === null ? null : shaah / MINUTE };
}
