-- Remove the Clerk bridge: Supabase Auth is the only identity provider.
-- Safe to run whether or not the bridge was ever applied.

-- Abort rather than drop data if any profile is still linked to Clerk.
DO $$
DECLARE
  v_linked BOOLEAN := FALSE;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'clerk_user_id'
  ) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.users WHERE clerk_user_id IS NOT NULL)' INTO v_linked;
  END IF;
  IF v_linked THEN
    RAISE EXCEPTION 'Some profiles are still linked to Clerk; migrate them before removing the bridge';
  END IF;
END;
$$;

-- RLS policies and RPCs call this helper, so keep it, backed by Supabase Auth alone.
CREATE OR REPLACE FUNCTION private.current_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid();
$$;

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_user_id() TO authenticated;

-- Profiles belong to a Supabase Auth user again.
ALTER TABLE public.users ALTER COLUMN id DROP DEFAULT;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_id_fkey;
ALTER TABLE public.users
  ADD CONSTRAINT users_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

DROP INDEX IF EXISTS public.users_clerk_user_id_key;
ALTER TABLE public.users DROP COLUMN IF EXISTS clerk_user_id;

-- Users may edit only their contact details; role and is_active stay server-controlled.
REVOKE INSERT, UPDATE ON public.users FROM anon, authenticated;
GRANT UPDATE (full_name, phone, whatsapp, agency_name, preferred_area, email_alerts, updated_at)
  ON public.users TO authenticated;

-- Restore the Supabase version of admin invitation acceptance, which the app calls.
DROP FUNCTION IF EXISTS public.accept_admin_invitation(TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.accept_admin_invitation(p_token TEXT, p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv RECORD;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sign in with the invited account to accept this invitation.');
  END IF;

  SELECT * INTO v_inv
  FROM public.admin_invitations
  WHERE token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invitation token.');
  END IF;

  IF v_inv.status != 'pending' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invitation is not in pending state.');
  END IF;

  IF v_inv.expires_at < NOW() THEN
    UPDATE public.admin_invitations SET status = 'expired' WHERE id = v_inv.id;
    RETURN jsonb_build_object('success', false, 'error', 'Invitation has expired.');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = p_user_id
      AND LOWER(email) = LOWER(v_inv.email)
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sign in with the email address this invitation was sent to.');
  END IF;

  UPDATE public.users
  SET role = 'admin',
      updated_at = NOW()
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Your account profile could not be found.');
  END IF;

  UPDATE public.admin_invitations
  SET status = 'accepted',
      accepted_at = NOW(),
      updated_at = NOW()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Admin privileges successfully granted.',
    'email', v_inv.email,
    'role', v_inv.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_admin_invitation(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_admin_invitation(TEXT, UUID) TO authenticated;
