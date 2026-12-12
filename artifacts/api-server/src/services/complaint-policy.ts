import type { ComplaintResolution, ComplaintType } from "../agents/types.js";
import { isHumanReviewRequest } from "./human-review.js";

export const DEMO_RETURN_WINDOW_DAYS = 180;
export const ACTIVE_COMPLAINT_STATUSES = [
  "OPEN",
  "AWAITING_INFORMATION",
  "AWAITING_CONFIRMATION",
  "PENDING_REVIEW",
  "APPROVED",
] as const;

export interface ComplaintPolicyInput {
  complaintType: ComplaintType;
  requestedResolution: ComplaintResolution;
  orderStatus: string;
  orderCreatedAt: Date;
  now?: Date;
}

export interface ComplaintPolicyEvaluation {
  eligible: boolean;
  reason: string;
  demoPolicy: string;
  recommendedResolution: ComplaintResolution;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function extractOrderId(message: string): number | null {
  const match = message.match(
    /(?:\border(?:\s+number)?\s*#?\s*|#)(\d{1,8})\b/i,
  );
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function classifyComplaint(message: string): {
  complaintType: ComplaintType;
  requestedResolution: ComplaintResolution;
} | null {
  const normalized = message.toLowerCase();

  let complaintType: ComplaintType | null = null;
  if (/damag|broken|cracked|dented|arrived.*bad condition/.test(normalized)) {
    complaintType = "DAMAGED_PRODUCT";
  } else if (
    /wrong (?:product|item)|different (?:product|item)|not what i ordered/.test(
      normalized,
    )
  ) {
    complaintType = "WRONG_PRODUCT";
  } else if (
    /missing (?:item|product)|item.*missing|not (?:included|received)/.test(
      normalized,
    )
  ) {
    complaintType = "MISSING_ITEM";
  } else if (
    /delay|late delivery|not delivered|where is my order|still waiting/.test(
      normalized,
    )
  ) {
    complaintType = "DELAYED_DELIVERY";
  } else if (
    /defect|not working|doesn't work|stopped working|faulty/.test(normalized)
  ) {
    complaintType = "DEFECTIVE_PRODUCT";
  } else if (/refund/.test(normalized)) {
    complaintType = "REFUND_REQUEST";
  } else if (/replace|replacement|exchange/.test(normalized)) {
    complaintType = "REPLACEMENT_REQUEST";
  }

  if (!complaintType) return null;

  const requestedResolution: ComplaintResolution = /refund/.test(normalized)
    ? "REFUND"
    : isHumanReviewRequest(normalized)
      ? "HUMAN_REVIEW"
      : complaintType === "DELAYED_DELIVERY"
        ? "HUMAN_REVIEW"
        : complaintType === "REFUND_REQUEST"
          ? "REFUND"
          : "REPLACEMENT";

  return { complaintType, requestedResolution };
}

export function isComplaintIntent(message: string): boolean {
  if (/complaint.*status|status.*complaint|my complaints/i.test(message)) {
    return true;
  }
  if (
    extractOrderId(message) !== null &&
    /\b(?:raise|report|open|start|create)\b.*\b(?:complaint|issue)\b|\bcomplaint\b.*\border\b/i.test(
      message,
    )
  ) {
    return true;
  }
  return (
    classifyComplaint(message) !== null &&
    (extractOrderId(message) !== null ||
      /\border\b|purchase|bought|arrived|delivered|received|complaint|issue/.test(
        message.toLowerCase(),
      ))
  );
}

export function evaluateComplaintPolicy({
  complaintType,
  requestedResolution,
  orderStatus,
  orderCreatedAt,
  now = new Date(),
}: ComplaintPolicyInput): ComplaintPolicyEvaluation {
  const delivered = ["delivered", "completed"].includes(
    orderStatus.trim().toLowerCase(),
  );
  const ageInDays = Math.max(
    0,
    Math.floor((now.getTime() - orderCreatedAt.getTime()) / DAY_MS),
  );
  const demoPolicy = `Demonstration policy: delivered orders within ${DEMO_RETURN_WINDOW_DAYS} days. Order creation date is used because the current schema has no delivery timestamp.`;

  if (complaintType === "DELAYED_DELIVERY" && !delivered) {
    return {
      eligible: true,
      reason:
        ageInDays >= 3
          ? "The order has not reached Delivered status and is old enough for delivery investigation."
          : "The order is still active. A support specialist should check the latest carrier update.",
      demoPolicy,
      recommendedResolution: "HUMAN_REVIEW",
    };
  }

  if (!delivered) {
    return {
      eligible: false,
      reason:
        "This order is not marked Delivered. Product-return or replacement policies can only be evaluated after delivery.",
      demoPolicy,
      recommendedResolution: "INELIGIBLE",
    };
  }

  if (ageInDays > DEMO_RETURN_WINDOW_DAYS) {
    return {
      eligible: false,
      reason: `The order is approximately ${ageInDays} days old, which is beyond the ${DEMO_RETURN_WINDOW_DAYS}-day demonstration window.`,
      demoPolicy,
      recommendedResolution: "INELIGIBLE",
    };
  }

  if (requestedResolution === "HUMAN_REVIEW") {
    return {
      eligible: true,
      reason:
        "The request is eligible for deterministic review and should be handled by a support specialist.",
      demoPolicy,
      recommendedResolution: "HUMAN_REVIEW",
    };
  }

  return {
    eligible: true,
    reason:
      requestedResolution === "REFUND"
        ? "The delivered order is within the demonstration refund window."
        : "The delivered order is within the demonstration replacement window.",
    demoPolicy,
    recommendedResolution:
      requestedResolution === "REFUND" ? "REFUND" : "REPLACEMENT",
  };
}

export function selectReplacementResolution(input: {
  policy: ComplaintPolicyEvaluation;
  requestedResolution: ComplaintResolution;
  inStock: boolean;
  stockCount: number | null;
}): {
  resolution: ComplaintResolution;
  reason: string;
  requiresHumanReview: boolean;
} {
  if (!input.policy.eligible) {
    return {
      resolution: "INELIGIBLE",
      reason: input.policy.reason,
      requiresHumanReview: false,
    };
  }

  if (input.policy.recommendedResolution === "HUMAN_REVIEW") {
    return {
      resolution: "HUMAN_REVIEW",
      reason: input.policy.reason,
      requiresHumanReview: true,
    };
  }

  if (
    input.requestedResolution === "REPLACEMENT" &&
    (!input.inStock || (input.stockCount !== null && input.stockCount <= 0))
  ) {
    return {
      resolution: "HUMAN_REVIEW",
      reason:
        "The requested replacement is not currently in stock. A support specialist should offer a refund or another verified option.",
      requiresHumanReview: true,
    };
  }

  return {
    resolution: input.policy.recommendedResolution,
    reason: input.policy.reason,
    requiresHumanReview: false,
  };
}
