import { NextResponse } from "next/server";
import { readEndpoint } from "@/lib/apiInput";
import { deliveryStatus } from "@/lib/pushServer";

export const dynamic = "force-dynamic";

// Whether this device's latest reminder and test actually reached it.
export async function POST(request: Request) {
    const endpoint = await readEndpoint(request);
    if (!endpoint) return NextResponse.json({ error: "Invalid endpoint" }, { status: 400 });
    try {
        return NextResponse.json((await deliveryStatus(endpoint)) ?? { subscribed: false });
    } catch (e) {
        console.error("Reading delivery status failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "Could not read status" }, { status: 500 });
    }
}
