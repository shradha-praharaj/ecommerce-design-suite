import { db, userAiPreferencesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { privacyGuard } from "./privacy-guard.js";
import type {
  AgentContext,
  AgentResponse,
  DemoHumanReview,
  DemoReviewDecision,
  DemoReviewStatus,
} from "./types.js";
import {
  demoReviewDecisionFromMessage,
  isHumanReviewRequest,
} from "../services/human-review.js";

const CONTROL_KEY = "ai_suggestions_enabled";

function isAffirmative(message: string): boolean {
  return /^(?:yes|yep|yeah|sure|i consent|save it|go ahead)\b/i.test(
    message.trim(),
  );
}

function extractPreference(message: string): string | null {
  if (!/\b(?:preference|remember|store)\b/i.test(message)) return null;
  const match = message.match(
    /\b(?:save|remember|store)\s+(?:my\s+)?(?:preference\s*)?(?:for\s+)?(.+?)[.!?]?$/i,
  );
  const preference = match?.[1]?.trim();
  return preference && preference.length <= 120 ? preference : null;
}

function preferenceKey(value: string): string {
  return `preference:${value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")}`;
}

function response(
  reply: string,
  options: Partial<AgentResponse> = {},
): AgentResponse {
  return {
    reply,
    products: [],
    orders: [],
    userContext: null,
    ...options,
  };
}

const RESOLUTION_LABELS = {
  REPLACEMENT: "replacement request",
  REFUND: "refund request",
  HUMAN_REVIEW: "human-review request",
  ADDITIONAL_INFORMATION: "request for additional information",
  INELIGIBLE: "ineligible request",
} as const;

function latestCustomerQuery(ctx: AgentContext): string {
  const previous = [...(ctx.history ?? [])]
    .reverse()
    .find(
      (entry) =>
        entry.role === "user" &&
        !isHumanReviewRequest(entry.content) &&
        !demoReviewDecisionFromMessage(entry.content) &&
        !/^(?:hi|hello|hey|good morning|good afternoon|good evening)[\s!.]*$/i.test(
          entry.content,
        ),
    );

  if (previous?.content.trim()) return previous.content.trim().slice(0, 2000);
  return ctx.message.trim().slice(0, 2000);
}

function humanReviewReason(ctx: AgentContext): string {
  const complaint = ctx.checkpoint?.complaint;

  if (complaint?.stage === "ineligible") {
    return "The deterministic complaint policy marked this request outside the approved demo rules.";
  }
  if (
    complaint?.recommendedResolution === "HUMAN_REVIEW" ||
    complaint?.requestedResolution === "HUMAN_REVIEW"
  ) {
    return "The policy or inventory check requires human judgment before a final decision.";
  }
  return "The customer explicitly requested human intervention or support.";
}

export class ResponsibleAIAgent {
  constructor(
    private readonly createReviewId: () => string = () =>
      `DEMO-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`,
  ) {}

  async handle(ctx: AgentContext): Promise<AgentResponse | null> {
    const message = ctx.message.trim();
    const lower = message.toLowerCase();

    if (/\b(?:turn on|enable) ai suggestions\b/.test(lower)) {
      return this.setSuggestions(ctx.userId, true);
    }

    if (
      /\b(?:turn off|disable|stop) ai suggestions\b|\bsearch manually\b/.test(
        lower,
      )
    ) {
      return this.setSuggestions(ctx.userId, false);
    }

    if (
      /\b(?:delete|remove|forget|clear)\b.*\b(?:all )?(?:saved )?(?:preferences|memory)\b/i.test(
        message,
      )
    ) {
      return this.deletePreferences(ctx.userId);
    }

    if (
      /\b(?:what|which) personal data\b.*\b(?:store|saved|keep|have)\b|\b(?:show|list) (?:my )?(?:saved )?(?:preferences|data)\b/i.test(
        message,
      )
    ) {
      return this.listPreferences(ctx.userId);
    }

    const requestedPreference = extractPreference(message);
    if (requestedPreference) {
      return response(
        `I can save **${requestedPreference}** for future recommendations. Do you consent to storing this preference?`,
        {
          followUp: ["Yes, save it", "No, don't save it"],
          explanation: {
            why: ["Preferences are stored only after your explicit consent."],
            source: "user_preferences",
          },
        },
      );
    }

    if (isAffirmative(message) && this.hasPendingConsent(ctx.history)) {
      const pendingPreference = this.getPendingPreference(ctx.history);
      if (pendingPreference) {
        return this.savePreference(ctx.userId, pendingPreference);
      }
    }

    if (
      /\b(?:screen reader|accessible description|describe this product)\b/i.test(
        message,
      )
    ) {
      return response(
        "Screen-reader description: I will describe products in a consistent text order: product name, brand, price, rating, stock status, then the key specifications. No image-only information is needed to compare the result. Reply with the product name for a product-specific description.",
        {
          accessibleDescription:
            "Product details are available as text: name, brand, price, rating, stock status, and key specifications.",
          followUp: ["Describe a product by name"],
        },
      );
    }

    const activeReview = ctx.checkpoint?.demoReview;
    const requestedDecision =
      ctx.demoReviewAction?.decision ??
      (activeReview?.status === "pending"
        ? demoReviewDecisionFromMessage(message)
        : null);

    if (requestedDecision) {
      if (!activeReview) {
        return response(
          "That demo review is no longer available. Start a new human-intervention request before making a simulated decision.",
          {
            followUp: ["Human intervention required", "Continue shopping"],
          },
        );
      }
      return this.applyDemoReviewDecision(
        ctx,
        activeReview,
        requestedDecision,
        ctx.demoReviewAction?.requestId ?? activeReview.id,
      );
    }

    if (isHumanReviewRequest(message)) {
      if (activeReview?.status === "pending") {
        return this.pendingReviewResponse(
          ctx,
          activeReview,
          "A simulated human review is already waiting for a decision. No duplicate review was created.",
        );
      }

      const requestedResolution =
        ctx.checkpoint?.complaint?.recommendedResolution ??
        ctx.checkpoint?.complaint?.requestedResolution;
      const proposedAction = requestedResolution
        ? `Review the ${RESOLUTION_LABELS[requestedResolution] ?? requestedResolution.toLowerCase()} without changing the order, inventory, or payment.`
        : "Review the customer query and proposed next step without changing any order, inventory, or payment.";
      const review: DemoHumanReview = {
        id: this.createReviewId(),
        query: latestCustomerQuery(ctx),
        proposedAction,
        reason: humanReviewReason(ctx),
        status: "pending",
        isDemo: true,
        version: 1,
        createdAt: new Date().toISOString(),
      };

      return this.pendingReviewResponse(ctx, review);
    }

    if (ctx.userId && !(await this.suggestionsEnabled(ctx.userId))) {
      return response(
        "AI suggestions are off. You are in manual search mode, so I will not personalize or recommend products until you turn suggestions back on.",
        {
          manualSearchMode: true,
          followUp: ["Turn on AI suggestions"],
        },
      );
    }

    return null;
  }

  private pendingReviewResponse(
    ctx: AgentContext,
    review: DemoHumanReview,
    prefix = "Demo human review is ready. No real support agent has been contacted.",
  ): AgentResponse {
    return response(
      `${prefix} Approval or rejection below is simulated and cannot execute a payment, refund, replacement, inventory, or order change.`,
      {
        requiresHumanReview: true,
        demoReview: review,
        checkpoint: {
          ...(ctx.checkpoint ?? { version: 1 }),
          version: (ctx.checkpoint?.version ?? 1) + 1,
          activeAgent: "demo_human_review",
          demoReview: review,
        },
        followUp: [
          "Simulate approval",
          "Simulate rejection",
          "Cancel demo review",
        ],
      },
    );
  }

  private applyDemoReviewDecision(
    ctx: AgentContext,
    review: DemoHumanReview,
    decision: DemoReviewDecision,
    requestId: string,
  ): AgentResponse {
    if (requestId !== review.id) {
      return this.pendingReviewResponse(
        ctx,
        review,
        "That demo review action is stale. The original pending review is unchanged.",
      );
    }

    const expectedStatus: DemoReviewStatus =
      decision === "approve"
        ? "approved"
        : decision === "reject"
          ? "rejected"
          : "cancelled";

    if (review.status !== "pending") {
      return response(
        review.status === expectedStatus
          ? `This demo review was already ${review.status}. No duplicate decision was recorded.`
          : `This demo review is already ${review.status}; a second decision was not applied.`,
        {
          demoReview: review,
          checkpoint: {
            ...(ctx.checkpoint ?? { version: 1 }),
            activeAgent: null,
            demoReview: review,
          },
          followUp: ["Start a revised request", "Continue shopping"],
        },
      );
    }

    const decided: DemoHumanReview = {
      ...review,
      status: expectedStatus,
      version: review.version + 1,
      decidedAt: new Date().toISOString(),
    };
    const outcome =
      expectedStatus === "approved"
        ? "The demo review was simulated as approved. No real business action was executed; this only previews what a permitted human reviewer could approve next."
        : expectedStatus === "rejected"
          ? "The demo review was simulated as rejected. No business record, payment, refund, replacement, or order was changed."
          : "The demo review was cancelled. No business record, payment, refund, replacement, or order was changed.";

    return response(outcome, {
      demoReview: decided,
      checkpoint: {
        ...(ctx.checkpoint ?? { version: 1 }),
        version: (ctx.checkpoint?.version ?? 1) + 1,
        activeAgent: null,
        demoReview: decided,
      },
      followUp:
        expectedStatus === "cancelled" || expectedStatus === "rejected"
          ? ["Revise my request", "Continue shopping"]
          : ["Show the proposed next step", "Continue shopping"],
    });
  }

  private hasPendingConsent(history: AgentContext["history"]): boolean {
    return Boolean(
      [...(history ?? [])]
        .reverse()
        .find(
          (entry) =>
            entry.role === "assistant" &&
            entry.content.includes(
              "Do you consent to storing this preference?",
            ),
        ),
    );
  }

  private getPendingPreference(
    history: AgentContext["history"],
  ): string | null {
    for (const entry of [...(history ?? [])].reverse()) {
      if (entry.role !== "user") continue;
      const preference = extractPreference(entry.content);
      if (preference) return preference;
    }
    return null;
  }

  private async savePreference(
    userId: number | null,
    value: string,
  ): Promise<AgentResponse> {
    if (!userId) {
      return response(
        "Please log in before saving preferences to your account.",
        {
          requiresLogin: true,
        },
      );
    }
    if (privacyGuard.containsPII(value)) {
      return response(
        "I cannot store personal or sensitive information as a recommendation preference. Please provide a product preference instead.",
      );
    }

    const now = new Date();
    await db
      .insert(userAiPreferencesTable)
      .values({
        userId,
        preferenceKey: preferenceKey(value),
        preferenceValue: value,
        kind: "preference",
        consentedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          userAiPreferencesTable.userId,
          userAiPreferencesTable.preferenceKey,
        ],
        set: { preferenceValue: value, consentedAt: now, updatedAt: now },
      });

    return response(`Saved your preference: **${value}**.`, {
      explanation: {
        why: ["Saved after your explicit consent."],
        source: "user_preferences",
      },
    });
  }

  private async deletePreferences(
    userId: number | null,
  ): Promise<AgentResponse> {
    if (!userId) {
      return response("Please log in to manage saved preferences.", {
        requiresLogin: true,
      });
    }
    await db
      .delete(userAiPreferencesTable)
      .where(
        and(
          eq(userAiPreferencesTable.userId, userId),
          eq(userAiPreferencesTable.kind, "preference"),
        ),
      );
    return response("Deleted all saved recommendation preferences.");
  }

  private async listPreferences(userId: number | null): Promise<AgentResponse> {
    if (!userId) {
      return response(
        "Please log in to view account-level saved preferences.",
        {
          requiresLogin: true,
        },
      );
    }
    const preferences = await db
      .select({ value: userAiPreferencesTable.preferenceValue })
      .from(userAiPreferencesTable)
      .where(
        and(
          eq(userAiPreferencesTable.userId, userId),
          eq(userAiPreferencesTable.kind, "preference"),
        ),
      );
    if (preferences.length === 0) {
      return response(
        "I do not have any consented chatbot preferences stored for you.",
      );
    }
    return response(
      `I store these consented chatbot preferences:\n${preferences.map((item) => `- ${item.value}`).join("\n")}`,
      {
        explanation: {
          why: ["Only preferences you explicitly consented to are listed."],
          source: "user_preferences",
        },
      },
    );
  }

  private async setSuggestions(
    userId: number | null,
    enabled: boolean,
  ): Promise<AgentResponse> {
    if (!userId) {
      return response(
        enabled
          ? "AI suggestions are back on for this chat session."
          : "AI suggestions are off for this chat session. You are now in manual search mode.",
        { manualSearchMode: !enabled },
      );
    }
    const now = new Date();
    await db
      .insert(userAiPreferencesTable)
      .values({
        userId,
        preferenceKey: CONTROL_KEY,
        preferenceValue: enabled ? "on" : "off",
        kind: "control",
        consentedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          userAiPreferencesTable.userId,
          userAiPreferencesTable.preferenceKey,
        ],
        set: {
          preferenceValue: enabled ? "on" : "off",
          consentedAt: now,
          updatedAt: now,
        },
      });
    return response(
      enabled
        ? "AI suggestions are back on. I will use your requests to help narrow options."
        : "AI suggestions are off. You are now in manual search mode.",
      { manualSearchMode: !enabled },
    );
  }

  private async suggestionsEnabled(userId: number): Promise<boolean> {
    const control = await db.query.userAiPreferencesTable.findFirst({
      where: and(
        eq(userAiPreferencesTable.userId, userId),
        eq(userAiPreferencesTable.preferenceKey, CONTROL_KEY),
      ),
    });
    return control?.preferenceValue !== "off";
  }
}

export const responsibleAIAgent = new ResponsibleAIAgent();
