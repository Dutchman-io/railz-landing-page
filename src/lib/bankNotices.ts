// Warnings about banks our withdrawals are failing to reach right now. The
// list comes from the server (Bridge counts each bank's failed payouts over
// the last few days), so a bank shows up and drops off on its own.
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export interface BankPayoutIssue {
  bankCode: string;
  bankName: string | null;
  failed: number;
  finished: number;
}

export async function fetchBankPayoutIssues(): Promise<BankPayoutIssue[]> {
  const res = await api.get<{ data?: BankPayoutIssue[] }>("/bank/payout-issues");
  return Array.isArray(res.data) ? res.data : [];
}

/** Failing banks. Never errors into the UI: no answer just means no warning. */
export function useBankPayoutIssues() {
  return useQuery({
    queryKey: ["bank-payout-issues"],
    queryFn: () => fetchBankPayoutIssues().catch(() => []),
    staleTime: 5 * 60 * 1000,
  });
}

/** The warning for this bank, or null when its payouts are fine. */
export function bankNotice(
  bank: { code?: string | null; name?: string | null } | null | undefined,
  issues: BankPayoutIssue[] | undefined,
): string | null {
  const code = bank?.code?.trim();
  if (!code || !issues?.length) return null;
  const issue = issues.find((i) => i.bankCode === code);
  if (!issue) return null;
  const name = bank?.name?.trim() || issue.bankName || "this bank";
  return (
    `Many of our users are having trouble receiving withdrawals to ${name} right now. ` +
    "If you can, use an account at another bank. If a withdrawal does not go through, " +
    "the full amount comes back to your balance."
  );
}
