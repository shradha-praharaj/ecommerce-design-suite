import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ResponsibleAIAgent } from "./responsible-ai-agent.js";
import type { AgentContext, DemoHumanReview } from "./types.js";

let reviewSequence = 0;

function agent(): ResponsibleAIAgent {
  return new ResponsibleAIAgent(
    () =>
      `DEMO-${(++reviewSequence).toString(16).padStart(8, "0").toUpperCase()}`,
  );
}

function context(
  message: string,
  overrides: Partial<AgentContext> = {},
): AgentContext {
  return {
    message,
    userId: 7,
    userContext: { name: "Demo User" },
    history: [],
    ...overrides,
  };
}

function pendingReview(
  overrides: Partial<DemoHumanReview> = {},
): DemoHumanReview {
  return {
    id: "DEMO-000000AA",
    query: "Please review my delivery concern.",
    proposedAction: "Review the request without changing the order.",
    reason: "Customer requested human intervention.",
    status: "pending",
    isDemo: true,
    version: 1,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("ResponsibleAIAgent demo human review", () => {
  it("recognizes intervention wording and common misspellings without claiming a real escalation", async () => {
    const response = await agent().handle(
      context("Human intervension required", {
        history: [
          {
            role: "user",
            content: "My replacement request needs another look.",
          },
        ],
      }),
    );

    assert.ok(response);
    assert.equal(response.demoReview?.status, "pending");
    assert.equal(
      response.demoReview?.query,
      "My replacement request needs another look.",
    );
    assert.match(response.reply, /No real support agent has been contacted/);
    assert.doesNotMatch(response.reply, /I have escalated/);
    assert.equal(response.checkpoint?.activeAgent, "demo_human_review");
  });

  it("reuses a pending review instead of creating a duplicate", async () => {
    const review = pendingReview();
    const response = await agent().handle(
      context("Talk to a human", {
        checkpoint: { version: 4, demoReview: review },
      }),
    );

    assert.equal(response?.demoReview?.id, review.id);
    assert.equal(response?.demoReview?.version, 1);
    assert.match(response?.reply ?? "", /No duplicate review was created/);
  });

  it("does not capture the automatic greeting as the review query", async () => {
    const response = await agent().handle(
      context("Human intervention required", {
        history: [{ role: "user", content: "hi" }],
      }),
    );

    assert.equal(response?.demoReview?.query, "Human intervention required");
  });

  it("records a policy or inventory condition as the demo review reason", async () => {
    const response = await agent().handle(
      context("Talk to a human", {
        checkpoint: {
          version: 3,
          complaint: {
            stage: "awaiting_confirmation",
            complaintType: "REPLACEMENT_REQUEST",
            requestedResolution: "HUMAN_REVIEW",
            recommendedResolution: "HUMAN_REVIEW",
          },
        },
      }),
    );

    assert.match(
      response?.demoReview?.reason ?? "",
      /policy or inventory check requires human judgment/i,
    );
  });

  it("applies a structured approval once and with an explicit demo result", async () => {
    const review = pendingReview();
    const response = await agent().handle(
      context("Simulate approval", {
        checkpoint: { version: 4, demoReview: review },
        demoReviewAction: {
          decision: "approve",
          requestId: review.id,
        },
      }),
    );

    assert.equal(response?.demoReview?.status, "approved");
    assert.equal(response?.demoReview?.version, 2);
    assert.ok(response?.demoReview?.decidedAt);
    assert.equal(response?.checkpoint?.activeAgent, null);
    assert.match(response?.reply ?? "", /No real business action was executed/);
  });

  it("rejects stale structured actions without changing the pending review", async () => {
    const review = pendingReview();
    const response = await agent().handle(
      context("Simulate approval", {
        checkpoint: { version: 4, demoReview: review },
        demoReviewAction: {
          decision: "approve",
          requestId: "DEMO-000000BB",
        },
      }),
    );

    assert.equal(response?.demoReview?.status, "pending");
    assert.deepEqual(response?.demoReview, review);
    assert.match(response?.reply ?? "", /stale/);
  });

  it("does not overwrite a completed review with a second different decision", async () => {
    const review = pendingReview({
      status: "approved",
      version: 2,
      decidedAt: new Date().toISOString(),
    });
    const response = await agent().handle(
      context("Simulate rejection", {
        checkpoint: { version: 5, demoReview: review },
        demoReviewAction: {
          decision: "reject",
          requestId: review.id,
        },
      }),
    );

    assert.equal(response?.demoReview?.status, "approved");
    assert.equal(response?.demoReview?.version, 2);
    assert.match(response?.reply ?? "", /second decision was not applied/);
  });

  it("accepts a typed approval while a review is pending", async () => {
    const review = pendingReview();
    const response = await agent().handle(
      context("Simulate rejection", {
        checkpoint: { version: 4, demoReview: review },
      }),
    );

    assert.equal(response?.demoReview?.status, "rejected");
    assert.match(response?.reply ?? "", /simulated as rejected/);
  });

  it("cancels a pending review without executing a business action", async () => {
    const review = pendingReview();
    const response = await agent().handle(
      context("Cancel demo review", {
        checkpoint: { version: 4, demoReview: review },
      }),
    );

    assert.equal(response?.demoReview?.status, "cancelled");
    assert.match(response?.reply ?? "", /No business record/);
  });

  it("returns an explicit recovery message when a decision has no review state", async () => {
    const response = await agent().handle(
      context("Simulate approval", {
        demoReviewAction: {
          decision: "approve",
          requestId: "DEMO-000000AA",
        },
      }),
    );

    assert.match(response?.reply ?? "", /no longer available/);
  });

  it("allows unrelated follow-up messages to continue through normal routing", async () => {
    const response = await agent().handle(context("Show me top picks"));
    assert.equal(response, null);
  });
});
