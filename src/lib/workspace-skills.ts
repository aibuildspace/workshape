// Department labels help people find skills. They do not confer access to sources.
export const skillGroups = ["General", "HR", "Recruitment", "Finance", "Legal", "Operations",
  "Sales", "Marketing", "IT", "Procurement", "Customer service", "Compliance", "Advanced"] as const;

type Section = readonly [label: string, guidance: string];
export type WorkspaceSkill = {
  id: string;
  version: number;
  group: typeof skillGroups[number];
  name: string;
  description: string;
  sources: readonly [string] | readonly [string, string];
  sections: readonly [Section, Section, Section];
};

// Each skill supplies both a manual worksheet and the instructions for its structured AI draft.
export const workspaceSkills = [
  {
    id: "summarise", version: 1, group: "General", name: "Summarise a document",
    description: "Turn a long document into a short briefing with key facts and caveats.",
    sources: ["Document"],
    sections: [
      ["Main point", "State the purpose and conclusion in two sentences."],
      ["Key facts", "Keep the figures, dates and scope that matter to the conclusion."],
      ["Caveats", "Flag qualifications and unresolved questions that change how to read the brief."],
    ],
  },
  {
    id: "extract-actions", version: 1, group: "General", name: "Extract action items",
    description: "Separate commitments from suggestions in meeting notes.",
    sources: ["Meeting notes"],
    sections: [
      ["Agreed actions", "List explicit commitments, one per line, with any stated owner and due date."],
      ["Dependencies", "Match each action to any stated prerequisite or blocker."],
      ["Confirm with the team", "Identify missing owners, dates and proposals still awaiting agreement."],
    ],
  },
  {
    id: "compare-versions", version: 1, group: "General", name: "Compare versions",
    description: "Spot additions, removals and changes in responsibilities or timing.",
    sources: ["Current version", "Previous version"],
    sections: [
      ["Added", "Identify substantive provisions present only in the current version."],
      ["Removed", "List previous commitments no longer present. Distinguish rewording from removal."],
      ["Changed", "Pair old and new values, responsibilities or dates and explain what changed."],
    ],
  },
  {
    id: "classify", version: 1, group: "General", name: "Classify incoming requests",
    description: "Group requests by subject and flag items that need clarification.",
    sources: ["Incoming requests"],
    sections: [
      ["Categories", "Propose a short list of distinct topic labels based on the requests."],
      ["Request breakdown", "Map each request or reference to a label with a short reason."],
      ["Unclear requests", "Set aside items that span topics or lack enough detail and ask a specific question."],
    ],
  },
  {
    id: "status-report", version: 1, group: "General", name: "Draft a status report",
    description: "Build a progress update from project notes.",
    sources: ["Project notes"],
    sections: [
      ["Progress", "Summarise completed milestones for the reported period."],
      ["Blockers", "Name open obstacles, impact and any decision needed."],
      ["Next steps", "List planned milestones with stated owners and dates. Keep plans separate from completed work."],
    ],
  },
  {
    id: "missing-information", version: 1, group: "General", name: "Find missing information",
    description: "Check a brief for gaps before work begins.",
    sources: ["Request or brief"],
    sections: [
      ["Confirmed scope", "Identify the requested outcome and explicit constraints."],
      ["Gaps", "Check for missing inputs, accountability, timing and acceptance criteria relevant to this outcome."],
      ["Questions to ask", "Draft the fewest questions needed to resolve blockers, most urgent first."],
    ],
  },
  {
    id: "policy-update", version: 1, group: "HR", name: "Explain a policy update",
    description: "Prepare a staff notice about new expectations and effective dates.",
    sources: ["Policy announcement"],
    sections: [
      ["Who is affected", "Identify covered groups, exceptions and the effective date as stated."],
      ["Staff notice", "Explain the new expectations and concrete employee steps in everyday language."],
      ["Before sending", "Flag missing contact details, timing or scope for HR to confirm."],
    ],
  },
  {
    id: "training-needs", version: 1, group: "HR", name: "Map training needs",
    description: "Translate team feedback into a training plan.",
    sources: ["Team feedback"],
    sections: [
      ["Learning needs", "Group repeated gaps by task without attributing performance to individuals."],
      ["Practice activities", "Propose one practical exercise per gap using the work described."],
      ["Success measures", "Suggest observable outcomes to check after each exercise."],
    ],
  },
  {
    id: "job-ad", version: 1, group: "Recruitment", name: "Draft a job advertisement",
    description: "Turn an approved role brief into candidate-facing copy.",
    sources: ["Role brief"],
    sections: [
      ["Role overview", "Describe the purpose, reporting line and stated working arrangements."],
      ["Responsibilities", "Write concrete duties using inclusive language and active verbs."],
      ["Requirements", "Separate essential from desirable requirements as stated. Add no credentials, pay or benefits."],
    ],
  },
  {
    id: "interview-guide", version: 1, group: "Recruitment", name: "Prepare an interview guide",
    description: "Design consistent questions around job responsibilities.",
    sources: ["Role requirements"],
    sections: [
      ["Capabilities", "Identify job-related skills demonstrated by the listed duties."],
      ["Interview questions", "Draft one open behavioural question per capability, avoiding personal characteristics."],
      ["Evidence to listen for", "Describe specific job-related examples to look for without assessing or ranking candidates."],
    ],
  },
  {
    id: "invoice-match", version: 1, group: "Finance", name: "Reconcile an invoice",
    description: "Check invoice lines against a purchase order before payment review.",
    sources: ["Invoice", "Purchase order"],
    sections: [
      ["Matched lines", "Pair item references, quantities, unit prices and currencies that match both sources."],
      ["Discrepancies", "Show each conflicting value side by side. Flag unmatched lines, tax differences and missing references."],
      ["Checks before payment", "List specific checks still required. Never authorise payment or infer bank details."],
    ],
  },
  {
    id: "budget-variance", version: 1, group: "Finance", name: "Explain budget variances",
    description: "Prepare commentary from a plan and actuals report.",
    sources: ["Budget and actuals report"],
    sections: [
      ["Material movements", "Pair reported actuals and budgets for matching periods, units and categories. Preserve signs."],
      ["Documented drivers", "Link only stated explanations to each movement."],
      ["Follow-up", "Ask for missing evidence, incompatible periods or unexplained amounts without guessing a cause."],
    ],
  },
  {
    id: "contract-dates", version: 1, group: "Legal", name: "Find contract dates",
    description: "Locate renewal windows, notice periods and milestones for review.",
    sources: ["Contract text"],
    sections: [
      ["Key dates", "List explicit effective, expiry and milestone dates with the relevant parties."],
      ["Renewal and notice", "Quote stated triggers, periods and required delivery method. Preserve relative dates as written."],
      ["Questions for review", "Flag conflicts and missing base dates for a reviewer. Do not determine legal effect."],
    ],
  },
  {
    id: "clause-review", version: 1, group: "Legal", name: "Compare contract clauses",
    description: "Check proposed wording against a supplied reference clause.",
    sources: ["Proposed clause", "Reference clause"],
    sections: [
      ["Shared terms", "Pair matching parties, duties and conditions in the two texts."],
      ["Departures", "Show changed wording, limits, exclusions and missing protections side by side."],
      ["Questions for counsel", "Identify ambiguities for human interpretation without recommending a legal decision."],
    ],
  },
  {
    id: "procedure", version: 2, group: "Operations", name: "Draft a procedure",
    description: "Organise working notes into a repeatable sequence of steps.",
    sources: ["Operating notes"],
    sections: [
      ["When to start", "Describe the trigger, required inputs and starting role."],
      ["Steps", "Number the documented steps and branch conditions in order. Identify who performs each step where known."],
      ["Completion and exceptions", "Keep the documented completion and escalation steps. Preserve who contacts whom. Do not turn notification into a required reply, acknowledgement or approval."],
    ],
  },
  {
    id: "shift-handover", version: 1, group: "Operations", name: "Prepare a shift handover",
    description: "Summarise live issues and work for the incoming shift.",
    sources: ["Shift log"],
    sections: [
      ["Current state", "Describe outstanding conditions at the final recorded time, distinguishing cleared issues."],
      ["Carry-over work", "List unfinished tasks and any stated priority, owner or deadline."],
      ["Confirm at handover", "Ask for missing checks, escalations or dependencies the incoming team needs to confirm."],
    ],
  },
  {
    id: "opportunity-review", version: 1, group: "Sales", name: "Review a sales opportunity",
    description: "Separate buying signals from assumptions in discovery notes.",
    sources: ["Discovery notes"],
    sections: [
      ["Customer need", "Identify the buyer’s stated problem, outcomes and timing."],
      ["Buying signals", "List explicit commitments, stakeholders and purchase constraints. Avoid assigning a win probability."],
      ["Qualification gaps", "Prepare follow-up questions about budget, decision process and the next agreed step."],
    ],
  },
  {
    id: "sales-follow-up", version: 1, group: "Sales", name: "Draft a sales follow-up",
    description: "Write a customer email grounded in a call record.",
    sources: ["Call notes"],
    sections: [
      ["Subject", "Write a specific, short subject line using the agreed topic."],
      ["Email body", "Recap the customer’s priorities and agreed commitments. Omit internal commentary, discounts and unsupported promises."],
      ["Next step", "Close with one clear request based on the conversation and any agreed timing."],
    ],
  },
  {
    id: "campaign-plan", version: 1, group: "Marketing", name: "Plan a campaign",
    description: "Develop a campaign outline around an audience and outcome.",
    sources: ["Campaign brief"],
    sections: [
      ["Audience and objective", "Identify the target audience and intended change in behaviour."],
      ["Message and channels", "Propose a core message, channel mix and sequence consistent with the supplied constraints."],
      ["Measurement", "Suggest a success measure for each objective. Keep missing targets open."],
    ],
  },
  {
    id: "content-review", version: 1, group: "Marketing", name: "Check content against a brief",
    description: "Compare draft copy with audience, tone and claim requirements.",
    sources: ["Draft copy", "Creative brief"],
    sections: [
      ["What fits", "Connect specific copy to audience, tone and channel requirements."],
      ["Gaps and claims", "Identify missing calls to action, unsupported claims or departures from the brief."],
      ["Suggested edits", "Propose precise rewrites grounded in the brief. Add no new product claims."],
    ],
  },
  {
    id: "incident-triage", version: 1, group: "IT", name: "Triage an IT incident",
    description: "Prepare an incident summary for the support team.",
    sources: ["Incident reports"],
    sections: [
      ["Impact", "Identify affected services, user groups and reported disruption. Leave severity open without a supplied rule."],
      ["Timeline", "Sequence observed symptoms, changes and recovery attempts by reported time."],
      ["Triage questions", "Request missing scope and diagnostic evidence. Exclude credentials and avoid speculative causes."],
    ],
  },
  {
    id: "change-readiness", version: 1, group: "IT", name: "Review change readiness",
    description: "Check a proposed release for missing safeguards and ownership.",
    sources: ["Change plan"],
    sections: [
      ["Planned change", "Identify affected services, planned window and responsible team."],
      ["Readiness checks", "Distinguish tested safeguards from proposed tests, rollback and verification steps."],
      ["Open questions", "Flag missing dependencies, communications and recovery owners for review. Do not approve deployment."],
    ],
  },
  {
    id: "supplier-comparison", version: 1, group: "Procurement", name: "Compare supplier quotes",
    description: "Line up cost, scope and delivery terms across two offers.",
    sources: ["First quote", "Second quote"],
    sections: [
      ["Comparable terms", "Pair like items by quantity, currency, tax basis and delivery period."],
      ["Differences", "Highlight scope exclusions, price differences, warranties and non-comparable terms. Do not convert currencies."],
      ["Clarifications", "Draft specific questions for each supplier before a human makes a choice."],
    ],
  },
  {
    id: "supplier-review", version: 1, group: "Procurement", name: "Assess supplier performance",
    description: "Organise delivery and quality evidence for a supplier review.",
    sources: ["Supplier performance notes"],
    sections: [
      ["Delivery", "Compare promised and reported delivery for the same orders."],
      ["Quality and service", "Summarise documented defects, remedies and unresolved cases."],
      ["Supplier discussion", "Prepare questions on recurring problems, corrective action and missing evidence."],
    ],
  },
  {
    id: "support-reply", version: 1, group: "Customer service", name: "Draft a customer reply",
    description: "Turn a support thread into a clear response for review.",
    sources: ["Support thread and approved guidance"],
    sections: [
      ["Acknowledgement", "Address the specific issue and its impact in the customer’s language."],
      ["Response", "Explain confirmed findings and approved options. Exclude internal notes and unapproved promises or refunds."],
      ["Next contact", "Ask for only the missing information needed or state a confirmed follow-up."],
    ],
  },
  {
    id: "feedback-themes", version: 1, group: "Customer service", name: "Group feedback by theme",
    description: "Identify recurring customer problems and isolated reports.",
    sources: ["Feedback excerpts"],
    sections: [
      ["Recurring themes", "Group independent reports of the same issue. Avoid claiming prevalence outside the sample."],
      ["Individual concerns", "Separate isolated reports, positive exceptions and conflicting accounts."],
      ["Service improvements", "Propose small changes or checks tied to the reported problems."],
    ],
  },
  {
    id: "control-check", version: 1, group: "Compliance", name: "Check control evidence",
    description: "Match supplied controls to evidence and identify verification gaps.",
    sources: ["Control requirements", "Evidence supplied"],
    sections: [
      ["Supported controls", "Pair each recorded activity with the matching requirement and period."],
      ["Evidence gaps", "Identify requirements lacking evidence, noting partial or outdated coverage. Missing evidence alone does not establish a breach."],
      ["Requests for records", "List specific records needed for review. Leave compliance determinations to the reviewer."],
    ],
  },
  {
    id: "audit-prep", version: 1, group: "Compliance", name: "Prepare an audit checklist",
    description: "Convert audit scope into evidence requests and review steps.",
    sources: ["Audit scope"],
    sections: [
      ["Scope boundaries", "List the stated processes, dates, entities and exclusions."],
      ["Evidence checklist", "Propose records and sampling questions for each objective. Identify stated custodians."],
      ["Review steps", "Order the checks by dependency and flag unclear scope or missing criteria."],
    ],
  },
  {
    id: "root-cause", version: 1, group: "Advanced", name: "Investigate root causes",
    description: "Separate observations, possible causes and tests of each explanation.",
    sources: ["Incident timeline and observations"],
    sections: [
      ["Observations", "Reconstruct the sequence from direct observations and identify where behaviour changed."],
      ["Hypotheses", "Label alternative explanations as hypotheses and pair each with supporting or contradictory evidence."],
      ["Tests", "Suggest a check that could disprove each hypothesis and identify remaining evidence gaps."],
    ],
  },
  {
    id: "forecast-scenarios", version: 1, group: "Advanced", name: "Build forecast scenarios",
    description: "Describe a baseline, upside and downside using supplied trends.",
    sources: ["Historical figures, assumptions and forecast horizon"],
    sections: [
      ["Baseline", "Identify the time series, units, stated horizon and recurring trend. Explain a continuation scenario using only supplied figures."],
      ["Upside and downside", "Describe conditional outcomes for stated drivers, labelling assumptions. Do not invent numeric projections."],
      ["Indicators to watch", "List evidence that would change each scenario and data needed for a quantified forecast."],
    ],
  },
  {
    id: "detect-exceptions", version: 1, group: "Advanced", name: "Detect exceptions",
    description: "Compare a set of records against explicit operating rules.",
    sources: ["Records with references", "Rules and thresholds"],
    sections: [
      ["Applicable checks", "Translate each supplied rule into a field and comparison, preserving units and inclusive boundaries."],
      ["Potential exceptions", "List only referenced records that appear outside a stated rule and include observed and expected values."],
      ["Unable to check", "Identify incomplete records, unclear rules and incomparable values separately."],
    ],
  },
  {
    id: "department-handoff", version: 1, group: "Advanced", name: "Plan a department handoff",
    description: "Clarify what one team hands to another and how receipt is confirmed.",
    sources: ["Process and team responsibilities"],
    sections: [
      ["Sending team", "List the outgoing team, trigger, required work and evidence to send."],
      ["Receiving team", "Identify the receiving role, checks on arrival and expected acknowledgement."],
      ["Breaks in the handoff", "Flag gaps in ownership, access, timing and exception handling for both teams to resolve."],
    ],
  },
  {
    id: "process-improvement", version: 1, group: "Advanced", name: "Improve a process",
    description: "Find friction and plan small experiments that preserve controls.",
    sources: ["Process steps and performance notes"],
    sections: [
      ["Friction", "Identify documented delays, duplication and rework, separating observations from hypotheses."],
      ["Experiments", "Propose reversible changes linked to those issues, retaining approvals, access checks and audit history."],
      ["Evaluation", "Suggest a measure and a stopping condition for each experiment without inventing baseline figures."],
    ],
  },
] as const satisfies readonly WorkspaceSkill[];

export type WorkspaceSkillId = typeof workspaceSkills[number]["id"];

export function workspaceSkill(id: string): WorkspaceSkill | undefined {
  return workspaceSkills.find((skill) => skill.id === id);
}

export function worksheetText(skill: WorkspaceSkill, sections: string[]) {
  return skill.sections.flatMap(([label], index) => {
    const value = sections[index]?.trim();
    return value ? [label + "\n" + value] : [];
  }).join("\n\n");
}
