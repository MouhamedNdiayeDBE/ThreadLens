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
  productId: string;
  basePlanId: string;
  priceUsd: number;
  priceLabel: string;
  audience: string;
  benefits: readonly string[];
  highlighted?: boolean;
}

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = [
  {
    id: 'plus',
    name: 'Plus',
    productId: 'threadlens_plus',
    basePlanId: 'monthly',
    priceUsd: 1.99,
    priceLabel: '1,99 $US',
    audience: 'Pour une bibliothèque personnelle qui grandit.',
    benefits: [
      'Jusqu’à 1 000 contenus enregistrés',
      'Jusqu’à 30 collections',
      'Toutes les fonctions du plan Gratuit',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    productId: 'threadlens_pro',
    basePlanId: 'monthly',
    priceUsd: 5.99,
    priceLabel: '5,99 $US',
    audience: 'Pour les bibliothèques volumineuses et un usage intensif.',
    benefits: [
      'Jusqu’à 5 000 contenus enregistrés',
      'Jusqu’à 100 collections',
      'Toutes les fonctions du plan Gratuit',
    ],
    highlighted: true,
  },
] as const;

export const DEFAULT_BILLING_STATUS = {
  plan: 'free' as const,
  expiresAt: null as number | null,
  subscriptionState: null as string | null,
  autoRenewing: false,
  billingAvailable: false,
  maxItems: PLAN_LIMITS.free.items,
  maxCollections: PLAN_LIMITS.free.collections,
};

export type BillingStatus = {
  plan: PlanId;
  expiresAt: number | null;
  subscriptionState: string | null;
  autoRenewing: boolean;
  billingAvailable: boolean;
  maxItems: number;
  maxCollections: number;
};
