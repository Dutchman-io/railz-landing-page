"use client";

import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { ButtonLink } from "@/components/ui/Button";
import { featureState, useFeatures } from "@/lib/features";
import { useAuth } from "@/state/auth";

/**
 * The invoice pages, only for a business with invoicing live. The links to
 * them are already hidden otherwise; this covers a typed or bookmarked URL,
 * saying why instead of a form the server would refuse (BUSINESS_ONLY for a
 * personal account, and COMING_SOON refuses exactly as OFF does).
 */
export function InvoicesGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data: features } = useFeatures();
  const invoicing = featureState(features, "invoicing");

  if (user?.accountType !== "BUSINESS") {
    return (
      <Blocked
        title="Invoices are for business accounts"
        body="Invoicing lets a business bill its customers and see who has paid. It is not available on a personal account."
      />
    );
  }
  if (invoicing.status === "COMING_SOON") {
    return (
      <Blocked
        title="Coming soon"
        body={invoicing.message?.trim() || "This is not available yet. We will let you know when it is."}
      />
    );
  }
  if (invoicing.status === "OFF") {
    return (
      <Blocked
        title="Invoices are paused"
        body={invoicing.message?.trim() || "We have paused invoicing for a moment. Please try again later."}
      />
    );
  }
  return <>{children}</>;
}

function Blocked({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Invoices" />
      <Card className="flex flex-col items-start gap-3">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-muted">{body}</p>
        </div>
        <ButtonLink href="/app" variant="secondary" size="sm">
          Back to home
        </ButtonLink>
      </Card>
    </div>
  );
}
