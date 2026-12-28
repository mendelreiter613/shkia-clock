// Finding a city by name. The Android app swaps this file for its own version
// (mobile/src/native/citySearch.ts), which also works without internet.

export interface CityResult {
    display_name: string;
    name: string;
    // Chabad.org's own entry for the city, looked up when it's picked.
    chabad?: { type: string; id: string };
    // Already known when the result came from OpenStreetMap.
    coords?: { lat: number; lng: number };
}

export interface CitySpot {
    lat: number;
    lng: number;
    candleMinutes?: number;
}

// Chabad.org's city list comes first, so the zmanim here are for the same spot
// as theirs. OpenStreetMap covers places it doesn't list, or if it's down.
async function searchChabad(query: string, signal?: AbortSignal): Promise<CityResult[]> {
    const res = await fetch(`/api/locations?q=${encodeURIComponent(query)}`, { signal });
    if (!res.ok) return [];
    const data: { id: string; type: string; title: string }[] = await res.json();
    return data.map(({ id, type, title }) => ({
        display_name: title,
        name: title.split(",")[0],
        chabad: { type, id },
    }));
}

async function searchOpenStreetMap(query: string, signal?: AbortSignal): Promise<CityResult[]> {
    const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5`,
        { signal }
    );
    const data: { display_name: string; lat: string; lon: string }[] = await res.json();
    return data.map((item) => ({
        display_name: item.display_name,
        name: item.display_name.split(",")[0],
        coords: { lat: parseFloat(item.lat), lng: parseFloat(item.lon) },
    }));
}

export async function searchCities(query: string, signal?: AbortSignal): Promise<CityResult[]> {
    const cities = await searchChabad(query, signal);
    return cities.length > 0 ? cities : searchOpenStreetMap(query, signal);
}

// The coordinates of a picked city. Throws if they can't be found.
export async function resolveCity(city: CityResult): Promise<CitySpot> {
    if (city.coords) return city.coords;
    if (!city.chabad) throw new Error("not found");
    const res = await fetch(`/api/locations/${city.chabad.type}/${city.chabad.id}`);
    if (res.ok) {
        const spot: { lat: number; lng: number; candleMinutes: number | null } = await res.json();
        return { lat: spot.lat, lng: spot.lng, candleMinutes: spot.candleMinutes ?? undefined };
    }
    const [match] = await searchOpenStreetMap(city.display_name);
    if (!match?.coords) throw new Error("not found");
    return match.coords;
}

// What to say when a search finds nothing, if anything.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the app's version needs the query
export function noResultsMessage(query: string): string | null {
    return null;
}
