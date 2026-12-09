import { db, ordersTable } from "@workspace/db";
import { and, eq, inArray, lte } from "drizzle-orm";

export const DEMO_DELIVERY_DELAY_MINUTES = 7;
export const DEMO_DELIVERY_DELAY_MS = DEMO_DELIVERY_DELAY_MINUTES * 60 * 1000;

export function isDemoDeliveryDue(
  status: string,
  createdAt: Date,
  now = new Date(),
): boolean {
  return (
    ["processing", "placed"].includes(status.trim().toLowerCase()) &&
    now.getTime() - createdAt.getTime() >= DEMO_DELIVERY_DELAY_MS
  );
}

export async function advanceDemoDeliveries(
  userId: number,
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - DEMO_DELIVERY_DELAY_MS);
  const updated = await db
    .update(ordersTable)
    .set({ status: "Delivered" })
    .where(
      and(
        eq(ordersTable.userId, userId),
        inArray(ordersTable.status, ["Processing", "processing", "Placed"]),
        lte(ordersTable.createdAt, cutoff),
      ),
    )
    .returning({ id: ordersTable.id });

  return updated.length;
}
