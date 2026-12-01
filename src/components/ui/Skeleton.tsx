/**
 * A pulsing placeholder in the shape of content that is still loading, so the
 * page holds its layout instead of showing a dash or a lone spinner. Pass the
 * size and shape through className. With a label it announces itself to
 * screen readers; without one it is decorative.
 */
export function Skeleton({ className = "h-4 w-full", label }: { className?: string; label?: string }) {
  return (
    <span
      className={`block animate-pulse rounded-xl bg-border ${className}`}
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

/** Placeholder rows for a list that is loading: an icon, two lines, a value. */
export function SkeletonRows({ count = 5, label = "Loading" }: { count?: number; label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="divide-y divide-border/70 overflow-hidden rounded-3xl border border-border/70 bg-surface shadow-card"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5 sm:px-5">
          <Skeleton className="size-11 shrink-0 rounded-2xl" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}
