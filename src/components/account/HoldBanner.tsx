"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface HoldStatus {
  onHold: boolean;
  since: string | null;
  message: string | null;
}

const SUPPORT_EMAIL = "support@zemfi.ng";

async function fetchHold(): Promise<HoldStatus | null> {
  const res = await api.get<{ data?: HoldStatus }>("/user/hold");
  return res.data ?? null;
}

/**
 * Shown on every signed-in page while compliance holds the account: money
 * movements are refused until it is released, so the user should hear it here
 * first, not from a failed withdrawal. Says nothing about why. Shows nothing
 * when the status cannot be read.
 */
export function HoldBanner() {
  const { data } = useQuery({
    queryKey: ["account-hold"],
    queryFn: () => fetchHold().catch(() => null),
    staleTime: 5 * 60 * 1000,
  });
  if (!data?.onHold) return null;
  return (
    <div role="alert" className="mb-4 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
      <p className="font-semibold">Your account is on hold</p>
      <p className="mt-1">
        Sending, withdrawing and other money movements are paused for now. Please contact support at{" "}
        <a className="font-medium text-primary" href={`mailto:${SUPPORT_EMAIL}?subject=My%20account%20is%20on%20hold`}>
          {SUPPORT_EMAIL}
        </a>
        .
      </p>
    </div>
  );
}
