-- SmartPark guard role.
--
-- This migration only adds the new enum value. PostgreSQL does not allow a new
-- enum value to be used in the same transaction that adds it, so the guard/QR
-- schema objects live in 0010_guard_verification.sql.
--
-- Additive only. Existing roles, auth flows and RLS policies are unchanged.
-- `handle_new_user()` intentionally maps every public signup to user/owner, so
-- the guard role can only be granted through the owner invitation activation
-- RPC in 0010.

alter type public.app_role add value if not exists 'guard';
