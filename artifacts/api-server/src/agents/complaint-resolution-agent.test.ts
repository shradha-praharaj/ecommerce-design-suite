import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AgentContext, ComplaintStatus } from "./types.js";
import { ComplaintResolutionAgent } from "./complaint-resolution-agent.js";
import { isComplaintIntent } from "../services/complaint-policy.js";
import type {
  ComplaintRepository,
  OwnedComplaintOrder,
  StoredComplaint,
} from "../services/complaint-store.js";

function ownedOrder(
  overrides: Partial<OwnedComplaintOrder> = {},
): OwnedComplaintOrder {
  return {
    id: 32,
    status: "Delivered",
    createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
    items: [
      {
        orderItemId: 401,
        productId: 99,
        quantity: 1,
        name: "ShopNow Pro Laptop",
        imageUrl: null,
        inStock: true,
        stockCount: 4,
      },
    ],
    ...overrides,
  };
}

function storedComplaint(
  status: ComplaintStatus = "PENDING_REVIEW",
): StoredComplaint {
  return {
    id: 7,
    reference: "CMP-2026-TEST0001",
    userId: 5,
    orderId: 32,
    orderItemId: 401,
    complaintType: "DAMAGED_PRODUCT",
    description: "The laptop arrived damaged.",
    requestedResolution: "REPLACEMENT",
    recommendedResolution: "REPLACEMENT",
    status,
    policyEvaluation: { eligible: true },
    resolutionDetails: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    resolvedAt: null,
  };
}

function repository(
  overrides: Partial<ComplaintRepository> = {},
): ComplaintRepository {
  return {
    listRecentOrders: async () => [{ id: 32, status: "Delivered" }],
    findOwnedOrder: async () => ownedOrder(),
    create: async () => ({
      complaint: storedComplaint(),
      duplicate: false,
    }),
    list: async () => [],
    get: async () => null,
    confirm: async () => storedComplaint(),
    cancel: async () => storedComplaint("CANCELLED"),
    ...overrides,
  };
}

function context(
  message: string,
  overrides: Partial<AgentContext> = {},
): AgentContext {
  return {
    message,
    userId: 5,
    userContext: { name: "Tester" },
    history: [],
    ...overrides,
  };
}

describe("ComplaintResolutionAgent deterministic workflow", () => {
  it("requires authentication before verifying order data", async () => {
    const agent = new ComplaintResolutionAgent(repository());
    const response = await agent.execute(
      context("Order #32 arrived damaged", { userId: null, userContext: {} }),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(response.requiresLogin, true);
    assert.strictEqual(response.complaintWorkflow?.stage, "analysis");
  });

  it("asks for a missing order ID without inventing one", async () => {
    const agent = new ComplaintResolutionAgent(repository());
    const response = await agent.execute(
      context("My laptop arrived damaged and I want a replacement"),
      { intent: "complaint_resolution" },
    );

    assert.match(response.reply, /order number/i);
    assert.strictEqual(response.checkpoint?.complaint?.stage, "awaiting_order");
    assert.strictEqual(response.checkpoint?.complaint?.orderId, undefined);
  });

  it("starts a complaint from an order card without guessing the issue", async () => {
    const message = "Raise a complaint for Order #2";

    assert.strictEqual(isComplaintIntent(message), true);

    const response = await new ComplaintResolutionAgent(repository()).execute(
      context(message),
      { intent: "complaint_resolution" },
    );

    assert.match(response.reply, /complaint flow for Order #2/i);
    assert.strictEqual(response.checkpoint?.complaint?.stage, "awaiting_issue");
    assert.strictEqual(response.checkpoint?.complaint?.orderId, 2);
    assert.strictEqual(response.checkpoint?.complaint?.complaintType, undefined);
    assert.strictEqual(response.checkpoint?.complaint?.orderItemId, undefined);
  });

  it("does not distinguish an unowned order from a missing order", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({ findOwnedOrder: async () => null }),
    );
    const response = await agent.execute(
      context("My order #900 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.match(response.reply, /could not verify Order #900/i);
    assert.ok(!response.reply.includes("belongs to another"));
    assert.strictEqual(response.checkpoint?.complaint?.stage, "awaiting_order");
  });

  it("rejects a replacement before delivery", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({
        findOwnedOrder: async () => ownedOrder({ status: "Shipped" }),
      }),
    );
    const response = await agent.execute(
      context("Order #32 is defective. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(response.complaintWorkflow?.stage, "ineligible");
    assert.strictEqual(
      response.complaintWorkflow?.eligibility?.eligible,
      false,
    );
  });

  it("recommends an eligible replacement using verified stock", async () => {
    const agent = new ComplaintResolutionAgent(repository());
    const response = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(response.complaintWorkflow?.stage, "confirmation");
    assert.strictEqual(
      response.complaintWorkflow?.recommendation?.resolution,
      "REPLACEMENT",
    );
    assert.strictEqual(response.complaintWorkflow?.inventory?.available, true);
  });

  it("clears the cached item when the customer switches to a different order", async () => {
    const requestedOrderIds: number[] = [];
    const newOrder = ownedOrder({
      id: 2,
      items: [
        {
          orderItemId: 501,
          productId: 101,
          quantity: 1,
          name: "ShopNow Phone",
          imageUrl: null,
          inStock: true,
          stockCount: 3,
        },
        {
          orderItemId: 502,
          productId: 102,
          quantity: 1,
          name: "ShopNow Headphones",
          imageUrl: null,
          inStock: true,
          stockCount: 3,
        },
      ],
    });
    const agent = new ComplaintResolutionAgent(
      repository({
        findOwnedOrder: async (_userId, orderId) => {
          requestedOrderIds.push(orderId);
          return newOrder;
        },
      }),
    );
    const response = await agent.execute(
      context("Order #2", {
        checkpoint: {
          version: 2,
          activeAgent: "complaint_resolution",
          complaint: {
            stage: "awaiting_confirmation",
            complaintType: "DAMAGED_PRODUCT",
            description: "The product arrived damaged.",
            requestedResolution: "REPLACEMENT",
            recommendedResolution: "REPLACEMENT",
            orderId: 32,
            orderItemId: 401,
          },
        },
      }),
      { intent: "complaint_resolution" },
    );

    assert.deepStrictEqual(requestedOrderIds, [2]);
    assert.match(response.reply, /which product has the issue/i);
    assert.strictEqual(response.checkpoint?.complaint?.orderId, 2);
    assert.strictEqual(response.checkpoint?.complaint?.orderItemId, undefined);
    assert.deepStrictEqual(response.followUp, [
      "ShopNow Phone",
      "ShopNow Headphones",
    ]);
  });

  it("rejects requests beyond the demonstration return window", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({
        findOwnedOrder: async () =>
          ownedOrder({
            createdAt: new Date(Date.now() - 200 * 24 * 60 * 60 * 1000),
          }),
      }),
    );
    const response = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(response.complaintWorkflow?.stage, "ineligible");
    assert.match(
      response.complaintWorkflow?.eligibility?.reason ?? "",
      /180-day demonstration window/,
    );
  });

  it("routes an out-of-stock replacement to human review", async () => {
    const order = ownedOrder();
    order.items[0].inStock = false;
    order.items[0].stockCount = 0;
    const agent = new ComplaintResolutionAgent(
      repository({ findOwnedOrder: async () => order }),
    );
    const response = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(
      response.complaintWorkflow?.recommendation?.resolution,
      "HUMAN_REVIEW",
    );
    assert.strictEqual(response.requiresHumanReview, true);
  });

  it("creates one auditable request only after confirmation", async () => {
    let createCount = 0;
    const agent = new ComplaintResolutionAgent(
      repository({
        create: async () => {
          createCount += 1;
          return { complaint: storedComplaint(), duplicate: false };
        },
      }),
    );
    const proposal = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );
    assert.strictEqual(createCount, 0);

    const confirmed = await agent.execute(
      context("Confirm replacement request", {
        checkpoint: proposal.checkpoint,
      }),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(createCount, 1);
    assert.strictEqual(confirmed.complaintWorkflow?.stage, "created");
    assert.strictEqual(
      confirmed.complaintWorkflow?.reference,
      "CMP-2026-TEST0001",
    );
  });

  it("returns an existing request without creating a duplicate", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({
        create: async () => ({
          complaint: storedComplaint("PENDING_REVIEW"),
          duplicate: true,
        }),
      }),
    );
    const proposal = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );
    const confirmed = await agent.execute(
      context("Confirm replacement request", {
        checkpoint: proposal.checkpoint,
      }),
      { intent: "complaint_resolution" },
    );

    assert.match(confirmed.reply, /did not create a duplicate/i);
    assert.strictEqual(
      confirmed.complaintWorkflow?.reference,
      "CMP-2026-TEST0001",
    );
  });

  it("cancels an unconfirmed workflow without writing a complaint", async () => {
    let createCount = 0;
    const agent = new ComplaintResolutionAgent(
      repository({
        create: async () => {
          createCount += 1;
          return { complaint: storedComplaint(), duplicate: false };
        },
      }),
    );
    const proposal = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );
    const cancelled = await agent.execute(
      context("Cancel request", { checkpoint: proposal.checkpoint }),
      { intent: "complaint_resolution" },
    );

    assert.strictEqual(createCount, 0);
    assert.strictEqual(cancelled.complaintWorkflow?.stage, "cancelled");
  });

  it("fails safely when verification storage is unavailable", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({
        findOwnedOrder: async () => {
          throw new Error("database unavailable");
        },
      }),
    );
    const response = await agent.execute(
      context("Order #32 arrived damaged. I want a replacement."),
      { intent: "complaint_resolution" },
    );

    assert.match(response.reply, /did not create a complaint/i);
    assert.strictEqual(response.requiresHumanReview, true);
  });

  it("retrieves owned complaint status", async () => {
    const agent = new ComplaintResolutionAgent(
      repository({ list: async () => [storedComplaint()] }),
    );
    const response = await agent.execute(context("Show my complaint status"), {
      intent: "complaint_resolution",
    });

    assert.match(response.reply, /CMP-2026-TEST0001/);
    assert.strictEqual(response.complaintWorkflow?.status, "PENDING_REVIEW");
  });
});
