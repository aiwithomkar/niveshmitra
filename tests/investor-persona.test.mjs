import test from 'node:test';
import assert from 'node:assert/strict';
import { derivePersona, rankWithinCategories, sortRankedByCategory } from '../src/lib/investor-persona.mjs';
import { screenFunds } from '../src/lib/fund-screening.mjs';

const now = '2026-11-01T12:00:00Z';
const base = { name: 'Riya', age: 29, monthlyAmount: 10000, goal: 'wealth', horizon: '5plus', comfort: 'balanced' };
const metric = (value, extra = {}) => ({ value, status: 'available', kind: 'cagr', startDate: '2023-10-30', date: '2026-10-30', ...extra });
const fund = (id, category, assetClass, value, extra = {}) => ({ id, name: `Fund ${id}`, category, assetClass,
  nav: { value: 100, status: 'available', date: '2026-10-30' }, returns: { threeYear: metric(value), oneYear: metric(value, { kind: 'total_return', startDate: '2025-10-30' }) }, ...extra });
const names = rows => rows.map(row => row.id);

test('persona uses the original six answers deterministically without mutating them', () => {
  const source = structuredClone(base);
  const one = derivePersona(source);
  assert.deepEqual(one, derivePersona(source));
  assert.equal(one.id, 'balanced-planner');
  assert.equal(one.approaches[0].allocation.find(row => row.assetClass === 'equity').percent, 60);
  assert.deepEqual(source, base);
  assert.notEqual(one.screeningProfile, source);
  assert.deepEqual(one.screeningProfile, source);
  assert.ok(one.considerations.some(text => text.includes('not an official risk rating')));
  assert.ok(one.considerations.some(text => text.includes('Emergency reserves, income stability and other commitments are not assessed')));
  assert.deepEqual(one.traits.map(trait => trait.label), ['Time horizon', 'Comfort preference', 'Your goal', 'Monthly contribution']);
});

test('short horizons dominate high comfort and preserve the stated preference', () => {
  const persona = derivePersona({ ...base, horizon: 'under1', comfort: 'growth' });
  assert.equal(persona.id, 'liquidity-first');
  assert.equal(persona.screeningProfile.comfort, 'growth');
  assert.deepEqual(persona.approaches[0].allocation, [{ assetClass: 'debt', label: 'Selected debt', percent: 100 }]);
  const candidates = [fund('debt', 'liquid_sebi', 'debt', 6), fund('equity', 'flexi_cap', 'equity', 15), fund('hybrid', 'balanced_advantage', 'hybrid', 10)];
  assert.deepEqual(names(screenFunds(candidates, persona.screeningProfile, { now })), ['debt']);
});

test('missing and legacy optional fields do not silently narrow the six-field journey', () => {
  const expected = derivePersona({ ...base, comfort: 'growth' });
  for (const changes of [{}, { experience: 'new', emergencyBuffer: 'unknown', incomeStability: 'unknown' }, { emergencyBuffer: 'none' }, { emergencyBuffer: 'building' }, { incomeStability: 'variable' }, { emergencyBuffer: 'ready', incomeStability: 'stable' }]) {
    const profile = { ...base, comfort: 'growth', ...changes };
    const persona = derivePersona(profile);
    assert.equal(persona.id, 'growth-explorer');
    assert.equal(persona.screeningProfile.comfort, 'growth');
    assert.equal(profile.comfort, 'growth');
    assert.equal(persona.screeningProfile.horizon, profile.horizon);
    assert.deepEqual(persona.approaches, expected.approaches);
    assert.deepEqual(persona.reasons, expected.reasons);
    assert.deepEqual(persona.traits, expected.traits);
    const candidates = [fund('debt', 'liquid_sebi', 'debt', 6), fund('equity', 'flexi_cap', 'equity', 15)];
    assert.deepEqual(names(screenFunds(candidates, persona.screeningProfile, { now })), ['debt', 'equity']);
  }
});

test('goal and monthly amount personalize the summary without changing category or allocation rules', () => {
  const persona = derivePersona({ ...base, name: 'Aarav', age: 60, goal: 'retirement', monthlyAmount: 25000 });
  assert.ok(persona.reasons.some(reason => reason.includes('retirement')));
  assert.ok(persona.approaches.every(option => option.rationale.includes('retirement')));
  assert.equal(persona.traits.find(trait => trait.label === 'Monthly contribution').value, '₹25,000 / month');
  assert.equal(persona.id, derivePersona(base).id);
  assert.deepEqual(persona.approaches.map(option => option.allocation), derivePersona(base).approaches.map(option => option.allocation));
  assert.ok(persona.considerations.some(text => text.includes('Time horizon and comfort determine the categories shown')));
});

test('portfolio approaches are bounded illustrations totaling 100 without invented track records', () => {
  for (const horizon of ['under1', '1to3', '3to5', '5plus']) {
    for (const comfort of ['steady', 'balanced', 'growth']) {
      const persona = derivePersona({ ...base, horizon, comfort });
      assert.ok(persona.approaches.length >= 1 && persona.approaches.length <= 2);
      for (const option of persona.approaches) {
        assert.equal(option.allocation.reduce((sum, item) => sum + item.percent, 0), 100);
        assert.ok(option.allocation.every(item => item.percent > 0 && item.percent <= 100));
        assert.equal(option.returns, undefined);
        assert.ok(option.notes.some(note => note.includes('No historical portfolio return')));
      }
    }
  }
  assert.equal(derivePersona({ ...base, comfort: 'growth' }).approaches[0].allocation[0].percent, 80);
  assert.deepEqual(derivePersona({}).approaches, []);
});

test('ranks require the same category, return convention, and complete observation window', () => {
  const rows = [fund('a', 'flexi_cap', 'equity', 10), fund('b', 'flexi_cap_sebi', 'equity', 12), fund('c', 'liquid_sebi', 'debt', 7),
    fund('d', 'liquid_sebi', 'debt', 9, { returns: { threeYear: metric(9, { date: '2026-10-31' }) } })];
  const ranked = rankWithinCategories(rows, 'threeYear', { now });
  assert.deepEqual(ranked.map(row => row.peerRank), [2, 1, null, null]);
  assert.equal(ranked[0].peerCount, 2);
  assert.equal(ranked[2].rankReason, 'insufficient_comparable_peers');
  assert.equal(rows[0].peerRank, undefined);
  assert.deepEqual(ranked[0].comparableWindow, { startDate: '2023-10-30', endDate: '2026-10-30', kind: 'cagr' });
});

test('current Bharosa monthly cutoff remains comparable throughout its Indian calendar month', () => {
  const rows = [fund('a', 'flexi_cap', 'equity', 10, { provenance: { performanceCutoff: '2026-11-01' } }),
    fund('b', 'flexi_cap', 'equity', 12, { provenance: { performanceCutoff: '2026-11-01' } })];
  for (const monthlyNow of ['2026-11-15T12:00:00Z', '2026-11-30T18:29:59Z']) {
    const ranked = rankWithinCategories(rows, 'threeYear', { now: monthlyNow });
    assert.deepEqual(ranked.map(row => row.peerRank), [2, 1]);
    assert.deepEqual(ranked[0].comparableWindow, {
      startDate: '2023-10-30', endDate: '2026-10-30', kind: 'cagr', cutoffDate: '2026-11-01',
    });
  }
  assert.ok(rankWithinCategories(rows, 'threeYear', { now: '2026-11-30T18:30:00Z' })
    .every(row => row.peerRank === null && row.rankReason === 'stale_return'));
});

test('monthly provenance rejects old or invalid cutoffs and observations outside its allowed window', () => {
  const scenario = (cutoff, end) => [fund('a', 'flexi_cap', 'equity', 10, {
    provenance: { performanceCutoff: cutoff }, returns: { threeYear: metric(10, { date: end }) },
  }), fund('b', 'flexi_cap', 'equity', 12, {
    provenance: { performanceCutoff: cutoff }, returns: { threeYear: metric(12, { date: end }) },
  })];
  for (const [cutoff, end, reason] of [
    ['2026-10-01', '2026-09-30', 'stale_return'],
    ['2026-12-01', '2026-11-01', 'future_or_invalid_date'],
    ['2026-11-01', '2026-11-02', 'window_outside_cutoff'],
    ['2026-11-01', '2026-10-24', 'stale_return'],
    ['2026-11-02', '2026-11-01', 'invalid_monthly_cutoff'],
    ['2026-02-30', '2026-11-01', 'invalid_monthly_cutoff'],
    ['', '2026-11-01', 'invalid_monthly_cutoff'],
  ]) {
    const ranked = rankWithinCategories(scenario(cutoff, end), 'threeYear', { now: '2026-11-15T12:00:00Z' });
    assert.ok(ranked.every(row => row.peerRank === null && row.rankReason === reason), `${cutoff}: ${end}`);
  }
  // Seven days before the cutoff is accepted, even when today is much later.
  assert.deepEqual(rankWithinCategories(scenario('2026-11-01', '2026-10-25'), 'threeYear', { now: '2026-11-15T12:00:00Z' })
    .map(row => row.peerRank), [2, 1]);
});

test('observations without cutoff provenance keep the seven-day daily freshness rule', () => {
  const rows = [fund('a', 'flexi_cap', 'equity', 10), fund('b', 'flexi_cap', 'equity', 12, { provenance: { performanceCutoff: null } })];
  assert.deepEqual(rankWithinCategories(rows, 'threeYear', { now: '2026-11-06T12:00:00Z' }).map(row => row.peerRank), [2, 1]);
  assert.ok(rankWithinCategories(rows, 'threeYear', { now: '2026-11-07T12:00:00Z' })
    .every(row => row.peerRank === null && row.rankReason === 'stale_return'));
});

test('unknown, missing, stale, future, or unverified windows are never ranked', () => {
  const invalid = [
    fund('missing-category', null, 'equity', 9),
    fund('unknown-category-a', 'mystery', 'equity', 9),
    fund('unknown-category-b', 'mystery', 'equity', 10),
    fund('mismatched-category-a', 'flexi_cap', 'debt', 9),
    fund('mismatched-category-b', 'flexi_cap', 'debt', 10),
    fund('unknown-asset', 'flexi_cap', 'unknown', 9),
    fund('missing-value', 'flexi_cap', 'equity', null),
    fund('missing-window', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { startDate: null }) } }),
    fund('old', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { date: '2026-10-24' }) } }),
    fund('future', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { date: '2026-11-02' }) } }),
    fund('wrong-kind', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { kind: 'total_return' }) } }),
    fund('bad-date', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { startDate: '2023-02-30' }) } }),
    fund('inverted', 'flexi_cap', 'equity', 9, { returns: { threeYear: metric(9, { startDate: '2026-10-31' }) } }),
  ];
  for (const row of rankWithinCategories(invalid, 'threeYear', { now })) assert.equal(row.peerRank, null);
  assert.ok(rankWithinCategories(invalid, 'unknown', { now }).every(row => row.rankReason === 'unsupported_period'));
  assert.ok(rankWithinCategories(invalid, 'toString', { now }).every(row => row.rankReason === 'unsupported_period'));
  assert.ok(rankWithinCategories(invalid.slice(0, 5), 'threeYear', { now }).every(row => row.rankReason === 'category_unavailable'));
});

test('category ordering preserves negative returns, zero, tied ranks, and separate groups', () => {
  const rows = [fund('a', 'flexi_cap', 'equity', -3), fund('b', 'flexi_cap', 'equity', 0), fund('c', 'flexi_cap', 'equity', -3), fund('d', 'liquid_sebi', 'debt', 15), fund('e', 'liquid_sebi', 'debt', 10)];
  const result = sortRankedByCategory(rows, 'threeYear', { now });
  assert.deepEqual(names(result), ['b', 'a', 'c', 'd', 'e']);
  assert.deepEqual(result.map(row => row.peerRank), [1, 2, 2, 1, 2]);
  assert.deepEqual(names(rows), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(rankWithinCategories(rows, 'oneYear', { now })[0].performanceLabel.includes('1Y return'), true);
});

test('generic index categories are separated by a recognized underlying benchmark', () => {
  const rows = [fund('n1', 'index_fund', 'equity', 10, { name: 'One Nifty 50 Index Fund' }), fund('n2', 'index_fund', 'equity', 11, { name: 'Two Nifty 50 Index Fund' }), fund('s1', 'index_fund', 'equity', 12, { name: 'BSE Sensex Index Fund' }), fund('sector', 'index_fund', 'equity', 30, { name: 'Nifty Pharma Index Fund' })];
  const ranked = rankWithinCategories(rows, 'threeYear', { now });
  assert.deepEqual(ranked.map(row => row.peerRank), [2, 1, null, null]);
  assert.equal(ranked[0].peerGroup, 'Nifty 50 Index');
  assert.equal(ranked[3].rankReason, 'category_unavailable');
});
