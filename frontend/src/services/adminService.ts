import type { AdminInvitation, AdminRoleTier, User } from '../types';
import { APP_URL } from '../lib/config';
import { extractEdgeFunctionError, requireSupabase } from '../lib/supabase';
import { authService } from './authService';

type Outcome = { success: boolean; error?: string };
const WEEK = 7 * 24 * 60 * 60 * 1000;
const said = (err: unknown, fallback: string): Outcome => ({ success: false, error: err instanceof Error ? err.message : (err as { message?: string })?.message || fallback });

function buildInviteUrl(token: string, email: string): string {
  const url = new URL('/admin/invite', APP_URL);
  url.searchParams.set('token', token);
  url.searchParams.set('email', email);
  return url.toString();
}

async function emailInvite(to: { email: string; name: string; by?: string; role: string; inviteUrl: string; notes?: string }): Promise<string | undefined> {
  const { data, error } = await requireSupabase().functions.invoke('send-admin-invitation', {
    body: { recipientEmail: to.email, recipientName: to.name, invitedByName: to.by || 'The Rentivo team', role: to.role, inviteUrl: to.inviteUrl, notes: to.notes, expiresInDays: 7 }
  });
  if (error) return extractEdgeFunctionError(error, 'The email could not be sent.');
  return data?.success && data?.delivered === true ? undefined : data?.error || 'The email service did not confirm that it was delivered.';
}

export const adminService = {
  async getAdmins(): Promise<User[]> {
    const { data, error } = await requireSupabase().from('users').select('id, full_name, email, phone, whatsapp, created_at').eq('role', 'admin').order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => ({ id: row.id, name: row.full_name || 'Rentivo team', email: row.email, phone: row.phone || row.whatsapp || '', role: 'admin' as const, favorites: [], createdAt: row.created_at }));
  },

  async getInvitations(): Promise<AdminInvitation[]> {
    const { data, error } = await requireSupabase().from('admin_invitations').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map((row) => ({
      id: row.id, email: row.email, fullName: row.full_name, role: row.role as AdminRoleTier, token: row.token, invitedBy: row.invited_by, invitedByName: row.invited_by_name, notes: row.notes,
      status: row.status, expiresAt: row.expires_at, acceptedAt: row.accepted_at, createdAt: row.created_at, updatedAt: row.updated_at
    }));
  },

  /** The invitation is kept even when its email fails: `emailError` says so, and `inviteUrl` can be sent by hand. */
  async createInvitation(input: { email: string; fullName: string; role: AdminRoleTier; notes?: string }): Promise<Outcome & { inviteUrl?: string; emailError?: string }> {
    const email = input.email.trim().toLowerCase();
    const name = input.fullName.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { success: false, error: 'Enter a valid email address.' };
    if (name.length < 2) return { success: false, error: 'Enter their full name.' };
    try {
      if ((await this.getAdmins()).some((a) => a.email.toLowerCase() === email)) return { success: false, error: 'This person is already in the team.' };
      const me = authService.getCurrentUser();
      const token = crypto.randomUUID();
      const inviteUrl = buildInviteUrl(token, email);
      const notes = input.notes?.trim() || undefined;
      const { error } = await requireSupabase().from('admin_invitations').insert({
        email, full_name: name, role: input.role, token, invited_by: me?.id, invited_by_name: me?.name || 'Rentivo', notes: notes || null, status: 'pending', expires_at: new Date(Date.now() + WEEK).toISOString()
      });
      if (error) throw error;
      return { success: true, inviteUrl, emailError: await emailInvite({ email, name, by: me?.name, role: input.role, inviteUrl, notes }) };
    } catch (err) {
      return said(err, 'The invitation could not be saved.');
    }
  },

  async resendInvitation(id: string): Promise<Outcome & { inviteUrl?: string }> {
    try {
      const inv = (await this.getInvitations()).find((i) => i.id === id);
      if (!inv) return { success: false, error: 'This invitation is no longer there.' };
      const inviteUrl = buildInviteUrl(inv.token, inv.email);
      const { error } = await requireSupabase().from('admin_invitations').update({ expires_at: new Date(Date.now() + WEEK).toISOString(), status: 'pending', updated_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      const emailError = await emailInvite({ email: inv.email, name: inv.fullName, by: inv.invitedByName, role: inv.role, inviteUrl, notes: inv.notes });
      return emailError ? { success: false, inviteUrl, error: `The link works for 7 more days, but the email was not sent: ${emailError}` } : { success: true, inviteUrl };
    } catch (err) {
      return said(err, 'The invitation could not be sent again.');
    }
  },

  async deleteInvitation(id: string): Promise<Outcome> {
    const { error } = await requireSupabase().from('admin_invitations').delete().eq('id', id);
    return error ? said(error, 'The invitation could not be cancelled.') : { success: true };
  },

  async removeAdmin(id: string): Promise<Outcome> {
    if (authService.getCurrentUser()?.id === id) return { success: false, error: 'You cannot remove yourself.' };
    const { data, error } = await requireSupabase().rpc('admin_remove_user', { p_user_id: id });
    if (error || !data?.success) return said(error || { message: data?.error }, 'This person could not be removed.');
    return { success: true };
  },

  async verifyInvitationToken(token: string): Promise<{ valid: boolean; error?: string; invitation?: { email: string; fullName: string; role: AdminRoleTier; invitedByName?: string; notes?: string; expiresAt: string } }> {
    if (!token) return { valid: false, error: 'This link is not complete. Open it again from the email.' };
    const { data, error } = await requireSupabase().rpc('get_admin_invitation_by_token', { p_token: token });
    if (error) throw error;
    if (!data?.success) return { valid: false, error: data?.error || 'This invitation is not valid.' };
    return { valid: true, invitation: { email: data.email, fullName: data.full_name, role: data.role, invitedByName: data.invited_by_name, notes: data.notes, expiresAt: data.expires_at } };
  },

  /**
   * Accept an invitation and activate the administrator account
   */
  async acceptInvitation(token: string, input: {
    password?: string;
    phone?: string;
    fullName?: string;
  }): Promise<{ success: boolean; error?: string; needsCode?: boolean }> {
    const verification = await this.verifyInvitationToken(token);
    if (!verification.valid || !verification.invitation) {
      return { success: false, error: verification.error || 'Invalid invitation.' };
    }

    const { email, fullName } = verification.invitation;
    const finalName = input.fullName?.trim() || fullName;
    const phone = input.phone?.trim() || '';

    const supabase = requireSupabase();
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      let userId = sessionData.session?.user?.id;

      // If user is already authenticated with the matching email:
      if (userId && sessionData.session?.user?.email?.toLowerCase() === email.toLowerCase()) {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('accept_admin_invitation', {
          p_token: token,
          p_user_id: userId
        });

        if (rpcErr) return { success: false, error: rpcErr.message };
        if (!rpcData?.success) return { success: false, error: rpcData?.error || 'Could not accept invitation.' };

        // Refresh session
        await authService.getSessionUser();
        return { success: true };
      }

      // If not logged in, but password was provided:
      if (!input.password || input.password.length < 8) {
        return { success: false, error: 'Please choose a secure password of at least 8 characters.' };
      }

      // Try signing in first (in case account exists)
      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: input.password
      });

      if (!signInErr && signInData?.user) {
        userId = signInData.user.id;
        const { data, error } = await supabase.rpc('accept_admin_invitation', { p_token: token, p_user_id: userId });
        if (error) return { success: false, error: error.message };
        if (!data?.success) return { success: false, error: data?.error || 'Could not accept invitation.' };
        await authService.getSessionUser();
        return { success: true };
      }

      // Create new account via supabase.auth.signUp
      const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
        email,
        password: input.password,
        options: {
          data: {
            full_name: finalName,
            phone,
            role: 'admin'
          }
        }
      });

      if (signUpErr) {
        // If user exists with different password:
        if (signUpErr.message.includes('already registered') || signUpErr.message.includes('already exists')) {
          return { success: false, error: 'An account with this email already exists. Please sign in first, then accept this invite.' };
        }
        return { success: false, error: signUpErr.message };
      }

      userId = signUpData.user?.id;
      if (!userId) return { success: false, error: 'Your account could not be created.' };
      // Supabase hides existing accounts: a user with no identities means the email is already registered.
      if (signUpData.user?.identities?.length === 0) return { success: false, error: 'You already have a Rentivo account. Use its password here.' };
      if (!signUpData.session) return { success: false, needsCode: true };

      const { data, error } = await supabase.rpc('accept_admin_invitation', { p_token: token, p_user_id: userId });
      if (error) return { success: false, error: error.message };
      if (!data?.success) return { success: false, error: data?.error || 'Could not accept invitation.' };
      await authService.getSessionUser();

      return { success: true };
    } catch (err) {
      return said(err, 'The invitation could not be accepted.');
    }
  }
};
