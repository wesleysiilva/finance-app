import { getPixMonth } from "@/lib/pix/queries";
import { PixMonth } from "@/components/pix/PixMonth";

export default async function PixPage(props: {
  searchParams: Promise<{ year?: string; month?: string }>;
}) {
  const { year: y, month: m } = await props.searchParams;
  const now = new Date();
  const year = Number(y) || now.getFullYear();
  const month = Number(m) || now.getMonth() + 1;

  const data = await getPixMonth(year, month);
  // key forces a remount when the period changes so the form re-initializes.
  return <PixMonth key={`${year}-${month}`} data={data} />;
}
