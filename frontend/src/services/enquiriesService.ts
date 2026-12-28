import { requireSupabase } from '../lib/supabase';
import { sendWaitingEmails } from './notificationsService';

export type EnquiryStatus = 'submitted' | 'availability_pending' | 'manual_escalation' | 'confirmed' | 'payment_pending' | 'paid' | 'unavailable' | 'cancelled' | (string & {});
export interface MyEnquiry {
  id: string; status: EnquiryStatus; message: string | null; askedAt: string; updatedAt: string; answeredAt: string | null; remindedAt: string | null; noReplyAt: string | null; pausedAt: string | null;
  listingId: string; title: string; area: string; price: number; period: string; bedrooms: number | null; open: boolean; landlord: string; photo: string | null;
}
export interface LandlordContact { fullName: string; phone: string; whatsapp: string; agencyName: string | null; exactAddress: string; role: string; bestTimeToCall: string | null }
export interface ReceivedEnquiry {
  id: string; status: EnquiryStatus; renter_name: string; renter_phone: string; renter_email: string; request_notes: string | null; created_at: string; confirmed_at: string | null; unavailable_at: string | null; listing_id: string;
  listing: { title: string; price_amount: number; billing_period: string; status: string; owner_user_id: string; areas: { name: string } | null; listing_photos: Array<{ url: string; sort_order: number }>; owner?: { full_name: string; phone: string } | null };
}
export interface EmailEnquiry { title: string; area: string; renterFirstName: string; message: string | null; askedAt: string; expired: boolean; answered: boolean; status: EnquiryStatus; photo: string | null }

export const isWaiting = (s: EnquiryStatus) => ['submitted', 'availability_pending', 'manual_escalation'].includes(s);
export const isYes = (s: EnquiryStatus) => ['confirmed', 'payment_pending', 'paid'].includes(s);

/** Turns 0803… into the form WhatsApp links need. */
export const whatsappLink = (phone: string, text = '') => {
  const digits = phone.replace(/\D/g, '').replace(/^0(?=\d{10}$)/, '234');
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
async function hash(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
const RECEIVED = 'id, status, renter_name, renter_phone, renter_email, request_notes, created_at, confirmed_at, unavailable_at, listing_id, listing:listings!inner(title, price_amount, billing_period, status, owner_user_id, areas(name), listing_photos(url, sort_order))';
const changed = () => window.dispatchEvent(new Event('rentivo:enquiries'));

export const enquiriesService = {
  async ask(listingId: string, name: string, phone: string, message: string): Promise<string> {
    const { data, error } = await requireSupabase().rpc('create_enquiry', { p_listing_id: listingId, p_name: name, p_phone: phone, p_message: message });
    if (error) throw error;
    sendWaitingEmails();
    return data as string;
  },
  async mine(): Promise<MyEnquiry[]> {
    const { data, error } = await requireSupabase().rpc('get_my_enquiries');
    if (error) throw error;
    return data as MyEnquiry[];
  },
  async cancel(id: string): Promise<void> {
    const { error } = await requireSupabase().rpc('cancel_enquiry', { p_request_id: id });
    if (error) throw error;
    sendWaitingEmails();
  },
  async contact(id: string): Promise<LandlordContact> {
    const { data, error } = await requireSupabase().rpc('get_unlocked_lister_contact', { p_request_id: id });
    if (error) throw error;
    return data as LandlordContact;
  },

  /* ---- Landlords ---- */
  async received(ownerId: string): Promise<ReceivedEnquiry[]> {
    const { data, error } = await requireSupabase().from('availability_requests').select(RECEIVED).eq('listing.owner_user_id', ownerId).order('created_at', { ascending: true }).limit(1000);
    if (error) throw error;
    return data as unknown as ReceivedEnquiry[];
  },
  async waitingCount(ownerId: string): Promise<number> {
    const { count, error } = await requireSupabase().from('availability_requests').select('id, listing:listings!inner(owner_user_id)', { count: 'exact', head: true })
      .eq('listing.owner_user_id', ownerId).in('status', ['submitted', 'availability_pending', 'manual_escalation']);
    return error ? 0 : count || 0;
  },
  async answer(id: string, decision: 'yes' | 'no'): Promise<void> {
    const { error } = await requireSupabase().rpc('respond_to_availability', { p_request_id: id, p_decision: decision });
    if (error) throw error;
    sendWaitingEmails();
    changed();
  },
  async byEmailLink(token: string): Promise<EmailEnquiry | null> {
    const { data, error } = await requireSupabase().rpc('get_enquiry_by_token', { p_token_hash: await hash(token) });
    if (error) throw error;
    return data as EmailEnquiry | null;
  },
  async answerByEmailLink(token: string, decision: 'yes' | 'no'): Promise<void> {
    const { error } = await requireSupabase().rpc('verify_availability_token', { p_token_hash: await hash(token), p_decision: decision });
    if (error) throw error;
    sendWaitingEmails();
  },

  /* ---- The Rentivo team ---- */
  async late(): Promise<ReceivedEnquiry[]> {
    const { data, error } = await requireSupabase().from('availability_requests').select(RECEIVED.replace('owner_user_id,', 'owner_user_id, owner:users!listings_owner_user_id_fkey(full_name, phone),'))
      .in('status', ['submitted', 'availability_pending', 'manual_escalation']).lt('created_at', new Date(Date.now() - 24 * 3600000).toISOString()).order('created_at', { ascending: true }).limit(500);
    if (error) throw error;
    return data as unknown as ReceivedEnquiry[];
  }
};
