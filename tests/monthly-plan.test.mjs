import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveMonthlyPlan, deriveFundBudget } from '../src/lib/monthly-plan.mjs';

const now = '2026-11-15T10:00:00.000Z';
const profile = { monthlyAmount: 10000 };
const approach = { allocation: [{ assetClass: 'equity', percent: 60 }, { assetClass: 'debt', percent: 40 }] };
const tx = (assetClass, amount, extra = {}) => ({ id: `buy-${assetClass}`, type: 'buy', assetClass, amount,
  createdAt: '2026-11-02T10:00:00.000Z', ...extra });
const plan = (transactions = [], extra = {}) => deriveMonthlyPlan({ profile, approach, portfolio: { transactions }, now, ...extra });
const fundBudget = (assetClass, transactions = [], extra = {}) => deriveFundBudget({ fund: { assetClass }, profile, approach, portfolio: { transactions }, now, ...extra });

test('a balanced monthly budget suggests its equity and debt shares with beginner labels', () => {
  const result = plan();
  assert.equal(result.budget, 10000);
  assert.equal(result.spent, 0);
  assert.equal(result.remaining, 10000);
  assert.equal(result.monthLabel, 'November 2026');
  assert.deepEqual(result.buckets, [
    { assetClass: 'equity', label: 'Company shares', percent: 60, target: 6000, spent: 0, remaining: 6000, suggested: 6000 },
    { assetClass: 'debt', label: 'Bonds & short-term funds', percent: 40, target: 4000, spent: 0, remaining: 4000, suggested: 4000 },
  ]);
  assert.deepEqual(fundBudget('equity'), { monthlyAmount: 6000, budget: 10000, percent: 60, target: 6000,
    spent: 0, remaining: 6000, totalRemaining: 10000, assetLabel: 'Company shares', monthLabel: 'November 2026' });
});

test('funds in one asset class share the same remaining budget instead of each getting a fresh allowance', () => {
  const transactions = [tx('equity', 6000)];
  assert.equal(fundBudget('equity', transactions).monthlyAmount, 0);
  assert.equal(fundBudget('equity', transactions).spent, 6000);
  assert.equal(fundBudget('debt', transactions).monthlyAmount, 4000);
  assert.equal(fundBudget('debt', transactions).totalRemaining, 4000);
  const complete = [...transactions, tx('debt', 4000)];
  assert.equal(plan(complete).remaining, 0);
  assert.ok(plan(complete).buckets.every(bucket => bucket.suggested === 0));
});

test('overall spending caps suggestions and over-budget amounts never create negative remainders', () => {
  const result = fundBudget('debt', [tx('equity', 9000)]);
  assert.equal(result.remaining, 4000);
  assert.equal(result.totalRemaining, 1000);
  assert.equal(result.monthlyAmount, 1000);
  const overspent = plan([tx('equity', 12000)]);
  assert.equal(overspent.spent, 12000);
  assert.equal(overspent.remaining, 0);
  assert.ok(overspent.buckets.every(bucket => bucket.remaining >= 0 && bucket.suggested === 0));
  assert.equal(fundBudget('debt', [tx('hybrid', 9000)]).monthlyAmount, 1000);
});

test('rebalance legs and sells neither consume nor refund the direct monthly purchase budget', () => {
  const result = plan([tx('equity', 6000), tx('equity', 2000, { type: 'sell' }),
    tx('debt', 4000, { batchId: 'review-1' }), tx('equity', 4000, { type: 'sell', batchId: 'review-1' })]);
  assert.equal(result.spent, 6000);
  assert.equal(result.remaining, 4000);
  assert.equal(result.buckets[0].suggested, 0);
  assert.equal(result.buckets[1].suggested, 4000);
});

test('monthly boundaries use India time for both now and transaction timestamps', () => {
  const transactions = [
    tx('equity', 1000, { createdAt: '2026-10-31T18:29:59.999Z' }), // October in India.
    tx('equity', 2000, { createdAt: '2026-10-31T18:30:00.000Z' }), // November begins.
    tx('debt', 1000, { createdAt: '2026-11-30T18:29:59.999Z' }), // November ends.
    tx('debt', 3000, { createdAt: '2026-11-30T18:30:00.000Z' }), // December begins.
  ];
  const november = plan(transactions, { now: '2026-11-30T18:29:59.999Z' });
  assert.equal(november.spent, 3000);
  assert.equal(november.buckets[0].spent, 2000);
  assert.equal(november.buckets[1].spent, 1000);
  const december = plan(transactions, { now: '2026-11-30T18:30:00.000Z' });
  assert.equal(december.monthLabel, 'December 2026');
  assert.equal(december.spent, 3000);
  assert.equal(december.buckets[0].suggested, 6000);
  assert.equal(december.buckets[1].suggested, 1000);
});

test('rounding assigns all paise exactly once, including tiny and three-asset budgets', () => {
  for (const monthlyAmount of [0.01, 0.03, 10000.01, 99999.99]) {
    const result = plan([], { profile: { monthlyAmount } });
    assert.equal(result.buckets.reduce((sum, bucket) => sum + Math.round(bucket.target * 100), 0), Math.round(monthlyAmount * 100));
  }
  const mixed = plan([], { profile: { monthlyAmount: 0.01 }, approach: { allocation: [
    { assetClass: 'equity', percent: 33.33 }, { assetClass: 'debt', percent: 33.33 }, { assetClass: 'hybrid', percent: 33.34 },
  ] } });
  assert.deepEqual(mixed.buckets.map(bucket => bucket.target), [0, 0, 0.01]);
  assert.equal(mixed.buckets[2].label, 'Shares + bonds');
});

test('outside-allocation and invalid inputs produce no unsupported fund suggestion', () => {
  assert.equal(fundBudget('hybrid').monthlyAmount, 0);
  assert.equal(fundBudget('hybrid').target, 0);
  assert.equal(fundBudget('hybrid').remaining, 0);
  assert.equal(fundBudget('unknown').monthlyAmount, 0);
  assert.equal(plan([], { approach: { allocation: [{ assetClass: 'equity', percent: 120 }] } }).buckets.length, 0);
  assert.equal(plan([], { profile: { monthlyAmount: NaN } }).budget, 0);
  assert.equal(plan([], { profile: { monthlyAmount: '10000' } }).budget, 0);
  assert.equal(plan([], { now: 'invalid' }).remaining, 0);
  assert.equal(plan([tx('equity', -100), tx('debt', Infinity), tx('equity', 1000, { createdAt: 'invalid' })]).spent, 0);
});

test('derivation is deterministic and does not change profile, allocation, or transactions', () => {
  const args = { profile: { ...profile }, approach: structuredClone(approach), portfolio: { transactions: [tx('equity', 1250.75)] }, now };
  const before = structuredClone(args);
  assert.deepEqual(deriveMonthlyPlan(args), deriveMonthlyPlan(args));
  deriveFundBudget({ ...args, fund: { assetClass: 'equity' } });
  assert.deepEqual(args, before);
});
