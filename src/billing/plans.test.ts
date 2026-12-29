import { describe, expect, it } from 'vitest';
import { DEFAULT_BILLING_PLANS, DEFAULT_BILLING_STATUS, PLAN_LIMITS } from './plans';

describe('ThreadLens SasPay plan catalogue', () => {
  it('defines Plus and Pro in XOF with a 30-day manual renewal period', () => {
    expect(DEFAULT_BILLING_PLANS.map((plan) => [
      plan.name, plan.id, plan.amountXof, plan.currency, plan.billingPeriodDays,
    ])).toEqual([
      ['Plus', 'plus', 1500, 'XOF', 30],
      ['Pro', 'pro', 4500, 'XOF', 30],
    ]);
    expect(DEFAULT_BILLING_STATUS.renewsManually).toBe(true);
    expect(DEFAULT_BILLING_STATUS.autoRenewing).toBe(false);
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

  it('keeps payment unavailable until the SasPay Worker is configured', () => {
    expect(DEFAULT_BILLING_STATUS.billingAvailable).toBe(false);
    expect(DEFAULT_BILLING_STATUS.pendingPayment).toBeNull();
  });
});
