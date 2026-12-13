import Link from "next/link";
import { notFound } from "next/navigation";
import { formatTimestamp } from "@/components/case-display";
import { AssignedQuestionForm } from "@/components/assigned-question-form";
import { Shell } from "@/components/shell";
import { requireActor } from "@/lib/web-auth";
import { workReturn } from "@/lib/work-queue";
import { assignedProcessQuestion, WorkflowError } from "@/lib/workflow";

export default async function AssignedQuestionPage({ params, searchParams }: PageProps<"/questions/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  let question;
  try { question = assignedProcessQuestion(actor, Number(id)); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const back = workReturn(await searchParams) ?? { href: "/work", label: "Work queue" };
  return <Shell actor={actor} section="work">
    <Link className="text-link back-link" href={back.href}>← {back.label}</Link>
    <div className="page-heading"><div><h1>Answer draft question</h1>
      <p>{question.processName} · Assignment expires {formatTimestamp(question.expiresAt)}</p></div></div>
    <section className="panel assigned-question-panel">
      <h2>{question.question}</h2>
      <p className="muted">The process owner will review your answer.</p>
      <AssignedQuestionForm question={question} backHref={back.href} />
    </section>
  </Shell>;
}
