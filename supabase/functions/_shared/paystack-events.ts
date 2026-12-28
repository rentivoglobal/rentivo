import { createHmac, timingSafeEqual } from "node:crypto";
import { adminClient, paystack, PAYSTACK_SECRET_KEY } from "./http.ts";
import { sendWaitingEmails } from "./notifications.ts";

type Db = ReturnType<typeof adminClient>;
const DAY = 86_400_000;

export const addMonth = (from: Date) => {
  const to = new Date(from);
  to.setUTCMonth(to.getUTCMonth() + 1);
  // 31 January plus a month is the end of February, not early March.
  if (to.getUTCDate() !== from.getUTCDate()) to.setUTCDate(0);
  return to;
};

/** When the time just paid for ends. Paying early adds to what is left; changing plan turns unused days into days on the new plan. */
export function nextPeriod(now: Date, current: { end: Date | null; samePlan: boolean; oldAmount: number; newAmount: number }): { start: Date; end: Date } {
  const left = current.end ? current.end.getTime() - now.getTime() : 0;
  if (left <= 0) return { start: now, end: addMonth(now) };
  if (current.samePlan) return { start: now, end: addMonth(current.end as Date) };
  const credit = current.newAmount > 0 ? left * (current.oldAmount / current.newAmount) : 0;
  return { start: now, end: new Date(addMonth(now).getTime() + Math.floor(credit / DAY) * DAY) };
}

const planOf = (row: any) => (Array.isArray(row?.plan) ? row.plan[0] : row?.plan);

async function currentSubscription(db: Db, userId: string) {
  const { data } = await db.from("subscriptions")
    .select("id, plan_id, provider_subscription_code, provider_email_token, current_period_end, plan:subscription_plans(id, code, name, amount_kobo)")
    .eq("user_id", userId).eq("audience", "lister").in("status", ["pending", "active", "non-renewing", "attention"])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as any;
}

async function findSubscription(db: Db, data: any) {
  const code = data.subscription_code || data.subscription?.subscription_code;
  if (code) {
    const { data: row } = await db.from("subscriptions").select("id, user_id").eq("provider_subscription_code", code).maybeSingle();
    if (row) return row as { id: string; user_id: string };
  }
  return null;
}

async function onCharge(db: Db, event: any): Promise<string> {
  const data = event.data || {};
  const meta = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  const reference = data.reference as string | undefined;
  if (!reference) return "no reference";
  if (String(data.currency || "").toUpperCase() !== "NGN") throw new Error(`Unexpected currency for ${reference}`);

  if (meta.kind === "boost") {
    const { error } = await db.rpc("record_boost", {
      p_listing_id: meta.listingId, p_user_id: meta.userId, p_reference: reference, p_amount_kobo: Number(data.amount)
    });
    if (error) throw error;
    await db.from("billing_transactions").upsert({
      user_id: meta.userId, provider: "paystack", provider_reference: reference, provider_transaction_id: String(data.id || ""),
      amount_kobo: data.amount, currency_code: "NGN", status: "success", channel: data.channel || null, paid_at: data.paid_at || new Date().toISOString(), raw_payload: event
    }, { onConflict: "provider_reference" });
    return "boost";
  }

  const { data: seen } = await db.from("billing_transactions").select("id, status").eq("provider_reference", reference).maybeSingle();
  if (seen?.status === "success" || seen?.status === "refunded") return "already recorded";

  // The first payment names the person. A renewal only names the Paystack customer and plan.
  let userId = meta.userId as string | undefined;
  if (!userId && data.customer?.customer_code) {
    const { data: row } = await db.from("subscriptions").select("user_id").eq("provider_customer_code", data.customer.customer_code)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    userId = row?.user_id;
  }
  const paystackPlan = data.plan?.plan_code || data.plan_object?.plan_code || (typeof data.plan === "string" ? data.plan : undefined);
  if (!userId || (!meta.planCode && !paystackPlan)) return "not a Rentivo plan";
  const { data: plan } = await db.from("subscription_plans").select("id, code, name, audience, amount_kobo")
    .eq(meta.planCode ? "code" : "paystack_plan_code", meta.planCode || paystackPlan).maybeSingle();
  if (!plan || plan.audience !== "lister") return "not a Rentivo plan";
  if (Number(data.amount) !== Number(plan.amount_kobo)) throw new Error(`The amount for ${reference} does not match ${plan.code}`);

  const now = new Date();
  const current = await currentSubscription(db, userId);
  const samePlan = current?.plan_id === plan.id;
  const period = nextPeriod(now, {
    end: current?.current_period_end ? new Date(current.current_period_end) : null,
    samePlan, oldAmount: Number(planOf(current)?.amount_kobo || 0), newAmount: Number(plan.amount_kobo)
  });

  const values: Record<string, unknown> = {
    user_id: userId, plan_id: plan.id, audience: "lister", provider: "paystack", status: "active",
    provider_customer_code: data.customer?.customer_code || null,
    current_period_start: period.start.toISOString(), current_period_end: period.end.toISOString(),
    grace_until: null, grace_reminders_sent: 0, cancel_at_period_end: false, cancelled_at: null, updated_at: now.toISOString()
  };
  if (!samePlan) Object.assign(values, { provider_subscription_code: null, provider_email_token: null });

  const { data: saved, error } = await (current
    ? db.from("subscriptions").update(values).eq("id", current.id)
    : db.from("subscriptions").insert(values)).select("id").single();
  if (error) throw error;

  const { error: txError } = await db.from("billing_transactions").upsert({
    user_id: userId, subscription_id: saved.id, provider: "paystack", provider_reference: reference,
    provider_transaction_id: String(data.id || ""), amount_kobo: data.amount, currency_code: "NGN", status: "success",
    channel: data.channel || null, paid_at: data.paid_at || now.toISOString(), raw_payload: event
  }, { onConflict: "provider_reference" });
  if (txError) throw txError;

  // Without this, someone who changes plan would be charged for both.
  if (current && !samePlan && current.provider_subscription_code && current.provider_email_token) {
    const stopped = await paystack("/subscription/disable", { method: "POST", body: { code: current.provider_subscription_code, token: current.provider_email_token } });
    if (!stopped.ok) console.error("The old plan is still renewing and must be stopped by hand:", current.provider_subscription_code, stopped.message);
  }

  if (!current || !samePlan) {
    await db.from("notifications").insert({
      user_id: userId, kind: "plan", title: `You are on ${plan.name}`, link: "/lister/subscription", link_label: "See your plan",
      body: `We received your payment of ₦${(Number(plan.amount_kobo) / 100).toLocaleString("en-NG")}. It renews on ${period.end.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}. You can cancel at any time.`
    });
  }
  return "plan paid";
}

export async function handleEvent(db: Db, event: any): Promise<string> {
  const data = event.data || {};
  const now = new Date().toISOString();
  switch (event.event) {
    case "charge.success":
      return onCharge(db, event);

    // Arrives just after the first payment and carries the codes needed to cancel later.
    case "subscription.create": {
      const { data: plan } = await db.from("subscription_plans").select("id").eq("paystack_plan_code", data.plan?.plan_code || "").maybeSingle();
      const { data: user } = await db.from("users").select("id").ilike("email", String(data.customer?.email || "").replace(/[%_\\]/g, "\\$&")).maybeSingle();
      if (!plan || !user) return "not a Rentivo plan";
      const { data: rows } = await db.from("subscriptions").update({
        provider_subscription_code: data.subscription_code, provider_email_token: data.email_token,
        provider_customer_code: data.customer?.customer_code || null, updated_at: now
      }).eq("user_id", user.id).eq("plan_id", plan.id).in("status", ["pending", "active", "non-renewing", "attention"]).select("id");
      // It can beat the payment here. Failing makes Paystack send it again.
      if (!rows?.length) throw new Error("The plan for this subscription is not recorded yet");
      return "codes saved";
    }

    case "subscription.disable":
    case "subscription.not_renew": {
      const row = await findSubscription(db, data);
      if (!row) return "unknown subscription";
      // What was paid for lasts until the end of the month.
      await db.from("subscriptions").update({ status: "non-renewing", cancel_at_period_end: true, cancelled_at: now, updated_at: now })
        .eq("id", row.id).in("status", ["active", "non-renewing"]);
      return "will not renew";
    }

    case "invoice.payment_failed": {
      const row = await findSubscription(db, data);
      if (!row) return "unknown subscription";
      const { data: setting } = await db.from("app_settings").select("value").eq("key", "payment_grace_days").maybeSingle();
      const grace = new Date(Date.now() + (setting?.value ?? 7) * DAY).toISOString();
      // Paystack retries, so a second failure must not start the days again.
      await db.from("subscriptions").update({ status: "attention", grace_until: grace, grace_reminders_sent: 0, updated_at: now })
        .eq("id", row.id).in("status", ["active", "non-renewing"]);
      await db.rpc("run_scheduled_rules");
      return "payment failed";
    }
    default:
      return "ignored";
  }
}

export async function paystackWebhook(req: Request): Promise<Response> {
  if (!PAYSTACK_SECRET_KEY) return new Response("not configured", { status: 503 });
  const raw = await req.text();
  const expected = createHmac("sha512", PAYSTACK_SECRET_KEY).update(raw).digest();
  const given = new Uint8Array((req.headers.get("x-paystack-signature") || "").match(/../g)?.map((b) => parseInt(b, 16)) || []);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response("invalid signature", { status: 401 });

  const db = adminClient();
  try {
    const outcome = await handleEvent(db, JSON.parse(raw));
    await sendWaitingEmails(db).catch((err) => console.error("Emails will go out on the next run:", err));
    return new Response(outcome, { status: 200 });
  } catch (err) {
    // A 500 makes Paystack try again, so a payment is never lost.
    console.error("Paystack event failed:", err);
    return new Response("try again", { status: 500 });
  }
}
