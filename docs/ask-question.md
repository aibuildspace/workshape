# Ask about reports in Ask Daywide

Choose **Analyse my data** on the [welcome screen](ask-question/home.png), or type a question in the usual **Message Daywide** box on Home or in the sidebar. For example, ask “How much did we spend in November?” and then “Break that down by account.” The chart, sources and follow-up appear in the same conversation. You can go straight back to asking about other work.

Choose [Explain this report](ask-question/in-report.png) in the [AI report builder](report-builder.md) or on the current Finance expense dashboard to discuss the report you are viewing. **Explore reports** opens saved reports and quick questions beside the message box. **Tools → Ask a question** opens Ask Daywide on Home.

The assistant uses the configured model to interpret your question and choose a source, measure, grouping and chart. For a broad request like [“Do some analysis on my data”](ask-question/overview.png), it starts with the report in view or picks a useful breakdown from an accessible source. If the assistant has already offered alternatives, you can say “go ahead” to let it choose a starting point. It asks for clarification when a change in scope needs your decision. For example, [a personal spending question](ask-question/personal.png) needs clarification because department ledgers do not identify individual purchasers. If several departments offer the same source, choose one in the reply.

## Read the finding and check the evidence

In this fictional example, a Finance user asks where spending exceeded the November budget. All four cost centres exceeded budget by a combined 1,025.00. Customer Success had the largest overrun at 400.00, even though Field Operations spent the most.

![The assistant compares actuals and budget by cost centre, with links to the calculation and underlying records](ask-question/analysis.png)

- Select **[1]** or [How I analysed this](ask-question/method.png) to check the source, period, calculation, sort order, groups reviewed and coverage. Under **Sources**, open the original report or data source.
- Select **[2]** beside a finding or select a chart item to open the records for that group. Use **View breakdown** to see the full table. For Finance, follow an account link to the ledger postings.
- Ask [“Break that down by account”](ask-question/by-account.png), then [“For that highlighted account only, compare cost centres”](ask-question/focused.png). In this example the second question narrows the report to software spending. The numbers can show contributions to the variance. They cannot establish why someone incurred an expense.
- **Refresh data** reads the same query again and requests a fresh interpretation. **View as** changes only the chart. [See an example on mobile](ask-question/mobile.png).

## How the analysis works

Daywide checks the model’s proposed query against the signed-in user’s current permissions and the supported report fields. It calculates the values locally. The configured reasoning model then reviews the totals and the first 20 groups in report order, or all groups if fewer. It chooses what to highlight and suggests follow-up questions. Selecting a suggestion sends another question. Nothing is saved or published to the report.

Daywide inserts the cited numbers and group names from the report, checks the current data and permissions again, and rejects invalid references. A changed report may require a retry. Review the interpretation against the source, especially when the report contains more groups than the model reviewed.

Without a configured AI provider, **Explore reports** offers manual **Quick view** charts with local calculations, refresh and drill-down. These views use predefined summaries.

## Sources and access

| Source | Questions you can explore |
| --- | --- |
| Employee list | Active headcount by department, job title or manager status |
| My cases | Cases you can read by status, request form or last updated month |
| Action tracker | Department actions by assignee, status or due month, including open and overdue work |
| Finance expenses | One posted month at a time by cost centre, account, division, team or expense category |

The function owner controls **AI assistant** under **Administration → Enterprise tools**. It starts on. Turning it off disables Home chat, the assistant sidebar, report questions and their server operations. Existing chat history stays in the browser. The [AI report builder](report-builder.md) has its own switch. Use the builder to save and publish recurring reports.

For a saved report, the author sees their own saved version and other readers see the published version they can access. If that version changes or is withdrawn, reopen the report. Previews and temporary views are labelled separately. The Finance dashboard explanation uses the review month and selected cost centre with the current account classification.

Select the Daywide logo to start fresh. Open [History](ask-question/history.png) to find a [previous chat](ask-question/conversation.png) and its draft. Chats are local to the browser where you started them. [See the mobile layout](ask-question/conversation-mobile.png). In the same tab, Daywide checks access and reads the report again before showing an unchanged chart and its original analysis. Charts and source records stay out of browser storage and subsequent general chat requests. After a reload or a data change, use **Refresh data** for a new analysis. If the selection contained record names, ask again to restore the scope.

The provider receives the conversation, available report fields and relevant settings. For an analysis or refresh, it also receives aggregate figures with group identifiers in place of record labels. The manager breakdown distinguishes managers and other staff. Saved titles, available filter values, case details and underlying source rows stay local. Avoid sensitive details in your questions. Small groups can reveal information even when labels are hidden.
