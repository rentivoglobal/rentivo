import { requireSupabase } from '../lib/supabase';

/** What a renter said they want. Kept on this device until they have an account, then on the account. */
export interface RenterWants { areas: string[]; types: string[]; max: number; when: string }
const KEY = 'rentivo:wants';
const local = (): RenterWants | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

export const renterProfileService = {
  async get(userId?: string): Promise<RenterWants | null> {
    if (!userId) return local();
    const { data } = await requireSupabase().from('renter_profiles').select('preferred_areas, property_types, budget_max, move_in_timeline').eq('user_id', userId).maybeSingle();
    return data ? { areas: data.preferred_areas || [], types: data.property_types || [], max: Number(data.budget_max) || 0, when: data.move_in_timeline || '' } : local();
  },
  async save(wants: RenterWants, userId?: string): Promise<void> {
    try { localStorage.setItem(KEY, JSON.stringify(wants)); } catch { /* A full or private browser still gets its search. */ }
    if (!userId) return;
    const { error } = await requireSupabase().from('renter_profiles').upsert({
      user_id: userId, preferred_areas: wants.areas, property_types: wants.types, budget_min: 0, budget_max: wants.max, move_in_timeline: wants.when || 'exploring', onboarding_completed: true, updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
  },
  /** Moves what a visitor chose onto their new account. */
  async syncGuestProfile(userId: string): Promise<void> {
    const wants = local();
    if (!wants) return;
    try { await this.save(wants, userId); localStorage.removeItem(KEY); } catch (err) { console.error(err); }
  }
};
