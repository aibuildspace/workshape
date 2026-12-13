import { PayrollScreen } from "../../../payroll/workspace";

export default async function PayrollPaymentsPage({ params, searchParams }: PageProps<"/finance/[id]/payroll">) {
  const { id } = await params;
  return <PayrollScreen side="finance" id={id} query={await searchParams} />;
}
