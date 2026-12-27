// <!-- AGENT: BACKEND -->
type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Reads every row of a query, page by page. A single Supabase request returns at most
 * the project's "Max Rows" (1,000 by default), so an unpaged select silently truncates.
 * `page(from, to)` must apply `.range(from, to)` to a query with a stable `.order(...)`.
 */
export async function fetchAllRows<T>(page: (from: number, to: number) => Page<T>, pageSize = 1000): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    if (!data?.length) return rows; // stop on an empty page, so a lower server cap can't end the loop early
    rows.push(...data);
  }
}
