import { createHmac, randomUUID } from "node:crypto";
import { cors, getCaller, json } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const privateKey = Deno.env.get("IMAGEKIT_PRIVATE_KEY");
  if (!privateKey) {
    console.error("IMAGEKIT_PRIVATE_KEY is not set.");
    return json({ error: "Photos cannot be added right now. Your listing is saved as a draft." }, 503);
  }
  if (!(await getCaller(req))) return json({ error: "Sign in to add photos." }, 401);

  const token = randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 1800;
  return json({ token, expire, signature: createHmac("sha1", privateKey).update(token + expire).digest("hex") });
});
