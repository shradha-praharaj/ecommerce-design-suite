import {
  AlertTriangle,
  Check,
  CircleCheck,
  Clock3,
  PackageCheck,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { ComplaintWorkflow } from "@workspace/api-client-react";

const STEPS = [
  "Complaint identified",
  "Order verification",
  "Product verified",
  "Policy evaluated",
  "Inventory checked",
  "Resolution recommended",
  "Customer confirmation",
  "Request created",
];

const LABELS: Record<string, string> = {
  DAMAGED_PRODUCT: "Damaged product",
  WRONG_PRODUCT: "Wrong product",
  MISSING_ITEM: "Missing item",
  DELAYED_DELIVERY: "Delayed delivery",
  DEFECTIVE_PRODUCT: "Defective product",
  REFUND_REQUEST: "Refund request",
  REPLACEMENT_REQUEST: "Replacement request",
  REPLACEMENT: "Replacement request",
  REFUND: "Refund request",
  HUMAN_REVIEW: "Human review",
  ADDITIONAL_INFORMATION: "More information needed",
  INELIGIBLE: "Ineligible",
};

export function ComplaintWorkflowCard({
  workflow,
  onRequestHumanReview,
}: {
  workflow: ComplaintWorkflow;
  onRequestHumanReview?: () => void;
}) {
  const cancelled = workflow.stage === "cancelled";
  const created = workflow.stage === "created";
  const ineligible =
    workflow.stage === "ineligible" ||
    workflow.recommendation?.resolution === "INELIGIBLE";
  const needsHumanReview =
    ineligible ||
    workflow.recommendation?.requiresHumanReview ||
    workflow.recommendation?.resolution === "HUMAN_REVIEW";

  return (
    <section
      className="ml-9 w-[calc(100%-2.25rem)] overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-sm dark:border-violet-800/60 dark:bg-neutral-900"
      aria-labelledby="complaint-workflow-title"
    >
      <div className="bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-100">
              Post-purchase support
            </p>
            <h3
              id="complaint-workflow-title"
              className="mt-0.5 text-sm font-bold"
            >
              Complaint resolution
            </h3>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${
              created
                ? "bg-emerald-500/25 text-emerald-50"
                : cancelled
                  ? "bg-white/15 text-white"
                  : ineligible
                    ? "bg-rose-500/25 text-rose-50"
                    : "bg-amber-400/25 text-amber-50"
            }`}
          >
            {created ? (
              <CircleCheck size={12} aria-hidden="true" />
            ) : cancelled || ineligible ? (
              <XCircle size={12} aria-hidden="true" />
            ) : (
              <Clock3 size={12} aria-hidden="true" />
            )}
            {created
              ? (workflow.status?.replaceAll("_", " ") ?? "Created")
              : cancelled
                ? "Cancelled"
                : ineligible
                  ? "Policy review"
                  : "Awaiting action"}
          </div>
        </div>
        <progress
          className="mt-3 h-2 w-full accent-emerald-400"
          max={STEPS.length}
          value={Math.min(STEPS.length, workflow.currentStep)}
          aria-label={`Complaint resolution progress, step ${workflow.currentStep} of ${STEPS.length}`}
        />
      </div>

      <div className="space-y-3 p-3.5 sm:p-4">
        <ol className="grid grid-cols-4 gap-2" aria-label="Resolution steps">
          {STEPS.map((step, index) => {
            const stepNumber = index + 1;
            const complete =
              stepNumber < workflow.currentStep ||
              (created && stepNumber === workflow.currentStep);
            const current = stepNumber === workflow.currentStep && !created;
            return (
              <li
                key={step}
                className={`rounded-xl border px-2 py-2 text-center ${
                  complete
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                    : current
                      ? "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-700 dark:bg-violet-950/30 dark:text-violet-200"
                      : "border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-400"
                }`}
              >
                <span className="mx-auto mb-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] font-bold shadow-sm dark:bg-neutral-900">
                  {complete ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    stepNumber
                  )}
                </span>
                <span className="block text-[9px] font-semibold leading-tight">
                  {step}
                </span>
              </li>
            );
          })}
        </ol>

        <div className="grid gap-2 sm:grid-cols-2">
          {workflow.complaintType && (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                <AlertTriangle size={13} aria-hidden="true" />
                Complaint
              </div>
              <p className="mt-1 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {LABELS[workflow.complaintType] ?? workflow.complaintType}
              </p>
            </div>
          )}
          {workflow.item && (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                <PackageCheck size={13} aria-hidden="true" />
                Verified item
              </div>
              <p className="mt-1 line-clamp-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {workflow.item.name}
              </p>
            </div>
          )}
        </div>

        {workflow.eligibility && (
          <div
            className={`rounded-xl border p-3 ${
              workflow.eligibility.eligible
                ? "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30"
                : "border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30"
            }`}
          >
            <div className="flex items-start gap-2">
              <ShieldCheck
                size={16}
                className={
                  workflow.eligibility.eligible
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                  {workflow.eligibility.eligible
                    ? "Demonstration policy: eligible"
                    : "Demonstration policy: not eligible"}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {workflow.eligibility.reason}
                </p>
              </div>
            </div>
          </div>
        )}

        {workflow.inventory && (
          <p className="rounded-lg bg-neutral-50 px-3 py-2 text-[11px] text-neutral-600 dark:bg-neutral-950 dark:text-neutral-300">
            <strong>Inventory:</strong>{" "}
            {workflow.inventory.available
              ? workflow.inventory.stockCount === null
                ? "Replacement currently available."
                : `${workflow.inventory.stockCount} replacement unit${workflow.inventory.stockCount === 1 ? "" : "s"} available.`
              : "Replacement unavailable; human support is recommended."}
          </p>
        )}

        {workflow.recommendation && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/30">
            <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
              Recommended resolution
            </p>
            <p className="mt-1 text-sm font-bold text-neutral-900 dark:text-white">
              {LABELS[workflow.recommendation.resolution] ??
                workflow.recommendation.resolution}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300">
              {workflow.recommendation.reason}
            </p>
          </div>
        )}

        {needsHumanReview && !created && !cancelled && (
          <div
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"
            role="status"
          >
            <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
              Human intervention is required
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
              Human review is required for this policy or inventory exception.
              It can be reviewed through the simulated demo approval flow.
            </p>
            {onRequestHumanReview && (
              <button
                type="button"
                onClick={onRequestHumanReview}
                className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
              >
                Request demo human review
              </button>
            )}
          </div>
        )}

        {created && workflow.reference && (
          <div
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center dark:border-emerald-900 dark:bg-emerald-950/30"
            role="status"
          >
            <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              Complaint reference
            </p>
            <p className="mt-1 font-mono text-sm font-extrabold text-emerald-900 dark:text-emerald-100">
              {workflow.reference}
            </p>
          </div>
        )}

        {workflow.eligibility?.demoPolicy && (
          <details className="rounded-lg border border-neutral-200 px-3 py-2 text-[10px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            <summary className="cursor-pointer font-semibold">
              How this demonstration decision was made
            </summary>
            <p className="mt-2 leading-relaxed">
              {workflow.eligibility.demoPolicy}
            </p>
          </details>
        )}
      </div>
    </section>
  );
}
