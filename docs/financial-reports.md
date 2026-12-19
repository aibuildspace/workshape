# Financial reports

In **Tools**, search for “GL” and choose **General ledger (GL)** on the Financial reports card to open balances for the latest posted month. For other statements, open **Financial reports** from Tools or the Finance tabs.

If you see **Setup needed**, a department administrator can choose **Set up reports → Add missing tools** under Finance tools, then **Open general ledger**. Members can still use **View postings** to inspect journal lines in Budget vs actuals. New Finance installations include reports. Removing the bundle stops access and preserves the reporting definitions.

If there are no ledger entries yet, a department administrator can select **Import general ledger** to upload a balanced journal. The local sample tables are separate from the department ledger.

## Run a report

Choose a report, start month and end month, then select **Run report**. The default is the latest posted month. Each report uses the department's posted general ledger, including [payroll journals](hris.md#payroll-journals). Opening balances include all entries before the first month. Import any required opening journals in an earlier period. Use one currency across imports and payroll. When Payroll has a reporting currency, reports show its code. Otherwise amounts are labelled in ledger currency.

| Report | Calculation |
| --- | --- |
| Executive dashboard | Expense actuals against approved budgets for a selected month and an optional three- or six-month trend. |
| Trial balance | Opening and closing debit and credit balances per account, plus separate debits and credits posted during the selected months. |
| General ledger balances | Signed opening balance plus debits less credits gives the closing balance. A negative balance is a credit. |
| Profit and loss | Income less expenses for the selected months, including any closing journals posted to those accounts. |
| Cost breakdown | Expense debits less expense credits for the selected months, grouped by organisation or expense category. Total expenses match the Expenses subtotal in profit and loss for the same filters and account version. |
| Balance sheet | Assets compared with liabilities and equity at opening and closing. The cumulative net balance of unclosed income and expense accounts contributes to equity. |
| Cash flow | Cash movements grouped by operating, investing and financing activity, with exchange effects shown separately when configured. Closing cash reconciles to the cash accounts. |

Trial balance, ledger balances, profit and loss and cost breakdown can be filtered by cost centre. A single centre may contain only one side of a journal. The balance sheet and cash flow use the entire department. Selecting an account opens its postings for the full month range and selected cost centre. These explain movement during the period and exclude the opening balance. Select a journal to inspect its entries for that month across accounts and cost centres. **View scoped postings** returns to the matching entries. **Back to report** restores the report, month range, cost centre, grouping and account version.

## Executive dashboard

Select **Executive dashboard** on the Financial reports card in Tools. Choose a review month and optional cost centre. The [desktop](finance-v0.1/executive-dashboard.png) and [phone](finance-v0.1/executive-mobile.png) examples use a fictional department with 14,025 of expenses against a November budget of 13,000, or 1,025 over budget.

Select a month in the trend to move the reporting window. Expand **By organisation** or **By expense category** to investigate a variance. Select a detail line to inspect ledger postings for that month, account and centre. **Back to report** restores the dashboard filters. Excel and PDF include the monthly figures and the full breakdown.

- The dashboard compares expense accounts only. Open months use the latest approved budget. Signed months use the version recorded at close. The chosen account version determines the expense classifications and cost centre hierarchy across the reporting window.
- A positive variance means actual expense exceeds budget. The percentage uses a positive budget as its denominator. A zero budget still gives a monetary variance.
- Missing budget lines leave a dash in the affected variances, including subtotals. The budget column sums available approved lines. If the department has no postings in a month, actuals and variance are unavailable. Once posting starts, a planned expense with no posting counts as zero actuals.
- A month with unclassified postings or approved budget accounts needs classification before totals appear. A Finance administrator can classify budget-only codes on the dashboard. Drafts are excluded.

## Edit and refresh the dashboard

Each Finance department with Financial reports has one shared **Executive dashboard** in **Objects**. Opening it from **Finance → Financial reports** shows the same layout. You can search Objects by its published title.

**Refresh data** recalculates the report from the ledger and approved budgets already in Daywide. It keeps your selected month and cost centre, honours signed budgets and uses the latest account mappings unless you selected a specific version. The refresh time appears in UTC. Refresh runs on demand, without an AI call, external import or schedule.

Department administrators can change the shared layout.

1. Choose **Edit dashboard**. Under **Describe your edit**, try “Call it Operations overview. Show the largest variances first, use a three-month table and group expense detail by category.”
2. Select **Suggest layout**. The AI receives the instruction and draft layout only. Keep sensitive information out of both. You can adjust the draft manually, including when AI is unavailable.
3. Choose **View preview** to review the changes with current figures. **Cancel** discards the draft. **Publish dashboard** saves a new version for everyone with access. A newer publication blocks an older draft from overwriting it.
4. To bring back a layout, use **Restore layout** to preview the original or one of the previous ten versions. Publish it as a new version. Figures still reflect the current data.

You can rename the dashboard, change the default grouping, and reorder or hide the expense summary, monthly trend and largest variances. Keep at least one section. The trend shows three or six months as bars or a table. Largest variances ranks up to five non-zero differences by absolute amount for account and cost centre pairs with a matching budget. Expense detail stays available for drill-down. Layout edits cannot change calculations, access or source records.

These [desktop](finance-v0.1/dashboard-editor.png) and [phone](finance-v0.1/dashboard-editor-mobile.png) previews show an AI suggestion using a fictional department.

## Explore costs

Open **Tools → Financial reports → Cost breakdown**, or choose **Explore costs by organisation** in profit and loss. The figures come from posted expenses. Use Budget vs actuals to compare them with a plan.

- [By organisation](finance-v0.1/costs-by-organisation.png) groups expenses by division, optional team, cost centre and account. A centre without a division stays in **Unassigned division**.
- [By expense category](finance-v0.1/costs-by-category.png) shows the same entries by reporting group, optional subgroup, account and cost centre. Accounts with no group appear under **Ungrouped expenses**.

Select a group name to expand or collapse its details. Keyboard users can tab to the group and press Enter. The bars compare the magnitude of top-level net costs with the largest amount. Each subtotal includes its children. Excel and PDF include the entire filtered hierarchy even when rows are collapsed. [The phone layout](finance-v0.1/costs-mobile.png) keeps each name with its debits, credits and net cost.

For example, in the fictional October–November walkthrough, Travel totals 3,550. Under **By expense category**, expand Operations, Travel and 6100. Customer success shows 1,650 debited and 150 credited. Select that centre to see the workshop and refund. Open J107 to check the matching bank entry. Both breakdowns show total expenses of 15,825.

## Map cost centres

A Finance department administrator opens **Cost centres** below the report on the latest version. Rows come from the department ledger. The executive dashboard also includes approved budget codes. Enter a display name, division and optional team. Use the same spelling for shared groups. Clear all three fields to remove a mapping. Select **Save classifications** to save account and centre edits together, up to 1,000 changed rows per version.

The hierarchy belongs to this Finance department. It does not change employee reporting lines, grant record access or copy local sample tables. The account version determines both account and centre mappings for every month in the report. A new ledger code stays visible until it is mapped.

## Set up the account table

A Finance administrator opens **Reporting accounts**, finds an account and chooses its class. A display name is optional. Add a group and optional subgroup to show subtotals within each class. For example, classify wages as Expenses and group them under People, then Payroll. Group amounts already include their children.

For cash flow, mark bank and cash accounts as **Cash and cash equivalents**. Set the activity on the opposite account in each cash journal. For example, classify net wages payable as a liability with operating activity. Payroll approval creates the payable. Recording payment creates the cash outflow. Transfers between cash accounts have no net effect. Non-cash journals are excluded. Review complex entries separately. If a journal combines offsetting movements across multiple activities, separate the activities in the source data before posting. Missing classifications or ambiguous allocations block the affected statement export.

**Save classifications** creates a new version for the department. It applies to reports for any month and leaves signed periods and ledger entries intact. Choose a previous account version to reproduce a classification on the current ledger. The version does not freeze the underlying postings.

## Export and review

Members can download the displayed report as an Excel snapshot or PDF. If names require a different writing system from the bundled PDF font, use **Print / save PDF** and select the browser's PDF destination. Check the reporting period, account version, opening balances and source journals before distributing a report. These are internal management reports. They do not perform consolidation, exchange revaluation or statutory adjustments.
