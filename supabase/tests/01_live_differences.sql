-- Where the live database has moved on from the older migration files.
GRANT USAGE ON SCHEMA private TO authenticated, anon;
DROP TRIGGER IF EXISTS listings_prevent_self_approve ON public.listings;
CREATE OR REPLACE FUNCTION private.prevent_owner_self_approve() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR private.is_admin() THEN
    NEW.updated_at := NOW(); RETURN NEW;
  END IF;
  NEW.is_approved := OLD.is_approved; NEW.approved_by := OLD.approved_by; NEW.approved_at := OLD.approved_at;
  IF OLD.is_approved = FALSE AND NEW.status = 'active' THEN NEW.status := OLD.status; END IF;
  NEW.updated_at := NOW(); RETURN NEW;
END $f$;
CREATE TRIGGER listings_prevent_self_approve BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION private.prevent_owner_self_approve();
GRANT UPDATE ON public.listings, public.availability_requests, public.reports TO authenticated;

-- Made by hand on the live database and never saved in the migration files.
CREATE TABLE public.renter_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  rental_goal TEXT, preferred_areas TEXT[] DEFAULT '{}', property_types TEXT[] DEFAULT '{}', budget_min BIGINT DEFAULT 0, budget_max BIGINT DEFAULT 0, bedrooms INTEGER,
  move_in_timeline TEXT, must_haves TEXT[] DEFAULT '{}', onboarding_completed BOOLEAN DEFAULT FALSE, onboarding_skipped BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE public.renter_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY renter_profiles_own ON public.renter_profiles FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE ON public.renter_profiles TO authenticated;
