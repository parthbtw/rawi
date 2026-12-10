# supabase

SQL migrations for the Rawi database. The tables and the storage bucket are
defined in [docs/contract.md](../docs/contract.md).

Migrations in `supabase/migrations` are applied in file name order. They have
not been applied to any Supabase project yet. Applying them is a separate,
deliberate step.

Never edit a migration that has already been applied. Add a new one.
