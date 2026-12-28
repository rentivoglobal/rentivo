import { type Home, noticeEmail } from "./email.ts";
import { APP_URL, adminClient } from "./http.ts";

interface Waiting { id: string; email: string; full_name: string; title: string; body: string; link: string; link_label: string }
type Db = ReturnType<typeof adminClient>;

/** Every email leaves through here: same sender, a plain-text copy, and somewhere for replies to go. */
export async function sendEmail(to: { email: string; name?: string }, subject: string, mail: { html: string; text: string }, tag: string): Promise<string> {
  const key = (Deno.env.get("BREVO_API_KEY") || "").trim();
  if (!key) return "BREVO_API_KEY is not set, so no email can be sent.";
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Rentivo", email: "info@rentivos.com.ng" },
        replyTo: { name: "Rentivo", email: "info@rentivos.com.ng" },
        to: [{ email: to.email, name: to.name || undefined }],
        subject, htmlContent: mail.html, textContent: mail.text, tags: [tag]
      })
    });
    return res.ok ? "" : `${res.status} ${(await res.text()).slice(0, 200)}`;
  } catch (err) {
    return String(err).slice(0, 200);
  }
}

/** The home a message is about, so the email can show it. An email without one still goes out. */
async function homeFor(db: Db, n: Waiting & { user_id?: string }): Promise<Home | null> {
  const cols = "title, price_amount, billing_period, bedrooms, areas(name), listing_photos(url, sort_order)";
  const uuid = "([0-9a-f-]{36})";
  let listing = new RegExp(`^/lister/listings/${uuid}`).exec(n.link)?.[1] || new RegExp(`^/admin/listings/${uuid}`).exec(n.link)?.[1];
  const enquiry = new RegExp(`^/account/enquiries/${uuid}`).exec(n.link)?.[1];
  const token = /[?&]token=([0-9a-f]+)/.exec(n.link)?.[1];
  if (enquiry || token) {
    const hash = token && Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), (b) => b.toString(16).padStart(2, "0")).join("");
    const { data } = await db.from("availability_requests").select("listing_id").eq(enquiry ? "id" : "email_confirmation_token_hash", enquiry || hash).maybeSingle();
    listing = data?.listing_id;
  }
  const title = /"(.*)"/.exec(n.title)?.[1];
  if (!listing && !(title && n.user_id)) return null;
  const base = db.from("listings").select(cols);
  const { data } = await (listing ? base.eq("id", listing) : base.eq("owner_user_id", n.user_id!).eq("title", title!)).limit(1);
  // deno-lint-ignore no-explicit-any
  const row = data?.[0] as any;
  if (!row) return null;
  const photos = [...(row.listing_photos || [])].sort((a, b) => a.sort_order - b.sort_order);
  return { title: row.title, area: row.areas?.name, price: row.price_amount, period: row.billing_period, bedrooms: row.bedrooms, photo: photos[0]?.url };
}

/** Sends every email that is waiting. Two copies running at once can never send the same one. */
export async function sendWaitingEmails(db = adminClient()): Promise<{ sent: number; failed: number }> {
  if (!(Deno.env.get("BREVO_API_KEY") || "").trim()) {
    console.error("BREVO_API_KEY is not set, so no email can be sent.");
    return { sent: 0, failed: 0 };
  }
  const { data, error } = await db.rpc("claim_notification_emails", { p_limit: 30 });
  if (error) throw error;

  const waiting = (data || []) as Waiting[];
  const { data: rows } = waiting.length ? await db.from("notifications").select("id, kind, user_id").in("id", waiting.map((n) => n.id)) : { data: [] };
  const extra = new Map((rows || []).map((r) => [r.id, r]));

  let sent = 0;
  let failed = 0;
  await Promise.all(waiting.map(async (n) => {
    const kind = extra.get(n.id)?.kind || "";
    const home = await homeFor(db, { ...n, user_id: extra.get(n.id)?.user_id }).catch(() => null);
    const problem = await sendEmail({ email: n.email, name: n.full_name }, n.title, noticeEmail({ ...n, kind, home }, APP_URL), kind || "notice");
    if (problem) {
      failed++;
      console.error("Email was not sent:", n.id, problem);
    } else sent++;
    await db.from("notifications")
      .update(problem ? { email_status: "failed", email_error: problem } : { email_status: "sent", email_sent_at: new Date().toISOString(), email_error: null })
      .eq("id", n.id);
  }));
  return { sent, failed };
}
