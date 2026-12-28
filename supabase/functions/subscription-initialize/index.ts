import { adminClient, APP_URL, cors, getCaller, isLister, json, paystack, PAYSTACK_SECRET_KEY } from "../_shared/http.ts";

/** Starts a payment for a plan ({ planCode }) or for boosting one listing ({ boostListingId }). */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = adminClient();
    const caller = await getCaller(req, db);
    if (!caller || !isLister(caller)) return json({ error: "Only landlords and agents pay on Rentivo. Renters never do." }, 401);
    if (!PAYSTACK_SECRET_KEY) return json({ error: "Payments are not working right now. Nothing was charged." }, 503);
    const { planCode, boostListingId } = await req.json().catch(() => ({}));

    let amount: number;
    let reference: string;
    let metadata: Record<string, unknown>;
    let plan: string | undefined;
    const stamp = `${caller.id.slice(0, 8)}_${Date.now()}`;

    if (boostListingId) {
      const { data: listing } = await db.from("listings").select("id").eq("id", boostListingId).eq("owner_user_id", caller.id).eq("status", "active").maybeSingle();
      if (!listing) return json({ error: "Only a live listing can be boosted." }, 400);
      const { data: price } = await db.from("app_settings").select("value").eq("key", "boost_price_kobo").single();
      if (!price) throw new Error("No boost price is set");
      amount = price.value;
      reference = `boost_${stamp}`;
      metadata = { kind: "boost", userId: caller.id, listingId: listing.id };
    } else {
      const { data: row } = await db.from("subscription_plans").select("id, code, name, audience, amount_kobo, paystack_plan_code, is_free")
        .eq("code", String(planCode || "")).eq("is_active", true).maybeSingle();
      if (!row || row.is_free || row.audience !== "lister") return json({ error: "Pick one of the plans shown." }, 400);
      plan = row.paystack_plan_code || undefined;
      if (!plan) {
        const made = await paystack("/plan", { method: "POST", body: { name: `Rentivo ${row.name}, monthly`, amount: row.amount_kobo, interval: "monthly", currency: "NGN" } });
        if (!made.ok || !made.data?.plan_code) throw new Error(`Paystack plan was not created: ${made.message}`);
        plan = made.data.plan_code as string;
        const { error } = await db.from("subscription_plans").update({ paystack_plan_code: plan }).eq("id", row.id);
        if (error) throw error;
      }
      amount = row.amount_kobo;
      reference = `sub_${stamp}`;
      metadata = { kind: "plan", userId: caller.id, planCode: row.code };
    }

    const started = await paystack("/transaction/initialize", {
      method: "POST",
      body: { email: caller.email, amount, currency: "NGN", plan, reference, metadata, callback_url: `${APP_URL}/lister/payment` }
    });
    if (!started.ok || !started.data?.authorization_url) throw new Error(`Paystack did not start the payment: ${started.message}`);
    return json({ reference, authorizationUrl: started.data.authorization_url });
  } catch (err) {
    console.error("subscription-initialize:", err);
    return json({ error: "The payment page did not open. Nothing was charged. Try again in a minute." }, 500);
  }
});
