"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useQueryClient } from "@tanstack/react-query";
import {
  TWO_FACTOR_KEY,
  type TwoFactorSetup,
  disableTwoFactor,
  enableTwoFactor,
  isTwoFactorRequired,
  setEmailStepUp,
  setupTwoFactor,
  stepUpPrompt,
  useTwoFactorStatus,
} from "@/lib/twoFactor";
import { friendlyErrorMessage } from "@/lib/api";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CodeInput } from "@/components/ui/Field";
import { Alert } from "@/components/ui/Alert";
import { Loading } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";

/** The otpauth URL drawn as a QR image, black on white so every scanner reads it. */
function OtpQr({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(value, { width: 360, margin: 1, color: { dark: "#000000", light: "#ffffff" } })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [value]);
  return (
    <div className="flex justify-center py-2">
      <div className="rounded-2xl bg-white p-3">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="QR code for your authenticator app" width={180} height={180} className="size-45" />
        ) : (
          <div className="size-45" />
        )}
      </div>
    </div>
  );
}

export default function TwoFactorPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: status, isLoading } = useTwoFactorStatus();
  const enabled = status?.enabled ?? false;
  const emailStepUp = status?.emailStepUpEnabled ?? false;
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  // Turning the email requirement off needs a code: this field appears once
  // the server asks.
  const [emailBusy, setEmailBusy] = useState(false);
  const [offCode, setOffCode] = useState("");
  const [offCodeAsked, setOffCodeAsked] = useState(false);
  // Enabling also needs an emailed code, proving the account owner is here
  // and not just someone holding the session.
  const [enableEmailCode, setEnableEmailCode] = useState("");
  const [enableEmailAsked, setEnableEmailAsked] = useState(false);

  const refreshStatus = () => queryClient.invalidateQueries({ queryKey: TWO_FACTOR_KEY });

  const toggleEmailStepUp = async (next: boolean) => {
    setEmailBusy(true);
    setError(null);
    try {
      await setEmailStepUp(next, next ? undefined : offCode.trim() || undefined);
      setOffCode("");
      setOffCodeAsked(false);
      await refreshStatus();
      toast(
        next
          ? "We'll email you a code to confirm before money leaves your account."
          : "An emailed code is no longer required to move money.",
      );
    } catch (err) {
      if (!next && isTwoFactorRequired(err)) {
        const prompt = await stepUpPrompt(err, offCodeAsked);
        setOffCodeAsked(true);
        setError({ title: prompt.title, body: prompt.message });
      } else {
        setError({ title: "Error", body: friendlyErrorMessage(err, "Please try again.") });
      }
    } finally {
      setEmailBusy(false);
    }
  };

  const startSetup = async () => {
    setBusy(true);
    setError(null);
    try {
      setSetup(await setupTwoFactor());
    } catch (err) {
      setError({ title: "Error", body: friendlyErrorMessage(err, "Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enableTwoFactor(code.trim(), enableEmailCode.trim() || undefined);
      setSetup(null);
      setCode("");
      setEnableEmailCode("");
      setEnableEmailAsked(false);
      await refreshStatus();
      toast("Two-factor enabled. Your account is now protected.");
    } catch (err) {
      if (isTwoFactorRequired(err)) {
        // Emails a code (a fresh one if the last was refused).
        const prompt = await stepUpPrompt(err, enableEmailAsked);
        setEnableEmailAsked(true);
        setEnableEmailCode("");
        setError({ title: prompt.title, body: prompt.message });
      } else {
        setError({ title: "Invalid code", body: friendlyErrorMessage(err, "Try again.") });
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmDisable = async () => {
    setBusy(true);
    setError(null);
    try {
      await disableTwoFactor(code.trim());
      setCode("");
      await refreshStatus();
      toast("Two-factor disabled");
    } catch (err) {
      setError({ title: "Invalid code", body: friendlyErrorMessage(err, "Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      toast("Copied");
    } catch {
      toast("Could not copy. Select the key and copy it instead.", "danger");
    }
  };

  const errorAlert = error && (
    <Alert>
      <strong className="font-semibold">{error.title}.</strong> {error.body}
    </Alert>
  );

  // Once the server has asked for the emailed code, enabling waits for it.
  const enableEmailReady = !enableEmailAsked || enableEmailCode.trim().length >= 6;

  const submitOn =
    (action: () => Promise<void>, ready = true) =>
    (e: React.FormEvent) => {
      e.preventDefault();
      if (code.trim().length >= 6 && ready && !busy) void action();
    };

  return (
    <div className="max-w-xl">
      <PageHeader
        title="Two-factor authentication"
        subtitle="Protect sign-in and withdrawals with an authenticator app (Google Authenticator, Authy, 1Password…)."
        back={{ href: "/app/settings", label: "Settings" }}
      />

      {isLoading ? (
        <Loading />
      ) : enabled ? (
        <Card>
          <form className="flex flex-col gap-4" onSubmit={submitOn(confirmDisable)}>
            <p className="font-display text-lg font-semibold text-success">● Enabled</p>
            <p className="text-sm text-muted">Enter a current code to turn two-factor off.</p>
            <CodeInput label="Authenticator code" value={code} onChange={(e) => setCode(e.target.value)} />
            {errorAlert}
            <Button type="submit" variant="secondary" loading={busy} disabled={code.trim().length < 6}>
              Disable two-factor
            </Button>
          </form>
        </Card>
      ) : setup ? (
        <Card>
          <form className="flex flex-col gap-4" onSubmit={submitOn(confirmEnable, enableEmailReady)}>
            <p className="font-semibold">1. Scan this in your authenticator app</p>
            <OtpQr value={setup.otpauthUrl} />
            <p className="font-semibold">Or enter this key manually</p>
            <button
              type="button"
              onClick={() => void copySecret(setup.secret)}
              title="Copy"
              className="rounded-xl border border-border bg-background px-4 py-3 text-center font-mono text-sm break-all select-all hover:border-primary"
            >
              {setup.secret}
            </button>
            <p className="font-semibold">2. Enter the 6-digit code it shows</p>
            <CodeInput label="Authenticator code" value={code} onChange={(e) => setCode(e.target.value)} />
            {enableEmailAsked && (
              <CodeInput
                label="Code from your email"
                value={enableEmailCode}
                onChange={(e) => setEnableEmailCode(e.target.value)}
              />
            )}
            {errorAlert}
            <Button type="submit" loading={busy} disabled={code.trim().length < 6 || !enableEmailReady}>
              Enable two-factor
            </Button>
          </form>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4">
          <p className="font-display text-lg font-semibold text-muted">Not enabled</p>
          {errorAlert}
          <Button onClick={() => void startSetup()} loading={busy}>
            Set up two-factor
          </Button>
        </Card>
      )}

      {/* The lighter, self-serve option for people who don't want an
          authenticator app. Hidden once 2FA is on, which already covers it. */}
      {!isLoading && !enabled && (
        <Card className="mt-4 flex flex-col gap-4">
          <label className="flex items-start justify-between gap-4">
            <span className="flex flex-col gap-1">
              <span className="font-semibold">Email code before money moves</span>
              <span className="text-sm text-muted">
                We email a 6-digit code to confirm before a withdrawal, send or bill payment. No authenticator app
                needed.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={emailStepUp}
              disabled={emailBusy}
              onChange={(e) => void toggleEmailStepUp(e.target.checked)}
              className="mt-1 size-5 accent-primary"
            />
          </label>
          {emailStepUp && offCodeAsked && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (offCode.trim().length >= 6 && !emailBusy) void toggleEmailStepUp(false);
              }}
            >
              <CodeInput label="Code from your email" value={offCode} onChange={(e) => setOffCode(e.target.value)} />
              <Button type="submit" variant="secondary" loading={emailBusy} disabled={offCode.trim().length < 6}>
                Confirm turning it off
              </Button>
            </form>
          )}
          {emailStepUp && !offCodeAsked && (
            <p className="text-sm text-muted">On. Turn off the switch to remove it (we&apos;ll ask for a code).</p>
          )}
        </Card>
      )}
    </div>
  );
}
