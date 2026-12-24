import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_BILLING_ENABLED, SUBSCRIPTION_PLANS } from './plans';

describe('ThreadLens subscription plans', () => {
  it('defines exactly two monthly USD offers at the requested prices', () => {
    expect(SUBSCRIPTION_PLANS).toHaveLength(2);
    expect(SUBSCRIPTION_PLANS.map((plan) => [plan.name, plan.priceUsd, plan.cadence])).toEqual([
      ['Plus', 1.99, 'mensuel'],
      ['Pro', 5.99, 'mensuel'],
    ]);
  });

  it('uses unique product identifiers and increasing prices', () => {
    const ids = SUBSCRIPTION_PLANS.map((plan) => plan.id);
    expect(new Set(ids).size).toBe(2);
    expect(SUBSCRIPTION_PLANS[0].priceUsd).toBeLessThan(SUBSCRIPTION_PLANS[1].priceUsd);
  });

  it('keeps checkout disabled until a real billing provider is configured', () => {
    expect(SUBSCRIPTION_BILLING_ENABLED).toBe(false);
  });
});
