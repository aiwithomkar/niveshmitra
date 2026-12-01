import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyPortfolio, createMockBuy, deriveHoldings, buildRebalanceProposal, applyProposal,
  deriveReviewStatus, portfolioProfileSignature, findRebalanceAlternatives } from '../src/lib/mock-portfolio.mjs';
import { profileSignature } from '../src/lib/local-user-store.mjs';
import { derivePersona } from '../src/lib/investor-persona.mjs';

const now = '2026-11-01T10:00:00.000Z';
const profile = { name: 'Riya', age: 29, monthlyAmount: 10000, goal: 'wealth', horizon: '5plus', comfort: 'balanced' };
const fund = (id, assetClass = 'equity', nav = 100, category = assetClass === 'debt' ? 'liquid_sebi' : 'flexi_cap') => ({
  id, name: `Fund ${id}`, assetClass, category, nav: { value: nav, date: '2026-10-30', status: 'available' },
});
const equity = fund('equity');
const debt = fund('debt', 'debt', 10);
const catalog = [equity, debt];
const approach = derivePersona(profile).approaches[0];
const buy = (fund, amount, id = `buy-${fund.id}`, time = now) => {
  const result = createMockBuy({ fund, amount, id, now: time });
  assert.equal(result.ok, true, result.error);
  return result.transaction;
};
const portfolio = (...transactions) => ({ ...createEmptyPortfolio(), transactions });
const propose = (value, changes = {}) => buildRebalanceProposal({ portfolio: value, catalog, profile, approach, now, ...changes });
const apply = (value, proposal, changes = {}) => applyProposal(value, proposal, {
  catalog, now, profileSignature: profileSignature(profile), approachId: approach.id, ...changes,
});
const withReturn = (source, value, extra = {}) => ({ ...source, provenance: { performanceCutoff: '2026-11-01' },
  returns: { threeYear: { value, status: 'available', kind: 'cagr', startDate: '2023-10-30', date: '2026-10-30', ...extra } } });

test('basic profile signature matches persisted six-field signatures without using extra answers', () => {
  assert.equal(portfolioProfileSignature(profile), profileSignature(profile));
  assert.equal(portfolioProfileSignature({ ...profile, name: '  Riya   Shah ', emergencyBuffer: 'unknown' }),
    profileSignature({ ...profile, name: '  Riya   Shah ' }));
  assert.equal(portfolioProfileSignature({ ...profile, age: '29' }), null);
});

test('mock buy validates price, money, units, and identity without mutating the fund', () => {
  const before = structuredClone(equity);
  const result = createMockBuy({ fund: equity, amount: '1250.50', id: 'a', now });
  assert.equal(result.ok, true);
  assert.equal(result.transaction.units, 12.505);
  assert.equal(result.transaction.amount, 1250.5);
  assert.deepEqual(equity, before);
  for (const amount of [null, '', 0, -1, NaN, Infinity, 10000000.01, 10.001]) {
    assert.equal(createMockBuy({ fund: equity, amount, id: 'a', now }).ok, false);
  }
  for (const nav of [{ value: 0, date: '2026-10-30', status: 'available' },
    { value: 10, date: '2026-10-24', status: 'available' }, { value: 10, date: '2026-11-02', status: 'available' },
    { value: null, date: '2026-10-30', status: 'unavailable' }]) {
    assert.equal(createMockBuy({ fund: { ...equity, nav }, amount: 100, id: 'a', now }).code, 'quote_unavailable');
  }
  assert.equal(createMockBuy({ fund: equity, amount: 100, id: '../invalid', now }).ok, false);
});

test('holdings aggregate purchases and reduce cost proportionally when units are sold', () => {
  const first = buy(equity, 1000, 'first');
  const second = buy(fund('equity', 'equity', 200), 1000, 'second');
  const sale = { ...first, id: 'sale', type: 'sell', units: 6, nav: 150, amount: 900 };
  const value = portfolio(first, second, sale);
  const before = structuredClone(value);
  const result = deriveHoldings(value, [fund('equity', 'equity', 200)], { now });
  assert.equal(result.holdings[0].units, 9);
  assert.equal(result.totalCost, 1200);
  assert.equal(result.currentValue, 1800);
  assert.equal(result.unrealizedGain, 600);
  assert.equal(result.unrealizedGainPercent, 50);
  assert.equal(result.realizedGain, 100);
  assert.equal(result.netContributions, 1100);
  assert.equal(result.totalGain, 700);
  assert.equal(result.holdings[0].averageCost, 2000 / 15);
  assert.equal(result.completeValuation, true);
  assert.deepEqual(value, before);
});

test('missing current NAV never becomes an old trade-price valuation', () => {
  const value = portfolio(buy(equity, 1000), buy(debt, 500));
  const result = deriveHoldings(value, [debt], { now });
  const missing = result.holdings.find(holding => holding.fundId === equity.id);
  assert.equal(result.completeValuation, false);
  assert.equal(result.totalCost, 1500);
  assert.equal(result.currentValue, null);
  assert.equal(result.unrealizedGain, null);
  assert.equal(result.netContributions, 1500);
  assert.equal(result.realizedGain, 0);
  assert.equal(result.totalGain, null);
  assert.equal(missing.currentNav, null);
  assert.equal(missing.currentValue, null);
  assert.equal(missing.lastTradeNav, 100);
  assert.equal(missing.lastTradeNavDate, '2026-10-30');
  assert.equal(propose(value, { catalog: [debt] }).code, 'incomplete_valuation');
});

test('duplicate and oversold ledgers cannot display apparently valid balances', () => {
  const initial = buy(equity, 1000);
  for (const transactions of [[initial, initial], [initial, { ...initial, id: 'sell', type: 'sell', units: 11, amount: 1100 }],
    [{ ...initial, units: Infinity }]]) {
    const value = portfolio(...transactions);
    const result = deriveHoldings(value, catalog, { now });
    assert.equal(result.completeValuation, false);
    assert.equal(result.currentValue, null);
    assert.equal(result.totalCost, null);
    assert.deepEqual(result.holdings, []);
    assert.ok(result.errors.length > 0);
    assert.equal(propose(value).code, 'invalid_ledger');
  }
});

test('a drift proposal freezes real observation snapshots and conserves money to the paise', () => {
  const value = portfolio(buy(equity, 1000.01));
  const before = structuredClone(value);
  const result = propose(value);
  assert.equal(result.ok, true, result.error);
  const { proposal } = result;
  assert.equal(proposal.noChanges, false);
  assert.deepEqual(proposal.trades.map(tx => [tx.type, tx.fundId, tx.amount]), [['sell', 'equity', 400], ['buy', 'debt', 400]]);
  assert.equal(proposal.estimatedSellAmount, proposal.estimatedBuyAmount);
  assert.deepEqual(proposal.targetAllocation.map(item => [item.assetClass, item.value]), [['equity', 600.01], ['debt', 400]]);
  assert.ok(proposal.quoteSnapshots.every(quote => quote.navDate === '2026-10-30'));
  assert.equal(proposal.totalValue, 1000.01);
  assert.deepEqual(value, before);
  const applied = apply(value, proposal);
  assert.equal(applied.ok, true, applied.error);
  assert.equal(deriveHoldings(applied.portfolio, catalog, { now }).currentValue, 1000.01);
  assert.equal(applied.portfolio.reviewHistory[0].kind, 'rebalance');
  assert.equal(applied.portfolio.goalSignatureAtReview, profileSignature(profile));
  assert.deepEqual(value, before);
});

test('Bharosa scheme IDs remain distinct from parent-fund IDs when adding a new rebalance candidate', () => {
  const schemeEquity = { ...fund('scheme-equity'), fundId: 'parent-equity' };
  const schemeDebt = { ...fund('scheme-debt', 'debt', 10), fundId: 'parent-debt' };
  const realShapeCatalog = { funds: [schemeEquity, schemeDebt] };
  const value = portfolio(buy(schemeEquity, 1000));
  const result = propose(value, { catalog: realShapeCatalog });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.proposal.trades.map(tx => [tx.type, tx.fundId, tx.amount]), [
    ['sell', 'scheme-equity', 400], ['buy', 'scheme-debt', 400],
  ]);
  assert.deepEqual(result.proposal.quoteSnapshots.map(quote => quote.fundId), ['scheme-equity', 'scheme-debt']);
  const done = apply(value, result.proposal, { catalog: realShapeCatalog });
  assert.equal(done.ok, true, done.error);
  const metrics = deriveHoldings(done.portfolio, realShapeCatalog, { now });
  assert.deepEqual(metrics.holdings.map(holding => [holding.fundId, holding.currentValue]), [
    ['scheme-equity', 600], ['scheme-debt', 400],
  ]);
  assert.equal(metrics.currentValue, 1000);
});

test('candidate selection retains eligible existing funds rather than chasing returns', () => {
  const existing = fund('z-existing', 'debt', 10);
  const alphabetic = { ...fund('a-new', 'debt', 10), returns: { threeYear: { value: 99, status: 'available' } } };
  const value = portfolio(buy(equity, 900), buy(existing, 100));
  const result = propose(value, { catalog: [equity, alphabetic, existing] });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.proposal.trades.find(tx => tx.type === 'buy').fundId, 'z-existing');
  const noDebt = propose(portfolio(buy(equity, 1000)), { catalog: [equity, existing, alphabetic] });
  assert.equal(noDebt.proposal.trades.find(tx => tx.type === 'buy').fundId, 'a-new');
});

test('changing goals and horizon moves outside-screen holdings only after a fresh reviewed proposal', () => {
  const previous = { ...portfolio(buy(equity, 1000)), goalSignatureAtReview: profileSignature(profile) };
  const changed = { ...profile, goal: 'home', horizon: 'under1', comfort: 'growth' };
  const changedApproach = derivePersona(changed).approaches[0];
  const result = propose(previous, { profile: changed, approach: changedApproach });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.proposal.trades.map(tx => [tx.type, tx.fundId, tx.amount]), [['sell', 'equity', 1000], ['buy', 'debt', 1000]]);
  assert.ok(result.proposal.reasons.some(reason => reason.includes('details changed')));
  assert.ok(result.proposal.reasons.some(reason => reason.includes('outside')));
  assert.equal(apply(previous, result.proposal).code, 'profile_changed');
  assert.equal(apply(previous, result.proposal, { profileSignature: profileSignature(changed), approachId: changedApproach.id }).ok, true);
});

test('proposals fail when the chosen persona has no fresh candidate in a required asset class', () => {
  assert.equal(propose(portfolio(buy(equity, 1000)), { catalog: [equity] }).code, 'missing_candidate');
  assert.equal(propose(portfolio(buy(equity, 1000)), { approach: { ...approach, allocation: [{ assetClass: 'equity', percent: 100 }] } }).code, 'invalid_approach');
  assert.equal(propose(createEmptyPortfolio()).code, 'empty_portfolio');
});

test('large accumulated positions split review trades within the per-transaction limit', () => {
  const value = portfolio(buy(equity, 10000000, 'large-1'), buy(equity, 10000000, 'large-2'));
  const changed = { ...profile, horizon: 'under1' };
  const changedApproach = derivePersona(changed).approaches[0];
  const result = propose(value, { profile: changed, approach: changedApproach });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.proposal.trades.length, 4);
  assert.ok(result.proposal.trades.every(tx => tx.amount <= 10000000));
  assert.equal(result.proposal.estimatedBuyAmount, 20000000);
  const done = apply(value, result.proposal, { profileSignature: profileSignature(changed), approachId: changedApproach.id });
  assert.equal(done.ok, true, done.error);
  const holdings = deriveHoldings(done.portfolio, catalog, { now });
  assert.equal(holdings.currentValue, 20000000);
  assert.deepEqual(holdings.holdings.map(holding => holding.fundId), ['debt']);
});

test('approval rejects replay, changed profile or mix, changed ledger, expired or changed quotes', () => {
  const value = portfolio(buy(equity, 1000));
  const { proposal } = propose(value);
  assert.equal(apply(value, proposal, { profileSignature: profileSignature({ ...profile, goal: 'education' }) }).code, 'profile_changed');
  assert.equal(apply(value, proposal, { approachId: 'measured-core' }).code, 'profile_changed');
  assert.equal(apply(value, proposal, { approachId: undefined }).code, 'profile_changed');
  assert.equal(apply(portfolio(...value.transactions, buy(debt, 50, 'new-buy')), proposal).code, 'portfolio_changed');
  assert.equal(apply(value, proposal, { now: '2026-11-01T10:15:00.001Z' }).code, 'expired_proposal');
  assert.equal(apply(value, proposal, { catalog: [fund('equity', 'equity', 101), debt] }).code, 'quote_changed');
  const done = apply(value, proposal);
  assert.equal(done.ok, true);
  assert.equal(apply(done.portfolio, proposal).code, 'already_applied');
});

test('tampered oversells and unbalanced trade amounts cannot be applied', () => {
  const value = portfolio(buy(equity, 1000));
  const { proposal } = propose(value);
  const unbalanced = structuredClone(proposal);
  unbalanced.trades[1].amount = 500;
  unbalanced.trades[1].units = 50;
  assert.equal(apply(value, unbalanced).code, 'unbalanced_proposal');
  const oversold = structuredClone(proposal);
  oversold.trades[0].amount = 1100;
  oversold.trades[0].units = 11;
  oversold.trades[1].amount = 1100;
  oversold.trades[1].units = 110;
  assert.equal(apply(value, oversold).code, 'invalid_ledger');
  assert.equal(apply(value, { ...proposal, trades: [...proposal.trades].reverse() }).code, 'invalid_trade_order');
  assert.equal(value.transactions.length, 1);
});

test('a within-threshold review records a check-in without fabricating trades or future holdings', () => {
  const value = portfolio(buy(equity, 620), buy(debt, 380));
  const { proposal } = propose(value);
  assert.equal(proposal.noChanges, true);
  assert.deepEqual(proposal.trades, []);
  assert.deepEqual(proposal.afterAllocation, proposal.currentAllocation);
  const done = apply(value, proposal);
  assert.equal(done.ok, true);
  assert.deepEqual(done.portfolio.transactions, value.transactions);
  assert.equal(done.portfolio.reviewHistory[0].kind, 'check-in');
  assert.equal(apply(done.portfolio, proposal).code, 'already_applied');
});

test('total simulated change survives realization and reinvestment, including losses and zero change', () => {
  const value = portfolio(buy(equity, 1000));
  const changed = { ...profile, horizon: 'under1' };
  const changedApproach = derivePersona(changed).approaches[0];
  for (const [currentNav, expectedGain] of [[120, 200], [80, -200], [100, 0]]) {
    const currentCatalog = [fund('equity', 'equity', currentNav), debt];
    const result = propose(value, { catalog: currentCatalog, profile: changed, approach: changedApproach });
    assert.equal(result.ok, true, result.error);
    const done = apply(value, result.proposal, { catalog: currentCatalog, profileSignature: profileSignature(changed), approachId: changedApproach.id });
    assert.equal(done.ok, true, done.error);
    const metrics = deriveHoldings(done.portfolio, currentCatalog, { now });
    assert.equal(metrics.unrealizedGain, 0);
    assert.equal(metrics.realizedGain, expectedGain);
    assert.equal(metrics.netContributions, 1000);
    assert.equal(metrics.totalGain, expectedGain);
    assert.equal(metrics.totalGainPercent, expectedGain / 10);
    assert.equal(metrics.totalGain, metrics.realizedGain + metrics.unrealizedGain);
  }
});

test('quarterly and six-month reviews are calendar schedules with month-end clamping', () => {
  const value = { ...createEmptyPortfolio(), lastReviewedAt: '2026-08-31T10:00:00.000Z',
    goalSignatureAtReview: profileSignature(profile) };
  const halfYear = deriveReviewStatus(value, { now, profileSignature: profileSignature(profile) });
  assert.equal(halfYear.nextReviewAt, '2027-02-28T10:00:00.000Z');
  assert.equal(halfYear.due, false);
  const quarter = deriveReviewStatus({ ...value, reviewFrequencyMonths: 3 }, { now: '2026-11-30T10:00:00.000Z' });
  assert.equal(quarter.nextReviewAt, '2026-11-30T10:00:00.000Z');
  assert.equal(quarter.due, true);
  assert.equal(deriveReviewStatus(value, { now, profileSignature: profileSignature({ ...profile, goal: 'home' }) }).goalChanged, true);
  assert.equal(deriveReviewStatus(portfolio(buy(equity, 1000)), { now }).nextReviewAt, '2027-05-01T10:00:00.000Z');
  assert.equal(deriveReviewStatus(createEmptyPortfolio(), { now }).nextReviewAt, null);
});

test('review scheduling adds months in the Indian calendar across UTC date boundaries', () => {
  const marchFirstIndia = { ...createEmptyPortfolio(), lastReviewedAt: '2026-02-28T19:30:00.000Z' };
  const sixMonths = deriveReviewStatus(marchFirstIndia, { now: '2026-08-31T19:29:59.999Z' });
  assert.equal(sixMonths.nextReviewAt, '2026-08-31T19:30:00.000Z'); // 1 September, 01:00 IST.
  assert.equal(sixMonths.due, false);
  assert.equal(deriveReviewStatus(marchFirstIndia, { now: sixMonths.nextReviewAt }).due, true);
  const indiaMonthEnd = { ...createEmptyPortfolio(), reviewFrequencyMonths: 3,
    lastReviewedAt: '2026-01-30T19:00:00.000Z' }; // 31 January, 00:30 IST.
  assert.equal(deriveReviewStatus(indiaMonthEnd, { now }).nextReviewAt, '2026-04-29T19:00:00.000Z'); // 30 April, 00:30 IST.
});

test('alternative offers select one strongest eligible historical peer over identical current windows', () => {
  const held = withReturn({ ...equity, fundId: 'parent-equity' }, 8);
  const weak = withReturn(fund('weak'), 7);
  const middle = withReturn(fund('middle'), 10);
  const best = withReturn({ ...fund('best'), fundId: 'parent-best' }, 12);
  const otherCategory = withReturn(fund('other-category', 'equity', 100, 'large_cap'), 99);
  const differentWindow = withReturn(fund('different-window'), 50, { startDate: '2023-10-29' });
  const stale = { ...withReturn(fund('old-cutoff'), 80), provenance: { performanceCutoff: '2026-10-01' } };
  const missing = withReturn(fund('missing-date'), 90, { date: null });
  const source = [held, weak, middle, best, otherCategory, differentWindow, stale, missing, debt];
  const before = structuredClone(source);
  const value = portfolio(buy(held, 600), buy(debt, 400));
  const alternatives = findRebalanceAlternatives({ portfolio: value, catalog: source, profile, approach, now });
  assert.deepEqual(alternatives.map(item => [item.heldFundId, item.candidateFundId, item.heldReturn, item.candidateReturn]), [['equity', 'best', 8, 12]]);
  assert.deepEqual(alternatives[0].window, { startDate: '2023-10-30', endDate: '2026-10-30', cutoffDate: '2026-11-01' });
  assert.ok(alternatives[0].reason.includes('future outcomes can differ'));
  assert.deepEqual(source, before);
  const unselected = propose(value, { catalog: source });
  assert.equal(unselected.ok, true);
  assert.equal(unselected.proposal.noChanges, true);
  assert.deepEqual(unselected.proposal.trades, []);
  assert.deepEqual(unselected.proposal.alternativeOffers, alternatives);
  assert.deepEqual(unselected.proposal.replacements, []);
});

test('historical alternative offers exclude stale quotes, unsupported categories and non-improving peers', () => {
  const held = withReturn(equity, -2);
  const better = withReturn(fund('better'), 0);
  const value = portfolio(buy(held, 600), buy(debt, 400));
  const args = { portfolio: value, profile, approach, now };
  assert.equal(findRebalanceAlternatives({ ...args, catalog: [held, better, debt] }).length, 1);
  assert.deepEqual(findRebalanceAlternatives({ ...args, catalog: [held, withReturn(better, -2), debt] }), []);
  assert.deepEqual(findRebalanceAlternatives({ ...args, catalog: [held, { ...better, nav: { ...better.nav, date: '2026-10-24' } }, debt] }), []);
  const shortProfile = { ...profile, horizon: 'under1' };
  assert.deepEqual(findRebalanceAlternatives({ ...args, profile: shortProfile, approach: derivePersona(shortProfile).approaches[0], catalog: [held, better, debt] }), []);
  assert.deepEqual(findRebalanceAlternatives({ ...args, catalog: [held, { ...better, category: 'sectoral' }, debt] }), []);
});

test('an explicitly selected historical replacement keeps the asset mix and cash value unchanged', () => {
  const held = withReturn(equity, 8);
  const candidate = withReturn({ ...fund('replacement', 'equity', 50), fundId: 'parent-replacement' }, 12);
  const source = [held, candidate, debt];
  const value = portfolio(buy(held, 600), buy(debt, 400));
  const before = structuredClone(value);
  const replacements = [{ heldFundId: 'equity', candidateFundId: 'replacement' }];
  const result = propose(value, { catalog: source, replacements });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.proposal.replacements, replacements);
  assert.deepEqual(result.proposal.trades.map(tx => [tx.type, tx.fundId, tx.amount]), [['sell', 'equity', 600], ['buy', 'replacement', 600]]);
  assert.equal(result.proposal.noChanges, false);
  assert.equal(result.proposal.estimatedBuyAmount, result.proposal.estimatedSellAmount);
  const applied = apply(value, result.proposal, { catalog: source });
  assert.equal(applied.ok, true, applied.error);
  const metrics = deriveHoldings(applied.portfolio, source, { now });
  assert.equal(metrics.currentValue, 1000);
  assert.equal(metrics.holdings.find(item => item.fundId === 'replacement').currentValue, 600);
  assert.equal(metrics.holdings.some(item => item.fundId === 'equity'), false);
  assert.deepEqual(value, before);
  assert.equal(apply(applied.portfolio, result.proposal, { catalog: source }).code, 'already_applied');
});

test('allocation changes and selected alternatives net to original holdings without oversells', () => {
  const held = withReturn(equity, 8);
  const candidate = withReturn(fund('replacement'), 12);
  const source = [held, candidate, debt];
  for (const equityAmount of [300, 1000]) {
    const transactions = [buy(held, equityAmount)];
    if (equityAmount < 1000) transactions.push(buy(debt, 1000 - equityAmount));
    const value = portfolio(...transactions);
    const result = propose(value, { catalog: source, replacements: [{ heldFundId: 'equity', candidateFundId: 'replacement' }] });
    assert.equal(result.ok, true, result.error);
    const firstBuy = result.proposal.trades.findIndex(tx => tx.type === 'buy');
    assert.ok(result.proposal.trades.slice(0, firstBuy).every(tx => tx.type === 'sell'));
    assert.ok(result.proposal.trades.slice(firstBuy).every(tx => tx.type === 'buy'));
    assert.equal(result.proposal.trades.find(tx => tx.fundId === 'equity').amount, equityAmount);
    const applied = apply(value, result.proposal, { catalog: source });
    assert.equal(applied.ok, true, applied.error);
    const metrics = deriveHoldings(applied.portfolio, source, { now });
    assert.equal(metrics.currentValue, 1000);
    assert.equal(metrics.holdings.find(item => item.fundId === 'replacement').currentValue, 600);
    assert.equal(metrics.holdings.find(item => item.fundId === 'debt').currentValue, 400);
  }
});

test('replacement choices must still match offers and cannot share sources or destinations', () => {
  const held = withReturn(equity, 8);
  const otherHeld = withReturn(fund('other-held'), 9);
  const candidate = withReturn(fund('replacement'), 12);
  const otherCategory = withReturn(fund('large-cap', 'equity', 100, 'large_cap'), 25);
  const source = [held, otherHeld, candidate, otherCategory, debt];
  const value = portfolio(buy(held, 300), buy(otherHeld, 300), buy(debt, 400));
  const pair = { heldFundId: 'equity', candidateFundId: 'replacement' };
  assert.equal(propose(value, { catalog: source, replacements: [{ ...pair, candidateFundId: 'large-cap' }] }).code, 'invalid_replacement');
  assert.equal(propose(value, { catalog: source, replacements: [pair, pair] }).code, 'conflicting_replacements');
  assert.equal(propose(value, { catalog: source, replacements: [pair, { heldFundId: 'other-held', candidateFundId: 'replacement' }] }).code, 'conflicting_replacements');
  assert.equal(propose(value, { catalog: [held, otherHeld, withReturn(candidate, 7), debt], replacements: [pair] }).code, 'invalid_replacement');
  assert.equal(propose(value, { catalog: source, replacements: null }).code, 'invalid_replacement');
});
