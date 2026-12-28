// Writes public/cities.txt, the city list that ships inside the app so search
// and place names work without internet. Source: GeoNames (geonames.org,
// CC BY 4.0) by way of the all-the-cities package. One city per line, biggest
// first: name, region, country code, population, latitude, longitude,
// and "x" for a neighborhood, which is searchable but not used to name a spot.
import { writeFileSync } from "node:fs";
import cities from "all-the-cities";

const REGIONS = {
    CA: { "01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON", "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU" },
    AU: { "01": "ACT", "02": "NSW", "03": "NT", "04": "QLD", "05": "SA", "06": "TAS", "07": "VIC", "08": "WA" },
    GB: { ENG: "England", SCT: "Scotland", WLS: "Wales", NIR: "Northern Ireland" },
};
const region = (c) => (c.country === "US" ? c.adminCode : REGIONS[c.country]?.[c.adminCode] ?? "");

const lines = cities
    .filter((c) => c.population >= 1000 && c.featureCode !== "PPLH" && c.featureCode !== "PPLQ" && c.featureCode !== "PPLW")
    .sort((a, b) => b.population - a.population)
    .map((c) => {
        const [lng, lat] = c.loc.coordinates;
        return [c.name, region(c), c.country, c.population, lat.toFixed(4), lng.toFixed(4), ...(c.featureCode === "PPLX" ? ["x"] : [])].join("\t");
    });
writeFileSync(new URL("../public/cities.txt", import.meta.url), lines.join("\n"));
console.log(`${lines.length} cities`);
