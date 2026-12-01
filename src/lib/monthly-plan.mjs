const ASSET_LABELS = {
  equity: 'Company shares',
  debt: 'Bonds & short-term funds',
  hybrid: 'Shares + bonds',
};
const MAX_MONTHLY_AMOUNT = 10_000_000;
const toCents = value => Math.round(value * 100);
const isPositiveNumber = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

function dateValue(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value ?? Date.now());
  return Number.isFinite(date.getTime()) ? date : null;
}

function indianMonth(date) {
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(date);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
}

function tradeMonth(createdAt) {
  if (typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(createdAt)) return null;
  const date = dateValue(createdAt);
  return date ? indianMonth(date) : null;
}

function allocationTargets(approach, budgetCents) {
  const allocation = approach?.allocation;
  if (!Array.isArray(allocation) || !allocation.length
    || allocation.some(item => !item || !Object.hasOwn(ASSET_LABELS, item.assetClass)
      || typeof item.percent !== 'number' || !Number.isFinite(item.percent) || item.percent < 0 || item.percent > 100)
    || new Set(allocation.map(item => item.assetClass)).size !== allocation.length
    || Math.abs(allocation.reduce((sum, item) => sum + item.percent, 0) - 100) > 1e-8) return [];
  const targets = allocation.filter(item => item.percent > 0).map((item, index) => {
    const exact = budgetCents * item.percent / 100;
    return { assetClass: item.assetClass, label: ASSET_LABELS[item.assetClass], percent: item.percent,
      targetCents: Math.floor(exact), remainder: exact % 1, index };
  });
  // Largest-remainder allocation preserves the budget even for a one-paise plan.
  const order = [...targets].sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  const unassigned = budgetCents - targets.reduce((sum, item) => sum + item.targetCents, 0);
  for (let index = 0; index < unassigned; index++) order[index % order.length].targetCents++;
  return targets;
}

/** A local monthly illustration, not a recurring order or a purchase restriction. */
export function deriveMonthlyPlan({ profile, approach, portfolio, now } = {}) {
  const date = dateValue(now);
  const month = date ? indianMonth(date) : null;
  const monthLabel = date
    ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', month: 'long', year: 'numeric' }).format(date)
    : 'Month unavailable';
  const budgetCents = isPositiveNumber(profile?.monthlyAmount) && profile.monthlyAmount <= MAX_MONTHLY_AMOUNT
    ? toCents(profile.monthlyAmount) : 0;
  const spending = new Map();
  let spentCents = 0;
  for (const transaction of Array.isArray(portfolio?.transactions) ? portfolio.transactions : []) {
    if (!month || !transaction || transaction.type !== 'buy' || transaction.batchId
      || !isPositiveNumber(transaction.amount) || transaction.amount > MAX_MONTHLY_AMOUNT
      || tradeMonth(transaction.createdAt) !== month) continue;
    const amount = toCents(transaction.amount);
    spentCents += amount;
    spending.set(transaction.assetClass, (spending.get(transaction.assetClass) ?? 0) + amount);
  }
  const remainingCents = month ? Math.max(0, budgetCents - spentCents) : 0;
  const buckets = allocationTargets(approach, budgetCents).map(item => {
    const bucketSpent = spending.get(item.assetClass) ?? 0;
    const remaining = month ? Math.max(0, item.targetCents - bucketSpent) : 0;
    return { assetClass: item.assetClass, label: item.label, percent: item.percent,
      target: item.targetCents / 100, spent: bucketSpent / 100, remaining: remaining / 100,
      suggested: Math.min(remaining, remainingCents) / 100 };
  });
  return { budget: budgetCents / 100, spent: spentCents / 100, remaining: remainingCents / 100, monthLabel, buckets };
}

/** Each fund shares its category's remaining allowance; it does not get a new budget. */
export function deriveFundBudget({ fund, profile, approach, portfolio, now } = {}) {
  const plan = deriveMonthlyPlan({ profile, approach, portfolio, now });
  const bucket = plan.buckets.find(item => item.assetClass === fund?.assetClass);
  return { monthlyAmount: bucket?.suggested ?? 0, budget: plan.budget, percent: bucket?.percent ?? 0,
    target: bucket?.target ?? 0, spent: bucket?.spent ?? 0, remaining: bucket?.remaining ?? 0,
    totalRemaining: plan.remaining, assetLabel: bucket?.label ?? ASSET_LABELS[fund?.assetClass] ?? 'Other funds',
    monthLabel: plan.monthLabel };
}
