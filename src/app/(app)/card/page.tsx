import { getCardMonth, getLatestStatementPeriod } from "@/lib/card/queries";
import { listCards } from "@/lib/card/cards";
import { BANKS } from "@/lib/card/parsers";
import { CardMonth } from "@/components/card/CardMonth";

export default async function CardPage(props: {
  searchParams: Promise<{ card?: string; year?: string; month?: string }>;
}) {
  const { card: cardParam, year: y, month: m } = await props.searchParams;

  const cards = await listCards();

  // No cards yet → let CardMonth render the "create your first card" state.
  if (cards.length === 0) {
    return <CardMonth cards={[]} selectedCardId={null} data={null} banks={BANKS} />;
  }

  // Selected card: the ?card= param if valid, else the first card.
  const selected = cards.find((c) => c.id === cardParam) ?? cards[0];

  let year: number;
  let month: number;
  if (y && m) {
    year = Number(y);
    month = Number(m);
  } else {
    // Default: this card's last imported statement month, else current month.
    const latest = await getLatestStatementPeriod(selected.id);
    const now = new Date();
    year = latest?.year ?? now.getFullYear();
    month = latest?.month ?? now.getMonth() + 1;
  }

  const data = await getCardMonth(selected.id, year, month);
  return (
    <CardMonth cards={cards} selectedCardId={selected.id} data={data} banks={BANKS} />
  );
}
