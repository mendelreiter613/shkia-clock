import { NextRequest, NextResponse } from "next/server";
import { searchLocations } from "@/lib/chabadLocations";

export async function GET(request: NextRequest) {
    const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
    if (query.length < 2) return NextResponse.json([]);
    try {
        return NextResponse.json(await searchLocations(query), {
            headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
        });
    } catch (e) {
        console.error("City search failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "unavailable" }, { status: 502 });
    }
}
