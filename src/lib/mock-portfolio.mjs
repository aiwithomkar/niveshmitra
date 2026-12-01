import { hasRecentNav, screenFunds } from './fund-screening.mjs';
import { derivePersona, rankWithinCategories } from './investor-persona.mjs';

export const MOCK_REVIEW_EXPIRY_MS = 15 * 60 * 1000;
export const REBALANCE_DRIFT_PERCENT = 5;
const MAX_AMOUNT = 10_000_000;
const MAX_TRANSACTIONS = 2000;
const INDIA_OFFSET_MS = 330 * 60 * 1000;
const ASSETS = new Set(['equity', 'debt', 'hybrid', 'other']);
const validId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
const instant = value => {
  const date = value instanceof Date ? value : new Date(value ?? Date.now());
  return Number.isFinite(date.getTime()) ? date : null;
};
const cents = value => Math.round(value * 100);
const money = value => cents(value) / 100;
const finitePositive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const unitsTolerance = units => Math.max(1e-12, Math.abs(units) * 1e-10);
const failure = (code, error, details = {}) => ({ ok: false, code, error, ...details });
const fundList = catalog => Array.isArray(catalog) ? catalog : Array.isArray(catalog?.funds) ? catalog.funds : [];
const stamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && instant(value);
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validAmount(value) {
  return finitePositive(value) && value <= MAX_AMOUNT && Math.abs(value * 100 - cents(value)) < 1e-6;
}

export function createEmptyPortfolio() {
  return { transactions: [], reviewFrequencyMonths: 6, lastReviewedAt: null, goalSignatureAtReview: null, reviewHistory: [] };
}

/** Matches the six-field local profile signature without importing the storage adapter. */
export function portfolioProfileSignature(profile) {
  if (!profile || typeof profile.name !== 'string') return null;
  const name = profile.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60 || !Number.isInteger(profile.age) || profile.age < 18 || profile.age > 100
    || !finitePositive(profile.monthlyAmount) || profile.monthlyAmount > MAX_AMOUNT
    || !['wealth', 'retirement', 'home', 'education'].includes(profile.goal)
    || !['under1', '1to3', '3to5', '5plus'].includes(profile.horizon)
    || !['steady', 'balanced', 'growth'].includes(profile.comfort)) return null;
  return `profile-v1:${JSON.stringify({ name, age: profile.age, monthlyAmount: profile.monthlyAmount,
    goal: profile.goal, horizon: profile.horizon, comfort: profile.comfort })}`;
}

function transactionError(tx) {
  if (!tx || !validId(tx.id) || !['buy', 'sell'].includes(tx.type) || !validId(tx.fundId)
    || typeof tx.fundName !== 'string' || !tx.fundName.trim() || tx.fundName.length > 300
    || !ASSETS.has(tx.assetClass) || !(tx.category === null || typeof tx.category === 'string' && tx.category.length <= 160)
    || !validAmount(tx.amount) || !finitePositive(tx.units) || !finitePositive(tx.nav)
    || !validDate(tx.navDate) || !stamp(tx.createdAt)
    || tx.batchId !== undefined && !validId(tx.batchId)) return 'A mock transaction has invalid fields.';
  if (!Number.isFinite(tx.units * tx.nav) || Math.abs(tx.amount - tx.units * tx.nav) > 0.011) {
    return 'A mock transaction amount does not match its recorded units and NAV.';
  }
  return null;
}

function readLedger(portfolio) {
  const transactions = portfolio?.transactions ?? [];
  if (!Array.isArray(transactions) || transactions.length > MAX_TRANSACTIONS) return { errors: ['The mock transaction ledger is invalid or exceeds its limit.'], positions: [] };
  const seen = new Set();
  const positions = new Map();
  let totalBuys = 0;
  let totalSells = 0;
  let realizedGain = 0;
  for (const tx of transactions) {
    const error = transactionError(tx);
    if (error) return { errors: [error], positions: [] };
    if (seen.has(tx.id)) return { errors: ['The mock ledger contains duplicate transaction IDs.'], positions: [] };
    seen.add(tx.id);
    const position = positions.get(tx.fundId) ?? { fundId: tx.fundId, fundName: tx.fundName,
      assetClass: tx.assetClass, category: tx.category, units: 0, costBasis: 0 };
    if (tx.type === 'buy') {
      position.units += tx.units;
      position.costBasis += tx.amount;
      totalBuys += tx.amount;
    } else {
      if (position.units <= 0 || tx.units > position.units + unitsTolerance(position.units)) {
        return { errors: ['The mock ledger sells more units than it holds.'], positions: [] };
      }
      const sold = Math.min(tx.units, position.units);
      const releasedCost = position.costBasis * sold / position.units;
      realizedGain += tx.amount - releasedCost;
      totalSells += tx.amount;
      position.costBasis *= 1 - sold / position.units;
      position.units -= sold;
      if (position.units < unitsTolerance(tx.units)) { position.units = 0; position.costBasis = 0; }
    }
    if (!Number.isFinite(position.units) || !Number.isFinite(position.costBasis)) {
      return { errors: ['The mock ledger contains a non-finite balance.'], positions: [] };
    }
    Object.assign(position, { fundName: tx.fundName, assetClass: tx.assetClass, category: tx.category,
      lastTradeNav: tx.nav, lastTradeNavDate: tx.navDate });
    positions.set(tx.fundId, position);
  }
  return { errors: [], positions: [...positions.values()].filter(position => position.units > 0), totalBuys, totalSells, realizedGain };
}

function allocationFor(holdings, total) {
  const values = new Map();
  for (const holding of holdings) values.set(holding.assetClass, (values.get(holding.assetClass) ?? 0) + cents(holding.currentValue));
  return [...values.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([assetClass, value]) => ({
    assetClass, value: value / 100, percent: total > 0 ? value / (total * 100) * 100 : 0,
  }));
}

/** Current values never substitute an old purchase price for a missing current NAV. */
export function deriveHoldings(portfolio, catalog, { now } = {}) {
  const ledger = readLedger(portfolio);
  const unavailable = { holdings: [], totalCost: null, currentValue: null, unrealizedGain: null,
    unrealizedGainPercent: null, realizedGain: null, netContributions: null, totalGain: null, totalGainPercent: null,
    completeValuation: false, allocation: [], errors: ledger.errors };
  if (ledger.errors.length) return unavailable;
  const funds = new Map(fundList(catalog).filter(Boolean).map(fund => [fund.id, fund]));
  const holdings = ledger.positions.map(position => {
    const fund = funds.get(position.fundId);
    const valuationAvailable = Boolean(fund && hasRecentNav(fund, { now }));
    const currentNav = valuationAvailable ? Number(fund.nav.value) : null;
    const currentValue = valuationAvailable ? money(position.units * currentNav) : null;
    const costBasis = money(position.costBasis);
    const unrealizedGain = currentValue === null ? null : money(currentValue - costBasis);
    return { ...position, fundName: fund?.name || position.fundName,
      assetClass: ASSETS.has(fund?.assetClass) ? fund.assetClass : position.assetClass,
      category: typeof fund?.category === 'string' ? fund.category : position.category,
      costBasis, averageCost: position.costBasis / position.units, currentNav,
      navDate: valuationAvailable ? fund.nav.date : null, currentValue, unrealizedGain,
      unrealizedGainPercent: unrealizedGain === null || costBasis <= 0 ? null : unrealizedGain / costBasis * 100,
      valuationAvailable, valuationReason: valuationAvailable ? null : 'A fresh, valid NAV is unavailable.' };
  });
  if (holdings.some(holding => holding.currentValue !== null && !Number.isSafeInteger(cents(holding.currentValue)))) {
    return { ...unavailable, errors: ['A mock holding value exceeds the supported numeric range.'] };
  }
  const completeValuation = holdings.every(holding => holding.valuationAvailable);
  const totalCost = money(ledger.positions.reduce((sum, holding) => sum + holding.costBasis, 0));
  const currentValue = completeValuation ? money(holdings.reduce((sum, holding) => sum + holding.currentValue, 0)) : null;
  if (!Number.isSafeInteger(cents(totalCost)) || currentValue !== null && !Number.isSafeInteger(cents(currentValue))) {
    return { ...unavailable, errors: ['The mock portfolio total exceeds the supported numeric range.'] };
  }
  const unrealizedGain = currentValue === null ? null : money(currentValue - totalCost);
  const realizedGain = money(ledger.realizedGain);
  const netContributions = money(ledger.totalBuys - ledger.totalSells);
  const totalGain = currentValue === null ? null : money(currentValue - netContributions);
  return { holdings, totalCost, currentValue, unrealizedGain,
    unrealizedGainPercent: unrealizedGain === null || totalCost <= 0 ? null : unrealizedGain / totalCost * 100,
    realizedGain, netContributions, totalGain,
    totalGainPercent: totalGain === null || netContributions <= 0 ? null : totalGain / netContributions * 100,
    completeValuation, allocation: completeValuation ? allocationFor(holdings, currentValue) : [], errors: [] };
}

/** Creates a local simulation record only; it never places a real investment order. */
export function createMockBuy({ fund, amount, id, now } = {}) {
  const date = instant(now);
  const numericAmount = typeof amount === 'string' && amount.trim() ? Number(amount) : amount;
  if (!validAmount(numericAmount)) return failure('invalid_amount', 'Enter a mock amount from ₹0.01 to ₹1,00,00,000 with at most two decimal places.');
  if (!date || !validId(id)) return failure('invalid_transaction', 'A valid transaction ID and time are required.');
  if (!fund || !hasRecentNav(fund, { now: date })) return failure('quote_unavailable', 'A fresh, valid NAV is required for a mock buy. Refresh the fund data first.');
  const nav = Number(fund.nav.value);
  const transaction = { id, type: 'buy', fundId: fund.id, fundName: typeof fund.name === 'string' ? fund.name.trim() : '',
    assetClass: fund.assetClass, category: typeof fund.category === 'string' ? fund.category.trim() : null,
    amount: money(numericAmount), units: numericAmount / nav, nav, navDate: fund.nav.date, createdAt: date.toISOString() };
  const error = transactionError(transaction);
  return error ? failure('invalid_fund', error) : { ok: true, transaction };
}

function ledgerSignature(portfolio) {
  return JSON.stringify((portfolio?.transactions ?? []).map(tx => ({ id: tx.id, type: tx.type, fundId: tx.fundId,
    fundName: tx.fundName, assetClass: tx.assetClass, category: tx.category, amount: tx.amount,
    units: tx.units, nav: tx.nav, navDate: tx.navDate, createdAt: tx.createdAt, ...(tx.batchId ? { batchId: tx.batchId } : {}) })));
}

function deterministicId(text) {
  let hash = 2166136261;
  for (const letter of text) { hash ^= letter.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0).toString(36);
}

function targetValues(allocation, totalCents) {
  const targets = allocation.filter(item => item.percent > 0).map(item => ({ assetClass: item.assetClass,
    percent: item.percent, valueCents: Math.floor(totalCents * item.percent / 100), remainder: totalCents * item.percent / 100 % 1 }));
  let remaining = totalCents - targets.reduce((sum, item) => sum + item.valueCents, 0);
  const byRemainder = [...targets].sort((a, b) => b.remainder - a.remainder || a.assetClass.localeCompare(b.assetClass));
  for (let index = 0; remaining > 0; index++, remaining--) byRemainder[index % byRemainder.length].valueCents++;
  return targets;
}

function sameAllocation(left, right) {
  return Array.isArray(left) && JSON.stringify(left.map(({ assetClass, percent }) => ({ assetClass, percent })))
    === JSON.stringify(right.map(({ assetClass, percent }) => ({ assetClass, percent })));
}

function comparablePeerKey(fund) {
  const window = fund.comparableWindow;
  return window ? `${fund.assetClass}|${fund.peerGroup}|${window.kind}|${window.startDate}|${window.endDate}|${window.cutoffDate ?? ''}` : null;
}

/** Historical comparisons are optional research leads, never a claim of future superiority. */
export function findRebalanceAlternatives({ portfolio, catalog, profile, approach, now } = {}) {
  const date = instant(now);
  if (!date || !portfolioProfileSignature(profile)) return [];
  const persona = derivePersona(profile);
  const offered = persona.approaches.find(item => item.id === approach?.id);
  if (!offered || !sameAllocation(approach.allocation, offered.allocation)) return [];
  const valuation = deriveHoldings(portfolio, catalog, { now: date });
  if (valuation.errors.length) return [];
  const assets = new Set(offered.allocation.filter(item => item.percent > 0).map(item => item.assetClass));
  const eligible = screenFunds(fundList(catalog), persona.screeningProfile, { now: date }).filter(fund => assets.has(fund.assetClass));
  const ranked = rankWithinCategories(eligible, 'threeYear', { now: date });
  const byId = new Map(ranked.map(fund => [fund.id, fund]));
  return valuation.holdings.flatMap(holding => {
    const held = byId.get(holding.fundId);
    if (!held || !holding.valuationAvailable || held.peerRank === null || !held.comparableWindow) return [];
    const key = comparablePeerKey(held);
    const heldReturn = Number(held.returns.threeYear.value);
    const candidates = ranked.filter(candidate => candidate.id !== held.id && candidate.peerRank !== null
      && comparablePeerKey(candidate) === key && Number(candidate.returns.threeYear.value) > heldReturn)
      .sort((left, right) => Number(right.returns.threeYear.value) - Number(left.returns.threeYear.value)
        || String(left.name).localeCompare(String(right.name), 'en') || left.id.localeCompare(right.id));
    const candidate = candidates[0];
    if (!candidate) return [];
    return [{ heldFundId: held.id, candidateFundId: candidate.id, heldFundName: held.name, candidateFundName: candidate.name,
      heldReturn, candidateReturn: Number(candidate.returns.threeYear.value),
      window: { startDate: held.comparableWindow.startDate, endDate: held.comparableWindow.endDate,
        cutoffDate: held.comparableWindow.cutoffDate ?? null },
      reason: 'Alternative has stronger historical 3Y return over the same dates; future outcomes can differ.' }];
  });
}

/** Builds a reviewable, cash-neutral mock rebalance using frozen observed NAVs. */
export function buildRebalanceProposal({ portfolio, catalog, profile, approach, now, id, profileSignature, replacements = [] } = {}) {
  const date = instant(now);
  const signature = portfolioProfileSignature(profile);
  if (!date || !signature || profileSignature && profileSignature !== signature) return failure('invalid_profile', 'Review your current investor details before creating a proposal.');
  const persona = derivePersona(profile);
  const offered = persona.approaches.find(item => item.id === approach?.id);
  if (!offered || !sameAllocation(approach.allocation, offered.allocation)) return failure('invalid_approach', 'Review an approach offered for your current persona.');
  const valuation = deriveHoldings(portfolio, catalog, { now: date });
  if (valuation.errors.length) return failure('invalid_ledger', valuation.errors[0]);
  if (!valuation.holdings.length) return failure('empty_portfolio', 'Add a mock investment before reviewing your portfolio.');
  if (!valuation.completeValuation || valuation.currentValue <= 0) return failure('incomplete_valuation', 'Every holding needs a fresh, valid NAV before a rebalance can be reviewed.');
  const targets = targetValues(offered.allocation, cents(valuation.currentValue));
  if (targets.some(target => target.valueCents <= 0)) return failure('amount_too_small', 'The portfolio is too small to represent every target asset class in whole paise.');
  const funds = fundList(catalog);
  const screened = screenFunds(funds, persona.screeningProfile, { now: date });
  const candidates = new Map(targets.map(target => [target.assetClass, screened.filter(fund => fund.assetClass === target.assetClass)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'en') || a.id.localeCompare(b.id))]));
  for (const target of targets) if (!candidates.get(target.assetClass)?.length) {
    return failure('missing_candidate', `No eligible ${target.assetClass} fund has a fresh NAV for the selected approach. Refresh data or review your approach.`);
  }
  const eligible = new Set([...candidates.values()].flat().map(fund => fund.id));
  const alternativeOffers = findRebalanceAlternatives({ portfolio, catalog, profile, approach, now: date });
  if (!Array.isArray(replacements) || replacements.some(pair => !pair || !validId(pair.heldFundId) || !validId(pair.candidateFundId)
    || !alternativeOffers.some(offer => offer.heldFundId === pair.heldFundId && offer.candidateFundId === pair.candidateFundId))) {
    return failure('invalid_replacement', 'A selected alternative is no longer an eligible historical peer. Refresh and review the available alternatives.');
  }
  const selectedReplacements = replacements.map(({ heldFundId, candidateFundId }) => ({ heldFundId, candidateFundId }));
  const sources = new Set(selectedReplacements.map(pair => pair.heldFundId));
  const destinations = new Set(selectedReplacements.map(pair => pair.candidateFundId));
  if (sources.size !== selectedReplacements.length || destinations.size !== selectedReplacements.length
    || [...sources].some(source => destinations.has(source))) return failure('conflicting_replacements', 'Select alternatives with different source and destination funds; replacement chains cannot be applied together.');
  const outside = valuation.holdings.filter(holding => !eligible.has(holding.fundId));
  const current = new Map(valuation.allocation.map(item => [item.assetClass, item]));
  const hasDrift = targets.some(target => Math.abs((current.get(target.assetClass)?.percent ?? 0) - target.percent) >= REBALANCE_DRIFT_PERCENT);
  const goalChanged = Boolean(portfolio?.goalSignatureAtReview && portfolio.goalSignatureAtReview !== signature);
  const reasons = [];
  if (goalChanged) reasons.push('Your investor details changed since the last review. This proposal uses your current goal, horizon, and chosen mix.');
  if (outside.length) reasons.push(`${outside.length} holding${outside.length === 1 ? ' is' : 's are'} outside your current persona screen and selected asset classes.`);
  if (hasDrift) reasons.push(`At least one asset class differs from your chosen mix by ${REBALANCE_DRIFT_PERCENT} percentage points or more.`);
  if (!hasDrift && !outside.length && !selectedReplacements.length) reasons.push(`Your holdings remain within ${REBALANCE_DRIFT_PERCENT} percentage points of the selected mix. No mock trades are proposed.`);
  for (const pair of selectedReplacements) {
    const offer = alternativeOffers.find(item => item.heldFundId === pair.heldFundId);
    reasons.push(`${offer.heldFundName} → ${offer.candidateFundName}: ${offer.reason}`);
  }
  reasons.push(selectedReplacements.length
    ? 'Only the alternatives you selected are substituted. Any other new allocation candidates use alphabetical order within the required category screen.'
    : 'Eligible existing holdings are retained where possible. New allocation candidates use alphabetical order within the required category screen, not historical-return rank.');
  const snapshotSignature = ledgerSignature(portfolio);
  const proposalId = id ?? `review-${date.getTime()}-${deterministicId(`${snapshotSignature}|${signature}|${offered.id}`)}`;
  if (!validId(proposalId) || proposalId.length > 80) return failure('invalid_proposal_id', 'The review identifier is invalid.');
  const trades = [];
  const balances = valuation.holdings.map(holding => ({ ...holding, valueCents: cents(holding.currentValue) }));
  const addTrade = (type, holdingOrFund, amountCents, units) => {
    // Catalog records have a scheme `id` plus the provider's parent-fund `fundId`.
    // Holdings use `fundId` for the scheme identity, so prefer a catalog item's id.
    const fund = funds.find(item => item.id === (holdingOrFund.id ?? holdingOrFund.fundId));
    let remainingCents = amountCents;
    let remainingUnits = units;
    while (remainingCents > 0) {
      const chunk = Math.min(remainingCents, MAX_AMOUNT * 100);
      const transactionUnits = units === undefined ? chunk / 100 / Number(fund.nav.value)
        : chunk === remainingCents ? remainingUnits : chunk / 100 / Number(fund.nav.value);
      const tx = { id: `${proposalId}-${type}-${trades.length + 1}`, type, fundId: fund.id, fundName: fund.name,
        assetClass: ASSETS.has(fund.assetClass) ? fund.assetClass : holdingOrFund.assetClass,
        category: typeof fund.category === 'string' ? fund.category : null, amount: chunk / 100,
        units: transactionUnits, nav: Number(fund.nav.value), navDate: fund.nav.date,
        createdAt: date.toISOString(), batchId: proposalId };
      trades.push(tx);
      remainingCents -= chunk;
      if (remainingUnits !== undefined) remainingUnits -= transactionUnits;
      // The ledger cap also bounds planning time for an unusually large valuation.
      if (trades.length > MAX_TRANSACTIONS) break;
    }
  };
  if (hasDrift || outside.length) {
    for (const holding of balances.filter(item => !eligible.has(item.fundId))) {
      addTrade('sell', holding, holding.valueCents, holding.units);
      holding.valueCents = 0;
    }
    for (const target of targets) {
      const existing = balances.filter(item => item.assetClass === target.assetClass && eligible.has(item.fundId))
        .sort((a, b) => b.valueCents - a.valueCents || a.fundId.localeCompare(b.fundId));
      let excess = existing.reduce((sum, item) => sum + item.valueCents, 0) - target.valueCents;
      // Retain the largest existing position; reduce smaller positions first.
      for (const holding of [...existing].reverse()) {
        if (excess <= 0) break;
        const sellCents = Math.min(excess, holding.valueCents);
        if (sellCents > 0) addTrade('sell', holding, sellCents, sellCents === holding.valueCents ? holding.units : undefined);
        holding.valueCents -= sellCents;
        excess -= sellCents;
      }
    }
    for (const target of targets) {
      const existing = balances.filter(item => item.assetClass === target.assetClass && eligible.has(item.fundId));
      const shortfall = target.valueCents - existing.reduce((sum, item) => sum + item.valueCents, 0);
      if (shortfall <= 0) continue;
      const retained = [...existing].sort((a, b) => b.valueCents - a.valueCents || a.fundId.localeCompare(b.fundId))[0];
      const candidate = retained ? candidates.get(target.assetClass).find(fund => fund.id === retained.fundId) : candidates.get(target.assetClass)[0];
      addTrade('buy', candidate, shortfall);
    }
  }
  if (selectedReplacements.length) {
    const allocationResult = deriveHoldings({ ...portfolio, transactions: [...(portfolio?.transactions ?? []), ...trades] }, catalog, { now: date });
    if (allocationResult.errors.length || !allocationResult.completeValuation) return failure('invalid_projection', 'The allocation changes could not be valued before applying selected alternatives.');
    for (const pair of selectedReplacements) {
      const holding = allocationResult.holdings.find(item => item.fundId === pair.heldFundId);
      if (!holding || cents(holding.currentValue) === 0) {
        reasons.push('An allocation adjustment already removes a selected source holding, so it needs no further replacement trade.');
        continue;
      }
      addTrade('sell', holding, cents(holding.currentValue), holding.units);
      addTrade('buy', funds.find(fund => fund.id === pair.candidateFundId), cents(holding.currentValue));
    }
    // Collapse opposing allocation/replacement legs into a final change per scheme.
    // This prevents selling newly bought units and keeps all funding sales first.
    const netChanges = new Map();
    for (const trade of trades) netChanges.set(trade.fundId, (netChanges.get(trade.fundId) ?? 0)
      + (trade.type === 'buy' ? 1 : -1) * cents(trade.amount));
    trades.length = 0;
    for (const [fundId, change] of netChanges) if (change < 0) {
      const original = valuation.holdings.find(holding => holding.fundId === fundId);
      if (!original || -change > cents(original.currentValue)) return failure('invalid_projection', 'The selected alternatives would sell more than the original holding.');
      addTrade('sell', original, -change, -change === cents(original.currentValue) ? original.units : undefined);
    }
    for (const [fundId, change] of netChanges) if (change > 0) addTrade('buy', funds.find(fund => fund.id === fundId), change);
  }
  const invalidTrade = trades.map(transactionError).find(Boolean);
  if (invalidTrade) return failure('invalid_trade', invalidTrade);
  if ((portfolio?.transactions?.length ?? 0) + trades.length > MAX_TRANSACTIONS) return failure('transaction_limit', 'The proposed review exceeds the local transaction-history limit. Export your records before starting another simulation.');
  const sellCents = trades.filter(tx => tx.type === 'sell').reduce((sum, tx) => sum + cents(tx.amount), 0);
  const buyCents = trades.filter(tx => tx.type === 'buy').reduce((sum, tx) => sum + cents(tx.amount), 0);
  if (sellCents !== buyCents) return failure('unbalanced_proposal', 'The mock proposal does not conserve its cash amounts.');
  const after = deriveHoldings({ ...portfolio, transactions: [...(portfolio?.transactions ?? []), ...trades] }, catalog, { now: date });
  if (after.errors.length || !after.completeValuation || cents(after.currentValue) !== cents(valuation.currentValue)) return failure('invalid_projection', 'The mock proposal could not produce a consistent after-review valuation.');
  const quotedIds = new Set([...valuation.holdings.map(holding => holding.fundId), ...trades.map(tx => tx.fundId)]);
  return { ok: true, proposal: { id: proposalId, createdAt: date.toISOString(), expiresAt: new Date(date.getTime() + MOCK_REVIEW_EXPIRY_MS).toISOString(),
    profileSignature: signature, portfolioSignature: snapshotSignature, approachId: offered.id, trades,
    alternativeOffers, replacements: selectedReplacements,
    currentAllocation: valuation.allocation, targetAllocation: targets.map(({ assetClass, valueCents, percent }) => ({ assetClass, value: valueCents / 100, percent })),
    afterAllocation: after.allocation, reasons, totalValue: valuation.currentValue, noChanges: trades.length === 0,
    estimatedSellAmount: sellCents / 100, estimatedBuyAmount: buyCents / 100,
    quoteSnapshots: [...quotedIds].map(fundId => { const fund = funds.find(item => item.id === fundId); return { fundId, nav: Number(fund.nav.value), navDate: fund.nav.date }; }),
  } };
}

/** Applies only an explicitly approved, still-current local simulation proposal. */
export function applyProposal(portfolio, proposal, { now, profileSignature, catalog, approachId } = {}) {
  const date = instant(now);
  const ledger = readLedger(portfolio);
  if (ledger.errors.length) return failure('invalid_ledger', ledger.errors[0]);
  if (!proposal || !validId(proposal.id) || !date || !stamp(proposal.createdAt) || !stamp(proposal.expiresAt)
    || date < new Date(proposal.createdAt) || date > new Date(proposal.expiresAt)
    || new Date(proposal.expiresAt) - new Date(proposal.createdAt) > MOCK_REVIEW_EXPIRY_MS) return failure('expired_proposal', 'This review has expired or has invalid dates. Generate a fresh proposal.');
  if (!profileSignature || profileSignature !== proposal.profileSignature || !approachId || approachId !== proposal.approachId) return failure('profile_changed', 'Your details or selected mix changed. Generate a fresh proposal.');
  if ((portfolio?.transactions ?? []).some(tx => tx.batchId === proposal.id) || (portfolio?.reviewHistory ?? []).some(review => review.id === proposal.id)) return failure('already_applied', 'This review was already applied to the mock portfolio.');
  if (proposal.portfolioSignature !== ledgerSignature(portfolio)) return failure('portfolio_changed', 'Your mock holdings changed. Generate a fresh proposal.');
  if (!Array.isArray(proposal.trades) || !Array.isArray(proposal.quoteSnapshots) || proposal.quoteSnapshots.length === 0
    || proposal.noChanges !== (proposal.trades.length === 0)) return failure('invalid_proposal', 'The mock review is incomplete.');
  const funds = new Map(fundList(catalog).map(fund => [fund.id, fund]));
  const snapshotIds = new Set();
  for (const quote of proposal.quoteSnapshots) {
    const fund = funds.get(quote.fundId);
    if (!fund || !hasRecentNav(fund, { now: date }) || Number(fund.nav.value) !== quote.nav || fund.nav.date !== quote.navDate) return failure('quote_changed', 'A fund quote changed or is no longer fresh. Refresh and review a new proposal.');
    snapshotIds.add(quote.fundId);
  }
  const before = deriveHoldings(portfolio, catalog, { now: date });
  if (!before.completeValuation || before.errors.length || before.holdings.some(holding => !snapshotIds.has(holding.fundId))) return failure('incomplete_valuation', 'The current mock holdings cannot be fully valued.');
  const transactions = proposal.trades.map(tx => ({ ...tx, createdAt: date.toISOString() }));
  if (transactions.some(tx => transactionError(tx) || tx.batchId !== proposal.id || !snapshotIds.has(tx.fundId)
    || !funds.has(tx.fundId) || Number(funds.get(tx.fundId).nav.value) !== tx.nav || funds.get(tx.fundId).nav.date !== tx.navDate)) return failure('invalid_trade', 'A proposed mock trade no longer matches its reviewed quote.');
  const firstBuyIndex = transactions.findIndex(tx => tx.type === 'buy');
  if (firstBuyIndex >= 0 && transactions.slice(firstBuyIndex).some(tx => tx.type === 'sell')) return failure('invalid_trade_order', 'Mock sales must precede the purchases they fund.');
  const sells = transactions.filter(tx => tx.type === 'sell').reduce((sum, tx) => sum + cents(tx.amount), 0);
  const buys = transactions.filter(tx => tx.type === 'buy').reduce((sum, tx) => sum + cents(tx.amount), 0);
  if (sells !== buys) return failure('unbalanced_proposal', 'The approved mock sell and buy amounts do not balance.');
  if ((portfolio?.reviewHistory?.length ?? 0) >= 500) return failure('history_limit', 'The local review-history limit has been reached. Export your records before starting another simulation.');
  const next = { ...createEmptyPortfolio(), ...portfolio, transactions: [...(portfolio?.transactions ?? []), ...transactions],
    lastReviewedAt: date.toISOString(), goalSignatureAtReview: profileSignature,
    reviewHistory: [...(portfolio?.reviewHistory ?? []), { id: proposal.id, reviewedAt: date.toISOString(), profileSignature,
      kind: transactions.length ? 'rebalance' : 'check-in', summary: transactions.length
        ? `Applied ${transactions.filter(tx => tx.type === 'sell').length} mock sells and ${transactions.filter(tx => tx.type === 'buy').length} mock buys. No real money moved.`
        : 'Reviewed the current mix. No mock trades were needed.' }] };
  const after = deriveHoldings(next, catalog, { now: date });
  if (after.errors.length || !after.completeValuation || cents(after.currentValue) !== cents(before.currentValue)) return failure('invalid_ledger', after.errors[0] || 'The proposed trades do not preserve the mock portfolio value.');
  return { ok: true, portfolio: next };
}

function addMonths(date, months) {
  // Shift the instant to India's calendar before adding months, retaining the
  // local clock time. An Indian month-start can still be the previous day in UTC.
  const result = new Date(date.getTime() + INDIA_OFFSET_MS);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, last));
  return new Date(result.getTime() - INDIA_OFFSET_MS);
}

/** Scheduling prompts a review; it never applies trades or invents future outcomes. */
export function deriveReviewStatus(portfolio, { now, profileSignature } = {}) {
  const date = instant(now);
  const frequencyMonths = portfolio?.reviewFrequencyMonths === 3 ? 3 : 6;
  const lastReviewedAt = stamp(portfolio?.lastReviewedAt) ? portfolio.lastReviewedAt : null;
  const firstBuy = (portfolio?.transactions ?? []).find(tx => tx.type === 'buy' && stamp(tx.createdAt));
  const start = lastReviewedAt ?? firstBuy?.createdAt ?? null;
  const nextReviewAt = start ? addMonths(new Date(start), frequencyMonths).toISOString() : null;
  const goalChanged = Boolean(profileSignature && portfolio?.goalSignatureAtReview && profileSignature !== portfolio.goalSignatureAtReview);
  const due = Boolean(date && nextReviewAt && date >= new Date(nextReviewAt));
  return { frequencyMonths, lastReviewedAt, nextReviewAt, due, goalChanged,
    reason: goalChanged ? 'Your details changed since the last review. You can review the current mix now.'
      : due ? 'Your scheduled review is due. Review and approve any mock changes yourself.'
        : nextReviewAt ? 'Your next review is scheduled. You can also review sooner.' : 'Your review schedule starts with your first mock investment.' };
}
