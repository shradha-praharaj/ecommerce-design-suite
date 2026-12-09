import {
  CheckCircle2,
  CircleX,
  Clock3,
  ShieldCheck,
  UserRoundCheck,
  X,
} from "lucide-react";
import type {
  DemoHumanReview,
  DemoHumanReviewStatus,
} from "@workspace/api-client-react";

type Decision = "approve" | "reject" | "cancel";

const STATUS_LABELS: Record<DemoHumanReviewStatus, string> = {
  pending: "Awaiting simulated decision",
  approved: "Demo approved",
  rejected: "Demo rejected",
  cancelled: "Demo cancelled",
};

export function DemoHumanReviewCard({
  review,
  isPending,
  onDecision,
}: {
  review: DemoHumanReview;
  isPending: boolean;
  onDecision: (review: DemoHumanReview, decision: Decision) => void;
}) {
  const statusIsPending = review.status === "pending";
  const icon =
    review.status === "approved" ? (
      <CheckCircle2 size={13} aria-hidden="true" />
    ) : review.status === "rejected" ? (
      <CircleX size={13} aria-hidden="true" />
    ) : review.status === "cancelled" ? (
      <X size={13} aria-hidden="true" />
    ) : (
      <Clock3 size={13} aria-hidden="true" />
    );
  const statusClass =
    review.status === "approved"
      ? "bg-emerald-500/20 text-emerald-100"
      : review.status === "rejected" || review.status === "cancelled"
        ? "bg-white/15 text-white"
        : "bg-amber-400/25 text-amber-50";

  return (
    <section
      className="ml-9 w-[calc(100%-2.25rem)] overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm dark:border-amber-800/60 dark:bg-neutral-900"
      aria-labelledby={`demo-review-${review.id}`}
    >
      <div className="bg-linear-to-r from-amber-600 to-orange-600 px-4 py-3 text-white">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-100">
              Demonstration only
            </p>
            <h3
              id={`demo-review-${review.id}`}
              className="mt-0.5 text-sm font-bold"
            >
              Simulated human review
            </h3>
          </div>
          <div
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusClass}`}
            role="status"
            aria-live="polite"
          >
            {icon}
            {STATUS_LABELS[review.status]}
          </div>
        </div>
      </div>

      <div className="space-y-3 p-3.5 sm:p-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30">
          <div className="flex items-start gap-2">
            <ShieldCheck
              size={16}
              className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300"
              aria-hidden="true"
            />
            <p className="text-[11px] leading-relaxed text-amber-950 dark:text-amber-100">
              No real support agent is connected. A simulated decision cannot
              submit a payment, refund, replacement, inventory, or order change.
            </p>
          </div>
        </div>

        <dl className="space-y-2 text-xs">
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
            <dt className="font-bold text-neutral-500 dark:text-neutral-400">
              Customer query
            </dt>
            <dd className="mt-1 whitespace-pre-wrap text-neutral-900 dark:text-neutral-100">
              {review.query}
            </dd>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
            <dt className="font-bold text-neutral-500 dark:text-neutral-400">
              Proposed simulated action
            </dt>
            <dd className="mt-1 text-neutral-900 dark:text-neutral-100">
              {review.proposedAction}
            </dd>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
            <dt className="font-bold text-neutral-500 dark:text-neutral-400">
              Why review was requested
            </dt>
            <dd className="mt-1 text-neutral-700 dark:text-neutral-300">
              {review.reason}
            </dd>
          </div>
        </dl>

        {statusIsPending ? (
          <div className="grid gap-2 sm:grid-cols-2" aria-busy={isPending}>
            <button
              type="button"
              disabled={isPending}
              onClick={() => onDecision(review, "approve")}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label={`Simulate approval for review ${review.id}`}
            >
              <UserRoundCheck size={14} aria-hidden="true" />
              Simulate approval
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => onDecision(review, "reject")}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label={`Simulate rejection for review ${review.id}`}
            >
              <CircleX size={14} aria-hidden="true" />
              Simulate rejection
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => onDecision(review, "cancel")}
              className="min-h-10 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-bold text-neutral-700 transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800 sm:col-span-2"
            >
              Cancel demo review
            </button>
          </div>
        ) : (
          <p className="rounded-lg bg-neutral-100 px-3 py-2 text-[11px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            This demo decision is final for {review.id}. Start a revised request
            if the query or proposed action changes.
          </p>
        )}
      </div>
    </section>
  );
}
