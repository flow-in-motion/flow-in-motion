# Grand and Denise's staging accounts

Use the dedicated Supabase Free project's `.env.staging.local` from staging setup. Complete the database setup and keep public signup, anonymous sign-in, and outbound email disabled. The helper reads the approved organization and project settings and the `FLOW_STAGING_SUPABASE_SECRET_KEY` from that file. It accepts the tagged owner, member, and outsider smoke-test fixtures already created by staging setup.

| Reviewer | Synthetic sign-in email |
| --- | --- |
| Grand | `grand-reviewer@example.invalid` |
| Denise | `denise-reviewer@example.invalid` |

Create separate password manager entries with unique generated passwords of 24 to 64 printable ASCII characters without spaces. From the checkout root, paste the passwords into these masked PowerShell 7 prompts. The helper receives the values through standard input and returns account statuses.

```powershell
try {
  $flowStagingReviewerPasswords = @{
    grand = Read-Host -MaskInput 'Grand staging password'
    denise = Read-Host -MaskInput 'Denise staging password'
  }
  $flowStagingReviewerPasswords | ConvertTo-Json -Compress | node database/seed/staging-reviewers.mjs .env.staging.local
  if ($LASTEXITCODE) { throw 'Staging reviewer setup failed.' }
} finally {
  Clear-Variable flowStagingReviewerPasswords -ErrorAction SilentlyContinue
}
```

The helper auto-confirms the synthetic addresses through the staging Auth admin API and rejects unrelated accounts. If one account was created before a failure, retry with the same password manager entries. The helper reuses accounts it previously created. [Supabase Auth admin account creation](https://supabase.com/docs/reference/javascript/auth-admin-createuser)

Share each entry with its assigned reviewer through the approved private channel. The application creates the profile and workspace on first sign-in. Confirm that each reviewer can create and reopen a synthetic project in their own workspace and that the other reviewer's private project is inaccessible.
