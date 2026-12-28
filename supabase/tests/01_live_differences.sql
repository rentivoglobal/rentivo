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
