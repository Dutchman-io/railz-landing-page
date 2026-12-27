import type { LedgerActivity } from "@/lib/wallet";

/*
 * Mobile hands the detail screen the whole entry as a route param; there is no
 * endpoint for one transaction. The web keeps that payload in sessionStorage
 * instead of the URL, so the detail page survives a reload in the same tab.
 */
const key = (id: string) => `zemfi-tx:${id}`;

export function stashTransaction(tx: LedgerActivity): void {
  try {
    sessionStorage.setItem(key(tx.id), JSON.stringify(tx));
  } catch {
    // Storage blocked: the detail page falls back to the loaded history.
  }
}

export function readStashedTransaction(id: string): LedgerActivity | null {
  try {
    const raw = sessionStorage.getItem(key(id));
    return raw ? (JSON.parse(raw) as LedgerActivity) : null;
  } catch {
    return null;
  }
}

/** Drop every stashed transaction, when the person they belong to signs out. */
export function clearStashedTransactions(): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith("zemfi-tx:")) sessionStorage.removeItem(k);
    }
  } catch {
    // Storage blocked: nothing was stashed.
  }
}
