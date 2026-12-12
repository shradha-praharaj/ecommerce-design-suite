import type {
  Agent,
  AgentContext,
  AgentResponse,
  ComplaintResolution,
  ComplaintType,
  ComplaintWorkflow,
  ParsedIntent,
} from "./types.js";
import {
  classifyComplaint,
  evaluateComplaintPolicy,
  extractOrderId,
  selectReplacementResolution,
} from "../services/complaint-policy.js";
import {
  complaintRepository,
  type ComplaintRepository,
  type OwnedComplaintItem,
  type OwnedComplaintOrder,
} from "../services/complaint-store.js";
import { isHumanReviewRequest } from "../services/human-review.js";

function userSummary(ctx: AgentContext) {
  return ctx.userId
    ? {
        name: ctx.userContext.name,
        recentOrderCount: ctx.userContext.recentOrders?.length ?? 0,
        interests: ctx.userContext.interests,
      }
    : null;
}

function responseBase(
  ctx: AgentContext,
  reply: string,
  workflow: ComplaintWorkflow,
): AgentResponse {
  return {
    reply,
    products: [],
    orders: [],
    complaintWorkflow: workflow,
    userContext: userSummary(ctx),
  };
}

function itemSummary(item: OwnedComplaintItem) {
  return {
    orderItemId: item.orderItemId,
    productId: item.productId,
    name: item.name,
    imageUrl: item.imageUrl,
    quantity: item.quantity,
  };
}

function selectOrderItem(
  order: OwnedComplaintOrder,
  message: string,
  requestedItemId?: number,
): OwnedComplaintItem | null {
  if (requestedItemId) {
    return (
      order.items.find((item) => item.orderItemId === requestedItemId) ?? null
    );
  }
  if (order.items.length === 1) return order.items[0];

  const normalized = message.toLowerCase();
  const scored = order.items
    .map((item) => {
      const words = item.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 3);
      const score = words.reduce(
        (total, word) => total + (normalized.includes(word) ? 1 : 0),
        0,
      );
      return { item, score };
    })
    .sort((left, right) => right.score - left.score);

  return scored[0]?.score > 0 ? scored[0].item : null;
}

function isConfirmation(message: string): boolean {
  return /^(?:yes|yeah|yep|confirm|proceed|submit|create|continue|ok|okay)(?:\b|[\s.!])/i.test(
    message.trim(),
  );
}

function isCancellation(message: string): boolean {
  return /^(?:cancel|no|nope|stop|never mind)(?:\b|[\s.!])/i.test(
    message.trim(),
  );
}

function isHumanEscalation(message: string): boolean {
  return isHumanReviewRequest(message);
}

export class ComplaintResolutionAgent implements Agent {
  name = "ComplaintResolutionAgent";

  constructor(
    private readonly repository: ComplaintRepository = complaintRepository,
  ) {}

  async execute(
    ctx: AgentContext,
    _parsed: ParsedIntent,
  ): Promise<AgentResponse> {
    if (!ctx.userId) {
      return {
        ...responseBase(
          ctx,
          "Please log in before reporting an order issue. I can then verify the order belongs to your account without exposing anyone else’s purchase details.",
          {
            stage: "analysis",
            currentStep: 1,
          },
        ),
        requiresLogin: true,
        followUp: ["Log in", "Continue shopping"],
      };
    }

    if (
      /complaint.*status|status.*complaint|my complaints/i.test(ctx.message)
    ) {
      try {
        const complaints = await this.repository.list(ctx.userId);
        const latest = complaints[0];
        return {
          ...responseBase(
            ctx,
            latest
              ? `${latest.reference} is currently ${latest.status.replaceAll("_", " ").toLowerCase()}.`
              : "There are no complaint requests for this account yet.",
            latest
              ? {
                  stage: "created",
                  currentStep: 8,
                  orderId: latest.orderId,
                  reference: latest.reference,
                  status: latest.status,
                }
              : {
                  stage: "analysis",
                  currentStep: 1,
                },
          ),
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: null,
          },
          followUp: ["Report an order issue", "Show my recent orders"],
        };
      } catch (error) {
        console.error(
          "[ComplaintResolutionAgent] Could not load status:",
          error,
        );
        return {
          ...responseBase(
            ctx,
            "I could not load complaint status right now. No request was changed. Please retry.",
            {
              stage: "verification",
              currentStep: 2,
              recommendation: {
                resolution: "HUMAN_REVIEW",
                reason: "Complaint status storage is currently unavailable.",
                requiresHumanReview: true,
              },
            },
          ),
          requiresHumanReview: true,
          followUp: ["Retry complaint status"],
        };
      }
    }

    const existing = ctx.checkpoint?.complaint;
    if (isCancellation(ctx.message) && existing) {
      return {
        ...responseBase(
          ctx,
          "The complaint request was cancelled. No complaint record or payment change was created.",
          {
            stage: "cancelled",
            currentStep: 8,
            complaintType: existing.complaintType,
            orderId: existing.orderId,
            status: "CANCELLED",
          },
        ),
        checkpoint: {
          version: (ctx.checkpoint?.version ?? 1) + 1,
          activeAgent: null,
        },
        followUp: ["Show my recent orders", "Continue shopping"],
      };
    }

    const classification = classifyComplaint(ctx.message);
    const complaintType =
      existing?.complaintType ?? classification?.complaintType;
    const requestedResolution =
      (isHumanEscalation(ctx.message) ? "HUMAN_REVIEW" : undefined) ??
      existing?.requestedResolution ??
      classification?.requestedResolution;
    const mentionedOrderId = extractOrderId(ctx.message);
    const orderId = mentionedOrderId ?? existing?.orderId;
    const orderChanged =
      mentionedOrderId !== null &&
      existing?.orderId !== undefined &&
      mentionedOrderId !== existing.orderId;
    const description =
      existing?.complaintType && existing.description
        ? existing.description
        : ctx.message.trim();

    if (!complaintType || !requestedResolution) {
      return {
        ...responseBase(
          ctx,
          orderId
            ? `I opened a complaint flow for Order #${orderId}. What happened: damaged, wrong item, missing item, delayed delivery, or defective product?`
            : "I can help with a damaged, wrong, missing, delayed, or defective item. Tell me what happened and include the order number.",
          {
            stage: "analysis",
            currentStep: 1,
            orderId: orderId ?? undefined,
          },
        ),
        checkpoint: {
          ...(ctx.checkpoint ?? { version: 1 }),
          activeAgent: "complaint_resolution",
          complaint: {
            stage: orderId ? "awaiting_issue" : "awaiting_order",
            orderId: orderId ?? undefined,
          },
        },
        followUp: [
          "My item arrived damaged",
          "I received the wrong item",
          "An item is missing",
          "Delivery is delayed",
        ],
      };
    }

    if (!orderId) {
      let recentOrders: Array<{ id: number; status: string }> = [];
      try {
        recentOrders = await this.repository.listRecentOrders(ctx.userId);
      } catch (error) {
        console.error(
          "[ComplaintResolutionAgent] Could not load owned orders:",
          error,
        );
      }

      return {
        ...responseBase(
          ctx,
          recentOrders.length > 0
            ? "I identified the issue. Which order number does it relate to? For your privacy, I can only verify orders owned by your signed-in account."
            : "I identified the issue. Please include the order number so I can verify ownership before checking the policy.",
          {
            stage: "verification",
            currentStep: 2,
            complaintType,
            recommendation: {
              resolution: "ADDITIONAL_INFORMATION",
              reason: "An order number is required before order verification.",
              requiresHumanReview: false,
            },
          },
        ),
        checkpoint: {
          ...(ctx.checkpoint ?? { version: 1 }),
          activeAgent: "complaint_resolution",
          complaint: {
            stage: "awaiting_order",
            complaintType,
            description,
            requestedResolution,
          },
        },
        followUp: recentOrders.map((order) => `Order #${order.id}`),
      };
    }

    try {
      const order = await this.repository.findOwnedOrder(ctx.userId, orderId);
      if (!order) {
        return {
          ...responseBase(
            ctx,
            `I could not verify Order #${orderId} for your signed-in account. Check the number and try again; I will not reveal whether an unowned order exists.`,
            {
              stage: "verification",
              currentStep: 2,
              complaintType,
              orderId,
              recommendation: {
                resolution: "ADDITIONAL_INFORMATION",
                reason: "The order could not be verified for this customer.",
                requiresHumanReview: false,
              },
            },
          ),
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: "complaint_resolution",
            complaint: {
              stage: "awaiting_order",
              complaintType,
              description,
              requestedResolution,
            },
          },
          followUp: ["Show my recent orders"],
        };
      }

      const item = selectOrderItem(
        order,
        ctx.message,
        orderChanged ? undefined : existing?.orderItemId,
      );
      if (!item) {
        return {
          ...responseBase(
            ctx,
            `Order #${orderId} contains more than one item. Which product has the issue?`,
            {
              stage: "verification",
              currentStep: 3,
              complaintType,
              orderId,
              recommendation: {
                resolution: "ADDITIONAL_INFORMATION",
                reason:
                  "Select the exact order item before evaluating the policy.",
                requiresHumanReview: false,
              },
            },
          ),
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: "complaint_resolution",
            complaint: {
              stage: "awaiting_item",
              complaintType,
              description,
              requestedResolution,
              orderId,
            },
          },
          followUp: order.items.map((orderItem) => orderItem.name),
        };
      }

      const policy = evaluateComplaintPolicy({
        complaintType,
        requestedResolution,
        orderStatus: order.status,
        orderCreatedAt: order.createdAt,
      });
      const recommendation = selectReplacementResolution({
        policy,
        requestedResolution,
        inStock: item.inStock,
        stockCount: item.stockCount,
      });

      const workflow: ComplaintWorkflow = {
        stage: policy.eligible ? "confirmation" : "ineligible",
        currentStep: policy.eligible ? 7 : 6,
        complaintType,
        orderId,
        item: itemSummary(item),
        eligibility: {
          eligible: policy.eligible,
          reason: policy.reason,
          demoPolicy: policy.demoPolicy,
        },
        inventory:
          requestedResolution === "REPLACEMENT"
            ? {
                available:
                  item.inStock &&
                  (item.stockCount === null || item.stockCount > 0),
                stockCount: item.stockCount,
              }
            : undefined,
        recommendation: {
          resolution: recommendation.resolution,
          reason: recommendation.reason,
          requiresHumanReview: recommendation.requiresHumanReview,
        },
      };

      if (!policy.eligible) {
        return {
          ...responseBase(
            ctx,
            `I verified Order #${orderId}, but the demonstration policy does not make this request eligible. No request or payment change was created.`,
            workflow,
          ),
          requiresHumanReview: true,
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: null,
            complaint: {
              stage: "ineligible",
              complaintType,
              description,
              requestedResolution,
              orderId,
              orderItemId: item.orderItemId,
              recommendedResolution: recommendation.resolution,
            },
          },
          followUp: ["Talk to human support", "Show my recent orders"],
        };
      }

      if (isConfirmation(ctx.message) && existing) {
        const persisted = await this.repository.create({
          userId: ctx.userId,
          orderId,
          orderItemId: item.orderItemId,
          complaintType,
          description,
          requestedResolution,
          recommendedResolution: recommendation.resolution,
          policy,
          confirmed: true,
          requiresHumanReview: recommendation.requiresHumanReview,
        });
        const status = persisted.complaint.status;

        return {
          ...responseBase(
            ctx,
            persisted.duplicate
              ? `An active request already exists: ${persisted.complaint.reference}. I did not create a duplicate.`
              : `Your complaint request ${persisted.complaint.reference} was created successfully. No refund or payment transaction was executed.`,
            {
              ...workflow,
              stage: "created",
              currentStep: 8,
              reference: persisted.complaint.reference,
              status,
            },
          ),
          requiresHumanReview: recommendation.requiresHumanReview,
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: null,
            complaint: {
              stage: "created",
              complaintType,
              description,
              requestedResolution,
              recommendedResolution: recommendation.resolution,
              orderId,
              orderItemId: item.orderItemId,
            },
          },
          followUp: ["Show my complaint status", "Continue shopping"],
        };
      }

      return {
        ...responseBase(
          ctx,
          recommendation.requiresHumanReview
            ? "I verified the complaint, applied the demonstration policy, and checked inventory. Human review is recommended before any action is taken."
            : "I verified the complaint, applied the demonstration policy, and checked current inventory. Review the recommendation below before confirming.",
          workflow,
        ),
        requiresHumanReview: recommendation.requiresHumanReview,
        checkpoint: {
          ...(ctx.checkpoint ?? { version: 1 }),
          activeAgent: "complaint_resolution",
          complaint: {
            stage: "awaiting_confirmation",
            complaintType,
            description,
            requestedResolution,
            recommendedResolution: recommendation.resolution,
            orderId,
            orderItemId: item.orderItemId,
          },
        },
        followUp: [
          recommendation.requiresHumanReview
            ? "Confirm human support request"
            : `Confirm ${recommendation.resolution.toLowerCase()} request`,
          "Cancel request",
        ],
      };
    } catch (error) {
      console.error(
        "[ComplaintResolutionAgent] Complaint workflow failed:",
        error,
      );
      return {
        ...responseBase(
          ctx,
          "I could not complete the ownership, policy, or inventory check. I did not create a complaint or change any payment. Please retry in a moment.",
          {
            stage: "verification",
            currentStep: 2,
            complaintType,
            orderId,
            recommendation: {
              resolution: "HUMAN_REVIEW",
              reason:
                "A verification service failure requires human assistance.",
              requiresHumanReview: true,
            },
          },
        ),
        requiresHumanReview: true,
        followUp: ["Retry verification", "Talk to human support"],
      };
    }
  }
}

export const complaintResolutionAgent = new ComplaintResolutionAgent();
