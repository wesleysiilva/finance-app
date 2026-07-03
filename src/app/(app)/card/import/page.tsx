import { createClient } from "@/lib/supabase/server";
import { ImportWizard } from "@/components/card/ImportWizard";

export default async function CardImportPage() {
  const supabase = await createClient();
  const { data } = await supabase.from("categories").select("name").order("name");
  const categories = (data ?? []).map((c) => c.name as string);
  const now = new Date();
  return (
    <ImportWizard
      categories={categories}
      defaultYear={now.getFullYear()}
      defaultMonth={now.getMonth() + 1}
    />
  );
}
