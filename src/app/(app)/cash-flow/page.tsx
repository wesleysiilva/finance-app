import { getCashFlowYear } from "@/lib/cashflow/queries";
import { CashFlowGrid } from "@/components/cash-flow/CashFlowGrid";

export default async function CashFlowPage(props: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: yearParam } = await props.searchParams;
  const currentYear = new Date().getFullYear();
  const year = Number(yearParam) || currentYear;

  const data = await getCashFlowYear(year);

  return <CashFlowGrid data={data} />;
}
