import { formatDate } from "@/components/case-display";
import { workDeadline } from "@/lib/work-queue";

export function WorkDeadline({ due, today }: { due: string; today: string }) {
  const deadline = workDeadline(due, today);
  return <span className="work-deadline" data-deadline={deadline}>
    {deadline === "today" ? <time dateTime={due}>Due today</time> :
      <>{deadline === "overdue" ? "Overdue" : "Due"} <time dateTime={due}>{formatDate(due)}</time></>}
  </span>;
}
