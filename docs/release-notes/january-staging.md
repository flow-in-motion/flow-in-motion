# Flow in Motion | January staging review

**For Hamza and Denise · 30 December 2026, updated 2 January 2027**

The proposed validation trial starts **18 January 2027**, subject to approval. The review branch is ready for code review. The private staging site still needs a Free database project and hosted verification. Once those checks pass, Hamza and Denise will each receive a separate login through the team password manager. Use **fictional accounts and sample records only**.

## What changed

- **Agenda** on the **Dashboard** and the **Calendar** bring together tasks, paper deadlines, follow-ups, conferences, funding and reviews. Agenda is a month-by-month list with a link to the full Calendar.
- **Filters:** tick as many categories as you like. Each has its own colour. Everything shows until you choose, and each view remembers your choice with your account.
- **Projects** can show 20, 50, 100 or all items per page. Search, filters and sorting now cover every project, and the paper and note counts are correct.
- **Shared with you:** projects, papers, tasks and notes you accept now appear in your own lists. Anything around them that was not shared stays hidden. Only the owner can delete a shared item.
- **Custom paper stages:** a shared paper now shows its real stage and progress, even when the owner has reordered or hidden stages. Reordering, hiding and resetting stages in Settings had stopped working and is fixed.
- **Password recovery** now opens the new-password form instead of an error. **Email confirmation** no longer says it failed after it worked. Expired links explain what to do next.
- **Privacy wording:** the "no trackers or ads" line is gone. The Privacy Policy, Terms and cookie notice now say that usage analytics is off, that earlier usage records are still held, and that a history of who changed what is still kept.
- Accepted task and note invitations confirm access while keeping private projects and papers hidden. Task creators can remove direct access from the task roster.
- Staging account setup and reset checks are in place. The review will use a site passphrase and separate account passwords. The recovery and confirmation fixes passed local tests. Nobody has tested them with a real email yet.
- Keyboard users can skip navigation and go straight to the main content. Some calendar and sidebar labels still need stronger contrast.

## What the figures mean

The [sample report](../analytics/synthetic-trial-analytics-preview.md) uses invented figures to show feature use and returns after 4, 8 and 12 weeks. It groups people by their first workspace join. Registration and research consent are separate milestones. The review branch keeps live usage tracking and reporting off.

## Email before the trial

Sign-up and recovery emails are already set up on the live site, but nobody has tested delivery for this release. Until the live email templates are changed, a link works only in the browser that asked for it. The app sends no email for invitations.

## Decisions before inviting participants

Who approves the email template change, the sending capacity for a large group signing up together, and the email wording in the Privacy Policy?

Who counts towards the trial? What counts as a sign-up? Would group totals answer the research question, and who may see them?

Participant information and consent links remain off pending Phase 4 ethics approval and Research Data Steward sign-off. The team needs an agreed process for consent and withdrawal. Creating an account records no research consent.

Engineering will run the automated staging checks before sharing access. Email delivery and independent security and accessibility reviews remain open for the trial. See the [engineering notes](january-staging-technical.md) for test results and release conditions.
