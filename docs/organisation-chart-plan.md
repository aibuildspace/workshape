# Organisation chart tool plan

## Purpose and scope

Give signed-in people a navigable view of the current reporting structure. Model **Employee list** as a built-in object and **Organisation chart** as a built-in tool linked to that object. Neither is a process app: they have no intake, publication, or case decision workflow. The object owns records and editing; the tool reads the linked object and renders the hierarchy.

## Data and permissions

- Add an object registry and explicit tool-to-object link. The built-in Employee list combines Workshape account holders and directory-only people. Account records store optional job title and team label and use `manager_id` for reporting lines. Directory-only records store their own position, team label, reporting manager, and active or archived state. Preserve existing databases with additive tables and columns.
- Let every signed-in person read names, job titles, team labels, account roles, and reporting lines. The chart never returns email addresses to non-admins. Only the HR function owner can edit those details or see email addresses.
- An account holder's reporting manager must be an existing manager account so request routing stays valid. Employees must retain a manager. A directory-only person may report to a manager account or active directory manager. Prevent self-reporting and cycles. A manager may report to another manager. HR reviewers may have a reporting manager; the function owner is a root.
- Changes to account reporting lines affect the current directory and manager for future submissions. Existing cases retain the manager and reviewers recorded at submission. Directory-only people cannot sign in, submit requests, or review cases. Archiving hides them from ordinary readers and the chart; admins can restore them. Department membership does not confer chart administration.

## Experience

1. Put **Objects** and **Tools** in the main navigation. Objects lists Employee list; Tools lists Organisation chart and names its linked object.
2. Give Employee list a searchable table and detail editor for the HR function owner, including creation and archiving of directory-only people. Signed-in readers see no email addresses or archived people.
3. Show the hierarchy in the Organisation chart tool as expandable cards, with roots for people without an assigned manager. Show name, title, department, role, and direct-report counts.
4. Add search and team filtering. A result should reveal its management path; an accessible people list provides the same information without using the diagram.
5. Let the HR function owner edit title, team label, and manager on the object page. Show the effect on future requests before saving; preserve form input and show a specific error if validation fails.
6. Make empty states, keyboard focus, and narrow screens usable.

## Verification

- Test read and mutation permissions, cycle rejection, manager eligibility, required employee manager, archive and restore rules, and the effect on future versus existing cases.
- Run `npm run check`, `npm test`, and `npm run build`.
- Exercise browsing and an admin update through the normal web path using synthetic accounts.

## Department and template setup

Existing app domains are departments in the product. Each department groups published apps, tools, agents, and shared objects. The Organisation chart workspace template connects the built-in chart tool to the Employee list object. The same object can be placed in multiple departments; placement does not grant access to its records. A department admin can add or remove placements in a department they administer. Adding the chart also places its linked object; the object cannot be removed while the chart is present. The HR function owner can create a department during template approval.

The Templates page supports a manual setup and an AI suggestion. The AI sees only the administrator's description and the supported template and department catalog. It may suggest a template, department, and confirmation question, but it cannot create resources or decide permissions. An authorized human reviews the exact outcome and approves the transaction. Proposal approval is bound to its requesting actor, expires after one hour, and cannot be replayed. Manual setup remains available when the model is unavailable. The setup event records the approver and the optional AI proposal.
