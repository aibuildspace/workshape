"use client";

import { useEffect, useRef, useState } from "react";
import { documentTools, type SourceStructure } from "@/lib/document-tools";

export type AgentSource = { id: string; filename: string; uploadedAt: string };

export function AgentSourcePreview({ agentId, source, evidence, onQuote, back }: {
  agentId: string; source: AgentSource; evidence?: { quote: string }; onQuote?: (quote: string) => void;
  back?: { label: string; onClick: () => void };
}) {
  const preview = useRef<HTMLElement>(null);
  const match = useRef<HTMLElement>(null);
  const [result, setResult] = useState<{ text?: string; structure?: SourceStructure | null; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const [selectionError, setSelectionError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/agents/${agentId}/sources/${source.id}/text`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { text?: string; structure?: SourceStructure | null; error?: string };
        if (!response.ok || !body.text) throw new Error(body.error || "Could not read the source text.");
        setResult({ text: body.text, structure: body.structure });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ error: error instanceof Error ? error.message : "Could not read the source text." });
        }
      });
    return () => controller.abort();
  }, [agentId, source.id, attempt]);

  useEffect(() => {
    if (!evidence) return;
    preview.current?.scrollIntoView({ block: "nearest" });
    preview.current?.focus({ preventScroll: true });
    match.current?.scrollIntoView({ block: "nearest" });
  }, [evidence, result]);

  function copyQuote() {
    const selection = window.getSelection()?.toString().trim() ?? "";
    if (!selection || !result.text?.includes(selection)) {
      setSelectionError("Select a quote from the source text first.");
      return;
    }
    if (selection.length > 700) {
      setSelectionError("Select a quote up to 700 characters.");
      return;
    }
    setSelectionError("");
    onQuote?.(selection);
  }

  const quote = evidence?.quote;
  const position = quote && result.text ? result.text.indexOf(quote) : -1;
  const found = Boolean(quote && position >= 0);
  return <aside ref={preview} className="panel content-panel agent-source-preview" id="agent-source" tabIndex={-1} aria-labelledby="agent-source-heading">
    {back && <button type="button" className="text-link agent-inline-action agent-evidence-back" onClick={back.onClick}>{back.label}</button>}
    <h2 id="agent-source-heading">Source evidence</h2>
    <div className="agent-source-file"><strong>{source.filename}</strong>
      <a className="text-link" href={`/api/agents/${agentId}/sources/${source.id}`}>Download original</a></div>
    {result.error ? <><p className="form-error" role="alert">{result.error}</p>
      <button className="button button-secondary" type="button" onClick={() => {
        setResult({});
        setAttempt((current) => current + 1);
      }}>Retry preview</button></> : result.text ? <>
      {quote && <p className="field-hint" role="status">{found ? "Matching quote highlighted below." : "This quote was not found verbatim in the source."}</p>}
      <pre tabIndex={0} aria-label="Extracted source text" className="agent-source-text">{quote && found ?
        <>{result.text.slice(0, position)}<mark ref={match}>{quote}</mark>{result.text.slice(position + quote.length)}</> : result.text}</pre>
      {onQuote && <button type="button" className="button button-secondary" onMouseDown={(event) => event.preventDefault()}
        onClick={copyQuote}>Use selected quote</button>}
      {selectionError && <p className="form-error" role="alert">{selectionError}</p>}
      {result.structure && <StructuredSource structure={result.structure} />}
    </> : <p role="status">Loading source text…</p>}
  </aside>;
}

function StructuredSource({ structure }: { structure: SourceStructure }) {
  const tool = documentTools[structure.kind];
  const [sheetIndex, setSheetIndex] = useState(0);
  if (structure.kind === "document") return <details className="agent-structured-source">
    <summary>Converted object · {tool.name}</summary>
    <ol>{structure.sections.slice(0, 20).map((section) => <li key={section.number}>{section.text}</li>)}</ol>
    {structure.sections.length > 20 && <p className="field-hint">Showing the first 20 sections. The source evidence above contains the full text.</p>}
  </details>;

  const sheet = structure.sheets[sheetIndex];
  return <details className="agent-structured-source">
    <summary>Converted object · {tool.name}</summary>
    <label>Sheet<select value={sheetIndex} onChange={(event) => setSheetIndex(Number(event.target.value))}>
      {structure.sheets.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}
    </select></label>
    <p className="field-hint">{sheet.rows.length} {sheet.rows.length === 1 ? "row" : "rows"} · Preview up to 20 rows and 12 columns</p>
    {sheet.rows.length > 0 && <div className="case-table-scroll" role="region" aria-label="Converted spreadsheet rows" tabIndex={0}>
      <table className="case-table"><caption className="sr-only">{sheet.name} rows</caption>
        <tbody>{sheet.rows.slice(0, 20).map((row) => <tr key={row.number}>
          <th scope="row">Row {row.number}</th>{row.cells.slice(0, 12).map((cell, i) => <td key={i}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </details>;
}
