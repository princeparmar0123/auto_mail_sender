// Splits a contact list across sender accounts in proportion to each account's
// remaining daily capacity, interleaved so every account is used evenly through
// the whole list (not sent in one block). Uses smooth weighted round-robin.

export type SplitAccount = { id: string; capacity: number };

/** Returns an account id for each index 0..count-1. Accounts with capacity 0 are skipped. */
export function splitAcrossAccounts(
  count: number,
  accounts: SplitAccount[],
): string[] {
  const pool = accounts.filter((a) => a.capacity > 0);
  if (count <= 0 || pool.length === 0) return [];
  const total = pool.reduce((s, a) => s + a.capacity, 0);
  const current = pool.map(() => 0);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let best = 0;
    for (let j = 0; j < pool.length; j++) {
      current[j] += pool[j].capacity;
      if (current[j] > current[best]) best = j;
    }
    current[best] -= total;
    out.push(pool[best].id);
  }
  return out;
}

/** Quick summary: how many contacts each account gets. */
export function countsByAccount(ids: string[]) {
  const map = new Map<string, number>();
  for (const id of ids) map.set(id, (map.get(id) ?? 0) + 1);
  return map;
}
