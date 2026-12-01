import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultUserData, createLocalUserStore, profileSignature } from '../src/lib/local-user-store.mjs';
import { applyProfile, canExplore, confirmPersona, resolvePage } from '../src/lib/user-journey.mjs';

const profile = {
  name: 'Asha Shah', age: 30, monthlyAmount: 10000, goal: 'wealth', horizon: '5plus',
  comfort: 'balanced',
};
const now = '2026-11-01T10:00:00.000Z';
const completed = () => confirmPersona(applyProfile(createDefaultUserData(), profile), 'balanced-core', { now });

test('new user must submit a valid profile and confirm an offered approach before exploring', () => {
  const empty = createDefaultUserData();
  assert.equal(resolvePage(empty, 'discover'), 'profile');
  assert.equal(canExplore(empty), false);
  const entered = applyProfile(empty, profile);
  assert.equal(entered.lastPage, 'persona');
  assert.equal(entered.draft.age, '30');
  assert.equal(entered.draft.monthlyAmount, '10000');
  assert.deepEqual(Object.keys(entered.draft), Object.keys(profile));
  assert.equal(canExplore(entered), false);
  assert.equal(resolvePage(entered, 'discover'), 'persona');
  const confirmed = confirmPersona(entered, 'balanced-core', { now });
  assert.equal(confirmed.selectedPortfolioId, 'balanced-core');
  assert.deepEqual(confirmed.personaConfirmation, { signature: profileSignature(profile), confirmedAt: now });
  assert.equal(confirmed.lastPage, 'discover');
  assert.equal(canExplore(confirmed), true);
  assert.equal(resolvePage(confirmed), 'discover');
  assert.equal(empty.profile, null);
  assert.equal(entered.personaConfirmation, null);
});

test('a material profile edit invalidates confirmation and selection but preserves bookmarks and preferences', () => {
  const current = { ...completed(), savedIds: ['119598', 'fund-two'],
    preferences: { sort: 'return1y', category: 'equity', search: 'index', historyOnly: true } };
  const before = structuredClone(current);
  const edited = applyProfile(current, { ...profile, horizon: 'under1' });
  assert.equal(edited.personaConfirmation, null);
  assert.equal(edited.selectedPortfolioId, null);
  assert.equal(edited.lastPage, 'persona');
  assert.equal(edited.profile.horizon, 'under1');
  assert.deepEqual(edited.savedIds, current.savedIds);
  assert.deepEqual(edited.preferences, current.preferences);
  assert.equal(resolvePage(edited, 'saved'), 'persona');
  assert.deepEqual(current, before);
});

test('semantically unchanged profile preserves its confirmation and selected approach', () => {
  const current = completed();
  const resubmitted = applyProfile(current, { ...profile, name: '  Asha   Shah  ' });
  assert.equal(resubmitted.profile.name, 'Asha Shah');
  assert.deepEqual(resubmitted.personaConfirmation, current.personaConfirmation);
  assert.equal(resubmitted.selectedPortfolioId, current.selectedPortfolioId);
  assert.equal(resubmitted.lastPage, 'persona');
  assert.equal(canExplore(resubmitted), true);
});

test('invalid submitted profile never establishes exploration eligibility', () => {
  for (const invalid of [null, {}, { ...profile, age: '30' }, { ...profile, monthlyAmount: Infinity }]) {
    const result = applyProfile(completed(), invalid);
    assert.equal(result.lastPage, 'profile');
    assert.equal(result.personaConfirmation, null);
    assert.equal(result.selectedPortfolioId, null);
    assert.equal(canExplore(result), false);
    assert.deepEqual(result.profile, profile);
  }
  assert.equal(applyProfile(createDefaultUserData(), {}).profile, null);
});

test('unknown, unsupported, and previously valid approaches cannot confirm another persona', () => {
  const current = completed();
  for (const approach of ['growth-core', 'made-up', '', null, {}, ['balanced-core']]) {
    const rejected = confirmPersona(current, approach, { now });
    assert.equal(rejected.personaConfirmation, null);
    assert.equal(rejected.selectedPortfolioId, null);
    assert.equal(rejected.lastPage, 'persona');
    assert.equal(canExplore(rejected), false);
  }
  const nearTerm = applyProfile(current, { ...profile, horizon: 'under1' });
  assert.equal(canExplore(confirmPersona(nearTerm, 'balanced-core', { now })), false);
  assert.equal(canExplore(confirmPersona(nearTerm, 'liquidity-first', { now })), true);
  assert.equal(confirmPersona(createDefaultUserData(), 'balanced-core', { now }).lastPage, 'profile');
});

test('confirmation validates timestamp and profile signature rather than a truthy flag', () => {
  const current = completed();
  assert.equal(canExplore({ ...current, profile: { ...profile, monthlyAmount: 15000 } }), false);
  assert.equal(canExplore({ ...current, personaConfirmation: true }), false);
  assert.equal(canExplore({ ...current, personaConfirmation: { ...current.personaConfirmation, confirmedAt: 'invalid' } }), false);
  assert.equal(canExplore({ ...current, selectedPortfolioId: 'growth-core' }), false);
  assert.equal(canExplore(confirmPersona(current, 'balanced-core', { now: 'invalid' })), false);
  assert.equal(confirmPersona(current, 'balanced-core', { now: new Date(now) }).personaConfirmation.confirmedAt, now);
});

test('routing gates discovery and migrates the legacy saved route', () => {
  const draft = applyProfile(createDefaultUserData(), profile);
  const confirmed = completed();
  for (const page of ['profile', 'persona', 'discover', 'saved']) {
    assert.equal(resolvePage(createDefaultUserData(), page), 'profile');
    assert.equal(resolvePage(confirmed, page), page === 'saved' ? 'discover' : page);
    assert.equal(resolvePage(draft, page), ['discover', 'saved'].includes(page) ? 'persona' : page);
  }
  assert.equal(resolvePage(draft, 'unknown'), 'persona');
  assert.equal(resolvePage(confirmed, 'unknown'), 'discover');
  assert.equal(resolvePage(null), 'profile');
  assert.equal(resolvePage({ ...confirmed, selectedPortfolioId: 'retired-approach', lastPage: 'saved' }), 'persona');
});

test('confirmed journey survives storage reload with the same profile, selected mix, and bookmarks', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const ready = { ...completed(), savedIds: ['119598'], lastPage: 'saved' };
  assert.equal(createLocalUserStore(storage).save(ready).ok, true);
  const { data, error } = createLocalUserStore(storage).load();
  assert.equal(error, null);
  assert.equal(resolvePage(data), 'discover');
  assert.equal(canExplore(data), true);
  assert.deepEqual(data.savedIds, ready.savedIds);
  assert.equal(data.selectedPortfolioId, 'balanced-core');
});

test('portfolio stays accessible while a user edits goals but purchases still require persona confirmation', () => {
  const current = completed();
  const portfolio = { ...current.portfolio, transactions: [{ id: 'buy-1', type: 'buy', fundId: '119598',
    fundName: 'Example fund', assetClass: 'equity', category: 'large_cap', amount: 10000, units: 100,
    nav: 100, navDate: '2026-10-30', createdAt: now }], lastReviewedAt: now,
    goalSignatureAtReview: profileSignature(profile), reviewHistory: [{ id: 'review-1', reviewedAt: now,
      profileSignature: profileSignature(profile), kind: 'check-in', summary: 'Reviewed current goals.' }] };
  const edited = applyProfile({ ...current, portfolio }, { ...profile, goal: 'home', horizon: '1to3' });
  assert.deepEqual(edited.portfolio, portfolio);
  assert.notEqual(edited.portfolio.goalSignatureAtReview, profileSignature(edited.profile));
  assert.equal(canExplore(edited), false);
  assert.equal(resolvePage(edited, 'portfolio'), 'portfolio');
  assert.equal(resolvePage({ ...edited, profile: null }, 'portfolio'), 'portfolio');
  assert.equal(resolvePage(createDefaultUserData(), 'portfolio'), 'portfolio');
  assert.equal(resolvePage({ ...edited, profile: null }, 'discover'), 'profile');
  assert.equal(canExplore({ ...edited, profile: null }), false);
  assert.deepEqual(confirmPersona(edited, 'near-term-debt', { now }).portfolio, portfolio);
});

test('profile edits preserve the cart and allow its review without granting checkout permission', () => {
  const cart = [{ id: 'cart-1', fundId: '119598', amount: 5000, addedAt: now }];
  const current = { ...completed(), cart };
  const changed = applyProfile(current, { ...profile, goal: 'education' });
  assert.deepEqual(changed.cart, cart);
  assert.deepEqual(changed.portfolio.transactions, []);
  assert.equal(canExplore(changed), false);
  for (const page of ['cart', 'rebalance', 'portfolio', 'checkins']) {
    assert.equal(resolvePage(changed, page), page);
    assert.equal(resolvePage({ ...changed, profile: null }, page), page);
    assert.equal(resolvePage(createDefaultUserData(), page), page);
  }
  assert.equal(resolvePage(changed, 'saved'), 'persona');
  assert.equal(resolvePage(current, 'saved'), 'discover');
  const reconfirmed = confirmPersona(changed, 'balanced-core', { now });
  assert.deepEqual(reconfirmed.cart, cart);
  assert.equal(canExplore(reconfirmed), true);
  assert.deepEqual(current.cart, cart);
});
