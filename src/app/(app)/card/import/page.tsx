import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCard, listCards } from "@/lib/card/cards";
import { ImportWizard } from "@/components/card/ImportWizard";

export default async function CardImportPage(props: {
  searchParams: Promise<{ card?: string }>;
}) {
  const { card: cardParam } = await props.searchParams;

  // Resolve the target card (the ?card= param, else the first card).
  const cards = await listCards();
  const card = (cardParam ? await getCard(cardParam) : null) ?? cards[0] ?? null;
  if (!card) redirect("/card"); // no cards → send back to create one

  const supabase = await createClient();
  const { data } = await supabase.from("categories").select("name").order("name");
  const categories = (data ?? []).map((c) => c.name as string);
  const now = new Date();

  return (
    <ImportWizard
      cardId={card.id}
      cardName={card.name}
      bank={card.bank}
      categories={categories}
      defaultYear={now.getFullYear()}
      defaultMonth={now.getMonth() + 1}
    />
  );
}
