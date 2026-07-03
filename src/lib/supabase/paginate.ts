// Fetch ALL rows for a query, working around PostgREST/Supabase's default
// 1000-row-per-request cap by paging with .range(). Each page requests ≤1000
// rows (within the cap), so this returns the complete set regardless of size.
const PAGE = 1000;

export async function fetchAll<T>(
  makeQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery(from, from + PAGE - 1);
    if (error) throw new Error(typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : String(error));
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}
