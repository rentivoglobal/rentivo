// Closed: every email now comes from send-notifications. This used to send any text to anyone, as Rentivo.
Deno.serve(() => new Response(JSON.stringify({ error: "This is no longer used." }), { status: 410, headers: { "Content-Type": "application/json" } }));
