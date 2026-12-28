import { requireSupabase } from '../lib/supabase';
import { sendWaitingEmails } from './notificationsService';
import type { Paper } from './papersService';

export type ReportReason = 'already_taken' | 'different_rent' | 'wrong_photos' | 'asked_to_pay' | 'other';
export const REPORT_REASONS: Array<{ value: ReportReason; label: string; sub?: string }> = [
  { value: 'already_taken', label: 'It is already taken' },
  { value: 'different_rent', label: 'The rent is different from what is shown' },
  { value: 'wrong_photos', label: 'The photos are not of this home' },
  { value: 'asked_to_pay', label: 'Someone asked me to pay before viewing', sub: 'Tell us straight away. Do not pay.' },
  { value: 'other', label: 'Something else' }
];
// Older reports used other words for the same things.
const OLD_REASONS: Record<string, string> = { already_rented: 'It is already taken', inflated_price: 'The rent is different from what is shown', misleading_photos: 'The photos are not of this home', fake_listing: 'The listing may be fake' };
export const reasonLabel = (reason: string) => REPORT_REASONS.find((r) => r.value === reason)?.label || OLD_REASONS[reason] || 'Something else';

export interface MyReport { id: string; listing_title: string; listing_area: string; reason: string; details: string | null; status: string; outcome: 'confirmed' | 'not_confirmed' | null; reply: string; created_at: string; resolved_at: string | null }
export interface TeamReport {
  id: string; listing_id: string | null; listing_title: string; listing_area: string; reason: string; details: string | null; status: 'pending' | 'investigating' | 'resolved' | 'dismissed'; outcome: 'confirmed' | 'not_confirmed' | null;
  evidence_path: string | null; evidence_name: string | null; reply_to_reporter: string; created_at: string; resolved_at: string | null; lister_user_id: string | null; assigned_to: string | null;
  reporter: { full_name: string; email: string } | null; lister: { full_name: string; email: string; phone: string; is_active: boolean; created_at: string } | null; assignee: { full_name: string } | null;
}
export type ReportAction = 'take' | 'reply' | 'pause_listing' | 'close_confirmed' | 'close_not_confirmed';

const TEAM_SELECT = `*, reporter:users!reports_reporter_user_id_fkey(full_name, email), lister:users!reports_lister_user_id_fkey(full_name, email, phone, is_active, created_at), assignee:users!reports_assigned_to_fkey(full_name)`;

export const reportsService = {
  async submit(listingId: string, reason: ReportReason, details: string, evidence?: Paper): Promise<string> {
    const { data, error } = await requireSupabase().rpc('submit_report', { p_listing_id: listingId, p_reason: reason, p_details: details, p_evidence_path: evidence?.path || null, p_evidence_name: evidence?.name || null });
    if (error) throw error;
    sendWaitingEmails();
    return data as string;
  },
  async mine(id: string): Promise<MyReport | null> {
    const { data, error } = await requireSupabase().rpc('get_my_reports');
    if (error) throw error;
    return (data as MyReport[]).find((r) => r.id === id) || null;
  },
  async list(): Promise<TeamReport[]> {
    const { data, error } = await requireSupabase().from('reports').select(TEAM_SELECT).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    return data as unknown as TeamReport[];
  },
  async detail(id: string): Promise<{ report: TeamReport; listingStatus: string | null; liveListings: number; earlier: number } | null> {
    const db = requireSupabase();
    const { data, error } = await db.from('reports').select(TEAM_SELECT).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const report = data as unknown as TeamReport;
    const [listing, live, earlier] = await Promise.all([
      report.listing_id ? db.from('listings').select('status').eq('id', report.listing_id).maybeSingle() : null,
      report.lister_user_id ? db.from('listings').select('id', { count: 'exact', head: true }).eq('owner_user_id', report.lister_user_id).eq('status', 'active') : null,
      report.lister_user_id ? db.from('reports').select('id', { count: 'exact', head: true }).eq('lister_user_id', report.lister_user_id).lt('created_at', report.created_at) : null
    ]);
    const failed = listing?.error || live?.error || earlier?.error;
    if (failed) throw failed;
    return { report, listingStatus: (listing?.data?.status as string | undefined) || null, liveListings: live?.count || 0, earlier: earlier?.count || 0 };
  },
  async act(id: string, action: ReportAction, message = ''): Promise<void> {
    const { error } = await requireSupabase().rpc('admin_update_report', { p_report_id: id, p_action: action, p_message: message });
    if (error) throw error;
    sendWaitingEmails();
  },
  async unpauseListing(listingId: string): Promise<void> {
    const { error } = await requireSupabase().rpc('admin_unpause_listing', { p_listing_id: listingId });
    if (error) throw error;
    sendWaitingEmails();
  }
};
