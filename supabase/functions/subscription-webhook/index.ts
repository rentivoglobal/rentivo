import { paystackWebhook } from "../_shared/paystack-events.ts";

// paystack-webhook and subscription-webhook do the same thing, so either address can be set in Paystack.
Deno.serve(paystackWebhook);
