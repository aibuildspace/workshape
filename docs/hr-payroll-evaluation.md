# HR and payroll evaluation

Evaluated on 13 December 2026 with fictional records. Payment means Payroll-to-Finance approval and recording an external payment. Workshape does not execute a bank transfer. Onboarding plans and payroll batches remain separate records; this test does not establish an automatic onboarding-to-payroll integration.

## Browser journey

Used a separate SQLite fixture and production server, signing in separately as an HR coordinator, task assignee, and Finance administrator.

- From Tools, opened Onboarding and offboarding, selected a fictional employee and date, and requested a remote checklist from the live provider. Suggestions required a separate apply action and remained editable. Reduced the draft to one synthetic task, assigned it, and created the plan.
- The assignee opened the task through Work, completed it, and saw the completion result with no remaining assignment.
- HR opened Payroll through Tools, created a batch, and sent it to the configured Finance department.
- Finance found the batch in Work with the Finance department, Payroll payments, and Overdue filters applied. The pay date supplied the deadline.
- Finance approved the batch. Recording a mismatched amount showed a focused error and preserved the reference, date, and amount. Correcting the amount recorded the payment and retained the batch history. Returning to Work preserved the filters and showed no outstanding item.
- At a 390px viewport, the payment result and history remained readable with no horizontal overflow.

## Regression coverage and fixes

`npm run test:hr-payroll` covers plan creation and idempotency, task assignment and completion, cancellation, calendar dates, direct-read boundaries, revoked membership, stale decisions, independent Finance review, returns and resubmission, pinned Finance destinations, duplicate references, and matching payment totals.

The payroll queue previously passed `domainId` where its filters expected `departmentId`, hiding payroll work when filtering by department. Payroll work also lacked a deadline. Queue items now identify the department handling the current step and use the pay date for deadline filters, including returned batches.

Checklist generation previously requested 4–8 unique tasks while accepting 1–12 and duplicate titles. The provider schema now enforces 4–8 tasks, and a server check rejects titles that differ only by case or whitespace. The trace records the prompt version and a draft-check span. Mock-provider tests cover both transition types and all three arrangements, invalid counts and offsets, duplicate titles, provider failure, missing configuration, and access revoked during generation. They also check that requests omit employee and department identities, suggestions create no plans or tasks, and traces omit prompt and provider-error text.

## Live AI evaluation

`npm run ai:hr-checklists` runs one sample for each of the six transition/arrangement combinations using the operator's configured provider and model routing. Fixtures and activity traces stay in an isolated in-memory process. It reports structural checks separately from proposals for human review.

Initial samples from `gpt-4.1-mini` passed their structural checks but sometimes omitted starter-task purposes, assumed training requirements, or suggested direct access preparation. The revised prompt asks the model to retain every starter task's purpose, treat standard location as unspecified, avoid invented requirements, and limit access tasks to confirming approved work by a responsible team. These are drafting instructions; an authorized person still reviews the wording, timing, and assignments before saving a plan.

The final `lifecycle-checklist-v4` run used `gpt-4.1-mini` (provider response model `gpt-4.1-mini-2025-04-14`). All six requests passed the structural checks and took approximately 2.0–4.2 seconds each in this run.

| Transition | Arrangement | Tasks | Manual review |
| --- | --- | --- | --- |
| Onboarding | Standard | 7 | Covered the four starter purposes; extra setup and follow-up tasks need local review. |
| Onboarding | Remote | 7 | Covered the starter purposes with delivery, remote orientation, and remote check-in tasks. |
| Onboarding | Onsite | 6 | Included arrival/contact, equipment, orientation, and first-week review, but omitted an explicit account-readiness check. |
| Offboarding | Standard | 8 | Covered handover, equipment return, access confirmation, and checklist completion. |
| Offboarding | Remote | 7 | Covered the starter purposes with collection logistics and confirmation of receipt. |
| Offboarding | Onsite | 7 | Covered the starter purposes; security-team and data-backup wording needs local review. |

The remaining account-readiness omission is a quality finding despite the successful contract result. The live evaluator intentionally reports proposals alongside contract outcomes so this distinction remains visible.

Small synthetic samples are useful for finding defects but do not establish a reliable quality score, company-policy compliance, or production readiness. Deterministic checks do not assess semantic completeness or guarantee that a model follows every instruction. The focused browser pass exercised one-task onboarding and a normal payroll approval, while automated tests exercised the additional return, cancellation, permission, and stale-update branches.

## Trace review

A subsequent metadata review found 86 workspace traces: 83 successful operations, two cancelled chat requests, and one older table-configuration provider response with HTTP 400. The recorded metadata does not establish the cause of that HTTP 400. The separate HR browser fixture retained one successful checklist trace: 2,335 ms total, including 2,328 ms in the provider call. The previous live evaluator runs kept only summary metadata because their in-memory detailed traces ended with the process.

The evaluator's `hr-checklists-v2` report now retains each case's trace ID, prompt version, start time, duration, span hierarchy, provider token usage, and safe failure metadata. Proposals stay separate from this trace metadata. A case that records no trace receives `trace: null` rather than reusing the previous case's trace. Save a report with:

```sh
npm run --silent ai:hr-checklists > /tmp/hr-checklist-report.json
```

The follow-up six-case live run passed all structural checks, taking 2.7–6.4 seconds per request. Provider calls accounted for over 99% of duration; there was no evidence of significant local-processing overhead. Traces showed normal completion, structured-output validation, and draft checks in every case. These timings describe the observed run rather than a latency guarantee.

AI Activity now names versioned checklist traces **HR checklist**, including older versioned records. The post-generation coordinator access check is inside the draft-check span so revoked access highlights a failed step instead of showing only an operation failure. A regression test verifies the failure-navigation target. The browser check confirmed that Finance could not see the HR caller's trace, while HR could open its labeled trace and inspect the provider, validation, and draft-check timeline.
