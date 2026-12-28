import { createClient } from "npm:@supabase/supabase-js@2";
import { renderEmail } from "../_shared/email.ts";
import { sendEmail } from "../_shared/notifications.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const jsonHeaders = { ...cors, "Content-Type": "application/json" };

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return jsonResponse({ success: false, error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const brevoApiKey = Deno.env.get("BREVO_API_KEY")?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ success: false, delivered: false, error: "Supabase admin service is not configured." }, 503);
  }
  if (!brevoApiKey) {
    return jsonResponse({ success: false, delivered: false, error: "BREVO_API_KEY is not configured in Supabase Edge Function secrets." }, 503);
  }

  const accessToken = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!accessToken) return jsonResponse({ success: false, delivered: false, error: "Sign in as an administrator to send invitations." }, 401);

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return jsonResponse({ success: false, delivered: false, error: "Your administrator session is invalid or expired." }, 401);
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from("users")
    .select("role, is_active")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not verify admin invitation sender:", profileError.message);
    return jsonResponse({ success: false, delivered: false, error: "Could not verify administrator access." }, 500);
  }
  if (!profile || profile.role !== "admin" || !profile.is_active) {
    return jsonResponse({ success: false, delivered: false, error: "Only active administrators can send team invitations." }, 403);
  }

  let payload: {
    recipientEmail?: string;
    recipientName?: string;
    invitedByName?: string;
    role?: string;
    inviteUrl?: string;
    notes?: string;
    expiresInDays?: number;
  };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ success: false, delivered: false, error: "Invalid request body." }, 400);
  }

  const recipientEmail = payload.recipientEmail?.trim().toLowerCase();
  const recipientName = payload.recipientName?.trim();
  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return jsonResponse({ success: false, delivered: false, error: "A valid recipient email is required." }, 400);
  }
  if (!recipientName || !payload.inviteUrl) {
    return jsonResponse({ success: false, delivered: false, error: "Recipient name and invitation URL are required." }, 400);
  }

  let inviteUrl: URL;
  try {
    inviteUrl = new URL(payload.inviteUrl);
  } catch {
    return jsonResponse({ success: false, delivered: false, error: "Invitation URL is invalid." }, 400);
  }
  if (inviteUrl.protocol !== "https:" && inviteUrl.protocol !== "http:") {
    return jsonResponse({ success: false, delivered: false, error: "Invitation URL must use HTTP or HTTPS." }, 400);
  }

  const invitedByName = payload.invitedByName?.trim() || "The Rentivo team";
  const does = payload.role === "super_admin"
    ? "You will be able to do everything, including inviting other people."
    : payload.role === "auditor"
      ? "You will inspect homes and record what you find."
      : "You will check landlords, listings and reports.";
  const notes = payload.notes?.trim();
  const days = Number.isFinite(payload.expiresInDays) ? payload.expiresInDays : 7;
  const problem = await sendEmail({ email: recipientEmail, name: recipientName }, `${invitedByName} invited you to the Rentivo team`, renderEmail({
    title: "Join the Rentivo team", preview: `${invitedByName} invited you to help run Rentivo.`, scene: "team", chip: "Invitation", tone: "lilac",
    hello: recipientName.split(/\s+/)[0], text: [`${invitedByName} invited you to help run Rentivo. ${does}`], quote: notes || undefined,
    button: { label: "Accept the invitation", href: inviteUrl.href },
    after: `The invitation works for ${days} days. If you do not know ${invitedByName}, you can ignore this email.`,
    why: "You get this because someone on the Rentivo team invited you."
  }), "team_invitation");
  if (problem) {
    console.error("Invitation was not sent:", problem);
    return jsonResponse({ success: false, delivered: false, error: "The email service refused the invitation. Copy the invitation link and send it yourself." }, 502);
  }

  return jsonResponse({
    success: true,
    delivered: true
  });
});
