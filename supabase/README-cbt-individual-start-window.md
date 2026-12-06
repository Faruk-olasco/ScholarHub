# CBT individual start-window migration

The migration `cbt_individual_start_window.sql` implements a shared three-hour **start** window and a server-recorded, per-candidate timer. Candidates must start at or after `starts_at` and before `starts_at + 3 hours`. Their own `duration_min` clock begins at the confirmed server start; candidates who began in time can finish after the shared start window closes.

## Order and safety

1. Review your existing Supabase migration history and take a backup before any production change. The live database state has not been checked from this workspace.
2. Apply the project's base `schema.sql`, `cbt_complete_upgrade.sql`, and `school_password_and_teacher_portal.sql` first, if they are not already applied.
3. Apply `cbt_individual_start_window.sql` last. It creates/updates the per-device attempt records and RPCs used by the new web/mobile CBT code.
4. Test a practice session with early and late starts, a candidate finishing after the three-hour start window, a reload/resume, and the submission deadline before enabling it for real candidates.

The migration has only been included and reviewed locally; it has **not** been run against Supabase. Do not rerun or apply it until the actual database migration history and backup are confirmed.
