import { ruleLabel, type Draft } from "@/lib/process";

export function ProcessPreview({ draft, hrName }: { draft: Draft; hrName: string }) {
  return <ol className="routing-preview">
    <li><strong>Employee submits the form</strong></li>
    <li>
      <strong>Manager reviews the request</strong>
      <p>The manager can approve, decline, or ask for more information.</p>
      {draft.escalation && <div className="routing-branch">
        <strong>HR reviews approved exceptions</strong>
        <p>When {ruleLabel(draft)}, an approved request goes to {hrName || "the assigned HR reviewer"} for a final decision.</p>
      </div>}
    </li>
    <li><strong>Final decision is recorded</strong><p>The case history shows who decided and when.</p></li>
  </ol>;
}
