import { extractEdgeFunctionError, requireSupabase } from '../lib/supabase';
import { sendWaitingEmails } from './notificationsService';
import type { Paper } from './papersService';

export type ApplicationStatus = 'draft' | 'pending' | 'changes_requested' | 'approved' | 'rejected';
export type Connection = 'owner' | 'caretaker' | 'agent';
export type PaperKey = 'id' | 'right_to_let' | 'utility_bill' | 'bank_letter';

export interface LandlordApplication {
  user_id: string; status: ApplicationStatus; connection: Connection | null; phone: string; on_whatsapp: boolean; best_time_to_call: string;
  bank_name: string; bank_code: string; account_number: string; account_name: string; bank_matched: boolean | null; bank_mismatch_reason: string;
  papers: Partial<Record<PaperKey, Paper>>; missing_items: string[]; review_note: string; submitted_at: string | null; reviewed_at: string | null; created_at: string;
}
export interface LandlordRow extends LandlordApplication { person: { full_name: string; email: string; phone: string; agency_name: string | null; role: string; is_active: boolean; created_at: string } }
export interface LandlordDetail { row: LandlordRow; liveListings: number; reports: number; history: Array<{ action: string; created_at: string; metadata: Record<string, unknown> | null }> }

const PERSON = 'id, full_name, email, phone, agency_name, role, is_active, created_at, application:lister_applications!lister_applications_user_id_fkey(*)';
const NOTHING_SENT: Omit<LandlordApplication, 'user_id'> = {
  status: 'draft', connection: null, phone: '', on_whatsapp: false, best_time_to_call: '', bank_name: '', bank_code: '', account_number: '', account_name: '', bank_matched: null, bank_mismatch_reason: '',
  papers: {}, missing_items: [], review_note: '', submitted_at: null, reviewed_at: null, created_at: ''
};
type PersonRow = LandlordRow['person'] & { id: string; application: LandlordApplication | LandlordApplication[] | null };
/** Landlords who joined before papers were asked for have no application, and still have to show up. */
const toRow = (p: PersonRow): LandlordRow => { const { application, ...person } = p; const a = Array.isArray(application) ? application[0] : application; return { ...NOTHING_SENT, ...(a || {}), user_id: p.id, person }; };

export const PAPER_NAMES: Record<PaperKey, string> = { id: 'Your ID', right_to_let: 'Proof you may let the home', utility_bill: 'A utility bill', bank_letter: 'A letter about your bank name' };
export const CONNECTIONS: Record<Connection, string> = { owner: 'Owner', caretaker: 'Looks after it for the owner', agent: 'Agent' };
export const MISMATCH_REASONS: Record<string, string> = { typed_differently: 'Typed their name differently', name_changed: 'Their name changed', company_account: 'It is a company account' };

export const applicationsService = {
  async mine(userId: string): Promise<LandlordApplication | null> {
    const { data, error } = await requireSupabase().from('lister_applications').select('*').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return data as LandlordApplication | null;
  },
  async save(patch: Partial<LandlordApplication>): Promise<LandlordApplication> {
    const { data, error } = await requireSupabase().rpc('save_lister_application', { p_data: patch });
    if (error) throw error;
    return data as LandlordApplication;
  },
  async checkBank(accountNumber: string, bankCode: string): Promise<{ accountName?: string; matched?: boolean; unavailable?: boolean; problem?: string }> {
    const { data, error } = await requireSupabase().functions.invoke('resolve-bank-account', { body: { accountNumber, bankCode } });
    if (!error) return data as { accountName: string; matched: boolean };
    const status = (error as { context?: { status?: number } }).context?.status;
    // A wrong number is theirs to fix. Anything else is ours, so offer the letter instead.
    return { problem: await extractEdgeFunctionError(error, 'The bank check is not working right now.'), unavailable: status !== 400 };
  },
  async submit(): Promise<LandlordApplication> {
    const { data, error } = await requireSupabase().rpc('submit_lister_application');
    if (error) throw error;
    sendWaitingEmails();
    return data as LandlordApplication;
  },
  async reopen(): Promise<LandlordApplication> {
    const { data, error } = await requireSupabase().rpc('reopen_lister_application');
    if (error) throw error;
    return data as LandlordApplication;
  },

  /* ---- The Rentivo team ---- */
  async list(): Promise<LandlordRow[]> {
    const { data, error } = await requireSupabase().from('users').select(PERSON).in('role', ['landlord', 'agent']).order('created_at', { ascending: true }).limit(1000);
    if (error) throw error;
    return (data as unknown as PersonRow[]).map(toRow).sort((a, b) => (a.submitted_at || '9').localeCompare(b.submitted_at || '9'));
  },
  async detail(userId: string): Promise<LandlordDetail | null> {
    const db = requireSupabase();
    const [row, live, reports, history] = await Promise.all([
      db.from('users').select(PERSON).eq('id', userId).in('role', ['landlord', 'agent']).maybeSingle(),
      db.from('listings').select('id', { count: 'exact', head: true }).eq('owner_user_id', userId).eq('status', 'active'),
      db.from('reports').select('id', { count: 'exact', head: true }).eq('lister_user_id', userId),
      db.from('audit_logs').select('action, created_at, metadata').eq('entity_type', 'user').eq('entity_id', userId).order('created_at', { ascending: false }).limit(20)
    ]);
    const error = row.error || live.error || reports.error || history.error;
    if (error) throw error;
    if (!row.data) return null;
    return { row: toRow(row.data as unknown as PersonRow), liveListings: live.count || 0, reports: reports.count || 0, history: (history.data || []) as LandlordDetail['history'] };
  },
  async decide(userId: string, decision: 'approved' | 'changes_requested' | 'rejected', note = '', missing: string[] = []): Promise<void> {
    const { error } = await requireSupabase().rpc('admin_review_lister_application', { p_user_id: userId, p_decision: decision, p_note: note, p_missing: missing });
    if (error) throw error;
    sendWaitingEmails();
  },
  async setActive(userId: string, active: boolean, reason = ''): Promise<{ listings: number; renters: number }> {
    const { data, error } = await requireSupabase().rpc('admin_set_account_active', { p_user_id: userId, p_active: active, p_reason: reason });
    if (error) throw error;
    sendWaitingEmails();
    return data as { listings: number; renters: number };
  }
};
