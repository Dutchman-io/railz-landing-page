"use client";

/**
 * Ported from zemfi-mobile's state/verificationGate.tsx: one modal for every
 * VERIFICATION_REQUIRED (409) or KYC_REQUIRED (403) the API answers, instead
 * of a bare server sentence. The request still rejects; pages keep their own
 * error handling.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { friendlyErrorMessage, setNinRequiredHandler, setVerificationRequiredHandler } from "@/lib/api";
import { addNin, KYC_PROFILE_KEY, KYC_STATUS_KEY, useKycSummary } from "@/lib/kyc";
import { useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/Field";
import { useAuth } from "@/state/auth";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

interface VerificationGateValue {
  /** Show the "verify to continue" modal; for pages that pre-empt the API. */
  show: () => void;
}

const Ctx = createContext<VerificationGateValue | null>(null);

const REOPEN_COOLDOWN_MS = 5 * 60_000;

export function VerificationGateProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  // Verified, but sending needs the NIN too (403 NIN_REQUIRED). Opened each
  // time a send is refused for it: the fix is one field, so no cooldown.
  const [ninVisible, setNinVisible] = useState(false);
  const dismissedAt = useRef(0);

  const show = useCallback(() => {
    if (Date.now() - dismissedAt.current < REOPEN_COOLDOWN_MS) return;
    setVisible(true);
  }, []);

  const close = useCallback(() => {
    dismissedAt.current = Date.now();
    setVisible(false);
  }, []);

  useEffect(() => {
    setVerificationRequiredHandler(show);
    return () => setVerificationRequiredHandler(null);
  }, [show]);

  useEffect(() => {
    setNinRequiredHandler(() => setNinVisible(true));
    return () => setNinRequiredHandler(null);
  }, []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {visible && <VerificationRequiredModal onClose={close} />}
      {ninVisible && <AddNinModal onClose={() => setNinVisible(false)} />}
    </Ctx.Provider>
  );
}

function VerificationRequiredModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { status } = useAuth();
  const { summary } = useKycSummary();
  if (status !== "authenticated") return null;
  const inReview = summary.awaitingReview;

  return (
    <Modal
      open
      onClose={onClose}
      title={inReview ? "Your verification is being reviewed" : "Verify your identity to continue"}
      footer={
        <>
          {inReview ? (
            <Button onClick={onClose}>Okay</Button>
          ) : (
            <Button
              onClick={() => {
                onClose();
                router.push(summary.canSubmitTier2 ? "/app/kyc-tier2" : "/app/kyc-tier1");
              }}
            >
              Verify now
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Not now
          </Button>
        </>
      }
    >
      <p className="text-muted">
        {inReview
          ? "This action unlocks as soon as your details are approved. We will let you know the moment that happens."
          : "Funding, converting and sending need a verified identity. It takes a few minutes: your BVN, NIN and a selfie first, then an ID document for higher limits."}
      </p>
    </Modal>
  );
}

/**
 * Sending money needs the NIN as well as the BVN. Shown when a send is refused
 * with NIN_REQUIRED: one field, checked against the BVN on the spot.
 */
function AddNinModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { status } = useAuth();
  const [nin, setNin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (status !== "authenticated") return null;

  const close = () => {
    if (!busy) onClose();
  };

  const submit = async () => {
    if (nin.length !== 11) return;
    setBusy(true);
    setError(null);
    try {
      await addNin(nin);
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: KYC_PROFILE_KEY });
      void queryClient.invalidateQueries({ queryKey: KYC_STATUS_KEY });
    } catch (err) {
      setError(friendlyErrorMessage(err, "We could not add your NIN. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={close}
      title={done ? "NIN added" : "Add your NIN to send money"}
      footer={
        done ? (
          <Button onClick={close}>Done</Button>
        ) : (
          <>
            <Button onClick={() => void submit()} loading={busy} disabled={nin.length !== 11}>
              Add NIN
            </Button>
            <Button variant="ghost" onClick={close} disabled={busy}>
              Not now
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="text-muted">You can send money now. Try your transfer again.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-muted">
            Sending money needs your NIN as well as your BVN. It must be in the same name and date of birth as your
            BVN. You can still receive money meanwhile.
          </p>
          <Input
            label="Your NIN"
            placeholder="11-digit NIN"
            inputMode="numeric"
            maxLength={11}
            value={nin}
            error={error}
            onChange={(e) => {
              setNin(e.target.value.replace(/\D/g, ""));
              setError(null);
            }}
          />
        </div>
      )}
    </Modal>
  );
}

export const useVerificationGate = (): VerificationGateValue => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useVerificationGate must be used inside <VerificationGateProvider>");
  return ctx;
};
