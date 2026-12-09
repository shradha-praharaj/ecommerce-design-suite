# AI Complaint Resolution Workflow

## Phase 1 Findings

The existing application already provides the security and orchestration boundaries
needed for post-purchase support:

- Authentication derives customer identity only from a verified JWT.
- Order lookups filter by both `orders.id` and `orders.userId`.
- Products expose authoritative `inStock` and `stockCount` values.
- LangGraph provides router, specialist, and guardrail nodes.
- Authenticated conversations persist transcript, response data, and checkpoints.
- OpenAPI and Orval generate Express validators and frontend client types.
- Drizzle owns the PostgreSQL schema and transaction boundary.

The codebase did not contain a complaint entity, an auditable status history,
complaint-specific agent routing, structured resolution UI, or complaint APIs.

## Implemented P1 Flow

```mermaid
flowchart LR
  Sense[Sense: classify complaint + verify owned order] -->
  Decide[Decide: deterministic policy + live inventory] -->
  Act[Act: customer confirmation + complaint creation] -->
  Evaluate[Evaluate: status history + future KPI analysis]
```

1. **Sense**
   - `complaint-policy.ts` classifies supported complaint categories and extracts
     an order number.
   - `complaint-resolution-agent.ts` asks for missing order information.
   - `complaint-store.ts` retrieves an order using `orderId + userId` and resolves
     only its real order items.
2. **Decide**
   - The 180-day demo policy is deterministic and is not delegated to an LLM.
   - Replacement stock comes from `products.in_stock` and `products.stock_count`.
   - Out-of-stock and delayed-delivery cases recommend human review.
   - The workflow never invents order, inventory, or policy data.
3. **Act**
   - The customer must confirm before an AI-chat complaint is inserted.
   - The active partial uniqueness constraint and transaction prevent duplicate
     active requests for the same customer, item, type, and resolution.
   - Complaint creation never calls the payment or refund services.
4. **Evaluate**
   - `complaint_status_history` records every persisted status transition.
   - Complaint timestamps support future resolution-time reporting.

## Responsible AI Boundaries

- LLMs are not used for ownership, eligibility, inventory, or transaction
  decisions. The complaint path therefore has deterministic behavior even when
  an AI provider is unavailable.
- A user-provided customer ID is never accepted.
- Unowned and missing orders use the same customer-facing response.
- Logs contain no complaint descriptions, order addresses, or payment details.
- Exceptions require `PENDING_REVIEW` and cannot mutate a payment transaction.
- Confirm and cancel operations validate complaint ownership again.

## Demonstration Policy

The MBA prototype uses an explicitly labeled 180-day policy so the repository's
historical sample orders remain demonstrable:

- The order must be marked `Delivered` for a replacement, refund, damaged,
  wrong, missing, or defective product complaint.
- `Completed` is treated as the application's legacy delivered status.
- The current order schema has no delivery timestamp, so order creation time is
  used as a documented proxy.
- Newly placed demo orders start as `Processing`. On the first owned order read
  after seven minutes, the server lazily advances them to `Delivered`, keeping
  the demonstrated delivery window within 5-10 minutes without relying on an
  in-memory timer that would disappear on server restart.
- A delayed delivery can be escalated for human review.
- A requested replacement must be in stock.
- No request is automatically refunded, approved, or resolved.

This is not a trained predictive model and should not be represented as one.

## Simulated Human Intervention

Requests such as "human intervention," "talk to a human," and common
misspellings enter an explicitly labelled demo-review state. The card contains
the exact query, the proposed simulated action, and the review reason. Approve,
reject, and cancel controls are bound to a unique review ID and become
non-repeatable after the first decision.

The simulated result is not stored as a real complaint decision and does not
approve a refund or mutate an order. Authenticated review state is retained in
the conversation checkpoint; anonymous state remains browser-session-only. This
is a demonstration of a human-in-the-loop interaction, not a live support
handoff. A production implementation requires a separate authenticated support
identity, assignment queue, notifications, and audited authorization.

## Database Change Plan

The implementation adds:

- `complaints`
- `complaint_status_history`
- owned-customer/order/item foreign keys
- an active-request partial unique index
- an audit history table

No production or shared database schema was changed as part of implementation.
Apply the schema only to a reviewed development/staging database, back it up,
and then use the project's Drizzle workflow:

```powershell
pnpm --filter @workspace/db run push
```

After validating the complaint flow, create a production migration through the
deployment platform's normal review process. Do not run `push-force` and do not
apply this directly to production data.

## P1 API

- `GET /api/complaints`
- `POST /api/complaints`
- `GET /api/complaints/{complaintId}`
- `POST /api/complaints/{complaintId}/confirm`
- `POST /api/complaints/{complaintId}/cancel`

All endpoints require authenticated ownership.

## MBA Demo

1. Sign in.
2. Tell the chatbot: `My order #32 arrived damaged. I want a replacement.`
3. The workflow verifies the order and exact item.
4. The card shows policy and real inventory checks.
5. Select the confirmation chip.
6. The response shows a `CMP-...` reference and status.

Failure demonstration: use an out-of-stock item and show that the recommendation
changes to human review rather than fabricating replacement availability.

Human-intervention demonstration: tell the chatbot "Human intervention
required," then use **Simulate approval**, **Simulate rejection**, or **Cancel
demo review**. Verify that the outcome is labelled as simulated and does not
change a real order or payment.

## Remaining P2/P3 Scope

- Complaint analytics dashboard and KPI aggregation
- Historical outcome feedback and CSAT capture
- A trained or properly documented predictive escalation model
- Human support operations UI
- Delivery timestamp and carrier-event integration
