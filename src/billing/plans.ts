export type PlanId = 'free' | 'plus' | 'pro';

export interface PlanLimits {
  items: number;
  collections: number;
}

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: { items: 100, collections: 3 },
  plus: { items: 1_000, collections: 30 },
  pro: { items: 5_000, collections: 100 },
};

export interface SubscriptionPlan {
  id: Exclude<PlanId, 'free'>;
  name: string;
  amountXof: number;
  currency: 'XOF';
  billingPeriodDays: 30;
  audience: string;
  benefits: readonly string[];
  limits: PlanLimits;
  highlighted?: boolean;
}

export interface BillingCatalogue {
  provider: 'saspay';
  currency: 'XOF';
  billingPeriodDays: 30;
  renewal: 'manual';
  paymentAvailable: boolean;
  plans: SubscriptionPlan[];
}

export interface PendingPayment {
  id: string;
  plan: Exclude<PlanId, 'free'>;
  amountXof: number;
  currency: 'XOF';
  checkoutUrl: string;
  createdAt: number;
}

export const DEFAULT_BILLING_STATUS: BillingStatus = {
  plan: 'free',
  expiresAt: null,
  subscriptionState: null,
  autoRenewing: false,
  renewsManually: true,
  billingAvailable: false,
  currency: 'XOF',
  maxItems: PLAN_LIMITS.free.items,
  maxCollections: PLAN_LIMITS.free.collections,
  pendingPayment: null,
};

export type BillingStatus = {
  plan: PlanId;
  expiresAt: number | null;
  subscriptionState: string | null;
  autoRenewing: false;
  renewsManually: boolean;
  billingAvailable: boolean;
  currency: 'XOF';
  maxItems: number;
  maxCollections: number;
  pendingPayment: PendingPayment | null;
};

export const DEFAULT_BILLING_PLANS: SubscriptionPlan[] = [
  {
    id: 'plus',
    name: 'Plus',
    amountXof: 1_500,
    currency: 'XOF',
    billingPeriodDays: 30,
    audience: 'Pour une bibliothèque personnelle qui grandit.',
    limits: PLAN_LIMITS.plus,
    benefits: ['Jusqu’à 1 000 contenus', 'Jusqu’à 30 collections', 'Toutes les fonctions essentielles'],
  },
  {
    id: 'pro',
    name: 'Pro',
    amountXof: 4_500,
    currency: 'XOF',
    billingPeriodDays: 30,
    audience: 'Pour les bibliothèques volumineuses et un usage intensif.',
    limits: PLAN_LIMITS.pro,
    benefits: ['Jusqu’à 5 000 contenus', 'Jusqu’à 100 collections', 'Toutes les fonctions essentielles'],
    highlighted: true,
  },
];
