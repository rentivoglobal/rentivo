import { adminClient, cors, getCaller, json, paystack } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = adminClient();
    const caller = await getCaller(req, db);
    if (!caller) return json({ error: "Sign in first." }, 401);
    const { data: sub } = await db.from("subscriptions")
      .select("id, status, provider_subscription_code, provider_email_token, current_period_end")
      .eq("user_id", caller.id).eq("audience", "lister").in("status", ["active", "non-renewing", "attention"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!sub) return json({ error: "You are not on a paid plan." }, 404);
    if (sub.status === "non-renewing") return json({ accessUntil: sub.current_period_end });
    if (!sub.provider_subscription_code || !sub.provider_email_token) {
      // Saying "cancelled" while Paystack keeps charging would be worse than saying no.
      console.error("Subscription has no Paystack codes:", sub.id);
      return json({ error: "We could not reach Paystack to stop this plan. Contact us and we will stop it for you." }, 409);
    }
    const stopped = await paystack("/subscription/disable", { method: "POST", body: { code: sub.provider_subscription_code, token: sub.provider_email_token } });
    if (!stopped.ok) throw new Error(stopped.message);
    const now = new Date().toISOString();
    const { error } = await db.from("subscriptions").update({ status: "non-renewing", cancel_at_period_end: true, cancelled_at: now, updated_at: now }).eq("id", sub.id);
    if (error) throw error;
    return json({ accessUntil: sub.current_period_end });
  } catch (err) {
    console.error("subscription-cancel:", err);
    return json({ error: "The plan was not cancelled. Try again in a minute, or contact us." }, 500);
  }
});
