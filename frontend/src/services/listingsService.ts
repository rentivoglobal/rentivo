import type { Listing, VerificationStatus } from '../types';
import { requireSupabase } from '../lib/supabase';
import { sendWaitingEmails } from './notificationsService';
import { mapDbTypeToUi, koboToNaira } from '../lib/mappers';
import { listingIdFrom, slugifyPropertyTitle } from '../utils/slug';

const LISTING_SELECT = `
  id, owner_user_id, title, description, category, property_type, status, is_approved,
  price_amount, billing_period, address_summary, bedrooms, bathrooms, size_sqm, amenities,
  is_verified, verified_at, view_count, created_at, rejection_reason, last_confirmed_at, promoted_until, paused_reason,
  deposit_amount, agreement_amount, service_charge_amount, water, light, light_hours, has_flooded, available_from,
  cities ( name ),
  areas ( name ),
  listing_photos ( url, thumbnail_url, sort_order, is_primary ),
  lister
`;

// Not given is different from free, so it stays empty rather than becoming 0.
const money = (v: unknown) => (v === null || v === undefined ? undefined : koboToNaira(Number(v)));

function mapRow(row: Record<string, unknown>): Listing {
  const photos = ((row.listing_photos as Array<{ url: string; sort_order: number; is_primary: boolean }>) || [])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((p) => p.url);
  const city = Array.isArray(row.cities) ? (row.cities[0] as { name: string })?.name : (row.cities as { name: string } | null)?.name || 'Ibadan';
  const area = Array.isArray(row.areas) ? (row.areas[0] as { name: string })?.name : (row.areas as { name: string } | null)?.name || '';
  const status = String(row.status);
  const verified = Boolean(row.is_verified);
  let verificationStatus: VerificationStatus = 'unverified';
  if (verified) verificationStatus = 'verified';
  else if (status === 'pending_approval') verificationStatus = 'pending';

  const listerData = (row.lister as { fullName?: string; agencyName?: string; role?: string; memberSince?: string }) || {};

  return {
    id: String(row.id),
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : undefined,
    title: String(row.title),
    category: row.category as Listing['category'],
    type: mapDbTypeToUi(String(row.property_type)),
    city,
    area,
    addressDescription: String(row.address_summary),
    price: koboToNaira(Number(row.price_amount || 0)),
    pricePeriod: (row.billing_period as Listing['pricePeriod']) || 'per_year',
    bedrooms: row.bedrooms as number | undefined,
    bathrooms: row.bathrooms as number | undefined,
    areaSqm: row.size_sqm ? Number(row.size_sqm) : undefined,
    amenities: Array.isArray(row.amenities) ? (row.amenities as string[]) : [],
    description: String(row.description || ''),
    photos,
    verificationStatus,
    lister: {
      fullName: listerData.fullName || 'The landlord',
      phone: '', // Only ever shown once the landlord says yes
      whatsapp: '',
      agencyName: listerData.agencyName || undefined,
      memberSince: listerData.memberSince || '',
      activeListingsCount: 0
    },
    listerRole: (listerData.role as Listing['listerRole']) || 'landlord',
    createdAt: String(row.created_at),
    isAvailable: status === 'active' || status === 'pending_approval' || status === 'draft',
    isApproved: Boolean(row.is_approved),
    moderationStatus: status as Listing['moderationStatus'],
    verifiedAt: (row.verified_at as string) || undefined,
    confirmedAt: (row.last_confirmed_at as string) || undefined,
    featured: Boolean(row.promoted_until && new Date(String(row.promoted_until)) > new Date()),
    promotedUntil: (row.promoted_until as string) || undefined,
    pausedReason: (row.paused_reason as string) || undefined,
    keepOnFree: Boolean(row.keep_on_free),
    askedToConfirm: Boolean(row.reconfirm_asked_at),
    rejectionReason: (row.rejection_reason as string) || undefined,
    updatedAt: (row.updated_at as string) || undefined,
    propertyType: String(row.property_type),
    deposit: money(row.deposit_amount), agreement: money(row.agreement_amount), serviceCharge: money(row.service_charge_amount),
    water: (row.water as string) || undefined, light: (row.light as string) || undefined, lightHours: (row.light_hours as string) || undefined,
    hasFlooded: row.has_flooded === null || row.has_flooded === undefined ? undefined : Boolean(row.has_flooded),
    availableFrom: (row.available_from as string) || undefined
  };
}

export interface ListingInput {
  title: string; description: string; propertyType: string; area: string; address: string; rent: number | null; period: string; bedrooms: number | null; bathrooms: number | null;
  features: string[]; deposit: number | null; agreement: number | null; serviceCharge: number | null; water: string; light: string; lightHours: string; hasFlooded: boolean | null; availableFrom: string;
  photos: Array<{ url: string; thumb?: string; fileId?: string }>;
}
export interface ListingState { state: 'live' | 'paused' | 'taken' | 'gone'; title?: string; area?: string; price?: number; period?: string; bedrooms?: number; photo?: string }

const all = () => requireSupabase().from('listings').select(LISTING_SELECT);
const many = (rows: unknown[] | null) => (rows || []).map((row) => mapRow(row as Record<string, unknown>));
const GUEST_SAVED = 'rentivo:saved';
const guestSaved = (): string[] => { try { return JSON.parse(localStorage.getItem(GUEST_SAVED) || '[]'); } catch { return []; } };
const keepGuestSaved = (ids: string[]) => { try { localStorage.setItem(GUEST_SAVED, JSON.stringify(ids)); } catch { /* Private browsing: the heart lasts for this visit only. */ } };

export const listingsService = {
  /** Every home renters can ask about, newest first. */
  async getListings(): Promise<Listing[]> {
    const { data, error } = await all().eq('status', 'active').eq('is_approved', true).order('created_at', { ascending: false });
    if (error) throw error;
    return many(data);
  },
  /** Everything, for the Rentivo team. */
  async getAllListings(): Promise<Listing[]> {
    const { data, error } = await all().neq('status', 'draft').order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return many(data);
  },
  async getListingById(address: string): Promise<Listing | undefined> {
    const id = listingIdFrom(address);
    if (id) {
      const { data, error } = await all().eq('id', id).maybeSingle();
      if (error) throw error;
      return data ? mapRow(data as unknown as Record<string, unknown>) : undefined;
    }
    // Links shared before homes had their id in the address
    const slug = decodeURIComponent(address).trim().toLowerCase();
    return (await this.getListings()).find((l) => slugifyPropertyTitle(l.title) === slug);
  },

  async getMyListings(): Promise<Listing[]> {
    const db = requireSupabase();
    const { data: session } = await db.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId) return [];
    const { data, error } = await db.from('listings').select('*, cities ( name ), areas ( name ), listing_photos ( url, thumbnail_url, sort_order, is_primary ), listing_private_details ( address_full ), lister').eq('owner_user_id', userId).order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => {
      const priv = row.listing_private_details as { address_full?: string } | Array<{ address_full?: string }> | null;
      return { ...mapRow(row as Record<string, unknown>), addressDescription: (Array.isArray(priv) ? priv[0] : priv)?.address_full || '' };
    });
  },
  async getMyListing(id: string): Promise<Listing | null> {
    return (await this.getMyListings()).find((l) => l.id === id) || null;
  },

  /** Saves the whole listing at once. Without `submit` it stays a draft, or stays as live as it was. */
  async save(id: string | null, data: ListingInput, submit = false): Promise<string> {
    const { data: saved, error } = await requireSupabase().rpc('save_listing', { p_listing_id: id, p_data: data, p_submit: submit });
    if (error) throw error;
    if (submit) sendWaitingEmails();
    return saved as string;
  },
  async close(id: string, how: 'taken' | 'deleted'): Promise<number> {
    const { data, error } = await requireSupabase().rpc('close_listing', { p_listing_id: id, p_how: how });
    if (error) throw error;
    sendWaitingEmails();
    return data as number;
  },
  async restore(id: string): Promise<void> {
    const { error } = await requireSupabase().rpc('restore_listing', { p_listing_id: id });
    if (error) throw error;
  },
  async pause(id: string): Promise<void> {
    const { error } = await requireSupabase().from('listings').update({ status: 'unavailable' }).eq('id', id);
    if (error) throw error;
  },
  /** "Yes, still free". It also puts a paused home back in search when the plan has room. */
  async confirmFree(id: string): Promise<void> {
    const { error } = await requireSupabase().rpc('confirm_listing_available', { p_listing_id: id });
    if (error) throw error;
  },
  async makeLive(id: string): Promise<void> {
    const { error } = await requireSupabase().from('listings').update({ status: 'active' }).eq('id', id);
    if (error) throw error;
  },
  async keepOnFree(ids: string[]): Promise<void> {
    const { error } = await requireSupabase().rpc('choose_listings_to_keep', { p_listing_ids: ids });
    if (error) throw error;
  },
  /** What we may say about a home that is not in search. */
  async stateOf(id: string): Promise<ListingState> {
    const { data, error } = await requireSupabase().rpc('get_listing_state', { p_listing_id: id });
    if (error) throw error;
    return data as ListingState;
  },

  async moderateListing(id: string, action: 'approve' | 'reject', reason?: string): Promise<void> {
    const { error } = await requireSupabase().rpc('admin_moderate_listing', { p_listing_id: id, p_action: action, p_reason: reason || null });
    if (error) throw error;
    sendWaitingEmails();
  },

  /** Saved homes. Before signing in they are kept on this device, and they move to the account afterwards. */
  async loadFavorites(): Promise<string[]> {
    const db = requireSupabase();
    const { data: session } = await db.auth.getSession();
    const userId = session.session?.user.id;
    const guest = guestSaved();
    if (!userId) return guest;
    if (guest.length) {
      const { error } = await db.from('favorites').upsert(guest.map((listing_id) => ({ user_id: userId, listing_id })), { onConflict: 'user_id,listing_id', ignoreDuplicates: true });
      if (!error || error.code === '23503') keepGuestSaved([]); // 23503: a saved home no longer exists.
    }
    const { data, error } = await db.from('favorites').select('listing_id').eq('user_id', userId);
    if (error) throw error;
    return (data || []).map((row) => row.listing_id as string);
  },
  async setFavorite(listingId: string, saved: boolean): Promise<void> {
    const db = requireSupabase();
    const { data: session } = await db.auth.getSession();
    const userId = session.session?.user.id;
    if (!userId) { const rest = guestSaved().filter((x) => x !== listingId); keepGuestSaved(saved ? [...rest, listingId] : rest); return; }
    const { error } = saved ? await db.from('favorites').insert({ user_id: userId, listing_id: listingId }) : await db.from('favorites').delete().eq('user_id', userId).eq('listing_id', listingId);
    if (error && error.code !== '23505') throw error;
  }
};
