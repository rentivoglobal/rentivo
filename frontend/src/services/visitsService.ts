import { requireSupabase } from '../lib/supabase';
import { APP_URL } from '../lib/config';
import { sendWaitingEmails } from './notificationsService';
import type { FieldInspectionDossier } from '../types/inspection';

export interface VisitLink { id: string; token: string; status: 'active' | 'submitted' | 'expired' | 'revoked'; expires_at: string; submitted_at: string | null; created_at: string; inspector_name: string | null; inspector_phone: string | null; gps_accuracy_meters: number | null; dossier_json: FieldInspectionDossier | null }
export interface Visit {
  id: string; listing_id: string; status: 'pending' | 'verified' | 'rejected' | 'unverified'; scheduled_date: string | null; preferred_time: string | null; on_site_contact_name: string | null; on_site_contact_phone: string | null;
  decision_notes: string | null; decided_at: string | null; created_at: string;
}
export interface TeamVisit extends Visit { listing: { title: string; areas: { name: string } | null; private: { address_full: string } | null; owner: { full_name: string; phone: string } | null } | null; links: VisitLink[] }

export const visitUrl = (token: string) => `${APP_URL}/inspect/${token}`;
/** The newest link that still works, or the finished report. */
export const currentLink = (v: TeamVisit): VisitLink | undefined => [...v.links].sort((a, b) => b.created_at.localeCompare(a.created_at)).find((l) => l.status === 'submitted' || (l.status === 'active' && new Date(l.expires_at) > new Date()));

export const visitsService = {
  async forListing(listingId: string): Promise<Visit | null> {
    const { data, error } = await requireSupabase().from('verification_requests').select('*').eq('listing_id', listingId).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return data as Visit | null;
  },
  async ask(input: { listingId: string; userId: string; date: string; time: string; name: string; phone: string }): Promise<void> {
    const { error } = await requireSupabase().from('verification_requests').insert({ listing_id: input.listingId, requested_by: input.userId, status: 'pending', scheduled_date: input.date, preferred_time: input.time, on_site_contact_name: input.name, on_site_contact_phone: input.phone });
    if (error && error.code !== '23505') throw error; // Already asked: the visit they wanted exists.
    sendWaitingEmails();
  },

  /* ---- The Rentivo team ---- */
  async list(): Promise<TeamVisit[]> {
    const { data, error } = await requireSupabase().from('verification_requests')
      .select('*, listing:listings(title, areas(name), private:listing_private_details(address_full), owner:users!listings_owner_user_id_fkey(full_name, phone)), links:property_inspection_tokens(*)')
      .order('scheduled_date', { ascending: true, nullsFirst: true }).limit(500);
    if (error) throw error;
    return data as unknown as TeamVisit[];
  },
  async makeLink(visit: TeamVisit): Promise<string> {
    const db = requireSupabase();
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    const { error } = await db.from('property_inspection_tokens').insert({ listing_id: visit.listing_id, verification_request_id: visit.id, token, status: 'active', expires_at: new Date(Date.now() + 7 * 86400000).toISOString() });
    if (error) throw error;
    // Only one link works at a time.
    const old = visit.links.filter((l) => l.status === 'active').map((l) => l.id);
    if (old.length) await db.from('property_inspection_tokens').update({ status: 'revoked' }).in('id', old);
    return visitUrl(token);
  },
  async giveBadge(visit: TeamVisit, notes: string): Promise<void> {
    const { error } = await requireSupabase().rpc('admin_issue_verified_badge', { p_listing_id: visit.listing_id, p_checklist: null, p_notes: notes || null });
    if (error) throw error;
    sendWaitingEmails();
  },
  async refuse(visit: TeamVisit, notes: string): Promise<void> {
    const { error } = await requireSupabase().from('verification_requests').update({ status: 'rejected', decision_notes: notes, decided_at: new Date().toISOString() }).eq('id', visit.id);
    if (error) throw error;
    sendWaitingEmails();
  }
};
