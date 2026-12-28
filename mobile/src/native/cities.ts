import { distanceKm } from "@/lib/geo";

// The city list inside the app (public/cities.txt), so finding a city and
// naming the phone's own spot both work without internet.
export interface City {
    name: string;
    region: string;
    country: string; // ISO code
    population: number;
    lat: number;
    lng: number;
    neighborhood: boolean;
}

// Spellings people type that the list doesn't have, and a few neighborhoods
// it leaves out.
const EXTRA: [name: string, region: string, country: string, lat: number, lng: number][] = [
    ["Yerushalayim", "", "IL", 31.769, 35.2163],
    ["Tzfas", "", "IL", 32.9646, 35.496],
    ["Tzfat", "", "IL", 32.9646, 35.496],
    ["Teveria", "", "IL", 32.7922, 35.5312],
    ["Beitar Illit", "", "IL", 31.6967, 35.1156],
    ["Kfar Chabad", "", "IL", 31.9886, 34.8503],
    ["Crown Heights", "NY", "US", 40.6694, -73.9422],
    ["Boro Park", "NY", "US", 40.634, -73.9925],
    ["Flatbush", "NY", "US", 40.6409, -73.9624],
    ["Williamsburg", "NY", "US", 40.7081, -73.9571],
    ["Five Towns", "NY", "US", 40.6224, -73.7285],
];

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['’`.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string): string {
    try {
        return countryNames.of(code) ?? code;
    } catch {
        return code;
    }
}

let loading: Promise<{ cities: City[]; keys: string[] }> | null = null;
function load() {
    loading ??= fetch("/cities.txt").then((r) => r.text()).then((text) => {
        const cities = text.split("\n").map((line) => {
            const [name, region, country, population, lat, lng, x] = line.split("\t");
            return { name, region, country, population: Number(population), lat: Number(lat), lng: Number(lng), neighborhood: x === "x" };
        });
        for (const [name, region, country, lat, lng] of EXTRA) cities.push({ name, region, country, population: 0, lat, lng, neighborhood: false });
        return { cities, keys: cities.map((c) => norm(c.name)) };
    });
    loading.catch(() => { loading = null; });
    return loading;
}

// Cities whose name starts with what was typed, exact names first and bigger
// places before smaller. "lakewood nj" and "Lakewood, NJ" both narrow it down.
export async function findCities(query: string, limit = 6): Promise<City[]> {
    const q = norm(query);
    if (q.length < 2) return [];
    const { cities, keys } = await load();
    const exact: City[] = [];
    const starts: City[] = [];
    const inside: City[] = [];
    for (let i = 0; i < cities.length; i++) {
        const key = keys[i];
        if (key === q) exact.push(cities[i]);
        else if (key && q.startsWith(`${key} `)) {
            const where = norm(`${cities[i].region} ${countryName(cities[i].country)} ${cities[i].country}`).split(" ");
            if (q.slice(key.length + 1).split(" ").every((word) => where.some((w) => w.startsWith(word)))) exact.push(cities[i]);
        } else if (starts.length < limit && key.startsWith(q)) starts.push(cities[i]);
        else if (inside.length < limit && key.includes(` ${q}`)) inside.push(cities[i]);
    }
    return [...exact, ...starts, ...inside].slice(0, limit);
}

// The place a spot belongs to: the nearest one, counting a big city as closer
// than the small places around it, since it reaches further out.
export async function nearestCity(spot: { lat: number; lng: number }): Promise<{ city: City; km: number } | null> {
    const { cities } = await load();
    let best: { city: City; km: number } | null = null;
    let bestScore = Infinity;
    for (const city of cities) {
        if (city.neighborhood) continue;
        // Most of the world is nowhere near: skip it before the slower math.
        if (Math.abs(city.lat - spot.lat) > 3) continue;
        const km = distanceKm(spot, city);
        if (km > 300) continue;
        const score = km / Math.max(city.population, 1000) ** 0.35;
        if (score < bestScore) {
            bestScore = score;
            best = { city, km };
        }
    }
    return best;
}
