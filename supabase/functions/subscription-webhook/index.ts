// The same as paystack-webhook: passes the signed message on untouched, and that one checks the signature.
Deno.serve(async (req) => {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/paystack-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-paystack-signature": req.headers.get("x-paystack-signature") || "" },
    body: await req.arrayBuffer()
  }).catch((err) => {
    console.error("paystack-webhook could not be reached:", err);
    return new Response("try again", { status: 500 });
  });
  return new Response(await res.text(), { status: res.status });
});
