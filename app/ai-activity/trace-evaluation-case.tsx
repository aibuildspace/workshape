"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { chatClarificationLabels, chatEvaluationFixtures, chatEvaluationHistoryLimit, evaluationNavigationLabels } from "@/lib/ai-activity-types";
import type { ChatEvaluationCase, ChatEvaluationCaseRef } from "@/lib/ai-chat-evaluation-case";
import { saveChatEvaluationCase } from "./actions";

export function TraceEvaluationCase({ traceId, existing }: { traceId: string; existing?: ChatEvaluationCaseRef }) {
  const [state, action, pending] = useActionState(saveChatEvaluationCase, {});
  const [fields, setFields] = useState({
    name: "", prompt: "", fixture: "empty", expectedText: "", answerMatch: "contains", navigation: "any", expectedQuestion: "", synthetic: false,
  });
  const [history, setHistory] = useState<ChatEvaluationCase["history"]>([]);
  const saved = state.item ?? existing;

  function updateEarlierMessage(index: number, role: "user" | "assistant", content: string) {
    setHistory((exchanges) => exchanges.map((exchange, position) => position === index ? { ...exchange, [role]: content } : exchange));
  }

  return <section className="trace-evaluation-case" aria-labelledby="trace-evaluation-case-title">
    <h3 id="trace-evaluation-case-title">Evaluation case</h3>
    {saved ? <div className="trace-evaluation-case-saved">
      <p className="trace-inspector-note" role="status">{saved.name}</p>
      <Link className="trace-control" href={`/ai-activity?view=evaluations&suite=saved&case=${saved.id}#chat-benchmark-title`}>
        Open evaluation case
      </Link>
    </div> : <details>
      <summary className="trace-control">Create evaluation case</summary>
      <form className="trace-evaluation-case-form" action={action}>
        <input type="hidden" name="traceId" value={traceId} />
        <p className="field-hint" id="evaluation-example-hint">Recreate the failure with invented names and details. Add earlier exchanges if the reply depends on them.</p>
        <div className="trace-evaluation-case-field">
          <label htmlFor="evaluation-case-name">Case name</label>
          <input id="evaluation-case-name" name="name" required maxLength={100} value={fields.name}
            onChange={(event) => setFields({ ...fields, name: event.target.value })} />
        </div>
        <div className="trace-evaluation-case-history-controls">
          <button className="trace-control" type="button" disabled={history.length >= chatEvaluationHistoryLimit || pending}
            onClick={() => setHistory([...history, { user: "", assistant: "" }])}>Add earlier exchange</button>
          {history.length > 0 && <button className="trace-control" type="button" disabled={pending}
            onClick={() => setHistory(history.slice(0, -1))}>Remove last exchange</button>}
        </div>
        {history.map((exchange, index) => <fieldset className="trace-evaluation-case-exchange" key={index}>
          <legend>Earlier exchange {index + 1}</legend>
          <label>User message<textarea name="earlierUser" required maxLength={1000} rows={2} value={exchange.user}
            onChange={(event) => updateEarlierMessage(index, "user", event.target.value)} /></label>
          <label>Assistant reply<textarea name="earlierAssistant" required maxLength={1200} rows={2} value={exchange.assistant}
            onChange={(event) => updateEarlierMessage(index, "assistant", event.target.value)} /></label>
        </fieldset>)}
        <div className="trace-evaluation-case-field">
          <label htmlFor="evaluation-synthetic-message">{history.length ? "Final synthetic message" : "Synthetic message"}</label>
          <textarea id="evaluation-synthetic-message" name="prompt" required maxLength={1000} rows={3} value={fields.prompt} aria-describedby="evaluation-example-hint"
            onChange={(event) => setFields({ ...fields, prompt: event.target.value })} />
        </div>
        <div className="trace-evaluation-case-options">
          <div>
            <label htmlFor="evaluation-fixture">Workspace fixture</label>
            <select id="evaluation-fixture" name="fixture" value={fields.fixture} onChange={(event) => setFields({ ...fields, fixture: event.target.value,
              navigation: event.target.value === "empty" && fields.navigation === "equipment_app" ? "any" : fields.navigation })}>
              {Object.entries(chatEvaluationFixtures).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="evaluation-question">Expected clarification</label>
            <select id="evaluation-question" name="expectedQuestion" value={fields.expectedQuestion}
              onChange={(event) => setFields({ ...fields, expectedQuestion: event.target.value })}>
              <option value="">No topic check</option>
              {Object.entries(chatClarificationLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
        </div>
        {fields.expectedQuestion ? <div>
          <input type="hidden" name="navigation" value="none" />
          <p className="field-hint">A clarification leaves links and actions for a later turn.</p>
        </div> : <div className="trace-evaluation-case-field">
          <label htmlFor="evaluation-navigation">Expected navigation</label>
          <select id="evaluation-navigation" name="navigation" value={fields.navigation}
            onChange={(event) => setFields({ ...fields, navigation: event.target.value })}>
            {Object.entries(evaluationNavigationLabels).map(([key, label]) =>
              <option key={key} value={key} disabled={key === "equipment_app" && fields.fixture === "empty"}>{label}</option>)}
          </select>
        </div>}
        <div className="trace-evaluation-case-options">
          <div>
            <label htmlFor="evaluation-expected-text">Expected reply text</label>
            <input id="evaluation-expected-text" name="expectedText" maxLength={200} value={fields.expectedText}
              required={!fields.expectedQuestion && fields.navigation === "any"}
              onChange={(event) => setFields({ ...fields, expectedText: event.target.value })} />
          </div>
          <div>
            <label htmlFor="evaluation-answer-match">Text match</label>
            <select id="evaluation-answer-match" name="answerMatch" value={fields.answerMatch}
              onChange={(event) => setFields({ ...fields, answerMatch: event.target.value })}>
              <option value="contains">Contains phrase, ignoring case</option>
              <option value="exact">Matches exactly</option>
            </select>
          </div>
        </div>
        <label className="trace-evaluation-case-confirm">
          <input type="checkbox" name="synthetic" value="yes" required checked={fields.synthetic}
            onChange={(event) => setFields({ ...fields, synthetic: event.target.checked })} />
          I used fictional data and removed private details.
        </label>
        <button className="trace-control is-primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save evaluation case"}
        </button>
        {state.error && <p className="form-error" role="alert">{state.error}</p>}
      </form>
    </details>}
  </section>;
}
