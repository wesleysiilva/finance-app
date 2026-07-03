import { getInvestmentYear } from "@/lib/investments/queries";
import { InvestmentsGrid } from "@/components/investments/InvestmentsGrid";

export default async function InvestmentsPage(props: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: yearParam } = await props.searchParams;
  const year = Number(yearParam) || new Date().getFullYear();
  const data = await getInvestmentYear(year);
  // key={year} → remount so the grid's local state re-initializes per year.
  return <InvestmentsGrid key={year} data={data} />;
}
