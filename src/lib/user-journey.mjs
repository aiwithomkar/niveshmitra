import { derivePersona } from './investor-persona.mjs';
import { normalizeProfile, normalizeUserData, profileSignature } from './local-user-store.mjs';

const PAGES = new Set(['profile', 'persona', 'discover', 'portfolio', 'cart', 'rebalance', 'checkins']);

function offeredApproach(profile, approachId) {
  return typeof approachId === 'string'
    && derivePersona(profile).approaches.some(approach => approach.id === approachId);
}

/** Commits a completed form; a meaningful edit requires a fresh persona review. */
export function applyProfile(data, profile) {
  const current = normalizeUserData(data);
  const nextProfile = normalizeProfile(profile);
  if (!nextProfile) {
    return { ...current, personaConfirmation: null, selectedPortfolioId: null, lastPage: 'profile' };
  }
  const changed = profileSignature(nextProfile) !== profileSignature(current.profile);
  return {
    ...current,
    profile: nextProfile,
    draft: Object.fromEntries(Object.entries(nextProfile).map(([key, value]) => [key, String(value)])),
    personaConfirmation: changed ? null : current.personaConfirmation,
    selectedPortfolioId: changed ? null : current.selectedPortfolioId,
    lastPage: 'persona',
  };
}

/** Confirmation only applies to the current profile and an approach it actually offers. */
export function confirmPersona(data, approachId, { now } = {}) {
  const current = normalizeUserData(data);
  const instant = now instanceof Date ? now : new Date(now ?? Date.now());
  if (!current.profile || !offeredApproach(current.profile, approachId)
    || !Number.isFinite(instant.getTime())) {
    return { ...current, personaConfirmation: null, selectedPortfolioId: null, lastPage: current.profile ? 'persona' : 'profile' };
  }
  return {
    ...current,
    personaConfirmation: { signature: profileSignature(current.profile), confirmedAt: instant.toISOString() },
    selectedPortfolioId: approachId,
    lastPage: 'discover',
  };
}

export function canExplore(data) {
  const current = normalizeUserData(data);
  return Boolean(current.profile && current.personaConfirmation
    && current.personaConfirmation.signature === profileSignature(current.profile)
    && offeredApproach(current.profile, current.selectedPortfolioId));
}

/** Gate navigation after reload, profile edits, or a changed approach catalog. */
export function resolvePage(data, requested = data?.lastPage) {
  const current = normalizeUserData(data);
  if (['portfolio', 'cart', 'rebalance', 'checkins'].includes(requested)) return requested;
  const destination = requested === 'saved' ? 'discover' : requested;
  if (!current.profile) return 'profile';
  if (destination === 'profile' || destination === 'persona') return destination;
  const explore = canExplore(current);
  if (!PAGES.has(destination)) return explore ? 'discover' : 'persona';
  return explore ? destination : 'persona';
}
