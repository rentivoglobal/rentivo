import { adminClient, cors, json } from "../_shared/http.ts";
import { sendWaitingEmails } from "../_shared/notifications.ts";

// Runs the timed rules (reminders, pauses, ended plans) and sends the emails they create.
// Safe to call at any time: every rule only acts once on each thing.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = adminClient();
    const { data, error } = await db.rpc("run_scheduled_rules");
    if (error) throw error;
    const emails = await sendWaitingEmails(db);
    return json({ rules: data, emails });
  } catch (err) {
    console.error("escalate-requests:", err);
    return json({ error: "The timed rules could not run." }, 500);
  }
});
