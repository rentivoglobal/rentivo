import { emailFoot, emailHead } from "../send-email/common.ts";
import { APP_URL, adminClient } from "./http.ts";

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

interface Waiting {
  id: string;
  email: string;
  full_name: string;
  title: string;
  body: string;
  link: string;
  link_label: string;
}

export function renderEmail(n: Waiting): string {
  const font = "font-family:'Plus Jakarta Sans',-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  // Links are always to this site, whatever the row says.
  const href = escapeHtml(APP_URL + (n.link.startsWith("/") && !n.link.startsWith("//") ? n.link : "/"));
  const first = escapeHtml((n.full_name || "").trim().split(/\s+/)[0] || "there");
  return `${emailHead(escapeHtml(n.title), escapeHtml(n.body.slice(0, 120)))}
<tr><td style="padding:32px;" class="px">
  <p style="margin:0 0 12px;${font};font-size:15px;color:#5D5D78;">Hello ${first},</p>
  <h1 class="h1" style="margin:0 0 12px;${font};font-size:24px;line-height:1.3;color:#000052;">${escapeHtml(n.title)}</h1>
  <p style="margin:0 0 24px;${font};font-size:16px;line-height:1.6;color:#11112B;">${escapeHtml(n.body)}</p>
  <a href="${href}" style="display:inline-block;background:#000052;color:#ffffff;text-decoration:none;${font};font-size:16px;font-weight:700;padding:14px 24px;border-radius:12px;">${escapeHtml(n.link_label)}</a>
</td></tr>
${emailFoot("Rentivo never asks you to pay to view a home.")}`;
}

/** Sends every email that is waiting. Two copies running at once can never send the same one. */
export async function sendWaitingEmails(db = adminClient()): Promise<{ sent: number; failed: number }> {
  const key = (Deno.env.get("BREVO_API_KEY") || "").trim();
  if (!key) {
    console.error("BREVO_API_KEY is not set, so no email can be sent.");
    return { sent: 0, failed: 0 };
  }
  const { data, error } = await db.rpc("claim_notification_emails", { p_limit: 30 });
  if (error) throw error;

  let sent = 0;
  let failed = 0;
  await Promise.all(((data || []) as Waiting[]).map(async (n) => {
    let problem = "";
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender: { name: "Rentivo", email: "info@rentivos.com.ng" },
          to: [{ email: n.email, name: n.full_name || undefined }],
          subject: n.title,
          htmlContent: renderEmail(n)
        })
      });
      if (!res.ok) problem = `${res.status} ${(await res.text()).slice(0, 200)}`;
    } catch (err) {
      problem = String(err).slice(0, 200);
    }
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
