// Reads the push endpoint a device sends with its own requests. Knowing it
// (an unguessable URL) is what proves the request comes from that device.
export async function readEndpoint(request: Request): Promise<string | null> {
    try {
        const { endpoint } = await request.json();
        return typeof endpoint === "string" && endpoint.startsWith("https://") && endpoint.length <= 1000 ? endpoint : null;
    } catch {
        return null;
    }
}
