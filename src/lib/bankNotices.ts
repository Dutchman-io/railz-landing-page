// Warnings about banks our payouts are struggling to reach right now. Matched
// on the bank code (the directory has used several for OPay) or the name.
// Remove an entry once payouts to that bank are working again.

const OPAY_CODES = new Set(["305", "999992", "100004"]);

export const OPAY_NOTICE =
  "Many of our users are having trouble receiving withdrawals to OPay right now. " +
  "If you can, use an account at another bank. If a withdrawal does not go through, " +
  "the full amount comes back to your balance.";

/** The warning for this bank, or null when there is none. */
export function bankNotice(bank: { code?: string | null; name?: string | null } | null | undefined): string | null {
  if (!bank) return null;
  if (bank.code && OPAY_CODES.has(bank.code.trim())) return OPAY_NOTICE;
  if (bank.name && /\bopay\b/i.test(bank.name)) return OPAY_NOTICE;
  return null;
}
