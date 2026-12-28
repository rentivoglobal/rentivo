import type { Listing } from '../types';
import type { FieldInspectionDossier, InspectionTokenStatus } from '../types/inspection';
import { requireSupabase } from '../lib/supabase';

export interface InspectionSession {
  success: boolean; status?: InspectionTokenStatus; error?: string; expiresAt?: string; submittedAt?: string; inspectorName?: string;
  listing?: Partial<Listing>;
}

/** The inspector's checklist. The link itself is the key: the inspector has no account. */
export const inspectionService = {
  async getInspectionSession(token: string): Promise<InspectionSession> {
    if (!token.trim()) return { success: false, error: 'This inspection link is not complete. Open it again from the message.' };
    const { data, error } = await requireSupabase().rpc('get_inspection_by_token', { p_token: token.trim() });
    if (error) throw error;
    if (!data?.success) return { success: false, error: data?.error || 'This inspection link is not valid.' };
    if (data.status === 'submitted') return { success: true, status: 'submitted', submittedAt: data.submitted_at, inspectorName: data.inspector_name };
    const l = data.listing || {};
    return {
      success: true, status: 'active', expiresAt: data.expires_at,
      listing: {
        id: l.id, title: l.title, category: l.category, type: l.property_type, area: l.area, city: l.city, price: l.price_amount ? l.price_amount / 100 : 0, pricePeriod: l.billing_period || 'per_year',
        addressDescription: l.address_summary, bedrooms: l.bedrooms, bathrooms: l.bathrooms, photos: (l.photos || []).map((p: { url: string }) => p.url),
        lister: { fullName: l.lister_name || '', phone: l.lister_phone || '', whatsapp: l.lister_phone || '', memberSince: '', activeListingsCount: 0 }
      }
    };
  },

  /** Sends the report once. It throws when it did not arrive, so an inspector never leaves thinking it did. */
  async submitInspection(token: string, dossier: FieldInspectionDossier): Promise<{ submittedAt: string }> {
    const { data, error } = await requireSupabase().rpc('submit_property_inspection', {
      p_token: token.trim(), p_inspector_name: dossier.inspector.name, p_inspector_phone: dossier.inspector.phone,
      p_gps_lat: dossier.gps?.latitude ?? null, p_gps_lng: dossier.gps?.longitude ?? null, p_gps_accuracy: dossier.gps?.accuracyMeters ?? null, p_dossier: dossier
    });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || 'The report could not be sent.');
    return { submittedAt: data.submitted_at || new Date().toISOString() };
  }
};
