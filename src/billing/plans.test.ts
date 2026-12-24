import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS, SUBSCRIPTION_PLANS } from './plans';

describe('ThreadLens subscription plans', () => {
  it('defines exactly two Google Play monthly products at the agreed USD prices', () => {
    expect(SUBSCRIPTION_PLANS).toHaveLength(2);
    expect(SUBSCRIPTION_PLANS.map((plan) => [plan.name, plan.productId, plan.basePlanId, plan.priceUsd])).toEqual([
      ['Plus', 'threadlens_plus', 'monthly', 1.99],
      ['Pro', 'threadlens_pro', 'monthly', 5.99],
    ]);
  });

  it('defines increasing capacity without removing the free tier', () => {
    expect(PLAN_LIMITS.free).toEqual({ items: 100, collections: 3 });
    expect(PLAN_LIMITS.plus).toEqual({ items: 1_000, collections: 30 });
    expect(PLAN_LIMITS.pro).toEqual({ items: 5_000, collections: 100 });
    expect(PLAN_LIMITS.free.items).toBeLessThan(PLAN_LIMITS.plus.items);
    expect(PLAN_LIMITS.plus.items).toBeLessThan(PLAN_LIMITS.pro.items);
    expect(PLAN_LIMITS.free.collections).toBeLessThan(PLAN_LIMITS.plus.collections);
    expect(PLAN_LIMITS.plus.collections).toBeLessThan(PLAN_LIMITS.pro.collections);
  });

  it('uses unique product identifiers', () => {
    const ids = SUBSCRIPTION_PLANS.map((plan) => plan.productId);
    expect(new Set(ids).size).toBe(2);
  });
});
