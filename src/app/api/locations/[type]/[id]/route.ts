import { NextResponse } from "next/server";
import { resolveLocation } from "@/lib/chabadLocations";

export async function GET(_request: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
    const { type, id } = await params;
    if (!/^[12]$/.test(type) || !/^\d{1,6}$/.test(id)) {
        return NextResponse.json({ error: "bad location" }, { status: 400 });
    }
    try {
        return NextResponse.json(await resolveLocation(type, id), {
            headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
        });
    } catch (e) {
        console.error("City lookup failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "unavailable" }, { status: 502 });
    }
}
