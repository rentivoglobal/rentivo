import { adminClient, cors, getCaller, json, paystack } from "../_shared/http.ts";
import { sendWaitingEmails } from "../_shared/notifications.ts";

/** Pays back a plan or boost payment. The record only changes once Paystack has accepted the refund. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = adminClient();
    const caller = await getCaller(req, db);
    if (caller?.role !== "admin") return json({ error: "Only the Rentivo team can do this." }, 401);
    const { transactionId, reason } = await req.json().catch(() => ({}));
    if (String(reason || "").trim().length < 5) return json({ error: "Say why, in a sentence." }, 400);

    const { data: tx } = await db.from("billing_transactions").select("id, user_id, provider_reference, amount_kobo, status").eq("id", transactionId).maybeSingle();
    if (!tx) return json({ error: "That payment was not found." }, 404);
    if (tx.status !== "success") return json({ error: "This payment has already been paid back, or never went through." }, 409);

    const refund = await paystack("/refund", { method: "POST", body: { transaction: tx.provider_reference, merchant_note: String(reason).slice(0, 200) } });
    if (!refund.ok) return json({ error: `Paystack did not accept the refund: ${refund.message || "no reason given"}` }, 502);

    const { data: end, error } = await db.rpc("settle_refund", { p_transaction_id: tx.id });
    if (error) console.error("Refund went through but was not recorded:", tx.id, error);
    // The money is already on its way back, so a problem from here on is a note for the team, not a failure.
    let note = error ? "The money is on its way back, but we could not end what it paid for. Check their plan." : "";
    if (end?.ended === "plan" && end.renews) {
      const stopped = end.code && end.token ? await paystack("/subscription/disable", { method: "POST", body: { code: end.code, token: end.token } }) : { ok: false };
      if (!stopped.ok) note = "Paystack may still charge them next month. Turn off their subscription in the Paystack dashboard.";
    }
    await db.from("audit_logs").insert({ actor_user_id: caller.id, action: "payment_refunded", entity_type: "billing_transaction", entity_id: tx.id, metadata: { reason } });
    await db.from("notifications").insert({
      user_id: tx.user_id, kind: "plan", title: "We have paid you back", link: "/lister/subscription", link_label: "See your payments",
      body: `₦${(Number(tx.amount_kobo) / 100).toLocaleString("en-NG")} is on its way to the card or account you paid with. Banks can take up to 10 working days to show it.`
    });
    await sendWaitingEmails(db).catch(() => {});
    return json({ status: "refunded", ended: end?.ended || "nothing", note });
  } catch (err) {
    console.error("paystack-refund:", err);
    return json({ error: "We could not tell whether the refund went through. Check Paystack before trying again." }, 500);
  }
});
