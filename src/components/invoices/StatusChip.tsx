import { statusDisplay, type SalesInvoice, type StatusTone } from "@/lib/salesInvoices";

const TONE: Record<StatusTone, string> = {
  neutral: "text-muted",
  info: "text-primary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export function StatusChip({ invoice }: { invoice: Pick<SalesInvoice, "status" | "overdue" | "firstViewedAt"> }) {
  const { label, tone } = statusDisplay(invoice);
  return (
    <span className={`inline-flex w-fit shrink-0 rounded-full border border-current px-2.5 py-0.5 text-xs font-semibold ${TONE[tone]}`}>
      {label}
    </span>
  );
}
