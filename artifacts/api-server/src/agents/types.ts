export interface UserPreferenceProfileSummary {
  topCategories: string[];
  topBrands: string[];
  useCases: string[];
  priceRange: { min: number; max: number } | null;
  personaHint: string | null;
  giftBuyerScore: number;
  conversationSignals: string[];
}

export interface IncompleteSessionSummary {
  goal: string;
  activeAgent: string;
  category?: string | null;
  answers: Record<string, string | number | boolean | null>;
  budgetMax?: number | null;
  nextQuestion?: string | null;
  summaryText: string;
}

export interface UserContext {
  name?: string;
  recentOrders?: Array<{
    id: number;
    totalAmount: string;
    status: string;
    createdAt: string;
    address: any;
    products: string[];
  }>;
  lastAddress?: any;
  interests?: string[];
  purchasedProductIds?: number[];
  purchasedBrands?: string[];
  preferenceProfile?: UserPreferenceProfileSummary;
  incompleteCheckpoint?: IncompleteSessionSummary;
}

export interface AgentContext {
  message: string;
  userId: number | null;
  userContext: UserContext;
  history?: Array<{ role: string; content: string }>;
  checkpoint?: ConversationCheckpoint;
  demoReviewAction?: {
    requestId: string;
    decision: DemoReviewDecision;
  };
}

export type DemoReviewDecision = "approve" | "reject" | "cancel";

export type DemoReviewStatus =
  "pending" | "approved" | "rejected" | "cancelled";

export interface DemoHumanReview {
  id: string;
  query: string;
  proposedAction: string;
  reason: string;
  status: DemoReviewStatus;
  isDemo: true;
  version: number;
  createdAt: string;
  decidedAt?: string;
}

export interface ConversationCheckpoint {
  version: number;
  activeAgent?: string | null;
  category?: string | null;
  goal?: string | null;
  recipient?: string | null;
  persona?:
    | "parent"
    | "student"
    | "gamer"
    | "professional"
    | "gift_buyer"
    | string
    | null;
  usageIntensity?: string | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  answers?: Record<string, string | number | boolean | null>;
  nextQuestion?: string | null;
  personalizationEnabled?: boolean;
  correctionRevision?: number;
  complaint?: ComplaintWorkflowState;
  demoReview?: DemoHumanReview;
}

export type ComplaintType =
  | "DAMAGED_PRODUCT"
  | "WRONG_PRODUCT"
  | "MISSING_ITEM"
  | "DELAYED_DELIVERY"
  | "DEFECTIVE_PRODUCT"
  | "REFUND_REQUEST"
  | "REPLACEMENT_REQUEST";

export type ComplaintResolution =
  | "REPLACEMENT"
  | "REFUND"
  | "HUMAN_REVIEW"
  | "ADDITIONAL_INFORMATION"
  | "INELIGIBLE";

export type ComplaintStatus =
  | "OPEN"
  | "AWAITING_INFORMATION"
  | "AWAITING_CONFIRMATION"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "RESOLVED"
  | "CANCELLED";

export interface ComplaintWorkflowState {
  stage:
    | "awaiting_order"
    | "awaiting_issue"
    | "awaiting_item"
    | "awaiting_confirmation"
    | "created"
    | "cancelled"
    | "ineligible";
  complaintType?: ComplaintType;
  description?: string;
  orderId?: number;
  orderItemId?: number;
  requestedResolution?: ComplaintResolution;
  recommendedResolution?: ComplaintResolution;
}

export interface ComplaintWorkflow {
  stage:
    | "analysis"
    | "verification"
    | "eligibility"
    | "inventory"
    | "recommendation"
    | "confirmation"
    | "created"
    | "cancelled"
    | "ineligible";
  currentStep: number;
  complaintType?: ComplaintType;
  orderId?: number;
  item?: {
    orderItemId: number;
    productId: number;
    name: string;
    imageUrl: string | null;
    quantity: number;
  };
  eligibility?: {
    eligible: boolean;
    reason: string;
    demoPolicy: string;
  };
  inventory?: {
    available: boolean;
    stockCount: number | null;
  };
  recommendation?: {
    resolution: ComplaintResolution;
    reason: string;
    requiresHumanReview: boolean;
  };
  reference?: string;
  status?: ComplaintStatus;
}

export interface AgentResponse {
  reply: string;
  products: any[];
  orders: any[];
  requiresLogin?: boolean;
  requiresHumanReview?: boolean;
  manualSearchMode?: boolean;
  accessibleDescription?: string;
  isAIGenerated?: boolean;
  followUp?: string[];
  userContext: {
    name?: string;
    recentOrderCount: number;
    interests?: string[];
  } | null;
  complaintWorkflow?: ComplaintWorkflow;
  demoReview?: DemoHumanReview;
  conversationId?: number;
  checkpoint?: ConversationCheckpoint;
  explanation?: {
    why: string[];
    tradeoffs?: string[];
    source: "catalog" | "user_preferences" | "order_history";
  };
}

export interface ParsedIntent {
  isGreeting?: boolean;
  intent?: string;
  category?: string | null;
  maxPrice?: number | null;
  minPrice?: number | null;
  keyword?: string | null;
  brands?: string[] | null;
  sortByPrice?: "asc" | "desc" | null;
  sortByRating?: boolean;
  reply?: string;
}

export interface Agent {
  name: string;
  execute(ctx: AgentContext, parsed: ParsedIntent): Promise<AgentResponse>;
}
