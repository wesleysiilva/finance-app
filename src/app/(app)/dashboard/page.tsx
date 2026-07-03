import { getDashboardData } from "@/lib/dashboard/queries";
import { Dashboard } from "@/components/dashboard/Dashboard";

export default async function DashboardPage(props: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: y } = await props.searchParams;
  const year = Number(y) || new Date().getFullYear();
  const data = await getDashboardData(year);
  return <Dashboard data={data} />;
}
