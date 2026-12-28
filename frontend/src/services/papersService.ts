import { requireSupabase } from '../lib/supabase';

export interface Paper { path: string; name: string }
const BUCKET = 'private-papers';
const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };

/** Papers are private: only the person who added them and the Rentivo team can open them. */
export const papersService = {
  async upload(userId: string, file: File): Promise<Paper> {
    const path = `${userId}/${crypto.randomUUID()}.${EXTENSION[file.type] || 'bin'}`;
    const { error } = await requireSupabase().storage.from(BUCKET).upload(path, file, { contentType: file.type });
    if (error) throw error;
    return { path, name: file.name.slice(0, 200) };
  },
  /** Opens the tab first, because phones block tabs that open after a wait. */
  async open(path: string): Promise<void> {
    const tab = window.open('about:blank', '_blank');
    const { data, error } = await requireSupabase().storage.from(BUCKET).createSignedUrl(path, 300);
    if (error || !data) { tab?.close(); throw new Error('That file did not open. Try again in a minute.'); }
    if (tab) { tab.opener = null; tab.location.href = data.signedUrl; } else window.location.href = data.signedUrl;
  }
};
