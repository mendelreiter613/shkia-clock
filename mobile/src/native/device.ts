import { Geolocation } from "@capacitor/geolocation";
import { nearestCity } from "./cities";

// The phone's own location, in place of the browser's (src/lib/device.ts).
// With no internet it comes from the GPS satellites, which takes longer.

export const DEVICE_LOCATION_NAME = "Current Location";

const DENIED = "location permission denied";

export interface Spot {
    lat: number;
    lng: number;
}

// Asked twice in the time it takes to answer once, the phone would show its
// permission question twice.
let asking: Promise<void> | null = null;
function ensurePermission(): Promise<void> {
    asking ??= (async () => {
        let status = await Geolocation.checkPermissions();
        if (status.location !== "granted" && status.coarseLocation !== "granted") {
            status = await Geolocation.requestPermissions({ permissions: ["location", "coarseLocation"] });
        }
        if (status.location !== "granted" && status.coarseLocation !== "granted") throw new Error(DENIED);
    })().finally(() => { asking = null; });
    return asking;
}

export async function getDevicePosition(options?: { maximumAge?: number; timeout?: number }): Promise<Spot> {
    await ensurePermission();
    const maximumAge = options?.maximumAge ?? 60_000;
    const read = async (enableHighAccuracy: boolean, timeout: number) => {
        const { coords } = await Geolocation.getCurrentPosition({ enableHighAccuracy, timeout, maximumAge });
        return { lat: coords.latitude, lng: coords.longitude };
    };
    try {
        // Quick and easy on the battery: Wi-Fi and cell towers.
        return await read(false, 8_000);
    } catch {
        return read(true, 45_000);
    }
}

export async function nameDeviceSpot(spot: Spot): Promise<string> {
    try {
        const nearest = await nearestCity(spot);
        if (!nearest) return DEVICE_LOCATION_NAME;
        return nearest.km > 30 ? `Near ${nearest.city.name}` : nearest.city.name;
    } catch {
        return DEVICE_LOCATION_NAME;
    }
}

export function deviceErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (/denied|permission/i.test(message)) {
        return "Shkia Trusher isn't allowed to use your location. Allow it in your phone's settings under Apps, or type your city.";
    }
    if (/disabled|not enabled|turned off|settings/i.test(message)) {
        return "Your phone's location is off. Turn it on and try again, or type your city.";
    }
    return "Couldn't find where you are. With no internet this needs a clear view of the sky. Try again outside, or type your city.";
}
