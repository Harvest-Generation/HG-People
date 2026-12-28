-- <!-- AGENT: DEVOPS -->
-- Shared Auth: remove the Claims and Shepherd sign-up triggers; pin search_path on POS functions
-- Generated from platform/supabase/migrations (see platform/README.md). The files are
-- joined unchanged, in order; each keeps its own SET search_path and BEGIN/COMMIT.
-- Sources: 20261201090000, 20261201090100 (People's line left out: that function stays in public)


-- ===== 20261201090000_platform_shared_auth_reconciliation.sql =====
-- HG shared platform: reconcile app sign-up hooks with the shared Auth instance.
--
-- In their own projects, HG Claims and Shepherd each provisioned an app user on every
-- auth.users insert. In the shared project every People sign-up would also create a
-- Claims profile and a Shepherd user (which grants Shepherd access), so both
-- triggers are removed here. The trigger functions are kept so they can be re-wired
-- to fire on grants in core.app_access instead (HC-3, DMD-15). People owns account
-- creation from now on (KAN-34, KAN-43).

DROP TRIGGER IF EXISTS provision_profile ON auth.users;      -- claims_private.provision_profile()
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;   -- lms.handle_new_user()


-- ===== 20261201090100_platform_pin_function_search_paths.sql =====
-- HG shared platform: pin search_path on functions that relied on the caller's.
-- In single-app projects these resolved table names through `public`. In the shared
-- project they must resolve to their own schema no matter which app or job calls them.

ALTER FUNCTION pos.generate_order_number() SET search_path = pos, extensions;
ALTER FUNCTION pos.get_daily_analytics(integer) SET search_path = pos, extensions;
ALTER FUNCTION pos.get_monthly_analytics() SET search_path = pos, extensions;
ALTER FUNCTION pos.get_weekly_analytics() SET search_path = pos, extensions;

