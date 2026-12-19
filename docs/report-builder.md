# AI report builder

Open **Tools → AI report builder** under Shared tools. The builder is on by default for every signed-in account, including in existing workspaces. The function owner controls it in **Administration → Enterprise tools**. Turning it off hides saved reports and blocks direct access. Turning it back on restores access subject to current source permissions.

## Build and review

1. Select a **Data source** in the top bar. For Finance expenses and Action tracker, choose the department in the same menu.
2. Describe the change and choose **Draft with AI**. The prompt opens for new reports when AI is available. Use **Edit with AI** in the top bar to show or hide it. With Finance expenses selected, try “Show November 2026 actuals and budgets side by side for each cost centre, highest actual first.”
3. Select the report title beside the pencil to rename it. Use the controls above the [full-width preview](report-builder/full-width.png) to choose grouping, measure, display and order. **Display** sets the chart saved with this version. Choose **Table** for figures alone.
4. Select a chart mark or table row to see its records. Open an individual record or follow **Open source** to review the underlying data.
5. Choose **Save private report**. Reopen it in **Saved reports** or **Objects**. Choose **Refresh data** to recalculate it from current records, or **Edit report** to change the definition.

The [desktop preview](report-builder/preview.png), [phone preview](report-builder/mobile.png) and [published drill-down](report-builder/drill-down.png) use fictional Finance data.

## Explain a report

Select **Explain this report** to add an answer to the current [Ask Daywide conversation](ask-question.md) beside the report. The assistant uses the report version you can read or the preview you are working on. Its chart can illustrate a different aspect of the same records. For example, a comparison of actuals and budget can be explained with a bar chart of each cost centre’s variance. The report stays unchanged.

## Explore a chart

- Hover over a group to [see exact values](report-builder/tooltip.png). With **Actual vs budget**, toggle a series in the legend or select a column to see the corresponding actual or budget amounts in the detail rows.
- For many groups, drag the slider to move through the chart. Drag either handle to resize the visible range. Totals and the table still cover all groups in the report.
- For keyboard navigation, tab to a group in the table and press Enter to open the same records. Use **Show more groups** for longer lists.
- On a saved report, **View as** in the top bar switches the chart for this visit. Use **Edit report** and save a new version to change the default.
- Bar, column, line, area and dot charts use the selected measure and sort order. For trends, group cases by update month or actions by due month and sort by group name. Missing values appear as gaps.
- For counts, use a pie or [doughnut](report-builder/doughnut.png) to compare shares or a [treemap](report-builder/treemap.png) to compare the sizes of many groups. Larger slices show rounded percentages. Hover for precise values.
- Finance compares one review month at a time. [Columns + line](report-builder/combination.png) overlays the amber budget line on blue actual spending columns. When the budget is positive and variance is available, the percentage beside variance shows actual spending above or below budget as a share of budget.
- The [scatter plot](report-builder/scatter.png) places budget on the horizontal axis and actuals on the vertical axis. Points above the dashed line are over budget. Groups missing either value remain in the table.

## Combine filters

Use the top bar to change the preset or narrow the report to one group, such as a department or cost centre. The group field follows **Group by**. Choose **Choose several…** to see checkboxes. In Finance, use **Review month** to pick a month or **Use latest** to follow new ledger postings. Select the × on a filter to remove it.

Open [Filters](report-builder/filters.png) for additional fields, ranges and ranking. For example, select three cost centres, sort by actuals **Highest first**, set **Group limit** to 2 and select **Apply filters**. The chart, totals, table and drill-down now cover the two largest of those centres. You can also ask AI to “Show November 2026 actuals as columns with a budget line by cost centre. Only include OPS, CS and IT. Rank by actuals, largest first.”

- Select up to 50 values per field. A record must match any one of the selected values in each field. For example, selecting two divisions and one expense category includes that category in either division.
- Month ranges include both endpoints. Actions use due dates and exclude undated actions when a range is set. Cases use the month of the last update in UTC.
- **Minimum** and **Maximum** include the boundary values and apply to the grouped measure. Enter money in currency units. **Group limit** keeps the first 1–1,000 groups after sorting. Choose **Lowest first** for the bottom groups. Groups with missing measures are excluded from numeric bounds and ranked limits.
- **Clear filters** keeps the review month and sort order. Saving a version saves its filters. The [phone preview](report-builder/filtered-mobile.png) shows the active filters above the totals.
- When viewing a saved report, changes to filters are temporary and survive **Refresh data**. Choose **Reset to saved** or reload to undo them. Use **Make a copy** to keep a personal version.

## Supported sources

| Source | Measures and groups | Scope |
| --- | --- | --- |
| Employee list | Headcount by department label, job title or manager status | Active directory entries and accounts. Optionally show managers or non-managers. |
| My cases | Count by status, request form or last update month | Only cases the viewer can open. Filter to requests they submitted or ones awaiting their action. Answers and notes stay out of reports. |
| Action tracker | Count by assignee, status or due month | One accessible department. Filter by status, overdue, no due date or assigned to me. Overdue uses the Sydney date. |
| Finance expenses | Actual, budget and variance by cost centre, account, expense category, division or team | One accessible Finance department with Financial reports. Select a month or leave it blank for the latest ledger posting. |

Finance uses the [Executive dashboard calculations](financial-reports.md#executive-dashboard). Over and under budget filters select individual account and cost centre pairs before grouping. Missing budgets leave variance unavailable. Select **Unbudgeted lines** to find gaps. Signed months retain the budget at close. Grouping follows the latest reporting accounts and cost centre mappings.

## Publication and access

Every save creates a private version. Only the author can edit it. The author can publish a department report if they administer that department. Workspace publication of Employee list and My cases reports requires the function owner. Review the title and selected filter labels before publishing because readers will see them. The publication button identifies the audience.

My cases reports with specific request forms selected must stay private. To share a report, remove those selections before publishing. Readers can filter by their own accessible forms.

Readers see the last published version, calculated with their own permissions. An author can save a newer draft without changing the published version. Readers can make their own private copy. An administrator for the source can withdraw a publication. Daywide records who saved, published or withdrew each version and rejects updates based on a stale revision.

The report stores one source and its display settings. Opening or refreshing it reads Daywide data on demand. There is no scheduled import or cross-source join.

## AI and privacy

AI drafting uses the configured server provider. The provider receives the request, title, source type, supported settings and current design including the preset, numeric bounds and dates. Leave sensitive information out of the request and title. Daywide matches names and codes from the request locally. It does not send source rows, lists of available values or saved selections from those lists to the provider. AI can suggest supported settings or ask for clarification. It cannot publish, grant access or run arbitrary queries. The manual editor remains available when AI is unavailable.
