"use client";

import { useState } from "react";
import Link from "next/link";
import { useTwoFactorStatus } from "@/lib/twoFactor";

const DISMISS_KEY = "security-nudge-dismissed";

function readDismissed(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Urges a user with no second factor to require an emailed code before money
 * moves. Shows only when they have neither authenticator 2FA nor the email
 * opt-in. On the dashboard it is `dismissible`; at the point of a withdrawal
 * it is not, so the nudge resurfaces where the risk is real.
 */
export function SecurityNudge({ dismissible = false }: { dismissible?: boolean }) {
  const { data: status } = useTwoFactorStatus();
  const [dismissed, setDismissed] = useState(dismissible ? readDismissed : false);

  if (!status || status.enabled || status.emailStepUpEnabled || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // A browser that refuses storage just shows the nudge again next time.
    }
  };

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <p className="font-semibold">Protect your money</p>
        <p className="text-sm text-muted">
          Require a code before a withdrawal, send or bill payment — so a stolen password alone can&apos;t move your
          money.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <Link
          href="/app/two-factor"
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover"
        >
          Turn on
        </Link>
        {dismissible && (
          <button type="button" onClick={dismiss} className="text-sm text-muted hover:text-foreground">
            Not now
          </button>
        )}
      </div>
    </div>
  );
}
