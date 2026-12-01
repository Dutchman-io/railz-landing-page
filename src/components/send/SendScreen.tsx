"use client";

import { useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { SecurityNudge } from "@/components/SecurityNudge";
import { Card } from "@/components/ui/Card";
import { Loading } from "@/components/ui/Spinner";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { friendlyErrorMessage } from "@/lib/api";
import { useSendNetworks, type SendAsset } from "@/lib/send";
import { CryptoSend } from "./CryptoSend";
import { FiatSend } from "./FiatSend";
import { Segment } from "./Segment";

const MODES = [
  { value: "FIAT", label: "Fiat" },
  { value: "CRYPTO", label: "Ramp" },
] as const;

/** Send money: a fiat payout (own bank or abroad) or an on-chain send. */
export function SendScreen() {
  const { data, isLoading, isError, error, refetch } = useSendNetworks();
  const [sendMode, setSendMode] = useState<"CRYPTO" | "FIAT">("FIAT");

  // The coin the user picked, if any. Null until they choose: which coins
  // exist is the backend's to say, so there is nothing to default to before
  // its list arrives. Both modes send in it (a fiat payout is settled in the
  // stablecoin).
  const [picked, setPicked] = useState<SendAsset | null>(null);
  const assets = useMemo<SendAsset[]>(() => data?.assets ?? [], [data]);
  // The selection, held to whatever is actually on offer. Derived rather than
  // corrected in an effect, so a coin the admin turns off is never selected.
  const asset = picked && assets.includes(picked) ? picked : (assets[0] ?? "");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <PageHeader
        title="Send money"
        subtitle="Withdraw to your own bank account, pay someone abroad, or send crypto to a wallet address."
      />
      {/* Not dismissible here: at the point money leaves, a user with no
          second factor is nudged every time until they add one. */}
      <SecurityNudge />
      <Card>
        <Segment label="Transfer Type" options={MODES} value={sendMode} onChange={setSendMode} />
      </Card>
      {/* Which coins can be sent is the backend's to say: wait for it, and say
          so if it cannot be loaded rather than offering an empty form. */}
      {isLoading ? (
        <Loading />
      ) : isError && !data ? (
        <div className="flex flex-col items-start gap-3">
          <Alert>{friendlyErrorMessage(error, "Could not load what you can send.")}</Alert>
          <Button variant="secondary" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : sendMode === "FIAT" ? (
        <FiatSend asset={asset} />
      ) : (
        <CryptoSend data={data} assets={assets} asset={asset} onAsset={setPicked} />
      )}
    </div>
  );
}
