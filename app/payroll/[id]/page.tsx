import { PayrollScreen } from "../workspace";

export default async function PayrollPage({ params, searchParams }: PageProps<"/payroll/[id]">) {
  const { id } = await params;
  return <PayrollScreen side="payroll" id={id} query={await searchParams} />;
}
