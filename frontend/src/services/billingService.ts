import { extractEdgeFunctionError, requireSupabase } from '../lib/supabase';
import { sendWaitingEmails } from './notificationsService';

export interface PlanNow {
  planCode: string; planName: string; amountKobo: number; status: string; periodEnd: string | null; graceUntil: string | null; entitlements: { active_listing_limit?: number; featured_spots?: number };
  liveListings: number; pausedByPlan: number; featuredUsed: number;
}
export interface PlanOption { code: string; name: string; amount: number; listings: number; featured: number }
export interface Payment { id: string; provider_reference: string; amount_kobo: number; status: 'pending' | 'success' | 'failed' | 'refunded'; channel: string | null; paid_at: string | null; created_at: string; user?: { full_name: string; email: string } | null }

export const paidFor = (p: Payment) => (p.provider_reference.startsWith('boost_') ? 'Boost' : 'Plan');
const COLUMNS = 'id, provider_reference, amount_kobo, status, channel, paid_at, created_at';

async function call<T>(name: string, body: object, fallback: string): Promise<T> {
  const { data, error } = await requireSupabase().functions.invoke(name, { body });
  // The message our own server wrote is safe to show as it is.
  if (error) throw Object.assign(new Error(await extractEdgeFunctionError(error, fallback)), { code: 'P0001' });
  return data as T;
}

export const billingService = {
  async now(userId: string): Promise<PlanNow> {
    const { data, error } = await requireSupabase().rpc('get_current_entitlements', { p_user_id: userId });
    if (error) throw error;
    return data as PlanNow;
  },
  async plans(): Promise<PlanOption[]> {
    const { data, error } = await requireSupabase().from('subscription_plans').select('code, name, amount_kobo, entitlements').eq('audience', 'lister').eq('is_active', true).order('amount_kobo', { ascending: true });
    if (error) throw error;
    return (data || []).map((p) => ({ code: p.code, name: p.name, amount: p.amount_kobo / 100, listings: Number(p.entitlements?.active_listing_limit || 0), featured: Number(p.entitlements?.featured_spots || 0) }));
  },
  /** What a boost costs and how long it lasts, as set by the team. */
  async boostOffer(): Promise<{ price: number; days: number }> {
    const { data, error } = await requireSupabase().from('app_settings').select('key, value').in('key', ['boost_price_kobo', 'boost_days']);
    if (error) throw error;
    const get = (k: string) => Number(data?.find((r) => r.key === k)?.value || 0);
    return { price: get('boost_price_kobo') / 100, days: get('boost_days') };
  },
  /** Opens Paystack. Nothing is charged until they pay there. */
  async pay(what: { planCode: string } | { boostListingId: string }): Promise<void> {
    const { authorizationUrl } = await call<{ authorizationUrl: string }>('subscription-initialize', what, 'The payment page did not open. Nothing was charged.');
    window.location.assign(authorizationUrl);
  },
  async cancel(): Promise<string> { return (await call<{ accessUntil: string }>('subscription-cancel', {}, 'Your plan was not cancelled.')).accessUntil; },
  async useFeaturedSpot(listingId: string): Promise<void> {
    const { error } = await requireSupabase().rpc('use_featured_spot', { p_listing_id: listingId });
    if (error) throw error;
  },
  async mine(userId: string): Promise<Payment[]> {
    const { data, error } = await requireSupabase().from('billing_transactions').select(COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data as Payment[];
  },
  async byReference(reference: string): Promise<Payment | null> {
    const { data, error } = await requireSupabase().from('billing_transactions').select(COLUMNS).eq('provider_reference', reference).maybeSingle();
    if (error) throw error;
    return data as Payment | null;
  },
  /* ---- The Rentivo team ---- */
  async all(): Promise<Payment[]> {
    const { data, error } = await requireSupabase().from('billing_transactions').select(`${COLUMNS}, user:users(full_name, email)`).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return data as unknown as Payment[];
  },
  /** Returns anything the team still has to do by hand. */
  async refund(transactionId: string, reason: string): Promise<string> { const r = await call<{ note?: string }>('paystack-refund', { transactionId, reason }, 'The refund did not go through.'); sendWaitingEmails(); return r.note || ''; }
};
