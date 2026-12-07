"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LocationSelector from "@/components/LocationSelector";
import CountdownDisplay from "@/components/CountdownDisplay";
import { getZmanimData, ZmanimData } from "@/lib/zmanim";
import { AnimatePresence, motion } from "framer-motion";
import tz from "tz-lookup";
import { track } from "@/lib/analytics";

// How often to recompute zmanim for the current location. The countdown
// target and sun-position background are only as fresh as this data, so a
// tab left open across a day boundary (or just for hours) needs it
// refreshed periodically to keep both live and accurate.
const ZMANIM_REFRESH_MS = 10 * 60 * 1000;

// The last location picked, so the clock comes back after a reload or a trip
// to /stats instead of asking again. Only kept in this browser.
const LOCATION_KEY = "shkia-location";

// fromDevice: picked with "Use current location", so it should follow the
// device when it moves rather than stay pinned where it was first found.
type SavedLocation = { lat: number, lng: number, name: string, fromDevice?: boolean };

// Spots saved before fromDevice existed are recognised by their name.
const DEVICE_LOCATION_NAME = "Current Location";

// Re-check the device's position at most this often (on load and whenever the
// page comes back into view), and only move the clock when it has moved more
// than DEVICE_MOVE_KM: within a kilometre shkia shifts by a few seconds at
// most, and coarse Wi-Fi fixes jitter by hundreds of metres.
const DEVICE_RECHECK_MS = 5 * 60 * 1000;
const DEVICE_MOVE_KM = 1;

function distanceKm(a: { lat: number, lng: number }, b: { lat: number, lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function loadLocation(): SavedLocation | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOCATION_KEY) ?? "null");
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && typeof v.name === "string") {
      const fromDevice = v.fromDevice === true || (v.fromDevice === undefined && v.name === DEVICE_LOCATION_NAME);
      return { lat: v.lat, lng: v.lng, name: v.name, fromDevice };
    }
  } catch { /* storage blocked or bad JSON: just ask again */ }
  return null;
}

function saveLocation(loc: SavedLocation | null) {
  try {
    if (loc) localStorage.setItem(LOCATION_KEY, JSON.stringify(loc));
    else localStorage.removeItem(LOCATION_KEY);
  } catch { /* storage blocked: nothing to remember */ }
}

export default function Home() {
  const [location, setLocation] = useState<SavedLocation | null>(null);
  const [zmanim, setZmanim] = useState<ZmanimData | null>(null);
  // False until the saved location has been checked, so the city picker
  // doesn't flash up before a remembered city loads.
  const [restored, setRestored] = useState(false);

  const showLocation = (loc: SavedLocation) => {
    setLocation(loc);
    setZmanim(getZmanimData(loc.lat, loc.lng, tz(loc.lat, loc.lng)));
  };

  useEffect(() => {
    track({ event: "visit" });
    // Read storage after mount, not during render, so SSR and the first client render agree.
    const saved = loadLocation();
    if (saved) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- hydration guard, as above
        showLocation(saved);
      } catch {
        saveLocation(null);
      }
    }
    setRestored(true);
  }, []);

  const handleLocationFound = (lat: number, lng: number, name: string, fromDevice?: boolean) => {
    track({ event: "location_set", locationName: name });
    const loc = { lat, lng, name, fromDevice: fromDevice === true };
    saveLocation(loc);
    showLocation(loc);
    lastDeviceCheck.current = Date.now();
  };

  // A spot that came from the device follows the device: the saved position
  // shows straight away, then a fresh fix replaces it if the device has
  // moved since (a trip from Florida to New York, say). A city picked from
  // search stays put.
  const locationRef = useRef<SavedLocation | null>(null);
  const lastDeviceCheck = useRef(0);
  useEffect(() => { locationRef.current = location; }, [location]);

  const recheckDeviceLocation = useCallback(() => {
    const current = locationRef.current;
    if (!current?.fromDevice || !navigator.geolocation) return;
    if (Date.now() - lastDeviceCheck.current < DEVICE_RECHECK_MS) return;
    lastDeviceCheck.current = Date.now();
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latest = locationRef.current;
        // The user may have reset or picked a city while the fix was coming in.
        if (!latest?.fromDevice) return;
        const next = { lat: position.coords.latitude, lng: position.coords.longitude, name: latest.name, fromDevice: true };
        if (distanceKm(latest, next) < DEVICE_MOVE_KM) return;
        try {
          showLocation(next);
          saveLocation(next);
        } catch { /* bad coordinates: keep showing the last good spot */ }
      },
      // Denied or unavailable: keep showing the last known spot.
      () => {},
      { maximumAge: DEVICE_RECHECK_MS, timeout: 20000 }
    );
  }, []);

  // Declared after the ref sync above, so the ref is current when this runs.
  useEffect(() => {
    if (location?.fromDevice) recheckDeviceLocation();
  }, [location?.fromDevice, recheckDeviceLocation]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") recheckDeviceLocation();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [recheckDeviceLocation]);

  useEffect(() => {
    if (!location) return;
    const timeZone = tz(location.lat, location.lng);
    const interval = setInterval(() => {
      const data = getZmanimData(location.lat, location.lng, timeZone);
      if (data) setZmanim(data);
    }, ZMANIM_REFRESH_MS);
    return () => clearInterval(interval);
  }, [location]);

  // The interval alone would leave the countdown parked at 00:00:00 for up to
  // ZMANIM_REFRESH_MS after shkia, so also refresh just after it passes to
  // roll the target over to tomorrow's shkia right away.
  useEffect(() => {
    if (!location || !zmanim) return;
    const timeZone = tz(location.lat, location.lng);
    const msUntilShkia = zmanim.shkia.getTime() - Date.now();
    const timeout = setTimeout(() => {
      const data = getZmanimData(location.lat, location.lng, timeZone);
      if (data) setZmanim(data);
    }, Math.max(0, msUntilShkia) + 1000);
    return () => clearTimeout(timeout);
  }, [location, zmanim]);

  const handleReset = () => {
    saveLocation(null);
    setLocation(null);
    setZmanim(null);
  };

  return (
    // FIXED: h-[100dvh] prevents mobile cutoff
    <main className="h-[100dvh] w-full bg-deep-atmosphere relative selection:bg-white/20 overflow-hidden">
      <AnimatePresence mode="wait">
        {!restored ? null : location && zmanim ? (
          <motion.div
            key="countdown"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="w-full h-full"
          >
            <CountdownDisplay
              zmanim={zmanim}
              locationName={location.name}
              lat={location.lat}
              lng={location.lng}
              onReset={handleReset}
            />
          </motion.div>
        ) : (
          <motion.div
            key="selector"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, filter: 'blur(10px)' }}
            transition={{ duration: 0.5 }}
            className="w-full h-full bg-deep-atmosphere"
          >
            <LocationSelector onLocationFound={handleLocationFound} />
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}