import { NextResponse } from "next/server";
import { markDelivered } from "@/lib/pushServer";

export const dynamic = "force-dynamic";

// The service worker posts here when it shows a reminder on the phone.
export async function POST(request: Request) {
    let id: unknown, token: unknown;
    try {
        ({ id, token } = await request.json());
    } catch {
        return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (!Number.isSafeInteger(id) || (id as number) <= 0 || typeof token !== "string" || token.length > 100) {
        return NextResponse.json({ error: "Invalid receipt" }, { status: 400 });
    }
    try {
        await markDelivered(id as number, token);
    } catch (e) {
        console.error("Saving delivery receipt failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "Could not save receipt" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
}
