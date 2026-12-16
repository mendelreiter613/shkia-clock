// Chabad.org's own city list. Picking a city from it gives the clock the same
// coordinates and candle lighting custom chabad.org uses there, so the minute
// shown here is the minute shown there. These are the requests its zmanim page
// makes, not a documented API, so callers must cope with them failing.
const SEARCH_URL = "https://www.chabad.org/WebServices/RemoteCall/Get_Locations";
const ZMANIM_URL = "https://www.chabad.org/webservices/zmanim/zmanim/Get_Zmanim";
const MONTH_SECONDS = 30 * 24 * 60 * 60;

export interface LocationSuggestion {
    id: string;
    type: string; // "1" for a city, "2" for a US ZIP code
    title: string;
}

export interface ResolvedLocation {
    lat: number;
    lng: number;
    candleMinutes: number | null;
}

async function request(url: string): Promise<string> {
    const res = await fetch(url, {
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
        next: { revalidate: MONTH_SECONDS },
    });
    if (!res.ok) throw new Error(`chabad.org answered ${res.status}`);
    return res.text();
}

function cleanTitle(title: string): string {
    return title
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&amp;/g, "&")
        .replace(/&apos;/g, "'")
        .replace(/\s+/g, " ")
        .trim();
}

export async function searchLocations(query: string): Promise<LocationSuggestion[]> {
    const body = await request(`${SEARCH_URL}?location=${encodeURIComponent(query)}`);
    // It sometimes answers in XML whatever the Accept header says.
    const raw: { Title: string; Value: string; ItemType: string }[] = body.trimStart().startsWith("{")
        ? JSON.parse(body).Suggestions ?? []
        : [...body.matchAll(/<Title>(.*?)<\/Title>\s*<Value>(.*?)<\/Value>\s*<ItemType>(.*?)<\/ItemType>/g)]
            .map(([, Title, Value, ItemType]) => ({ Title, Value, ItemType }));
    return raw
        .filter((s) => /^[12]$/.test(s.ItemType) && /^\d{1,6}$/.test(s.Value))
        .slice(0, 6)
        .map((s) => ({ id: s.Value, type: s.ItemType, title: cleanTitle(s.Title) }));
}

export async function resolveLocation(type: string, id: string): Promise<ResolvedLocation> {
    // Any date works; a fixed one keeps the answer cacheable.
    const params = new URLSearchParams({
        locationid: id, locationtype: type, aid: "143790", startdate: "1/1/2027", enddate: "1/1/2027",
    });
    const data = JSON.parse(await request(`${ZMANIM_URL}?${params}`));
    const lat = data.Coordinates?.Latitude;
    const lng = data.Coordinates?.Longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        throw new Error("chabad.org gave no coordinates");
    }
    const minutes = /is (\d+) min/.exec(data.LocationDetails ?? "")?.[1];
    return { lat, lng, candleMinutes: minutes ? Number(minutes) : null };
}
