import { supabase } from '../lib/supabase';

export interface AppNotification { id: string; kind: string; title: string; body: string; link: string; link_label: string; read_at: string | null; created_at: string }
const COLUMNS = 'id, kind, title, body, link, link_label, read_at, created_at';

/** Asks the server to send any waiting emails now. They also go out on a timer, so a failure here is harmless. */
export function sendWaitingEmails(): void {
  void supabase?.functions.invoke('send-notifications', { body: {} }).catch(() => undefined);
}

export const notificationsService = {
  async list(): Promise<AppNotification[]> {
    if (!supabase) return [];
    const { data, error } = await supabase.from('notifications').select(COLUMNS).order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    return data as AppNotification[];
  },
  async unreadCount(): Promise<number> {
    if (!supabase) return 0;
    const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    return error ? 0 : count || 0;
  },
  async markRead(ids: string[]): Promise<void> {
    if (!supabase || !ids.length) return;
    const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
    if (error) throw error;
    window.dispatchEvent(new Event('rentivo:notifications'));
  }
};
