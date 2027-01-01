# Synthetic trial analytics preview

**Illustrative documentation artifact. All values below are invented.** This preview contains no participant, account, workspace, or production data. It is not an analytics export and does not establish permission to collect or report trial data.

## Purpose

This example makes the aggregate report definitions reviewable before any trial reporting. It uses a fictional cohort of ten synthetic accounts that first joined a fictional trial workspace during the week of 18 January 2027. The report would require the cohort definition, workspace mapping, analytics permission, and authorized audience to be approved before it was run with real data.

## Example cohort retention

For this illustration, all ten synthetic members first joined in the week beginning Monday, 18 January 2027. Week 1 is the next calendar week; Weeks 4, 8, and 12 begin four, eight, and twelve Mondays after the join week. The return week must be fully observed before its value is reported.

| Interval | Synthetic return week | Returning synthetic members | Example rate | Status |
| --- | --- | ---: | ---: | --- |
| Week 1 | 25–31 Jan 2027 | 7 / 10 | 70% | Observed |
| Week 4 | 15–21 Feb 2027 | 5 / 10 | 50% | Observed |
| Week 8 | 15–21 Mar 2027 | 4 / 10 | 40% | Observed |
| Week 12 | 12–18 Apr 2027 | 3 / 10 | 30% | Observed |

These values are made up to demonstrate the calculation. In a real report, an observed interval with no returning members is `0%`; an interval whose complete return week has not happened is unobserved and must not be shown as zero. A member who joined but had no activity remains in the cohort denominator.

## Example feature summary

The following invented totals demonstrate the difference between unique members and event volume. One synthetic member can generate several events in a feature bucket.

| Feature bucket | Synthetic unique members | Synthetic events |
| --- | ---: | ---: |
| Projects | 6 | 9 |
| Tasks | 7 | 18 |
| Papers | 4 | 6 |
| Notes | 3 | 5 |
| Conference entries | 2 | 2 |
| Task completion | 5 | 11 |

These buckets follow the current aggregate report’s known product actions. They do not imply that every action is captured or that feature use indicates research participation or benefit.

## Reading the example

- The fictional cohort size is ten; the examples include one member with no activity. Small real counts can make people recognizable to readers who know the cohort, so a real release needs an approved audience and disclosure review.
- First workspace join is an onboarding measure, not evidence of trial enrollment or consent.
- Weekly activity means a unique member had a page visit or tracked product action after joining a selected workspace. Weeks use Australia/Sydney calendar weeks; partial first or last weeks need to be labeled as partial.
- A real workspace export includes eligible linked members in its approved scope and cannot distinguish trial participants from other workspace members using dates alone. Do not interpret workspace aggregates as trial results until the cohort source and matching rules are approved.
- Auth account registrations are not represented here. A real registration count needs an approved definition, project/scope, attribution method, and authorized operator.
- Deletions and gaps in event capture can change historical counts. Aggregate output does not remove those limits.

## Approval boundary

The January trial readiness plan requires Phase 4 ethics approval and Research Data Steward sign-off for participant materials, an approved consent process, and permission for any trial analytics use. This preview satisfies none of those gates. Before reporting real trial data, the trial owner must confirm the cohort and workspace mapping, whether the request is aggregate-only or needs an identifiable follow-up view, who may access the output, the date window, and the permitted retention and sharing path. Keep any real export in the approved private location.

See [Private workspace analytics for the trial](../runbooks/private-trial-analytics.md) for current report semantics and cohort constraints, and [January validation trial readiness](../runbooks/january-validation-trial-readiness.md) for ethics and release gates.
