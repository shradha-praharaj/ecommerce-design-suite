import type {
  DemoHumanReview,
  DemoReviewDecision,
  DemoReviewStatus,
} from "../agents/types.js";

const REVIEW_ID_PATTERN = /^DEMO-[A-Z0-9]{8}$/;
const VALID_STATUSES = new Set<DemoReviewStatus>([
  "pending",
  "approved",
  "rejected",
  "cancelled",
]);
const VALID_DECISIONS = new Set<DemoReviewDecision>([
  "approve",
  "reject",
  "cancel",
]);

export function isHumanReviewRequest(message: string): boolean {
  return /\b(?:human\s+(?:interven(?:tion|sion)s?|review|assistance|agent|support)|speak\s+to\s+(?:a\s+)?human|talk\s+to\s+(?:a\s+)?human|contact\s+support|escalat(?:e|ion|ed)|checkout\s+looks\s+wrong)\b/i.test(
    message,
  );
}

export function demoReviewDecisionFromMessage(
  message: string,
): DemoReviewDecision | null {
  const normalized = message.trim().toLowerCase();
  if (
    /^(?:simulate(?:d)?\s+)?(?:approve|approval)(?:\s+review|\s+request|\s+for\s+demo)?[.!]?$/i.test(
      normalized,
    )
  ) {
    return "approve";
  }
  if (
    /^(?:simulate(?:d)?\s+)?(?:reject|rejection)(?:\s+review|\s+request)?[.!]?$/i.test(
      normalized,
    )
  ) {
    return "reject";
  }
  if (
    /^(?:cancel|close)(?:\s+(?:demo\s+)?review|\s+request)?[.!]?$/i.test(
      normalized,
    )
  ) {
    return "cancel";
  }
  return null;
}

export function parseDemoReviewDecision(
  value: unknown,
): DemoReviewDecision | null {
  return typeof value === "string" &&
    VALID_DECISIONS.has(value as DemoReviewDecision)
    ? (value as DemoReviewDecision)
    : null;
}

export function parseDemoHumanReview(value: unknown): DemoHumanReview | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const review = value as Record<string, unknown>;
  if (
    typeof review.id !== "string" ||
    !REVIEW_ID_PATTERN.test(review.id) ||
    typeof review.query !== "string" ||
    review.query.length === 0 ||
    review.query.length > 2000 ||
    typeof review.proposedAction !== "string" ||
    review.proposedAction.length === 0 ||
    review.proposedAction.length > 500 ||
    typeof review.reason !== "string" ||
    review.reason.length === 0 ||
    review.reason.length > 500 ||
    typeof review.status !== "string" ||
    !VALID_STATUSES.has(review.status as DemoReviewStatus) ||
    review.isDemo !== true ||
    typeof review.version !== "number" ||
    !Number.isInteger(review.version) ||
    review.version < 1 ||
    typeof review.createdAt !== "string" ||
    Number.isNaN(Date.parse(review.createdAt)) ||
    (review.decidedAt !== undefined &&
      (typeof review.decidedAt !== "string" ||
        Number.isNaN(Date.parse(review.decidedAt))))
  ) {
    return null;
  }

  return {
    id: review.id,
    query: review.query,
    proposedAction: review.proposedAction,
    reason: review.reason,
    status: review.status as DemoReviewStatus,
    isDemo: true,
    version: review.version,
    createdAt: review.createdAt,
    ...(typeof review.decidedAt === "string"
      ? { decidedAt: review.decidedAt }
      : {}),
  };
}
