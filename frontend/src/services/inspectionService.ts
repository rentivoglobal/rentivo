import { requireSupabase } from '../lib/supabase';
import type { Report } from '../lib/inspection';

export interface InspectionHome { id: string; title: string; area: string; address: string; photos: string[]; water: string | null; light: string | null; has_flooded: boolean | null; day: string | null; time: string | null; contact_name: string | null; contact_phone: string | null }
export type InspectionSession = { state: 'open'; home: InspectionHome; expiresAt: string } | { state: 'sent'; at: string } | { state: 'dead'; why: string };

/** The inspector's checklist. The link itself is the key: the inspector has no account. */
export const inspectionService = {
  async open(token: string): Promise<InspectionSession> {
    const { data, error } = await requireSupabase().rpc('get_inspection_by_token', { p_token: token.trim() });
    if (error) throw error;
    if (!data?.success) return { state: 'dead', why: data?.error || 'This inspection link is not right.' };
    return data.status === 'submitted' ? { state: 'sent', at: data.submitted_at } : { state: 'open', home: data.home, expiresAt: data.expires_at };
  },
  /** Throws when it did not arrive, so an inspector never leaves thinking it did. */
  async send(token: string, report: Report): Promise<string> {
    const { data, error } = await requireSupabase().rpc('submit_property_inspection', {
      p_token: token.trim(), p_inspector_name: report.inspector.name, p_inspector_phone: report.inspector.phone,
      p_gps_lat: report.gps?.latitude ?? null, p_gps_lng: report.gps?.longitude ?? null, p_gps_accuracy: report.gps?.accuracyMeters ?? null, p_dossier: report
    });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || 'The report did not send.');
    return data.submitted_at;
  }
};
