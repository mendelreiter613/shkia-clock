# Shkia Trusher for Android

The real app: the website's screens built into the app, so it opens without a
browser and works without internet. It replaces the first version in
`../android`, which opened the website through Chrome. Keep that one: it's the
fallback if this has to be taken back (rebuild it with a higher versionCode).

- The screens and the zmanim come straight from `../src`, so the app and the
  site always agree. `vite.config.ts` lists the few files the app swaps for
  its own versions in `src/native` (location, city search, reminders, screen
  lock). Change a swapped file's exports on both sides.
- Reminders are set on the phone, 60 days ahead, and set again every time the
  app opens. Nothing about them is sent to a server.
- City search asks the website first and falls back to `public/cities.txt`
  (GeoNames, CC BY 4.0). `npm run cities` rebuilds that file.

Build for testing without counting in the site's stats:

    npx vite build --mode test; npx cap sync android; cd android; .\gradlew.bat assembleDebug

Build for Google Play: raise `versionCode` in `android/app/build.gradle`, then
run `scripts\release.ps1`.
