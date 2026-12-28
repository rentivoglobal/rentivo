import { createClient } from "npm:@supabase/supabase-js@2";

export const APP_URL = (Deno.env.get("APP_URL") || "https://www.rentivos.com.ng").replace(/\/$/, "");
export const PAYSTACK_SECRET_KEY = Deno.env.get("PAYSTACK_SECRET_KEY") || "";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const adminClient = () =>
  createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", {
    auth: { autoRefreshToken: false, persistSession: false }
  });

export interface Caller {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
}

/** The signed-in person making this call, or null. The public site key alone is not a person. */
export async function getCaller(req: Request, db = adminClient()): Promise<Caller | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return null;
  const { data: profile } = await db.from("users").select("id, email, full_name, role, is_active").eq("id", data.user.id).maybeSingle();
  return profile?.is_active ? (profile as Caller) : null;
}

export const isLister = (caller: Caller) => caller.role === "landlord" || caller.role === "agent";

export async function paystack(path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: init.method || "GET",
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined
  });
  const payload = await res.json().catch(() => ({}));
  return { ok: res.ok && payload.status === true, message: payload.message as string | undefined, data: payload.data };
}
