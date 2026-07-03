import { getCardMonth, getLatestStatementPeriod } from "@/lib/card/queries";
import { CardMonth } from "@/components/card/CardMonth";

export default async function CardPage(props: {
  searchParams: Promise<{ year?: string; month?: string }>;
}) {
  const { year: y, month: m } = await props.searchParams;

  let year: number;
  let month: number;
  if (y && m) {
    year = Number(y);
    month = Number(m);
  } else {
    // Default: last imported statement month, else current month.
    const latest = await getLatestStatementPeriod();
    const now = new Date();
    year = latest?.year ?? now.getFullYear();
    month = latest?.month ?? now.getMonth() + 1;
  }

  const data = await getCardMonth(year, month);
  return <CardMonth data={data} />;
}
