// Where the device is. The Android app swaps this file for its own version
// (mobile/src/native/device.ts), which asks the phone instead of the browser.

export const DEVICE_LOCATION_NAME = "Current Location";

export interface Spot {
    lat: number;
    lng: number;
}

export function getDevicePosition(options?: { maximumAge?: number; timeout?: number }): Promise<Spot> {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("No location on this browser"));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
            reject,
            options,
        );
    });
}

// What to call a spot that came from the device.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the app's version needs the spot
export async function nameDeviceSpot(spot: Spot): Promise<string> {
    return DEVICE_LOCATION_NAME;
}

// What to tell the user when the device's location can't be read, if anything.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- the app's version needs the error
export function deviceErrorMessage(error: unknown): string | null {
    return null;
}
