import { adminClient, cors, getCaller, isLister, json, paystack, PAYSTACK_SECRET_KEY } from "../_shared/http.ts";

const MAX_CHECKS_PER_DAY = 10;
const words = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z]+/).filter((w) => w.length > 1);

/** Two names in common, or the only one there is. Banks put names in any order and add middle names. */
export function namesMatch(theirs: string, bank: string): boolean {
  const bankWords = new Set(words(bank));
  const own = [...new Set(words(theirs))];
  const same = own.filter((w) => bankWords.has(w)).length;
  return own.length > 0 && same >= Math.min(2, own.length);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = adminClient();
    // Looking up whose account a number belongs to must never be open to the public.
    const caller = await getCaller(req, db);
    if (!caller || !isLister(caller)) return json({ error: "Sign in with a landlord or agent account." }, 401);
    if (!PAYSTACK_SECRET_KEY) return json({ error: "The bank check is not working right now.", unavailable: true }, 503);

    const { accountNumber = "", bankCode = "" } = await req.json().catch(() => ({}));
    if (!/^\d{10}$/.test(String(accountNumber))) return json({ error: "Account numbers have 10 digits. Check yours." }, 400);
    if (!/^\w{2,10}$/.test(String(bankCode))) return json({ error: "Pick your bank." }, 400);

    const { data: before } = await db.from("bank_name_checks").select("checks_today, checked_at").eq("user_id", caller.id).maybeSingle();
    const sameDay = before && new Date(before.checked_at).toDateString() === new Date().toDateString();
    const checksToday = (sameDay ? before.checks_today : 0) + 1;
    if (checksToday > MAX_CHECKS_PER_DAY) {
      return json({ error: "You have checked a lot of accounts today. Send us a bank letter instead, or try tomorrow.", unavailable: true }, 429);
    }

    const result = await paystack(`/bank/resolve?account_number=${accountNumber}&bank_code=${bankCode}`).catch(() => null);
    if (!result) return json({ error: "The bank check is not working right now.", unavailable: true }, 503);
    const accountName = String(result.data?.account_name || "").trim();
    if (!result.ok || !accountName) {
      return json({ error: "We could not find that account. Check the number and the bank." }, 400);
    }

    const matched = namesMatch(caller.full_name, accountName);
    const { error } = await db.from("bank_name_checks").upsert({
      user_id: caller.id, bank_code: bankCode, account_number: accountNumber, account_name: accountName,
      name_compared: caller.full_name, matched, checks_today: checksToday, checked_at: new Date().toISOString()
    });
    if (error) throw error;
    return json({ accountName, matched });
  } catch (err) {
    console.error("resolve-bank-account:", err);
    return json({ error: "The bank check is not working right now.", unavailable: true }, 500);
  }
});
