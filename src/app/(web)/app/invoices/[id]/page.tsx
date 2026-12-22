"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Loading } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { ChoiceDialog, type DialogSpec } from "@/components/invoices/ChoiceDialog";
import { InvoicesGate } from "@/components/invoices/InvoicesGate";
import { StatusChip } from "@/components/invoices/StatusChip";
import { printDocument } from "@/components/invoices/printDocument";
import { friendlyErrorMessage } from "@/lib/api";
import {
  SALES_INVOICES_KEY,
  deleteSalesInvoice,
  fetchSalesInvoiceDocument,
  markSalesInvoicePaid,
  salesInvoiceKey,
  sendSalesInvoice,
  shareMessage,
  showDate,
  showMoney,
  useSalesInvoice,
  voidSalesInvoice,
  type SalesInvoice,
} from "@/lib/salesInvoices";

type Busy = null | "send" | "remind" | "pdf" | "paid" | "void" | "delete";

const when = (iso: string | null): string | null =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

/** What has happened to the invoice, oldest first -- the answer to "did they
 * get it, did they open it?" without a support ticket. */
const timeline = (invoice: SalesInvoice): { label: string; at: string }[] =>
  [
    { label: "Created", at: when(invoice.createdAt) },
    { label: "Sent", at: when(invoice.sentAt) },
    {
      label: `Emailed to ${invoice.clientEmail ?? "customer"}`,
      at: when(invoice.lastEmailedAt),
    },
    { label: "Opened by your customer", at: when(invoice.firstViewedAt) },
    { label: "Marked paid", at: when(invoice.paidAt) },
    { label: "Cancelled", at: when(invoice.voidedAt) },
  ].filter((e): e is { label: string; at: string } => Boolean(e.at));

const BACK = { href: "/app/invoices", label: "Invoices" };

export default function InvoiceDetailPage() {
  return (
    <InvoicesGate>
      <InvoiceDetail />
    </InvoicesGate>
  );
}

function InvoiceDetail() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { id } = useParams<{ id: string }>();
  const { data: invoice, isLoading, error } = useSalesInvoice(id);
  const [busy, setBusy] = useState<Busy>(null);
  const [dialog, setDialog] = useState<DialogSpec | null>(null);

  const say = (title: string, body?: string) => setDialog({ title, body, choices: [{ label: "OK" }] });

  const store = async (updated: SalesInvoice) => {
    queryClient.setQueryData(salesInvoiceKey(updated.id), updated);
    await queryClient.invalidateQueries({ queryKey: SALES_INVOICES_KEY });
  };

  const run = async (kind: Busy, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      say("Something went wrong", friendlyErrorMessage(err, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  if (isLoading || !invoice) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Invoice" back={BACK} />
        {error ? <p className="text-muted">This invoice could not be loaded.</p> : <Loading />}
      </div>
    );
  }

  const copyLink = async () => {
    if (!invoice.payUrl) return;
    try {
      await navigator.clipboard.writeText(invoice.payUrl);
      toast("Link copied");
    } catch {
      toast("Could not copy. Select the link and copy it instead.", "danger");
    }
  };

  const copyPayLink = async () => {
    if (!invoice.paymentLinkUrl) return;
    try {
      await navigator.clipboard.writeText(invoice.paymentLinkUrl);
      toast("Pay link copied");
    } catch {
      toast("Could not copy the pay link. Try again.", "danger");
    }
  };

  // The share sheet where the browser has one (phones, mostly); otherwise the
  // same message copied, ready to paste into WhatsApp or an email.
  const shareLink = async (sent: SalesInvoice = invoice) => {
    if (!sent.payUrl) return;
    const text = shareMessage(sent);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("Invoice link and details copied");
    } catch {
      toast("Could not copy. Use Copy link instead.", "danger");
    }
  };

  const send = (email: boolean) =>
    run("send", async () => {
      const result = await sendSalesInvoice(invoice.id, email);
      await store(result.invoice);
      if (email && !result.emailed) {
        setDialog({
          title: "Invoice ready, email not sent",
          body: "We could not email it just now. Share the link with your customer instead.",
          choices: [
            { label: "Share link", onClick: () => void shareLink(result.invoice) },
            { label: "Later", variant: "secondary" },
          ],
        });
        return;
      }
      setDialog({
        title: email ? "Invoice sent" : "Invoice ready",
        body: email
          ? `We emailed it to ${result.invoice.clientEmail}. You can also share the link yourself.`
          : "Share the link with your customer by WhatsApp, SMS or anywhere else.",
        choices: [
          { label: "Share link", onClick: () => void shareLink(result.invoice) },
          { label: "Done", variant: "secondary" },
        ],
      });
    });

  const confirmSend = () => {
    const email = invoice.clientEmail;
    setDialog({
      title: "Send this invoice?",
      body: "Once sent it can no longer be edited. Your bank details and a payment reference are added to it.",
      choices: email
        ? [
            { label: `Email ${email}`, onClick: () => void send(true) },
            { label: "Just get the link", variant: "secondary", onClick: () => void send(false) },
            { label: "Cancel", variant: "ghost" },
          ]
        : [
            { label: "Send", onClick: () => void send(false) },
            { label: "Cancel", variant: "ghost" },
          ],
    });
  };

  const remind = () =>
    setDialog({
      title: "Email a reminder?",
      body: `We'll email ${invoice.clientEmail} a reminder with the link to pay.`,
      choices: [
        {
          label: "Send reminder",
          onClick: () =>
            void run("remind", async () => {
              const result = await sendSalesInvoice(invoice.id, true);
              await store(result.invoice);
              say(
                result.emailed ? "Reminder sent" : "Reminder not sent",
                result.emailed ? undefined : "We could not email it just now. Try again later, or share the link.",
              );
            }),
        },
        { label: "Cancel", variant: "ghost" },
      ],
    });

  // Mobile prints the server's HTML to a PDF file and shares it; the browser's
  // print dialog does both ("Save as PDF").
  const printPdf = () =>
    run("pdf", async () => {
      const html = await fetchSalesInvoiceDocument(invoice.id);
      await printDocument(html, invoice.number);
    });

  const markPaid = () =>
    setDialog({
      title: "Mark as paid?",
      body: `Only do this once ${showMoney(invoice.total, invoice.currency)} has reached your account. The invoice will show as paid to your customer.`,
      choices: [
        {
          label: "Mark paid",
          onClick: () =>
            void run("paid", async () => {
              await store(await markSalesInvoicePaid(invoice.id));
            }),
        },
        { label: "Cancel", variant: "ghost" },
      ],
    });

  const cancel = () =>
    setDialog({
      title: "Cancel this invoice?",
      body: "Your customer will see that it is cancelled and should not be paid. This cannot be undone.",
      choices: [
        {
          label: "Cancel invoice",
          variant: "danger",
          onClick: () =>
            void run("void", async () => {
              await store(await voidSalesInvoice(invoice.id));
            }),
        },
        { label: "Keep it", variant: "secondary" },
      ],
    });

  const remove = () =>
    setDialog({
      title: "Delete this draft?",
      body: "This cannot be undone.",
      choices: [
        {
          label: "Delete",
          variant: "danger",
          onClick: () =>
            void run("delete", async () => {
              await deleteSalesInvoice(invoice.id);
              queryClient.removeQueries({ queryKey: salesInvoiceKey(invoice.id) });
              await queryClient.invalidateQueries({ queryKey: SALES_INVOICES_KEY });
              // To the list rather than history.back(): this page may have
              // been opened from a link, with nothing behind it.
              router.replace("/app/invoices");
            }),
        },
        { label: "Keep it", variant: "secondary" },
      ],
    });

  const isDraft = invoice.status === "DRAFT";
  const isOpen = invoice.status === "SENT";
  const disabled = Boolean(busy);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={invoice.number} back={BACK} action={<StatusChip invoice={invoice} />} />

      <div className="flex flex-col gap-4">
        <Card className={`flex flex-col gap-1 ${invoice.overdue ? "border-danger" : ""}`}>
          <p className="font-semibold">{invoice.clientName}</p>
          <p className="font-display text-4xl font-semibold tracking-tight tabular">
            {showMoney(invoice.total, invoice.currency)}
          </p>
          <p className="text-muted">
            {invoice.status === "PAID" && invoice.paidAt
              ? `Paid ${showDate(invoice.paidAt)}`
              : `Issued ${showDate(invoice.issueDate)} · Due ${showDate(invoice.dueDate)}`}
          </p>
          {invoice.overdue && <p className="text-sm text-danger">Past its due date. A reminder often does it.</p>}
        </Card>

        {isDraft && (
          <div className="flex flex-col gap-2">
            <Button block loading={busy === "send"} disabled={disabled} onClick={confirmSend}>
              Send invoice
            </Button>
            <div className="grid grid-cols-2 gap-2">
              {disabled ? (
                <Button variant="secondary" size="sm" disabled>
                  Edit
                </Button>
              ) : (
                <ButtonLink href={`/app/invoices/new?id=${encodeURIComponent(invoice.id)}`} variant="secondary" size="sm">
                  Edit
                </ButtonLink>
              )}
              <Button variant="secondary" size="sm" loading={busy === "pdf"} disabled={disabled} onClick={() => void printPdf()}>
                Preview PDF
              </Button>
            </div>
          </div>
        )}

        {isOpen && (
          <div className="flex flex-col gap-2">
            <Button block disabled={disabled} onClick={() => void shareLink()}>
              Share link
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" loading={busy === "pdf"} disabled={disabled} onClick={() => void printPdf()}>
                Print or save as PDF
              </Button>
              <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void copyLink()}>
                Copy link
              </Button>
            </div>
            {invoice.paymentLinkUrl ? (
              <Button variant="secondary" size="sm" block disabled={disabled} onClick={() => void copyPayLink()}>
                Copy pay link
              </Button>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              {invoice.clientEmail ? (
                <Button variant="secondary" size="sm" loading={busy === "remind"} disabled={disabled} onClick={remind}>
                  Email reminder
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                className={invoice.clientEmail ? "" : "col-span-2"}
                loading={busy === "paid"}
                disabled={disabled}
                onClick={markPaid}
              >
                Mark as paid
              </Button>
            </div>
          </div>
        )}

        {(invoice.status === "PAID" || invoice.status === "VOID") && (
          <Button variant="secondary" block loading={busy === "pdf"} disabled={disabled} onClick={() => void printPdf()}>
            Print or save as PDF
          </Button>
        )}

        <Card>
          <p className="mb-3 text-sm font-medium text-muted">Items</p>
          <dl className="flex flex-col gap-3">
            {(invoice.items ?? []).map((item, index) => (
              <div key={index} className="flex items-start justify-between gap-4">
                <dt className="min-w-0 flex-1">
                  <p className="break-words">{item.description}</p>
                  {item.quantity !== "1" && (
                    <p className="text-sm text-muted">
                      {item.quantity} × {showMoney(item.unitPrice, invoice.currency)}
                    </p>
                  )}
                </dt>
                <dd className="tabular">{showMoney(item.amount, invoice.currency)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-border/70 pt-3 text-sm text-muted">
              <dt>Subtotal</dt>
              <dd className="tabular">{showMoney(invoice.subtotal, invoice.currency)}</dd>
            </div>
            {invoice.taxRate !== null && (
              <div className="flex justify-between gap-4 text-sm text-muted">
                <dt>Tax ({Number(invoice.taxRate)}%)</dt>
                <dd className="tabular">{showMoney(invoice.taxAmount, invoice.currency)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4 font-semibold">
              <dt>Total</dt>
              <dd className="tabular">{showMoney(invoice.total, invoice.currency)}</dd>
            </div>
          </dl>
        </Card>

        {invoice.paymentDetails && isOpen && (
          <Card>
            <p className="mb-3 text-sm font-medium text-muted">Your customer pays into</p>
            <dl className="flex flex-col gap-2">
              {invoice.paymentDetails.rows.map((row) => (
                <div key={row.label} className="flex items-start justify-between gap-4 text-sm">
                  <dt className="text-muted">{row.label}</dt>
                  <dd className="text-right font-semibold break-words select-all">{row.value}</dd>
                </div>
              ))}
              <div className="flex items-start justify-between gap-4 text-sm">
                <dt className="text-muted">Payment reference</dt>
                <dd className="text-right font-semibold tracking-wider text-primary select-all">{invoice.reference}</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-muted">
              Look for this reference in the description of a payment you receive to know which invoice it settles.
            </p>
          </Card>
        )}

        {isDraft && (
          <p className="text-center text-sm text-muted">
            Your bank details and a payment reference are added when you send it.
          </p>
        )}

        <Card>
          <p className="mb-3 text-sm font-medium text-muted">Activity</p>
          <dl className="flex flex-col gap-2">
            {timeline(invoice).map((event) => (
              <div key={event.label} className="flex justify-between gap-4">
                <dt>{event.label}</dt>
                <dd className="text-sm text-muted">{event.at}</dd>
              </div>
            ))}
          </dl>
        </Card>

        {isDraft && (
          <Button variant="ghost" loading={busy === "delete"} disabled={disabled} onClick={remove}>
            Delete draft
          </Button>
        )}
        {isOpen && (
          <Button variant="ghost" loading={busy === "void"} disabled={disabled} onClick={cancel}>
            Cancel invoice
          </Button>
        )}
      </div>

      <ChoiceDialog spec={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
