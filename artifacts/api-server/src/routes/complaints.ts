import { Router } from "express";
import {
  CancelComplaintParams,
  ConfirmComplaintParams,
  CreateComplaintBody,
  GetComplaintParams,
} from "@workspace/api-zod";
import { getAuthUserId } from "../lib/crypto.js";
import {
  evaluateComplaintPolicy,
  selectReplacementResolution,
} from "../services/complaint-policy.js";
import {
  complaintRepository,
  type StoredComplaint,
} from "../services/complaint-store.js";
import type { ComplaintResolution, ComplaintType } from "../agents/types.js";

export const complaintsRouter = Router();

function serializeComplaint(complaint: StoredComplaint) {
  return {
    id: complaint.id,
    reference: complaint.reference,
    orderId: complaint.orderId,
    orderItemId: complaint.orderItemId,
    complaintType: complaint.complaintType,
    description: complaint.description,
    requestedResolution: complaint.requestedResolution,
    recommendedResolution: complaint.recommendedResolution,
    status: complaint.status,
    policyEvaluation: complaint.policyEvaluation,
    resolutionDetails: complaint.resolutionDetails,
    createdAt: complaint.createdAt.toISOString(),
    updatedAt: complaint.updatedAt.toISOString(),
    resolvedAt: complaint.resolvedAt?.toISOString() ?? null,
  };
}

function parseComplaintId(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

complaintsRouter.get("/complaints", async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return res.status(401).json({ message: "Login required" });

  try {
    const complaints = await complaintRepository.list(userId);
    return res.status(200).json(complaints.map(serializeComplaint));
  } catch (error) {
    console.error("[Complaints] Could not list complaints:", error);
    return res.status(500).json({ message: "Unable to load complaints" });
  }
});

complaintsRouter.post("/complaints", async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return res.status(401).json({ message: "Login required" });

  const parsed = CreateComplaintBody.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.message });
  }

  const requestedResolution = parsed.data
    .requestedResolution as ComplaintResolution;
  if (
    !["REPLACEMENT", "REFUND", "HUMAN_REVIEW"].includes(requestedResolution)
  ) {
    return res.status(400).json({
      message:
        "requestedResolution must be REPLACEMENT, REFUND, or HUMAN_REVIEW",
    });
  }

  try {
    const order = await complaintRepository.findOwnedOrder(
      userId,
      parsed.data.orderId,
    );
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    const item = order.items.find(
      (orderItem) => orderItem.orderItemId === parsed.data.orderItemId,
    );
    if (!item) {
      return res.status(404).json({ message: "Order item not found" });
    }

    const complaintType = parsed.data.complaintType as ComplaintType;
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
    if (!policy.eligible) {
      return res.status(422).json({
        message: policy.reason,
        policyEvaluation: policy,
      });
    }

    const result = await complaintRepository.create({
      userId,
      orderId: order.id,
      orderItemId: item.orderItemId,
      complaintType,
      description: parsed.data.description,
      requestedResolution,
      recommendedResolution: recommendation.resolution,
      policy,
      confirmed: false,
      requiresHumanReview: recommendation.requiresHumanReview,
    });

    return res
      .status(result.duplicate ? 200 : 201)
      .json(serializeComplaint(result.complaint));
  } catch (error) {
    console.error("[Complaints] Could not create complaint:", error);
    return res.status(500).json({ message: "Unable to create complaint" });
  }
});

complaintsRouter.get("/complaints/:complaintId", async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return res.status(401).json({ message: "Login required" });
  const parsed = GetComplaintParams.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }
  const complaintId = parseComplaintId(parsed.data.complaintId);
  if (!complaintId) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }

  try {
    const complaint = await complaintRepository.get(userId, complaintId);
    return complaint
      ? res.status(200).json(serializeComplaint(complaint))
      : res.status(404).json({ message: "Complaint not found" });
  } catch (error) {
    console.error("[Complaints] Could not load complaint:", error);
    return res.status(500).json({ message: "Unable to load complaint" });
  }
});

complaintsRouter.post("/complaints/:complaintId/confirm", async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return res.status(401).json({ message: "Login required" });
  const parsed = ConfirmComplaintParams.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }
  const complaintId = parseComplaintId(parsed.data.complaintId);
  if (!complaintId) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }

  try {
    const complaint = await complaintRepository.confirm(userId, complaintId);
    return complaint
      ? res.status(200).json(serializeComplaint(complaint))
      : res.status(404).json({ message: "Complaint not found" });
  } catch (error) {
    console.error("[Complaints] Could not confirm complaint:", error);
    return res.status(500).json({ message: "Unable to confirm complaint" });
  }
});

complaintsRouter.post("/complaints/:complaintId/cancel", async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return res.status(401).json({ message: "Login required" });
  const parsed = CancelComplaintParams.safeParse(req.params);
  if (!parsed.success) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }
  const complaintId = parseComplaintId(parsed.data.complaintId);
  if (!complaintId) {
    return res.status(400).json({ message: "Invalid complaint ID" });
  }

  try {
    const complaint = await complaintRepository.cancel(userId, complaintId);
    return complaint
      ? res.status(200).json(serializeComplaint(complaint))
      : res.status(404).json({ message: "Complaint not found" });
  } catch (error) {
    console.error("[Complaints] Could not cancel complaint:", error);
    return res.status(500).json({ message: "Unable to cancel complaint" });
  }
});
