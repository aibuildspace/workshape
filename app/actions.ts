"use server";

import { cookies, headers } from "next/headers";
import { devLauncherAllowed, devProfile, devProfiles } from "@/lib/dev-profiles";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authenticate, changePassword, createSession, PasswordError, revokeSession, sessionDuration, type Actor } from "@/lib/accounts";
import { assignProcessDomain, assignProcessQuestion, createDomain, decideCase, delegateCase, provisionAccount, readNotification, resolveProcessQuestion, searchDomainMemberCandidates, setDomainMember,
  revokeCaseDelegation, revokeProcessQuestionAssignment, saveDefinition, setAppTemplateInstalled,
  reviewDecisions, submitRequest, updateDomainSettings, updateProcessLink, DepartmentSettingsConflictError, RequestFormVersionError, WorkflowError } from "@/lib/workflow";
import { currentWebSession, requireActor, sessionCookie, testProfileCookie } from "@/lib/web-auth";
import { displayAccountEmail } from "@/lib/account-display";
import { testProfileActor, testProfileCookieValue } from "@/lib/test-profiles";
import type { EditorInput } from "@/lib/process";
import { createDirectoryPerson, setDirectoryPersonArchived, updateDirectoryPerson, updateEmployeeRecord } from "@/lib/organisation";
import { approveWorkspaceTemplate, setDepartmentTool, setModulePlacement } from "@/lib/module-setup";
import { approveProposal, createAgent, reviewProposal, reviseReturnedProposal, saveAgent, saveProposal, type ObligationInput } from "@/lib/agents";
import { setAgentResourceLink, setToolObjectLink } from "@/lib/resource-links";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";

export async function changeToolObjectAttachment(input: {
  domainId: string; toolId: string; objectId: string; attached: boolean;
}) {
  const actor = await requireActor();
  try { return { changed: setToolObjectLink(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function changeAgentResourceAttachment(input: {
  agentId: string; kind: "object" | "tool"; resourceId: string; attached: boolean;
}) {
  const actor = await requireActor();
  try { return { changed: setAgentResourceLink(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export type ActionState = { error?: string; success?: string; createdId?: string };

export async function createContractAgent(input: { templateId: string; domainId: string; name: string; instructions: string;
  sourceTools: ("document" | "spreadsheet")[]; objectIds: string[]; toolIds: string[] }) {
  const actor = await requireActor();
  try { return { created: createAgent(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function saveContractAgent(id: string, input: {
  expectedRevision: number; name: string; instructions: string; activate: boolean }) {
  const actor = await requireActor();
  try { return { saved: saveAgent(actor, id, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function addManualObligation(agentId: string, sourceId: string, obligation: ObligationInput) {
  const actor = await requireActor();
  try { return { proposed: saveProposal(actor, agentId, sourceId, [obligation], "manual") }; }
  catch (error) { return { error: message(error) }; }
}

export async function resubmitAgentProposal(agentId: string, runId: string, obligations: ObligationInput[]) {
  const actor = await requireActor();
  try { return { proposed: reviseReturnedProposal(actor, agentId, runId, obligations) }; }
  catch (error) { return { error: message(error) }; }
}

export async function approveAgentObligations(agentId: string, runId: string, obligations: ObligationInput[]) {
  const actor = await requireActor();
  try { return { approved: approveProposal(actor, agentId, runId, obligations) }; }
  catch (error) { return { error: message(error) }; }
}

export async function resolveAgentProposal(agentId: string, runId: string,
  outcome: "returned" | "rejected", reason: string) {
  const actor = await requireActor();
  try { return { reviewed: reviewProposal(actor, agentId, runId, outcome, reason) }; }
  catch (error) { return { error: message(error) }; }
}

function message(error: unknown) {
  if (error instanceof WorkflowError) return error.message;
  console.error("Daywide could not complete a server action.");
  return "The operation could not be completed. Try again.";
}

export async function login(_state: ActionState, data: FormData): Promise<ActionState> {
  const email = String(data.get("email") ?? "");
  const actor = authenticate(email, String(data.get("password") ?? ""));
  if (!actor) return { error: "The email or password is incorrect." };
  const jar = await cookies();
  jar.delete(testProfileCookie);
  jar.set(sessionCookie, createSession(actor.id), {
    httpOnly: true, secure: process.env.WORKSHAPE_PUBLIC_URL?.startsWith("https://") === true,
    sameSite: "lax", path: "/", maxAge: sessionDuration,
  });
  redirect("/");
}

export async function loginAsDevProfile(_state: ActionState, data: FormData): Promise<ActionState> {
  if (!devLauncherAllowed(await headers())) return { error: "Local test profiles are unavailable here." };
  const key = data.get("profile");
  if (typeof key !== "string" || !devProfiles.some((profile) => profile.key === key)) return { error: "Choose an available test profile." };
  const actor = devProfile(key);
  const jar = await cookies();
  const previous = jar.get(sessionCookie)?.value;
  if (previous) revokeSession(previous);
  jar.delete(testProfileCookie);
  jar.set(sessionCookie, createSession(actor.id), {
    httpOnly: true, secure: false, sameSite: "lax", path: "/", maxAge: sessionDuration,
  });
  redirect("/");
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (token) {
    revokeSession(token);
  }
  jar.delete(sessionCookie);
  jar.delete(testProfileCookie);
  redirect("/login");
}

export async function switchTestProfile(_state: ActionState, data: FormData): Promise<ActionState> {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  if (!session.canUseTestProfiles) return { error: "Test profiles are unavailable here." };
  const key = data.get("profile");
  if (key === "owner") {
    (await cookies()).delete(testProfileCookie);
    redirect("/");
  }
  if (typeof key !== "string" || !testProfileActor(key)) return { error: "Choose an available test profile." };
  (await cookies()).set(testProfileCookie, testProfileCookieValue(session.token, key), {
    httpOnly: true, sameSite: "strict", path: "/", maxAge: sessionDuration,
  });
  redirect("/");
}

export async function returnToTestOwner() {
  (await cookies()).delete(testProfileCookie);
  redirect("/");
}

export async function changeOwnPassword(_state: ActionState, data: FormData): Promise<ActionState> {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  if (session.impersonating) return { error: "Return to your own account to change your password." };
  const { actor } = session;
  const nextPassword = String(data.get("nextPassword") ?? "");
  if (nextPassword !== String(data.get("confirmPassword") ?? "")) {
    return { error: "The new passwords do not match." };
  }
  try {
    changePassword(actor, String(data.get("currentPassword") ?? ""), nextPassword);
  } catch (error) {
    if (error instanceof PasswordError) return { error: error.message };
    console.error("Daywide could not change an account password.");
    return { error: "The password could not be changed. Try again." };
  }
  (await cookies()).delete(sessionCookie);
  redirect("/login?passwordChanged=1");
}

export async function saveProcess(input: EditorInput, publish: boolean, initialDomainId: string | null = null) {
  const actor = await requireActor();
  try {
    return { saved: saveDefinition(actor, input, publish === true, initialDomainId) };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function answerProcessQuestion(data: FormData) {
  const actor = await requireActor();
  try { return { resolved: resolveProcessQuestion(actor, {
    processId: String(data.get("processId") ?? ""), expectedRevision: Number(data.get("expectedRevision")),
    questionIndex: Number(data.get("questionIndex")), answer: String(data.get("answer") ?? ""),
    target: String(data.get("target") ?? ""),
  }) }; }
  catch (error) { return { error: message(error) }; }
}

export async function assignDraftQuestion(data: FormData) {
  const actor = await requireActor();
  try { return { assignment: assignProcessQuestion(actor, {
    processId: String(data.get("processId") ?? ""), expectedRevision: Number(data.get("expectedRevision")),
    questionIndex: Number(data.get("questionIndex")), assigneeId: String(data.get("assigneeId") ?? ""),
    expiresAt: String(data.get("expiresAt") ?? ""),
  }) }; }
  catch (error) { return { error: message(error) }; }
}

export async function revokeDraftQuestionAssignment(data: FormData) {
  const actor = await requireActor();
  try { return { revoked: revokeProcessQuestionAssignment(actor, Number(data.get("assignmentId"))) }; }
  catch (error) { return { error: message(error) }; }
}

export async function addAppDomain(name: string) {
  const actor = await requireActor();
  try { return { domain: createDomain(actor, name) }; }
  catch (error) { return { error: message(error) }; }
}

export async function saveDomainSettings(input: { domainId: string; revision: number; name: string; description: string }) {
  const actor = await requireActor();
  try { return { saved: updateDomainSettings(actor, input) }; }
  catch (error) {
    return { error: message(error), latest: error instanceof DepartmentSettingsConflictError ? error.latest : undefined };
  }
}

export async function changeDomainMember(input: {
  domainId: string; userId: string; role: "admin" | "user" | null; canOrganizeApps: boolean;
}) {
  const actor = await requireActor();
  const parsed = z.object({ domainId: z.uuid(), userId: z.uuid(),
    role: z.enum(["admin", "user"]).nullable(), canOrganizeApps: z.boolean() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid account and permission." };
  try { return { changed: setDomainMember(actor, parsed.data.domainId, parsed.data.userId,
    parsed.data.role, parsed.data.canOrganizeApps) }; }
  catch (error) { return { error: message(error) }; }
}

export async function findDomainMemberCandidates(input: {
  domainId: string; query: string; cursor: { name: string; id: string } | null;
}) {
  const actor = await requireActor();
  try {
    const result = searchDomainMemberCandidates(actor, input);
    return { accounts: result.accounts.map((account) => ({ ...account,
      email: displayAccountEmail(account.email) })), nextCursor: result.nextCursor };
  } catch (error) { return { error: message(error) }; }
}

export async function saveEmployeeRecord(input: {
  personId: string; expectedRevision: number; jobTitle: string; department: string; managerId: string | null;
}) {
  const actor = await requireActor();
  try { return { saved: updateEmployeeRecord(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function addDirectoryPerson(input: {
  name: string; jobTitle: string; department: string; managerId: string | null; isManager: boolean;
}) {
  const actor = await requireActor();
  try { return { created: createDirectoryPerson(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function saveDirectoryPerson(input: {
  personId: string; expectedRevision: number; name: string; jobTitle: string; department: string;
  managerId: string | null; isManager: boolean;
}) {
  const actor = await requireActor();
  try { return { saved: updateDirectoryPerson(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function changeDirectoryArchive(input: { personId: string; expectedRevision: number; archive: boolean }) {
  const actor = await requireActor();
  try { return { saved: setDirectoryPersonArchived(actor, input.personId, input.expectedRevision, input.archive) }; }
  catch (error) { return { error: message(error) }; }
}

export async function approveTemplateSetup(input: {
  templateId: string; domainId: string | null; newDomainName: string; proposalId: string | null;
  manifestDigest?: string;
}) {
  const actor = await requireActor();
  try { return { applied: approveWorkspaceTemplate(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function changeAppTemplateInstallation(input: {
  templateId: string; domainId: string; installed: boolean;
  processId: string | null; expectedRevision: number | null;
}) {
  const actor = await requireActor();
  try { return { saved: setAppTemplateInstalled(actor, input) }; }
  catch (error) { return { error: message(error) }; }
}

export async function changeModulePlacement(input: {
  domainId: string; kind: "tool" | "object"; resourceId: string; placed: boolean;
}) {
  const actor = await requireActor();
  try {
    const changed = setModulePlacement(actor, input);
    if (changed) refreshDepartmentLibrary(input.domainId);
    return { changed };
  }
  catch (error) { return { error: message(error) }; }
}

export async function changeDepartmentTool(input: { domainId: string; templateId: string; installed: boolean; manifestDigest?: string }) {
  const actor = await requireActor();
  try {
    const changed = setDepartmentTool(actor, input);
    if (changed) refreshDepartmentLibrary(input.domainId);
    return { changed };
  } catch (error) { return { error: message(error) }; }
}

function refreshDepartmentLibrary(domainId: string) {
  for (const path of [`/modules/${domainId}`, `/modules/${domainId}/settings`, "/tools", "/objects", "/work", "/"])
    revalidatePath(path);
}

export async function setAppDomain(processId: string, domainId: string | null) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(processId).success || (domainId && !z.uuid().safeParse(domainId).success))
    return { error: "Choose a valid app and department." };
  try { return { changed: assignProcessDomain(actor, processId, domainId) }; }
  catch (error) { return { error: message(error) }; }
}

export async function changeProcessLink(input: { sourceId: string; targetId: string; operation: "link" | "unlink" }) {
  const actor = await requireActor();
  const parsed = z.object({ sourceId: z.uuid(), targetId: z.uuid(), operation: z.enum(["link", "unlink"]) }).safeParse(input);
  if (!parsed.success) return { error: "Choose two published processes." };
  const { sourceId, targetId, operation } = parsed.data;
  try {
    return { changed: updateProcessLink(actor, sourceId, targetId, operation) };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function sendRequest(
  processId: string, version: number, requestKey: string, requesterId: string, source: WorkOrigin | undefined,
  _state: ActionState, data: FormData,
): Promise<ActionState & { latestFormVersion?: number }> {
  const actor = await requireActor();
  if (actor.id !== requesterId) return { error: "Your active profile changed. Reopen this form to continue." };
  const answers = Object.fromEntries(
    [...data.entries()].filter(([key]) => key.startsWith("field:"))
      .map(([key, value]) => [key.slice(6), String(value)]),
  );
  let id: string;
  try {
    ({ id } = submitRequest(actor, { processId, version, answers, requestKey }));
  } catch (error) {
    return { error: message(error),
      latestFormVersion: error instanceof RequestFormVersionError ? error.currentVersion : undefined };
  }
  const back = source?.from === "home" || source?.from === "desk" ? workReturn(source) : undefined;
  redirect(withWorkOrigin(`/cases/${id}`, back?.origin));
}

export async function reviewRequest(
  id: string, lastEvent: number, source: WorkOrigin,
  _state: ActionState, data: FormData,
): Promise<ActionState> {
  const actor = await requireActor();
  const parsed = z.enum(reviewDecisions).safeParse(data.get("decision"));
  if (!parsed.success) return { error: "Choose an action." };
  let result: ReturnType<typeof decideCase>;
  try {
    const answers = parsed.data === "respond" ? Object.fromEntries(
      [...data.entries()].filter(([key]) => key.startsWith("field:"))
        .map(([key, value]) => [key.slice(6), String(value)]),
    ) : undefined;
    result = decideCase(actor, id, lastEvent, parsed.data, String(data.get("note") ?? ""), answers,
      String(data.get("clarificationReason") ?? ""));
  } catch (error) {
    return { error: message(error) };
  }
  const back = workReturn(source ?? {});
  if (result.actedAsDelegate) {
    const work = new URL(back && back.origin.from !== "home" ? back.href : "/work", "http://localhost");
    work.searchParams.set("notice", "delegated");
    redirect(work.pathname + work.search);
  }
  redirect(withWorkOrigin(`/cases/${id}?reviewed=${result.eventId}#case-overview`, back?.origin));
}

export async function delegateReviewCase(source: WorkOrigin, _state: ActionState, data: FormData): Promise<ActionState> {
  const actor = await requireActor();
  const caseId = String(data.get("caseId") ?? "");
  let eventId: number;
  try {
    ({ eventId } = delegateCase(actor, { caseId, expectedEvent: Number(data.get("expectedEvent")),
      delegateId: String(data.get("delegateId") ?? ""), expiresAt: String(data.get("expiresAt") ?? "") }));
  } catch (error) { return { error: message(error) }; }
  redirect(withWorkOrigin(`/cases/${caseId}?reviewed=${eventId}#case-overview`, workReturn(source ?? {})?.origin));
}

export async function revokeDelegatedReview(source: WorkOrigin, _state: ActionState, data: FormData): Promise<ActionState> {
  const actor = await requireActor();
  let result: ReturnType<typeof revokeCaseDelegation>;
  try {
    result = revokeCaseDelegation(actor, { delegationId: Number(data.get("delegationId")),
      expectedEvent: Number(data.get("expectedEvent")) });
  } catch (error) { return { error: message(error) }; }
  redirect(withWorkOrigin(`/cases/${result.caseId}?reviewed=${result.eventId}#case-overview`, workReturn(source ?? {})?.origin));
}

export async function openNotification(id: number, source: WorkOrigin) {
  const actor = await requireActor();
  const back = workReturn(source ?? {});
  let caseId: string;
  try { caseId = readNotification(actor, id); }
  catch { redirect(back?.href ?? "/work"); }
  redirect(withWorkOrigin(`/cases/${caseId}`, back?.origin));
}

export async function addAccount(_state: ActionState, data: FormData): Promise<ActionState> {
  const actor = await requireActor();
  try {
    const createdId = provisionAccount(actor, {
      name: String(data.get("name") ?? ""), email: String(data.get("email") ?? ""),
      role: String(data.get("role") ?? "") as Actor["role"],
      managerEmail: String(data.get("managerEmail") ?? "") || undefined,
      password: String(data.get("password") ?? ""),
    });
    return { success: "Account created. Share the credentials securely with the participant.", createdId };
  } catch (error) {
    return { error: message(error) };
  }
}
