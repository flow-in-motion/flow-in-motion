# Resume an interrupted account deletion

Settings confirms the password before deletion. The API requires a signed
password sign-in within five minutes, checks the Auth identity, then commits
`users.status = 'deletion_pending'` before deleting application data and the
Supabase login. The user loses access at that first commit. A successful
response means the application deletion also committed.

If the API times out or reports that deletion is pending, check the affected
environment with an authorized operator. A failed final commit may mean the
login is already gone. Never reactivate a pending row or provision a new
identity to recover it.

1. With approved database access, find pending requests using
   `SELECT id, updated_at FROM users WHERE status = 'deletion_pending';`.
   Confirm the application user UUID for the deletion being recovered.
2. From the built API directory, provide the same runtime environment as the
   target API, including its matching Supabase URL and server-only key.
   The command does not load a dotenv file. Keep credentials out of shell
   history and logs.
3. Run `node dist/resume-account-deletion.js <application-user-uuid>`.
   The command locks the pending row and reads its Auth identifier. It cannot
   initiate a deletion for an active or suspended user. If Supabase confirms
   the login is already absent, cleanup can still complete.
4. Verify the row is absent. If the command fails, recheck pending status
   before retrying. Repeated failures require review of runtime configuration,
   database constraints and Auth availability. Leave the row blocked until
   cleanup succeeds.
