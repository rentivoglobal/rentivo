import { cors, json } from "../_shared/http.ts";
import { sendWaitingEmails } from "../_shared/notifications.ts";

// Takes nothing from the caller: it only sends what the database has already written.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    return json(await sendWaitingEmails());
  } catch (err) {
    console.error("send-notifications:", err);
    return json({ error: "Emails could not be sent just now." }, 500);
  }
});
