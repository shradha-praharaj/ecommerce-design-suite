import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEMO_DELIVERY_DELAY_MINUTES,
  isDemoDeliveryDue,
} from "./demo-delivery.js";

describe("demo delivery boundary", () => {
  const createdAt = new Date("2026-01-01T12:00:00.000Z");

  it("keeps a processing order in transit during the demo window", () => {
    const beforeBoundary = new Date(
      createdAt.getTime() + DEMO_DELIVERY_DELAY_MINUTES * 60_000 - 1,
    );
    assert.equal(
      isDemoDeliveryDue("Processing", createdAt, beforeBoundary),
      false,
    );
  });

  it("marks processing orders due at the seven-minute demo boundary", () => {
    const atBoundary = new Date(
      createdAt.getTime() + DEMO_DELIVERY_DELAY_MINUTES * 60_000,
    );
    assert.equal(isDemoDeliveryDue("processing", createdAt, atBoundary), true);
  });

  it("does not deliver cancelled or already terminal orders", () => {
    const later = new Date(createdAt.getTime() + 60 * 60_000);
    assert.equal(isDemoDeliveryDue("Cancelled", createdAt, later), false);
    assert.equal(isDemoDeliveryDue("Delivered", createdAt, later), false);
  });
});
