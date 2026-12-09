import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { chatConversationsTable } from "./conversations";
import { orderItemsTable, ordersTable } from "./orders";
import { usersTable } from "./users";

export const complaintsTable = pgTable(
  "complaints",
  {
    id: serial("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    orderId: integer("order_id")
      .notNull()
      .references(() => ordersTable.id, { onDelete: "restrict" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => orderItemsTable.id, { onDelete: "restrict" }),
    conversationId: integer("conversation_id").references(
      () => chatConversationsTable.id,
      { onDelete: "set null" },
    ),
    complaintType: text("complaint_type").notNull(),
    description: text("description").notNull(),
    requestedResolution: text("requested_resolution").notNull(),
    recommendedResolution: text("recommended_resolution").notNull(),
    status: text("status").notNull().default("AWAITING_CONFIRMATION"),
    policyEvaluation: jsonb("policy_evaluation").notNull(),
    resolutionDetails: jsonb("resolution_details"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    index("complaints_user_created_idx").on(table.userId, table.createdAt),
    index("complaints_order_idx").on(table.orderId),
    uniqueIndex("complaints_active_request_idx")
      .on(
        table.userId,
        table.orderId,
        table.orderItemId,
        table.complaintType,
        table.requestedResolution,
      )
      .where(
        sql`${table.status} in ('OPEN', 'AWAITING_INFORMATION', 'AWAITING_CONFIRMATION', 'PENDING_REVIEW', 'APPROVED')`,
      ),
  ],
);

export const complaintStatusHistoryTable = pgTable(
  "complaint_status_history",
  {
    id: serial("id").primaryKey(),
    complaintId: integer("complaint_id")
      .notNull()
      .references(() => complaintsTable.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    actorUserId: integer("actor_user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    note: text("note").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("complaint_status_history_complaint_created_idx").on(
      table.complaintId,
      table.createdAt,
    ),
  ],
);

export type Complaint = typeof complaintsTable.$inferSelect;
export type ComplaintStatusHistory =
  typeof complaintStatusHistoryTable.$inferSelect;
