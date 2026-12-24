export interface SubscriptionPlan {
  id: string;
  name: string;
  priceUsd: number;
  priceLabel: string;
  cadence: 'mensuel';
  audience: string;
  plannedBenefits: readonly string[];
  highlighted?: boolean;
}

export const SUBSCRIPTION_BILLING_ENABLED = false;

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = [
  {
    id: 'threadlens-plus-monthly',
    name: 'Plus',
    priceUsd: 1.99,
    priceLabel: '1,99 $US',
    cadence: 'mensuel',
    audience: 'Pour une bibliothèque personnelle qui grandit.',
    plannedBenefits: [
      'Capacité de bibliothèque étendue',
      'Options supplémentaires pour organiser tes ressources',
    ],
  },
  {
    id: 'threadlens-pro-monthly',
    name: 'Pro',
    priceUsd: 5.99,
    priceLabel: '5,99 $US',
    cadence: 'mensuel',
    audience: 'Pour un usage intensif et de grandes bibliothèques.',
    plannedBenefits: [
      'Capacité maximale de bibliothèque',
      'Outils avancés de recherche et d’organisation',
    ],
    highlighted: true,
  },
] as const;
