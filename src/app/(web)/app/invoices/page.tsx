"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Alert";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { ListGroup, ListRow } from "@/components/common/ListRow";
import { Pill } from "@/components/convert/Chips";
import { InvoicesGate } from "@/components/invoices/InvoicesGate";
import { StatusChip } from "@/components/invoices/StatusChip";
import { formatMoney } from "@/lib/currency";
import { showDate, showMoney, useSalesInvoices, type SalesInvoice } from "@/lib/salesInvoices";

type Filter = "all" | "unpaid" | "draft" | "paid";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unpaid", label: "Unpaid" },
  { key: "draft", label: "Drafts" },
  { key: "paid", label: "Paid" },
];

const matches = (invoice: SalesInvoice, filter: Filter): boolean => {
  switch (filter) {
    case "unpaid":
      return invoice.status === "SENT";
    case "draft":
      return invoice.status === "DRAFT";
    case "paid":
      return invoice.status === "PAID";
    default:
      return true;
  }
};

/** What is owed to the business, per currency: every sent, unpaid invoice.
 * Kept per currency -- adding naira to dollars is not a number anyone can
 * use. */
const outstanding = (invoices: SalesInvoice[]) => {
  const byCurrency = new Map<string, { total: number; overdue: number }>();
  for (const invoice of invoices) {
    if (invoice.status !== "SENT") continue;
    const entry = byCurrency.get(invoice.currency) ?? { total: 0, overdue: 0 };
    entry.total += Number(invoice.total);
    if (invoice.overdue) entry.overdue += 1;
    byCurrency.set(invoice.currency, entry);
  }
  return [...byCurrency.entries()];
};

export default function InvoicesPage() {
  return (
    <InvoicesGate>
      <InvoiceList />
    </InvoicesGate>
  );
}

function InvoiceList() {
  const { data: invoices = [], isLoading, error, refetch } = useSalesInvoices();
  const [filter, setFilter] = useState<Filter>("all");

  const owed = useMemo(() => outstanding(invoices), [invoices]);
  const shown = invoices.filter((invoice) => matches(invoice, filter));

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Invoices"
        subtitle="Bill your customers. Each invoice comes with your bank details and a payment reference, so you know who has paid."
        action={<ButtonLink href="/app/invoices/new">New invoice</ButtonLink>}
      />

      {owed.length > 0 && (
        <Card className="mb-6 flex flex-col gap-1">
          <p className="text-sm text-muted">Waiting to be paid</p>
          {owed.map(([currency, { total, overdue }]) => (
            <div key={currency} className="flex items-baseline justify-between gap-3">
              <p className="font-display text-2xl font-semibold tabular">{formatMoney(total, currency)}</p>
              {overdue > 0 && <p className="text-sm text-danger">{overdue} overdue</p>}
            </div>
          ))}
        </Card>
      )}

      {invoices.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Pill key={f.key} label={f.label} selected={f.key === filter} onClick={() => setFilter(f.key)} />
          ))}
        </div>
      )}

      {isLoading ? (
        <SkeletonRows count={4} label="Loading invoices" />
      ) : error ? (
        <Card>
          <EmptyState
            title="Could not load your invoices."
            action={
              <button type="button" onClick={() => void refetch()} className="text-sm font-medium text-primary hover:underline">
                Try again
              </button>
            }
          />
        </Card>
      ) : invoices.length === 0 ? (
        <Card>
          <EmptyState
            title="No invoices yet"
            body="Create one in under a minute. Send it by email, or share the link on WhatsApp. Your customer sees exactly where to pay."
          />
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <p className="py-4 text-center text-muted">Nothing here.</p>
        </Card>
      ) : (
        <ListGroup>
          {shown.map((invoice) => (
            <ListRow
              key={invoice.id}
              href={`/app/invoices/${invoice.id}`}
              title={invoice.clientName}
              subtitle={`${invoice.number} · ${
                invoice.status === "PAID" && invoice.paidAt ? `Paid ${showDate(invoice.paidAt)}` : `Due ${showDate(invoice.dueDate)}`
              }`}
              value={showMoney(invoice.total, invoice.currency)}
              subvalue={<StatusChip invoice={invoice} />}
            />
          ))}
        </ListGroup>
      )}
    </div>
  );
}
