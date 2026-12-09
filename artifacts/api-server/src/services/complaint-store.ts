import { randomUUID } from "node:crypto";
import {
  complaintStatusHistoryTable,
  complaintsTable,
  db,
  orderItemsTable,
  ordersTable,
  productsTable,
} from "@workspace/db";
import { and, desc, eq, inArray } from "drizzle-orm";
import type {
  ComplaintResolution,
  ComplaintStatus,
  ComplaintType,
} from "../agents/types.js";
import type { ComplaintPolicyEvaluation } from "./complaint-policy.js";
import { ACTIVE_COMPLAINT_STATUSES } from "./complaint-policy.js";
import { advanceDemoDeliveries } from "./demo-delivery.js";

export interface OwnedComplaintItem {
  orderItemId: number;
  productId: number;
  quantity: number;
  name: string;
  imageUrl: string | null;
  inStock: boolean;
  stockCount: number | null;
}

export interface OwnedComplaintOrder {
  id: number;
  status: string;
  createdAt: Date;
  items: OwnedComplaintItem[];
}

export interface CreateComplaintInput {
  userId: number;
  conversationId?: number | null;
  orderId: number;
  orderItemId: number;
  complaintType: ComplaintType;
  description: string;
  requestedResolution: ComplaintResolution;
  recommendedResolution: ComplaintResolution;
  policy: ComplaintPolicyEvaluation;
  confirmed: boolean;
  requiresHumanReview: boolean;
}

export interface StoredComplaint {
  id: number;
  reference: string;
  userId: number;
  orderId: number;
  orderItemId: number;
  complaintType: string;
  description: string;
  requestedResolution: string;
  recommendedResolution: string;
  status: ComplaintStatus;
  policyEvaluation: unknown;
  resolutionDetails: unknown;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

export interface ComplaintRepository {
  listRecentOrders(
    userId: number,
    limit?: number,
  ): Promise<Array<{ id: number; status: string }>>;
  findOwnedOrder(
    userId: number,
    orderId: number,
  ): Promise<OwnedComplaintOrder | null>;
  create(input: CreateComplaintInput): Promise<{
    complaint: StoredComplaint;
    duplicate: boolean;
  }>;
  list(userId: number): Promise<StoredComplaint[]>;
  get(userId: number, complaintId: number): Promise<StoredComplaint | null>;
  confirm(userId: number, complaintId: number): Promise<StoredComplaint | null>;
  cancel(userId: number, complaintId: number): Promise<StoredComplaint | null>;
}

async function findOwnedOrder(
  userId: number,
  orderId: number,
): Promise<OwnedComplaintOrder | null> {
  await advanceDemoDeliveries(userId);
  const rows = await db
    .select({
      orderId: ordersTable.id,
      orderStatus: ordersTable.status,
      orderCreatedAt: ordersTable.createdAt,
      orderItemId: orderItemsTable.id,
      productId: productsTable.id,
      quantity: orderItemsTable.quantity,
      name: productsTable.name,
      imageUrl: productsTable.imageUrl,
      inStock: productsTable.inStock,
      stockCount: productsTable.stockCount,
    })
    .from(ordersTable)
    .innerJoin(orderItemsTable, eq(orderItemsTable.orderId, ordersTable.id))
    .innerJoin(productsTable, eq(productsTable.id, orderItemsTable.productId))
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.userId, userId)));

  if (rows.length === 0) return null;

  return {
    id: rows[0].orderId,
    status: rows[0].orderStatus,
    createdAt: rows[0].orderCreatedAt,
    items: rows.map((row) => ({
      orderItemId: row.orderItemId,
      productId: row.productId,
      quantity: row.quantity,
      name: row.name,
      imageUrl: row.imageUrl,
      inStock: row.inStock,
      stockCount: row.stockCount,
    })),
  };
}

function asStoredComplaint(
  row: typeof complaintsTable.$inferSelect,
): StoredComplaint {
  return {
    ...row,
    status: row.status as ComplaintStatus,
  };
}

async function createComplaint(input: CreateComplaintInput): Promise<{
  complaint: StoredComplaint;
  duplicate: boolean;
}> {
  return db.transaction(async (tx) => {
    const existing = await tx.query.complaintsTable.findFirst({
      where: and(
        eq(complaintsTable.userId, input.userId),
        eq(complaintsTable.orderId, input.orderId),
        eq(complaintsTable.orderItemId, input.orderItemId),
        eq(complaintsTable.complaintType, input.complaintType),
        eq(complaintsTable.requestedResolution, input.requestedResolution),
        inArray(complaintsTable.status, [...ACTIVE_COMPLAINT_STATUSES]),
      ),
      orderBy: desc(complaintsTable.createdAt),
    });

    if (existing) {
      return { complaint: asStoredComplaint(existing), duplicate: true };
    }

    const status: ComplaintStatus = input.confirmed
      ? input.requiresHumanReview
        ? "PENDING_REVIEW"
        : "OPEN"
      : "AWAITING_CONFIRMATION";
    const reference = `CMP-${new Date().getFullYear()}-${randomUUID()
      .replaceAll("-", "")
      .slice(0, 8)
      .toUpperCase()}`;

    const [created] = await tx
      .insert(complaintsTable)
      .values({
        reference,
        userId: input.userId,
        orderId: input.orderId,
        orderItemId: input.orderItemId,
        conversationId: input.conversationId ?? null,
        complaintType: input.complaintType,
        description: input.description,
        requestedResolution: input.requestedResolution,
        recommendedResolution: input.recommendedResolution,
        status,
        policyEvaluation: input.policy,
        resolutionDetails: {
          requiresHumanReview: input.requiresHumanReview,
          paymentTransactionModified: false,
          demoPolicy: true,
        },
      })
      .returning();

    await tx.insert(complaintStatusHistoryTable).values({
      complaintId: created.id,
      fromStatus: null,
      toStatus: status,
      actorUserId: input.userId,
      note: input.confirmed
        ? "Customer confirmed the proposed resolution."
        : "Complaint draft created and is awaiting customer confirmation.",
    });

    return { complaint: asStoredComplaint(created), duplicate: false };
  });
}

async function transitionComplaint(
  userId: number,
  complaintId: number,
  nextStatus: ComplaintStatus,
  note: string,
): Promise<StoredComplaint | null> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(complaintsTable)
      .where(
        and(
          eq(complaintsTable.id, complaintId),
          eq(complaintsTable.userId, userId),
        ),
      )
      .for("update");
    if (!existing) return null;

    if (
      existing.status === "CANCELLED" ||
      existing.status === "RESOLVED" ||
      existing.status === "REJECTED"
    ) {
      return asStoredComplaint(existing);
    }

    const [updated] = await tx
      .update(complaintsTable)
      .set({
        status: nextStatus,
        updatedAt: new Date(),
        ...(nextStatus === "CANCELLED" ? { resolvedAt: new Date() } : {}),
      })
      .where(eq(complaintsTable.id, existing.id))
      .returning();

    await tx.insert(complaintStatusHistoryTable).values({
      complaintId: existing.id,
      fromStatus: existing.status,
      toStatus: nextStatus,
      actorUserId: userId,
      note,
    });

    return asStoredComplaint(updated);
  });
}

export const complaintRepository: ComplaintRepository = {
  listRecentOrders: async (userId, limit = 5) => {
    await advanceDemoDeliveries(userId);
    return db
      .select({ id: ordersTable.id, status: ordersTable.status })
      .from(ordersTable)
      .where(eq(ordersTable.userId, userId))
      .orderBy(desc(ordersTable.createdAt))
      .limit(limit);
  },
  findOwnedOrder,
  create: createComplaint,
  list: async (userId) => {
    const rows = await db
      .select()
      .from(complaintsTable)
      .where(eq(complaintsTable.userId, userId))
      .orderBy(desc(complaintsTable.createdAt));
    return rows.map(asStoredComplaint);
  },
  get: async (userId, complaintId) => {
    const [row] = await db
      .select()
      .from(complaintsTable)
      .where(
        and(
          eq(complaintsTable.id, complaintId),
          eq(complaintsTable.userId, userId),
        ),
      )
      .limit(1);
    return row ? asStoredComplaint(row) : null;
  },
  confirm: (userId, complaintId) =>
    transitionComplaint(
      userId,
      complaintId,
      "PENDING_REVIEW",
      "Customer confirmed the proposed resolution.",
    ),
  cancel: (userId, complaintId) =>
    transitionComplaint(
      userId,
      complaintId,
      "CANCELLED",
      "Customer cancelled the complaint request.",
    ),
};
