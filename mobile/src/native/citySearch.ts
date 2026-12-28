import { City, countryName, findCities } from "./cities";
import { siteRequest } from "./api";

// Finding a city, in place of src/lib/citySearch.ts. With internet it asks the
// website, which has chabad.org's own spot for each city and US ZIP codes.
// Without it, or if that's slow, it uses the list inside the app.

export interface CityResult {
    display_name: string;
    name: string;
    chabad?: { type: string; id: string };
    coords?: { lat: number; lng: number };
}

export interface CitySpot {
    lat: number;
    lng: number;
    candleMinutes?: number;
}

const ONLINE_TIMEOUT_MS = 4000;

// Whether the website answered the last search. A phone can be online with the
// website out of reach, for one behind a filter.
let siteAnswered = false;

const fromList = (c: City): CityResult => ({
    name: c.name,
    display_name: [c.name, c.region, countryName(c.country)].filter(Boolean).join(", "),
    coords: { lat: c.lat, lng: c.lng },
});

async function searchOnline(query: string): Promise<CityResult[]> {
    siteAnswered = false;
    if (!navigator.onLine) return [];
    try {
        const res = await siteRequest(`/api/locations?q=${encodeURIComponent(query)}`, { timeout: ONLINE_TIMEOUT_MS });
        if (res.status !== 200 || !Array.isArray(res.data)) return [];
        siteAnswered = true;
        return res.data.map(({ id, type, title }: { id: string; type: string; title: string }) => ({
            display_name: title,
            name: title.split(",")[0],
            chabad: { type, id },
        }));
    } catch {
        return [];
    }
}

export async function searchCities(query: string, signal?: AbortSignal): Promise<CityResult[]> {
    const online = await searchOnline(query);
    const results = online.length > 0 ? online : (await findCities(query)).map(fromList);
    // A newer search has started: let its results win.
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return results;
}

export async function resolveCity(city: CityResult): Promise<CitySpot> {
    if (city.coords) return city.coords;
    if (city.chabad) {
        try {
            const res = await siteRequest(`/api/locations/${city.chabad.type}/${city.chabad.id}`, { timeout: ONLINE_TIMEOUT_MS });
            if (res.status === 200 && Number.isFinite(res.data?.lat) && Number.isFinite(res.data?.lng)) {
                return { lat: res.data.lat, lng: res.data.lng, candleMinutes: res.data.candleMinutes ?? undefined };
            }
        } catch { /* lost the connection: try the list */ }
    }
    const [match] = await findCities(city.display_name, 1);
    if (!match) throw new Error("not found");
    return { lat: match.lat, lng: match.lng };
}

export function noResultsMessage(query: string): string {
    if (/^\s*\d+/.test(query)) {
        return siteAnswered ? "No ZIP code found. Try your city's name." : "Can't look up ZIP codes right now. Type your city's name instead.";
    }
    return siteAnswered ? "No city found with that name." : "No city found with that name. Try the nearest bigger city.";
}
