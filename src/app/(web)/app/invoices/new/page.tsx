"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Field";
import { Alert } from "@/components/ui/Alert";
import { Loading } from "@/components/ui/Spinner";
import { CurrencyPicker } from "@/components/common/CurrencyPicker";
import { Pill } from "@/components/convert/Chips";
import { InvoicesGate } from "@/components/invoices/InvoicesGate";
import { formatMoney, metaOrCode } from "@/lib/currency";
import { friendlyErrorMessage } from "@/lib/api";
import {
  SALES_INVOICES_KEY,
  createSalesInvoice,
  isoInDays,
  previewTotals,
  salesInvoiceKey,
  updateSalesInvoice,
  useInvoiceCurrencies,
  useSalesInvoice,
  type DraftItem,
  type SalesInvoice,
  type SalesInvoiceDraft,
} from "@/lib/salesInvoices";

const MAX_ITEMS = 50;

const DUE_PRESETS: { days: number; label: string }[] = [
  { days: 0, label: "On receipt" },
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
];

const blankItem = (): DraftItem => ({
  description: "",
  quantity: "1",
  unitPrice: "",
});

/** A typed amount, tidied: commas from a pasted "1,250.00" dropped, and a
 * decimal comma (how much of the world types money) read as a point. */
const cleanNumber = (value: string): string => {
  const trimmed = value.trim().replace(/\s/g, "");
  if (/^\d+,\d{1,3}$/.test(trimmed)) return trimmed.replace(",", ".");
  return trimmed.replace(/,/g, "");
};

const PRICE = /^\d{1,15}(\.\d{1,2})?$/;
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
const RATE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** New invoice, or with ?id= the draft being edited (mobile's /invoices/new
 * with an id param). */
export default function InvoiceEditorPage() {
  return (
    <InvoicesGate>
      {/* useSearchParams needs a Suspense boundary in the app router. */}
      <Suspense fallback={<Loading />}>
        <InvoiceEditor />
      </Suspense>
    </InvoicesGate>
  );
}

/** Loads the draft being edited, then hands it to the form as its starting
 * state -- so a refetch while editing can never overwrite what was typed. */
function InvoiceEditor() {
  const id = useSearchParams().get("id") ?? "";
  const { data: existing, error } = useSalesInvoice(id);
  if (id && !existing) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Edit invoice" back={{ href: "/app/invoices", label: "Invoices" }} />
        {error ? <p className="text-muted">This invoice could not be loaded.</p> : <Loading />}
      </div>
    );
  }
  return <InvoiceForm key={id || "new"} initial={existing} />;
}

function InvoiceForm({ initial }: { initial?: SalesInvoice }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);
  const { data: currencies = [], isLoading: loadingCurrencies } = useInvoiceCurrencies();

  const [clientName, setClientName] = useState(initial?.clientName ?? "");
  const [clientEmail, setClientEmail] = useState(initial?.clientEmail ?? "");
  const [clientAddress, setClientAddress] = useState(initial?.clientAddress ?? "");
  const [pickedCurrency, setCurrency] = useState<string | null>(initial?.currency ?? null);
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? isoInDays(14));
  const [items, setItems] = useState<DraftItem[]>(() =>
    initial?.items?.length
      ? initial.items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
        }))
      : [blankItem()],
  );
  const [taxRate, setTaxRate] = useState(initial?.taxRate ? String(Number(initial.taxRate)) : "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Until one is picked, the first currency the business can be paid in --
  // its home currency, which the server lists first.
  const currency = pickedCurrency ?? currencies[0] ?? null;

  const currencyOptions = useMemo(() => {
    const codes = [...currencies];
    // A draft saved in a currency since closed stays selectable, so opening
    // it does not silently change what it was written in.
    if (currency && !codes.includes(currency)) codes.unshift(currency);
    return codes.map(metaOrCode);
  }, [currencies, currency]);

  const totals = previewTotals(
    items.map((i) => ({
      ...i,
      quantity: cleanNumber(i.quantity),
      unitPrice: cleanNumber(i.unitPrice),
    })),
    cleanNumber(taxRate),
  );

  const setItem = (index: number, patch: Partial<DraftItem>) =>
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const removeItem = (index: number) => setItems((prev) => prev.filter((_, i) => i !== index));

  // The server's own rules, checked here so the button explains itself.
  const lineProblem = items.some(
    (i) =>
      !i.description.trim() ||
      !QUANTITY.test(cleanNumber(i.quantity)) ||
      Number(cleanNumber(i.quantity)) <= 0 ||
      !PRICE.test(cleanNumber(i.unitPrice)),
  );
  const missing: string[] = [
    !clientName.trim() ? "who it is for" : "",
    clientEmail.trim() && !EMAIL.test(clientEmail.trim()) ? "a valid email (or leave it blank)" : "",
    !currency ? "a currency" : "",
    lineProblem ? "a description, quantity and price on every line" : "",
    taxRate.trim() && !RATE.test(cleanNumber(taxRate)) ? "a tax rate between 0 and 100" : "",
    totals.total <= 0 ? "an amount above zero" : "",
  ].filter(Boolean);
  const canSave = missing.length === 0 && !saving;

  const onSave = async () => {
    if (!canSave || !currency) return;
    setSaving(true);
    setSaveError(null);
    const draft: SalesInvoiceDraft = {
      clientName: clientName.trim(),
      clientEmail: clientEmail.trim() || undefined,
      clientAddress: clientAddress.trim() || undefined,
      currency,
      dueDate,
      items: items.map((i) => ({
        description: i.description.trim(),
        quantity: cleanNumber(i.quantity),
        unitPrice: cleanNumber(i.unitPrice),
      })),
      taxRate: cleanNumber(taxRate) || undefined,
      notes: notes.trim() || undefined,
    };
    try {
      const saved = initial ? await updateSalesInvoice(initial.id, draft) : await createSalesInvoice(draft);
      queryClient.setQueryData(salesInvoiceKey(saved.id), saved);
      await queryClient.invalidateQueries({ queryKey: SALES_INVOICES_KEY });
      // replace: "back" from the invoice should go to the list, not into a
      // form that would save a second copy.
      router.replace(`/app/invoices/${saved.id}`);
      // Saving stays on until the invoice page replaces this one: turning it
      // off here let a second click save a second copy.
    } catch (err) {
      setSaveError(friendlyErrorMessage(err, "Something went wrong. Please try again."));
      setSaving(false);
    }
  };

  const noCurrencies = !loadingCurrencies && currencies.length === 0 && !currency;
  const sym = currency ?? "";

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={editing ? "Edit invoice" : "New invoice"}
        subtitle="Nothing is sent yet. You will see the invoice before it goes out."
        back={
          initial
            ? { href: `/app/invoices/${initial.id}`, label: initial.number }
            : { href: "/app/invoices", label: "Invoices" }
        }
      />

      {/* noValidate: the checks below are the server's rules and explain
          themselves; the browser's own (an old draft's past due date against
          min) would only block saving it. */}
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave();
        }}
      >
        {noCurrencies && (
          <Card className="flex flex-col items-start gap-3">
            <div>
              <p className="font-semibold">You need an account to be paid into</p>
              <p className="mt-1 text-muted">
                An invoice tells your customer where to pay. Finish verifying your business, or open a USD, EUR or GBP
                account, and come back.
              </p>
            </div>
            <ButtonLink href="/app/receive" variant="secondary" size="sm">
              Go to Receive
            </ButtonLink>
          </Card>
        )}

        <Card className="flex flex-col gap-4">
          <p className="text-sm font-medium text-muted">Bill to</p>
          <Input
            label="Customer name"
            placeholder="e.g. Globex Nigeria Ltd"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            maxLength={160}
            autoCapitalize="words"
          />
          <Input
            label="Email (optional)"
            placeholder="So we can email it to them"
            value={clientEmail}
            onChange={(e) => setClientEmail(e.target.value)}
            type="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={254}
          />
          <Textarea
            label="Address (optional)"
            placeholder="Street, city"
            value={clientAddress}
            onChange={(e) => setClientAddress(e.target.value)}
            maxLength={500}
          />
        </Card>

        <Card className="flex flex-col gap-4">
          <p className="text-sm font-medium text-muted">What it is for</p>
          {items.map((item, index) => (
            <div key={index} className="flex flex-col gap-3 border-b border-border/70 pb-4">
              <div className="flex items-center justify-between">
                <p className="font-semibold">Line {index + 1}</p>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeItem(index)}
                    aria-label={`Remove line ${index + 1}`}
                    className="text-sm text-danger hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <Input
                label="Description"
                placeholder="e.g. Website design"
                value={item.description}
                onChange={(e) => setItem(index, { description: e.target.value })}
                maxLength={300}
              />
              <div className="grid grid-cols-3 gap-3">
                <Input
                  label="Qty"
                  value={item.quantity}
                  onChange={(e) => setItem(index, { quantity: e.target.value })}
                  inputMode="decimal"
                  maxLength={13}
                />
                <div className="col-span-2">
                  <Input
                    label={`Price${currency ? ` (${currency})` : ""}`}
                    placeholder="0.00"
                    value={item.unitPrice}
                    onChange={(e) => setItem(index, { unitPrice: e.target.value })}
                    inputMode="decimal"
                    maxLength={22}
                  />
                </div>
              </div>
            </div>
          ))}
          {items.length < MAX_ITEMS && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setItems((prev) => [...prev, blankItem()])}
            >
              Add another line
            </Button>
          )}
        </Card>

        <Card className="flex flex-col gap-4">
          <p className="text-sm font-medium text-muted">Payment</p>
          {currencyOptions.length > 0 && (
            <CurrencyPicker label="Currency" options={currencyOptions} value={currency} onChange={setCurrency} />
          )}
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium">Due</p>
            <div className="flex flex-wrap gap-2">
              {DUE_PRESETS.map((preset) => {
                const value = isoInDays(preset.days);
                return (
                  <Pill key={preset.days} label={preset.label} selected={value === dueDate} onClick={() => setDueDate(value)} />
                );
              })}
            </div>
          </div>
          <Input
            label="Due date"
            type="date"
            value={dueDate}
            min={isoInDays(0)}
            // A cleared date input reads "": keep the last real date instead.
            onChange={(e) => e.target.value && setDueDate(e.target.value)}
          />
          <Input
            label="Tax % (optional)"
            placeholder="e.g. 7.5"
            value={taxRate}
            onChange={(e) => setTaxRate(e.target.value)}
            inputMode="decimal"
            maxLength={6}
          />
          <Textarea
            label="Notes (optional)"
            placeholder="e.g. Thank you for your business."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={2000}
          />
        </Card>

        <Card className="flex flex-col gap-3">
          <dl className="flex flex-col gap-2">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Subtotal</dt>
              <dd className="tabular">{formatMoney(totals.subtotal, sym)}</dd>
            </div>
            {totals.tax > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Tax</dt>
                <dd className="tabular">{formatMoney(totals.tax, sym)}</dd>
              </div>
            )}
            <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-border/70 pt-3">
              <dt className="font-semibold">Total</dt>
              <dd className="font-display text-2xl font-semibold tabular">{formatMoney(totals.total, sym)}</dd>
            </div>
          </dl>

          {missing.length > 0 && <p className="text-sm text-warning">Still needed: {missing.join(", ")}.</p>}
          {saveError && <Alert>Could not save. {saveError}</Alert>}
          <Button type="submit" block loading={saving} disabled={!canSave}>
            {editing ? "Save changes" : "Save and preview"}
          </Button>
        </Card>
      </form>
    </div>
  );
}
