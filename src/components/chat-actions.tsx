"use client";

import Link from "next/link";
import { departmentRenameDraftKey, departmentSettingsHref } from "@/lib/department-navigation";
import type { ChatMessage } from "./workshape-chat-state";

type Action = { title: string; description: string; href: string; review: string; prepare?: () => void };
export function ChatActions({ message, actorId }: { message: ChatMessage; actorId: string }) {
  const actions: Action[] = (message.links ?? []).map((link) => ({ title: link.name,
    description: "Open the published form and review the requested information before submitting.",
    href: `/processes/${link.id}/request`, review: "Reviewers follow the published form's routing." }));
  if (message.showWorkQueue) actions.push({ title: "Open work queue", description: "View your assigned work and requests.", href: "/work", review: "Only work you can access is shown." });
  if (message.openLandscape) actions.push({ title: "Open process landscape", description: "Review cross-department handoffs.", href: "/process-landscape", review: "A source department admin saves link changes." });
  if (message.openAgentBuilderDomainId) actions.push({ title: "Open agent setup", description: "Configure the proposed agent before saving.", href: `/modules/${message.openAgentBuilderDomainId}?view=agents&build=open`, review: "Setup requires a department admin." });
  if (message.openTemplateSetupDomainId) actions.push({ title: "Open resource setup", description: "Review the resources to add to this department.", href: departmentSettingsHref(message.openTemplateSetupDomainId, "tools"), review: "A department admin reviews setup." });
  const rename = message.departmentRename;
  if (rename) actions.push({ title: "Review department rename", description: `“${rename.currentName}” → “${rename.name}”`,
    href: departmentSettingsHref(rename.domainId, "general", {}, { rename: true }), review: "A department admin reviews and saves the name.",
    prepare: () => { try { sessionStorage.setItem(departmentRenameDraftKey(actorId, rename.domainId), JSON.stringify(rename)); } catch { /* Manual editing remains available. */ } } });
  if (message.createMap) actions.push({ title: "Review process map draft", description: message.createMap.description,
    href: `/modules/${message.createMap.domainId}/maps/new`, review: "A department member edits; a department admin approves AI context.",
    prepare: () => { try { sessionStorage.setItem(`workshape-ai-map-draft:${actorId}`, JSON.stringify(message.createMap)); } catch { /* Manual editing remains available. */ } } });
  if (message.createProcessDescription) actions.push({ title: "Review request form draft", description: message.createProcessDescription,
    href: "/processes/new?start=ai", review: "The HR function owner reviews and publishes the form.",
    prepare: () => { try { sessionStorage.setItem(`workshape-ai-draft:${actorId}`, message.createProcessDescription!); } catch { /* Manual editing remains available. */ } } });
  if (!actions.length) return null;
  return <div className="chat-action-cards" aria-label="Suggested next steps">{actions.map((action) => <article className="chat-action-card" key={`${action.href}:${action.title}`}>
    <span className="chat-action-state">Suggested next step</span>
    <strong>{action.title}</strong><p>{action.description}</p><small>{action.review}</small>
    <Link href={action.href} onClick={action.prepare}>{action.title} <span aria-hidden="true">→</span></Link>
    <span className="chat-action-footnote">No change or request has been submitted from this chat.</span>
  </article>)}</div>;
}
