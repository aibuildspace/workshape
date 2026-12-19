# HRIS

Install **HRIS** from **Templates** in the department that will hold employment records. Give each participating employee and their reporting manager membership in that department. Use the Employee list to assign a reporting manager with a Manager account. Each department has its own records. Uninstalling removes access and queue entries until reinstated. Existing Leave request app cases remain separate. Reconcile opening balances before switching intake.

## Set up rules and employment

1. An HR account with department admin access or the function owner opens **Rules → Propose rules**. Choose a jurisdiction such as AU-NSW. Check the effective date, currency, leave weeks, contributions, loading, holiday multiplier and holiday list against the applicable employment terms. Use a separate code for each distinct regional policy. Include the public source, evidence and any exceptions in the proposal.
2. The function owner checks the differences, affected headcount, estimated liability change and weekly contribution change before approving. Approval requires a current preview. A later version can start on or after the last approved date. On the same date the last approval takes precedence. Changes that overlap issued pay, invalidate bookings or overdraw reserved leave are blocked. A proposal contains the entire calendar that applies from its effective date.
3. In **Employment**, select a member. Enter ordinary hours Monday through Sunday, employment type, position, region, hourly rate and opening annual and personal hours before the first accrual date. Subsequent terms need a later date in the same currency. Resolve bookings covering the new period first. **Adjust leave** records a dated, signed change in hours with a reason the employee can see. **Issue letter** saves a permanent private text document for that employee and HR.

## Regional tables

**Rules** compares the current approved versions for the department. **Propose rules** starts from the latest approved version for the region, or from a country template. Enter any blank values. Zero annual or personal weeks stops automatic accrual for that balance. Use opening hours and dated adjustments for verified grants.

Use **Add 2026 dates** or **Add 2027 dates** to merge suggested dates into the draft. Existing dates take priority. Edit names, remove dates, add individual days or paste lines such as `2026-01-01 New Year`. Only include full days paid separately from leave. Every listed day skips paid leave and pays ordinary scheduled hours to permanent staff who have no other entry. Add missing local dates before approving. The stored dates continue to apply until a new version takes effect. There is no automatic renewal.

| Region | Currency | Review before approval |
| --- | --- | --- |
| Australia · ACT, NSW, NT, QLD, SA, TAS, VIC, WA | AUD | Compare [2026](https://www.fairwork.gov.au/employment-conditions/public-holidays/2026-public-holidays) and [2027](https://www.fairwork.gov.au/employment-conditions/public-holidays/2027-public-holidays) with the work location. Add regional dates such as Melbourne Cup or WA King's Birthday where applicable. Verify the award and super rate for the period. |
| Japan · JP-NAT | JPY | Check the [service and attendance rules](https://www.mhlw.go.jp/content/11200000/001471591.pdf#page=8) and [national dates](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html). New pay lines and period contributions round to whole yen. Use whole-yen deductions. |
| United States · 50 states, DC and federal reference | USD | All use the [federal observed calendar](https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/) as a starting point. Check [employer terms](https://www.dol.gov/general/topic/benefits-leave/personal_leave), state and municipal rules. |
| Singapore · SG-NAT | SGD | Verify [eligibility and proration](https://www.mom.gov.sg/employment-practices/leave/annual-leave/eligibility-and-entitlement), [2026](https://www.mom.gov.sg/newsroom/press-releases/2025/0616-public-holidays-for-2026) and [2027](https://www.mom.gov.sg/newsroom/press-releases/2026/0618-public-holidays-for-2027) rest-day substitutions and CPF externally. |
| India · states, union territories and national reference | INR | Only Republic Day, Independence Day and Gandhi Jayanti are suggested. Check the [calendar](https://www.indiapost.gov.in/holidays-list), local holidays and [worker coverage](https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf#page=40) for the establishment. |
| United Kingdom · England, Wales, Scotland and Northern Ireland | GBP | England and Wales share [bank holiday dates](https://www.gov.uk/bank-holidays). Check the [leave allowance](https://www.gov.uk/holiday-entitlement-rights) and avoid adding bank holidays already counted in the allowance. |

Regions with distinct agreements can use **Custom region** and their own calendar. Check leave expiry, statutory sick pay, withholding, contribution bands and local overtime rules separately.

The [country](../tools/hris/data/countries.json), [region](../tools/hris/data/regions.json) and [holiday](../tools/hris/data/holidays.json) tables supply draft values. Each proposal stores the rates and evidence in `hr_policy_rules` and dated rows in `hr_policy_holidays`, linked to a department and version through `hr_policies`. Updating a template leaves approved versions and statements unchanged.

## Annual leave by service

1. In **Rules → Propose rules**, select Japan or Singapore and enable **Use service-based annual leave**. Set annual weeks to zero. Check each row and increase the days where the agreement offers more. Days must stay level or increase with service. The last row repeats each year. The function owner reviews and approves the schedule. Existing policies keep their original behaviour until a new version is approved.
2. In **Employment**, select an employee and set **Balances at** to the review date. The first employment record must start on the actual continuous service date. Verify eligibility, the work pattern and earlier credits, including opening balances. Use **Credit annual leave** to post the displayed hours. The employee sees the credit and policy version in **My employment and calendar**. Only posted credits affect available hours, projections and liability.
3. Review each service year separately. The schedule is stored in `hr_service_plans` and `hr_service_bands`. Each confirmed credit links an adjustment to its terms, policy and service period through `hr_service_grants`. Issued pay periods remain locked. Later terms and rules cannot replace those used by a recorded grant.

| Schedule | How Daywide calculates the proposed credit |
| --- | --- |
| Japan | At six months and each annual anniversary after that, use the applicable days multiplied by ordinary hours per day. HR checks at least 80% attendance. The general schedule covers at least five working days or 30 hours per week. |
| Singapore | After three months, multiply the approved annual days by completed months in the current service year divided by 12. Round half days up, multiply by ordinary daily hours and subtract service credits already posted for that year. The credit date is the selected balance date. For a year ending on 13 March, select 13 March to include all 12 months. |

The calculation assumes uniform scheduled days. A missing anniversary date rolls to the first of the next month. Use **Adjust leave** for irregular rosters, shorter Japanese schedules, Singapore part-time work or unpaid absences, prior manual adjustments, mid-period rule or term changes, and incomplete service histories. Verify eligibility outside Daywide. Leave grants do not run in the background.

## Reference checks

Australian starters link to Fair Work's [annual leave](https://www.fairwork.gov.au/leave/annual-leave), [personal leave](https://www.fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave), [public holidays](https://www.fairwork.gov.au/employment-conditions/public-holidays/not-working-on-public-holidays) and [superannuation](https://www.fairwork.gov.au/pay-and-wages/tax-and-superannuation) guidance. Verify eligibility, local dates, awards and agreements separately.

**Check Fair Work** reads the selected official reference on demand for the eight Australian regions. A live calendar check replaces that year in the draft, including manual dates. Review the skipped entries and restore any applicable local dates before submission.

**Suggest changes** sends the region and public excerpt to the configured model. Keep personal information out of the excerpt. Each suggestion requires a matching quote and explicit measurement or ISO holiday date and name. Check the meaning and applicability of each quote before using it. Suggestions require explicit selection, submission and owner approval. Manual entry remains available if the reference or provider is unavailable. No background updates run.

## Requests and team coverage

Employees can submit annual, personal, unpaid or absent days and single days of remote or on-site hours. Only one active entry is allowed per day. Paid leave skips unscheduled days and approved holidays. A request reserves available hours through its dates, including earlier bookings. Employees can cancel pending requests and future approved entries in unlocked periods.

**My team** covers seven days from the selected date. Managers see schedules, absences and reported hours for current direct reports. **Work** lists requests assigned to the current reporting manager. Review overlapping absences before deciding. A manager can return an approved unlocked entry for correction with a reason. The employee submits a replacement. After a manager changes, cancel and resubmit pending requests for the new manager. Manager access excludes employee rates, pay statements and letters.

## Calculation limits

- The workspace uses Sydney's date for today. Rostered hours distribute the annual entitlement across a calendar year. Each segment uses the effective weekly schedule and policy. Unpaid and absent hours earn no accrual. Casual profiles earn no paid leave and cannot request it. Balances include approved transactions through the selected day. The 90-day projection includes pending bookings.
- **Liability** estimates annual hours at the effective hourly rate plus annual loading, grouped by currency. Personal hours are displayed separately. This estimate excludes employer on-costs and currency conversion.
- **Payroll** requires approved records for scheduled non-holiday days of permanent employees. For monthly pay, enter the first and last dates of the month. Pay is based on recorded hours and hourly rates. The preview and statement separate work, paid leave, unworked paid holidays and any annual leave loading. Holiday work uses the configured multiplier. Check flagged differences in hours.
- The employer contribution estimate applies each day's configured percentage to that day's gross pay and rounds the combined amount to the currency's precision for the pay period. Check qualifying earnings, penalties, overtime and tax externally. Enter verified deductions and confirm the preview before issuing. A statement locks that period. Handle any post-issue corrections in the external payroll system.
- These are internal estimates and statements. Validate statutory reporting and payslip requirements separately.

## Payroll journals

1. Install [Payroll](guide/tools.md#hr-and-payroll) in the HRIS department and connect it to Finance. Create a draft from the issued statement. Each draft covers one employee and keeps the statement currency, pay date and net pay. Review the destination before sending. Finance administrators see totals including gross pay, deductions, employer contributions and the estimated leave movement. Ledger readers see account amounts and descriptions, which can reveal an individual’s pay even though entries omit employee identifiers. Restrict Finance membership accordingly.
2. In **Finance → Payroll payments → Payroll account mappings**, a Finance administrator enters account codes by payroll country, entity and cost centre. Check the first reporting currency against existing budgets and ledger imports. It applies to every payroll mapping in this Finance department. Use separate control accounts for each payable, the leave provision and the bank. Each edit creates a version. A changed mapping requires a fresh preview before approval.
3. The assigned reviewer selects the mapping, enters a verified reporting-currency rate per unit of pay currency for foreign payroll, then selects **Prepare journal**. Confirm the saved mapping and totals. **Approve and post payroll** posts earnings, employer costs and the corresponding liabilities at period end. Annual leave loading has a separate account. The leave provision entry records the change in estimated annual leave liability from the prior day to period end, using opening hours for a new hire. Both balances use the same batch rate. Check opening provisions, gaps between runs and currency revaluations separately.
4. After an external transfer, **Record payment** checks the net amount and posts the settlement on its actual date. Foreign payments require the actual bank debit in reporting currency. The difference goes to the exchange differences account. Deductions and employer contributions remain payable for separate settlement.
5. Expand a journal to open its entries in Finance actuals. The batch checks the saved totals and postings against the issued statement, liability snapshot, mapping and recorded settlement. It cannot verify bank activity. Signed periods reject new entries. A failed posting leaves the batch at its previous step.
6. For an accounting error, the assigned reviewer can **Reverse this batch** with a reason and an open date on or after the latest posting, through today. This offsets all original entries, including any recorded payment, and retains the original payment reference. Confirm any external refund separately. HR can create a replacement from the same statement after checking the reversal. The issued statement stays locked.

Manual and legacy net-only batches keep their original payment tracking workflow. Avoid importing duplicate journals for payroll already posted here.
