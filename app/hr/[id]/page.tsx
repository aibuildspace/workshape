import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { formatDate, formatTimestamp } from "@/components/case-display";
import { CancelLifecyclePlan, LifecycleBuilder, LifecycleTaskControls } from "@/components/hr-lifecycle-forms";
import { Shell } from "@/components/shell";
import { WorkCompletion } from "@/components/work-completion";
import { WorkDeadline } from "@/components/work-deadline";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { lifecyclePlanDetail, lifecyclePlanOptions, lifecycleTaskDetail, lifecycleWorkspace } from "@/lib/hr-lifecycle";
import { lifecycleKinds, lifecycleLabels, planReference } from "@/lib/hr-lifecycle-fields";
import { workDate } from "@/lib/team-tools";
import { toolBack, toolContext, withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

const planStatuses = { open: "Open", completed: "Complete", cancelled: "Cancelled" } as const;

function planEvent({ action, title, assigneeName }: ReturnType<typeof lifecyclePlanDetail>["events"][number]) {
  if (action === "assigned") return `Assigned ${title} to ${assigneeName}`;
  if (action === "completed") return `Completed ${title}`;
  if (action === "finished") return "Finished the plan";
  if (action === "cancelled") return "Cancelled the plan";
  return "Created the plan";
}

export default async function HrPage({ params, searchParams }: PageProps<"/hr/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  const draft = z.enum(lifecycleKinds).safeParse(query.new);
  const planId = z.uuid().safeParse(query.plan);
  const taskId = z.uuid().safeParse(query.task);
  if (query.new !== undefined && !draft.success || query.plan !== undefined && !planId.success ||
    query.task !== undefined && !taskId.success || [draft.success, planId.success, taskId.success].filter(Boolean).length > 1) notFound();
  let workspace;
  let plan;
  let task;
  let options;
  try {
    workspace = lifecycleWorkspace(actor, id);
    if (draft.success) options = lifecyclePlanOptions(actor, id);
    if (planId.success) plan = lifecyclePlanDetail(actor, id, planId.data);
    if (taskId.success) task = lifecycleTaskDetail(actor, id, taskId.data);
  } catch (error) {
    if (error instanceof WorkflowError && error.status === 404) notFound();
    throw error;
  }
  const work = workReturn(query);
  const source = toolBack(query, workspace.domain);
  const back = work ?? source;
  const navigation = toolContext(query);
  const href = (selection?: Record<string, string>) => {
    const search = selection ? `?${new URLSearchParams(selection)}` : "";
    return withWorkOrigin(withToolContext(`/hr/${id}${search}`, navigation), work?.origin);
  };
  const myTasks = !workspace.domain.canManage || query.view === "tasks";
  const overview = !draft.success && !plan && !task;
  const today = workDate();
  const taskList = href({ view: "tasks" });
  const completionBack = work ? { href: work.href, label: `Back to ${work.label === "Work queue" ? "work queue" : work.label}` } :
    { href: taskList, label: "Back to transition tasks" };

  return <Shell actor={actor} section={work ? work.origin.from === "home" ? "home" : "work" : source.section}>
    <div className="hr-workspace">
      <header className="workspace-heading catalog-heading">
        <div><Link className="text-link back-link" href={back.href}>← {back.label}</Link>
          <h1>{task?.title ?? "Onboarding and offboarding"}</h1>
          <p className="muted">{task ? `${lifecycleLabels[task.kind]} · ${workspace.domain.name}` : workspace.domain.name}</p></div>
        {workspace.domain.canManage && overview && !myTasks && <div className="button-group">
          <Link className="button button-secondary" href={href({ new: "offboarding" })}>New offboarding</Link>
          <Link className="button button-primary" href={href({ new: "onboarding" })}>New onboarding</Link>
        </div>}
      </header>
      {!task && workspace.domain.canManage && <nav className="workspace-view-nav" aria-label="Employee transition views">
        <Link href={href()} aria-current={!myTasks && !task ? "page" : undefined}>Plans</Link>
        <Link href={href({ view: "tasks" })} aria-current={myTasks || task ? "page" : undefined}>
          My tasks{workspace.mine.length > 0 && <span className="queue-count">{workspace.mine.length}</span>}
        </Link>
      </nav>}

      {draft.success && options && <LifecycleBuilder domainId={id} kind={draft.data} baseHref={href()} {...options}
        coordinatorId={actor.id} aiAvailable={aiProviderAvailable()} />}

      {overview && !myTasks && <section className="hr-board panel" aria-labelledby="hr-plans-heading">
        <div className="hr-board-heading"><h2 id="hr-plans-heading">Transition plans</h2>
          <span className="muted">{workspace.plans.length} {workspace.plans.length === 1 ? "plan" : "plans"}</span></div>
        {workspace.plans.length ? <ul className="hr-list">{workspace.plans.map((item) => <li key={item.id}>
          <Link href={href({ plan: item.id })}>
            <span><strong>{item.employeeName}</strong>
              <small>{lifecycleLabels[item.kind]} · {formatDate(item.targetDate)} · {planReference(item.id)}</small></span>
            <span className="hr-list-state"><span className="hr-status" data-status={item.status}>{planStatuses[item.status]}</span>
              <small>{item.completed} of {item.total} tasks done</small></span>
          </Link>
        </li>)}</ul> : <p className="hr-empty muted">Start an onboarding or offboarding plan using an editable checklist.</p>}
      </section>}

      {overview && myTasks && <section className="hr-board panel" aria-labelledby="hr-mine-heading">
        <div className="hr-board-heading"><h2 id="hr-mine-heading">My transition tasks</h2></div>
        {workspace.mine.length ? <ul className="hr-list">{workspace.mine.map((item) => <li key={item.id}>
          <Link href={href({ task: item.id })}>
            <span><strong>{item.title}</strong><small>{lifecycleLabels[item.kind]} · {item.employeeName} · {planReference(item.planId)}</small></span>
            <WorkDeadline due={item.dueDate} today={today} />
          </Link>
        </li>)}</ul> : <p className="hr-empty muted">You have no open transition tasks.</p>}
      </section>}

      {task?.completedAt && <WorkCompletion title="Task completed" detail={`Recorded ${formatTimestamp(task.completedAt)}.`} back={completionBack} />}
      {task && <section className="panel content-panel hr-task-detail" aria-labelledby="hr-task-heading">
        <div><h2 id="hr-task-heading">Task details</h2>
          <p className="muted">{task.employeeName} · Target {formatDate(task.targetDate)} · {planReference(task.planId)}</p></div>
        {!task.completedAt && <div className="hr-task-labels">
          {task.status === "cancelled" ? <span className="hr-status" data-status="cancelled">Plan cancelled</span> :
            <WorkDeadline due={task.dueDate} today={today} />}
        </div>}
        {task.status === "open" && !task.completedAt &&
          <LifecycleTaskControls key={task.revision} domainId={id} id={task.id} revision={task.revision} canComplete />}
        {(!task.completedAt || work) && <Link href={taskList} className="text-link">View my transition tasks</Link>}
      </section>}

      {plan && <div className="hr-plan-detail">
        <section className="hr-board panel" aria-labelledby="hr-plan-heading">
          <div className="hr-board-heading">
            <div><h2 id="hr-plan-heading">{lifecycleLabels[plan.plan.kind]} · {plan.plan.employeeName}</h2>
              <p className="muted">{planReference(plan.plan.id)} · Target {formatDate(plan.plan.targetDate)} · {plan.tasks.filter(({ completedAt }) => completedAt).length} of {plan.tasks.length} tasks done</p></div>
            <span className="hr-status" data-status={plan.plan.status}>{planStatuses[plan.plan.status]}</span>
          </div>
          <ul className="hr-checklist">{plan.tasks.map((item) => <li key={item.id}>
            <div><strong>{item.title}</strong><p className="muted">Assigned to {item.assigneeName}</p>
              <div className="hr-task-labels">{item.completedAt ?
                <span className="hr-status" data-status="completed">Completed {formatDate(item.completedAt)}</span> :
                <WorkDeadline due={item.dueDate} today={today} />}</div></div>
            {plan.plan.status === "open" && !item.completedAt &&
              <LifecycleTaskControls key={item.revision} domainId={id} id={item.id} revision={item.revision}
                assigneeId={item.assigneeId} people={plan.assignees} canComplete />}
          </li>)}</ul>
        </section>
        <details className="panel content-panel hr-history">
          <summary>Plan history</summary>
          <ul>{plan.events.map((item) => <li key={item.id}>
            <strong>{planEvent(item)}</strong><small>{item.actorName} · {formatTimestamp(item.createdAt)}</small>
          </li>)}</ul>
        </details>
        {plan.plan.status === "open" && <CancelLifecyclePlan domainId={id} id={plan.plan.id} />}
      </div>}
    </div>
  </Shell>;
}
