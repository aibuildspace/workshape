"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { saveWorkplaceRecord } from "../../app/team/[id]/actions";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { useSearchShortcut } from "./catalog-search";
import { catalogSearch } from "@/lib/department-navigation";
import type { SkillSection, StoredSkillSource } from "@/lib/skill-run";
import { teamToolHref } from "@/lib/team-views";
import { skillGroups, workspaceSkills, worksheetText, type WorkspaceSkill, type WorkspaceSkillId } from "@/lib/workspace-skills";

type Context = { source: StoredSkillSource; filename: string; allowed?: readonly WorkspaceSkillId[];
  article?: { title: string; topic: string } };

function SaveArticle({ source, skill, article, sections, body }: {
  source: Extract<StoredSkillSource, { kind: "document" }>; skill: WorkspaceSkill;
  article: NonNullable<Context["article"]>; sections: string[]; body: string;
}) {
  const requestId = useRef<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; body: string }>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  if (saved) return <p role="status" className="notice">Draft saved. {saved.body !== body && "Later worksheet edits are unsaved. "}
    <Link href={teamToolHref(source.domainId, "knowledge-base") + "#article-" + saved.id}>Open draft in Knowledge base</Link></p>;

  return <details className="team-history">
    <summary>Save to Knowledge base</summary>
    <form className="agent-form" onSubmit={async event => {
      event.preventDefault();
      if (saving) return;
      const fields = new FormData(event.currentTarget);
      setSaving(true); setMessage("");
      try {
        requestId.current ??= crypto.randomUUID();
        const result = await saveWorkplaceRecord(source.domainId, { operation: "save-worksheet", requestId: requestId.current,
          toolId: source.toolId, documentId: source.documentId, version: source.version, skillId: skill.id,
          skillVersion: skill.version, title: fields.get("title"), topic: fields.get("topic"), sections });
        if (result.error !== null) setMessage(result.error);
        else setSaved({ id: result.id, body });
      } catch { setMessage("Could not confirm the save. Retry with the same text or check Knowledge base."); }
      finally { setSaving(false); }
    }}>
      <p className="field-hint">Only department administrators can see this draft. It includes the headings and text you keep,
        with a link to the source. Review and publish separately in Knowledge base.</p>
      <label>Article title<input required minLength={2} maxLength={120} name="title" defaultValue={article.title.slice(0, 120)} disabled={saving} /></label>
      <label>Topic<input required maxLength={60} name="topic" defaultValue={article.topic.slice(0, 60)} disabled={saving} /></label>
      {!body && <p className="field-hint">Write or keep at least one section above.</p>}
      {body.length > 12000 && <p role="alert">Shorten the draft by {body.length - 12000} characters, including headings.</p>}
      {message && <p role="alert" className="form-error">{message}</p>}
      <button type="submit" className="button button-primary" disabled={!body || body.length > 12000 || saving}>
        {saving ? "Saving…" : "Save article draft"}</button>
    </form>
  </details>;
}

function SkillWorksheet({ skill, context, aiAvailable }: {
  skill: WorkspaceSkill; context?: Context; aiAvailable: boolean;
}) {
  const [primary, setPrimary] = useState("");
  const [comparison, setComparison] = useState("");
  const [draft, setDraft] = useState(["", "", ""]);
  const [suggestions, setSuggestions] = useState<SkillSection[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const source = context?.source;
  const previous = source?.kind === "document" && source.version > 1 && skill.id === "compare-versions" ? source.version - 1 : null;
  const needsComparison = !!skill.sources[1] && !previous;
  const ready = (source || primary.trim().length >= 5) && (!needsComparison || comparison.trim().length >= 5);
  const canFill = suggestions.some((item, index) => item.text && !draft[index].trim());
  const copyText = worksheetText(skill, draft);

  function resetSuggestions() {
    setSuggestions([]); setError("");
    setNotice(copyText ? "Source updated. Check your draft against the new text." : "");
  }

  async function suggest() {
    if (!ready || pending) return;
    setPending(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/skills", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skillId: skill.id, version: skill.version, source: source ?? { kind: "paste", text: primary },
          ...(needsComparison ? { comparison } : {}) }) });
      const result = await response.json() as { sections?: SkillSection[]; error?: string };
      if (!response.ok || !result.sections) { setError(result.error || "Could not prepare suggestions. Try again."); return; }
      setSuggestions(result.sections);
      setNotice("Review the suggestions against the quotes before using them.");
    } catch { setError("Could not reach Daywide. Your inputs and draft are still here."); }
    finally { setPending(false); }
  }

  function edit(index: number, value: string) {
    setDraft((current) => current.map((text, i) => i === index ? value : text));
    setNotice("");
  }

  async function copy() {
    try { await navigator.clipboard.writeText(copyText); setNotice("Draft copied."); }
    catch { setNotice("Copy unavailable. Select the text in each section to copy it."); }
  }

  return <div className="skill-worksheet">
    <div className="skill-inputs">
      <p className="muted">{skill.description}</p>
      {context ? <p className="skill-source"><strong>{skill.sources[0]}</strong> · {context.filename}
        {source?.kind === "document" && ` · v${source.version}`}
        {previous && ` and v${previous}`}</p> :
        <label>{skill.sources[0]}<textarea rows={5} maxLength={30000} disabled={pending} value={primary}
          placeholder={aiAvailable ? "Paste source text for AI, or write your draft below" : "Paste source text for reference"}
          onChange={(event) => { setPrimary(event.target.value); resetSuggestions(); }} /></label>}
      {needsComparison && <label>{skill.sources[1]}<textarea rows={5} maxLength={30000} disabled={pending}
        placeholder="Paste the second source" value={comparison}
        onChange={(event) => { setComparison(event.target.value); resetSuggestions(); }} /></label>}
      {aiAvailable ? <>
        <p className="field-hint">{context ? "AI receives the selected source text" : "AI receives the text you paste"}
          {previous ? " from both versions" : context && needsComparison ? " and the text you paste" : ""} when you request suggestions.
          {!ready && " Enter at least 5 characters in each source."}</p>
        <button type="button" className="button button-primary" disabled={pending || !ready} onClick={suggest}>
          {pending ? "Preparing suggestions…" : suggestions.length ? "Suggest again" : "Suggest with AI"}</button>
      </> : <p className="field-hint">AI is unavailable. Use the prompts below to write your draft.</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </div>
    <div className="skill-output">
      <div className="skill-output-heading"><h3>Your draft</h3>
        <div className="button-group">
          {canFill && <button type="button" className="button button-secondary" disabled={pending} onClick={() => {
            setDraft(draft.map((text, index) => text.trim() ? text : suggestions[index].text));
            setNotice("Filled empty sections. Review the draft before copying.");
          }}>Fill empty sections</button>}
          <button type="button" className="button button-secondary" disabled={!copyText} onClick={copy}>Copy draft</button>
        </div>
      </div>
      <p className="field-hint">Copy includes only the headings and text you keep below. Unsaved edits clear when you leave this page.</p>
      <p role="status">{notice}</p>
      {skill.sections.map(([label, hint], index) => {
        const proposed = suggestions[index];
        return <div className="skill-section" key={label}>
          <h4>{label}</h4><p className="muted">{hint}</p>
          {proposed?.text && <div className="skill-suggestion">
            <strong>AI suggestion</strong>
            {proposed.text !== draft[index] && <p>{proposed.text}</p>}
            <details><summary>Source quotes · {proposed.evidence.length}</summary>
              {proposed.evidence.map(({ source, quote }, position) =>
                <blockquote key={position}><strong>{skill.sources[source === "A" ? 0 : 1]}</strong> · {quote}</blockquote>)}
            </details>
            {proposed.text !== draft[index] && <button className="button button-secondary" type="button" disabled={pending}
              onClick={() => edit(index, proposed.text)}>{draft[index].trim() ? "Replace this section" : "Use suggestion"}</button>}
          </div>}
          <textarea rows={3} aria-label={label} value={draft[index]} onChange={(event) => edit(index, event.target.value)} />
        </div>;
      })}
      {context?.article && source?.kind === "document" && skill.sources.length === 1 &&
        <SaveArticle source={source} skill={skill} article={context.article} sections={draft} body={copyText} />}
    </div>
  </div>;
}

export function SkillLibrary({ aiAvailable, context }: { aiAvailable: boolean; context?: Context }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<WorkspaceSkillId | null>(null);
  const [visited, setVisited] = useState<WorkspaceSkill[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const matches = catalogSearch(query);
  const skills = workspaceSkills.filter((skill) => !context?.allowed || context.allowed.includes(skill.id));
  const visible = skills.filter((skill) => (!group || skill.group === group) &&
    matches(skill.name, skill.group, skill.description, ...skill.sources, ...skill.sections.map(([label]) => label)));
  const groups = skillGroups.filter((name) => skills.some((item) => item.group === name));
  const active = skills.find((skill) => skill.id === selected);
  const search = useSearchShortcut(!context && !active);

  return <div className={context ? "skill-library skill-embedded" : "skill-library"}>
    <div hidden={!!active}>
      {skills.length > 5 && <div className="skill-filters">
        <div className="catalog-search-box">
          <Search aria-hidden="true" size={16} />
          <input ref={search} type="search" aria-label="Search skills" placeholder="Search by task or department" maxLength={100}
            aria-keyshortcuts={context ? undefined : "/"} value={query} onChange={(event) => setQuery(event.target.value)} />
          {!context && <kbd aria-hidden="true">/</kbd>}
        </div>
        <select aria-label="Filter skills" value={group} onChange={(event) => setGroup(event.target.value)}>
          <option value="">All categories</option>
          {groups.map((name) => <option key={name}>{name}</option>)}
        </select>
        <span role="status" className="muted">{visible.length} {visible.length === 1 ? "skill" : "skills"}</span>
        {(query || group) && <button type="button" className="button button-text" onClick={() => {
          setQuery(""); setGroup("");
        }}>Clear filters</button>}
      </div>}
      {!visible.length && <p className="muted">No matches. Try a different task or clear the filters.</p>}
      {groups.map((name) => {
        const entries = visible.filter((skill) => skill.group === name);
        if (!entries.length) return null;
        return <section className="skill-group" key={name}>
          <h3>{name}</h3>
          <div className="skill-grid">{entries.map((skill) => <button key={skill.id} type="button" className="skill-choice"
            aria-label={skill.name} onClick={(event) => {
              trigger.current = event.currentTarget;
              setSelected(skill.id);
              if (!visited.includes(skill)) setVisited([...visited, skill]);
              requestAnimationFrame(() => heading.current?.focus());
            }}>
            <span><strong>{skill.name}</strong><small>{skill.description}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>)}</div>
        </section>;
      })}
    </div>
    {active && <div className="skill-heading">
      <button type="button" className="button button-text" onClick={() => {
        setSelected(null);
        requestAnimationFrame(() => trigger.current?.focus());
      }}><ArrowLeft size={15} /> Back to skills</button>
      <h2 tabIndex={-1} ref={heading}>{active.name}</h2>
    </div>}
    {visited.map((skill) => <div key={skill.id} hidden={skill.id !== selected}>
      <SkillWorksheet skill={skill} context={context} aiAvailable={aiAvailable} />
    </div>)}
  </div>;
}

export function SourceSkills({ context, aiAvailable }: { context: Context; aiAvailable: boolean }) {
  const [opened, setOpened] = useState(false);
  return <details className="team-history source-skills" onToggle={(event) => {
    if (event.currentTarget.open) setOpened(true);
  }}>
    <summary>Use a skill on this source</summary>
    {opened && <SkillLibrary aiAvailable={aiAvailable} context={context} />}
  </details>;
}
