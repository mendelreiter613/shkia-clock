import { NextResponse } from "next/server";
import { readEndpoint } from "@/lib/apiInput";
import { requestTest } from "@/lib/pushServer";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    const endpoint = await readEndpoint(request);
    if (!endpoint) return NextResponse.json({ error: "Invalid endpoint" }, { status: 400 });
    try {
        const dueAt = await requestTest(endpoint);
        if (!dueAt) return NextResponse.json({ error: "A test is already on its way" }, { status: 429 });
        return NextResponse.json({ dueAt });
    } catch (e) {
        console.error("Scheduling test reminder failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({ error: "Could not schedule test" }, { status: 500 });
    }
}
