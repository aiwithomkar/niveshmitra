/** Browser-local user data. The storage adapter is injected so this can be replaced later. */
export const STORAGE_KEY = 'folio.local-user.v1';
export const STORAGE_VERSION = 1;

const GOALS = new Set(['wealth', 'retirement', 'home', 'education']);
const HORIZONS = new Set(['under1', '1to3', '3to5', '5plus']);
const COMFORTS = new Set(['steady', 'balanced', 'growth']);
const PAGES = new Set(['profile', 'persona', 'discover', 'portfolio', 'cart', 'rebalance', 'checkins']);
const UNGATED_PAGES = new Set(['portfolio', 'cart', 'rebalance', 'checkins']);
const SORTS = new Set(['name', 'return1y', 'return3y', 'aum']);
const CATEGORIES = new Set(['all', 'equity', 'debt', 'hybrid']);
const MAX_SAVED_FUNDS = 500;
const MAX_STORED_CHARACTERS = 2_000_000;
const MAX_PORTFOLIO_TRANSACTIONS = 2000;
const MAX_REVIEW_HISTORY = 500;
const ASSET_CLASSES = new Set(['equity', 'debt', 'hybrid', 'other']);
const DRAFT_FIELDS = {
  name: 60, age: 8, monthlyAmount: 32, goal: 32, horizon: 32, comfort: 32,
};
const DRAFT_ENUMS = { goal: GOALS, horizon: HORIZONS, comfort: COMFORTS };

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const validId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
const positiveNumber = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const boundedText = (value, maximum) => typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;

export function createDefaultPortfolio() {
  return { transactions: [], reviewFrequencyMonths: 6, lastReviewedAt: null,
    goalSignatureAtReview: null, reviewHistory: [] };
}

export function createDefaultUserData() {
  return {
    schemaVersion: STORAGE_VERSION,
    profile: null,
    draft: null,
    personaConfirmation: null,
    selectedPortfolioId: null,
    savedIds: [],
    cart: [],
    projection: null,
    portfolio: createDefaultPortfolio(),
    preferences: { sort: 'return3y', category: 'all', search: '', historyOnly: false },
    lastPage: 'profile',
    updatedAt: null,
  };
}

function normalizeDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function normalizeTimestamp(value) {
  if (typeof value !== 'string' || value.length > 40
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !normalizeDate(value.slice(0, 10))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function normalizeProfile(value) {
  if (!isRecord(value) || typeof value.name !== 'string') return null;
  const name = value.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60
    || typeof value.age !== 'number' || !Number.isInteger(value.age) || value.age < 18 || value.age > 100
    || typeof value.monthlyAmount !== 'number' || !Number.isFinite(value.monthlyAmount)
    || value.monthlyAmount <= 0 || value.monthlyAmount > 10_000_000
    || !GOALS.has(value.goal) || !HORIZONS.has(value.horizon) || !COMFORTS.has(value.comfort)) return null;
  return {
    name, age: value.age, monthlyAmount: value.monthlyAmount, goal: value.goal,
    horizon: value.horizon, comfort: value.comfort,
  };
}

/** A change detector, not an authentication token or a security signature. */
export function profileSignature(profile) {
  const normalized = normalizeProfile(profile);
  return normalized ? `profile-v1:${JSON.stringify(normalized)}` : null;
}

function normalizeDraft(value) {
  if (value === null || value === undefined) return { draft: null, invalid: false };
  if (!isRecord(value)) return { draft: null, invalid: true };
  const draft = {};
  let invalid = false;
  for (const [field, maxLength] of Object.entries(DRAFT_FIELDS)) {
    if (!hasOwn(value, field)) continue;
    if (typeof value[field] !== 'string') { invalid = true; continue; }
    if (value[field].length > maxLength) invalid = true;
    const text = value[field].slice(0, maxLength);
    if (DRAFT_ENUMS[field] && text !== '' && !DRAFT_ENUMS[field].has(text)) {
      invalid = true;
      draft[field] = '';
    } else draft[field] = text;
  }
  return { draft, invalid };
}

function normalizeTransaction(value) {
  if (!isRecord(value) || !validId(value.id) || !validId(value.fundId)
    || !['buy', 'sell'].includes(value.type) || !boundedText(value.fundName, 300)
    || !ASSET_CLASSES.has(value.assetClass)
    || !(value.category === null || boundedText(value.category, 160))
    || !positiveNumber(value.amount) || value.amount > 10_000_000
    || Math.abs(value.amount * 100 - Math.round(value.amount * 100)) > 0.000001
    || !positiveNumber(value.units) || !positiveNumber(value.nav)
    || Math.abs(value.amount - value.units * value.nav) > 0.011
    || !normalizeDate(value.navDate) || !normalizeTimestamp(value.createdAt)
    || (hasOwn(value, 'batchId') && !validId(value.batchId))) return null;
  return {
    id: value.id, type: value.type, fundId: value.fundId, fundName: value.fundName.trim(),
    assetClass: value.assetClass, category: value.category === null ? null : value.category.trim(),
    amount: value.amount, units: value.units, nav: value.nav, navDate: value.navDate,
    createdAt: normalizeTimestamp(value.createdAt),
    ...(hasOwn(value, 'batchId') ? { batchId: value.batchId } : {}),
  };
}

function normalizeCart(value) {
  if (value === undefined) return { cart: [], error: null };
  const rows = Array.isArray(value) && value.length <= 20 ? Array.from(value, item => {
    if (!isRecord(item) || !validId(item.id) || !validId(item.fundId)
      || !positiveNumber(item.amount) || item.amount > 10_000_000
      || Math.abs(item.amount * 100 - Math.round(item.amount * 100)) > 0.000001
      || !normalizeTimestamp(item.addedAt)) return null;
    return { id: item.id, fundId: item.fundId, amount: item.amount, addedAt: normalizeTimestamp(item.addedAt) };
  }) : null;
  if (!rows || rows.some(item => item === null) || new Set(rows.map(item => item?.id)).size !== rows.length
    || new Set(rows.map(item => item?.fundId)).size !== rows.length) {
    return { cart: [], error: 'The saved cart is invalid or exceeds 20 funds. No cart items were restored; the saved data has not been changed.' };
  }
  return { cart: rows, error: null };
}

function normalizeReview(value) {
  if (!isRecord(value) || !validId(value.id) || !normalizeTimestamp(value.reviewedAt)
    || !boundedText(value.profileSignature, 2048) || !['rebalance', 'check-in'].includes(value.kind)
    || !boundedText(value.summary, 2000)) return null;
  return { id: value.id, reviewedAt: normalizeTimestamp(value.reviewedAt),
    profileSignature: value.profileSignature, kind: value.kind, summary: value.summary.trim() };
}

function normalizePortfolio(value) {
  const portfolio = createDefaultPortfolio();
  const issues = [];
  if (value === undefined) return { portfolio, issues }; // Existing schema-v1 users have no portfolio yet.
  if (!isRecord(value)) return { portfolio, issues: ['The saved mock portfolio is invalid and could not be restored. The saved data has not been changed.'] };
  if (value.transactions !== undefined) {
    const rows = Array.isArray(value.transactions) && value.transactions.length <= MAX_PORTFOLIO_TRANSACTIONS
      ? Array.from(value.transactions, normalizeTransaction) : null;
    if (!rows || rows.some(row => row === null) || new Set(rows.map(row => row?.id)).size !== rows.length) {
      issues.push('The mock transaction ledger is invalid or exceeds 2,000 entries. No holdings were restored; the saved data has not been changed.');
    } else portfolio.transactions = rows;
  }
  if (value.reviewFrequencyMonths !== undefined) {
    if ([3, 6].includes(value.reviewFrequencyMonths)) portfolio.reviewFrequencyMonths = value.reviewFrequencyMonths;
    else issues.push('The saved review frequency is invalid. Please choose quarterly or every six months.');
  }
  if (value.lastReviewedAt != null) {
    portfolio.lastReviewedAt = normalizeTimestamp(value.lastReviewedAt);
    if (!portfolio.lastReviewedAt) issues.push('The saved portfolio review date is invalid.');
  }
  if (value.goalSignatureAtReview != null) {
    if (boundedText(value.goalSignatureAtReview, 2048)) portfolio.goalSignatureAtReview = value.goalSignatureAtReview;
    else issues.push('The saved goals at the last portfolio review are invalid.');
  }
  if (value.reviewHistory !== undefined) {
    const rows = Array.isArray(value.reviewHistory) && value.reviewHistory.length <= MAX_REVIEW_HISTORY
      ? Array.from(value.reviewHistory, normalizeReview) : null;
    if (!rows || rows.some(row => row === null) || new Set(rows.map(row => row?.id)).size !== rows.length) {
      issues.push('The saved portfolio review history is invalid or exceeds 500 entries. Please review the portfolio again.');
      portfolio.lastReviewedAt = null;
      portfolio.goalSignatureAtReview = null;
    } else portfolio.reviewHistory = rows;
  }
  return { portfolio, issues };
}

function normalizePayload(value) {
  const data = createDefaultUserData();
  const issues = [];
  if (!isRecord(value)) return { data, issues: ['The saved data has an invalid format.'] };
  if (value.schemaVersion !== STORAGE_VERSION) {
    return { data, issues: ['The saved data uses an unsupported version. It has not been changed.'] };
  }
  data.profile = normalizeProfile(value.profile);
  if (value.profile != null && !data.profile) issues.push('The saved profile is incomplete or invalid. Please review your details.');
  const draftResult = normalizeDraft(value.draft);
  data.draft = draftResult.draft;
  if (draftResult.invalid) issues.push('Some saved draft fields were invalid and could not be restored.');
  if (Array.isArray(value.savedIds)) data.savedIds = [...new Set(value.savedIds.filter(validId))].slice(0, MAX_SAVED_FUNDS);
  const cartResult = normalizeCart(value.cart);
  data.cart = cartResult.cart;
  if (cartResult.error) issues.push(cartResult.error);
  const portfolioResult = normalizePortfolio(value.portfolio);
  data.portfolio = portfolioResult.portfolio;
  issues.push(...portfolioResult.issues);
  data.selectedPortfolioId = validId(value.selectedPortfolioId) ? value.selectedPortfolioId : null;
  const projection = value.projection;
  if (isRecord(projection) && typeof projection.monthlyAmount === 'number' && Number.isFinite(projection.monthlyAmount) && projection.monthlyAmount >= 0 && projection.monthlyAmount <= 10_000_000
    && Number.isInteger(projection.months) && projection.months >= 1 && projection.months <= 360
    && typeof projection.annualReturn === 'number' && Number.isFinite(projection.annualReturn) && projection.annualReturn >= -99 && projection.annualReturn <= 50) {
    data.projection = {monthlyAmount:projection.monthlyAmount,months:projection.months,annualReturn:projection.annualReturn};
  }
  const preference = isRecord(value.preferences) ? value.preferences : {};
  data.preferences = {
    sort: SORTS.has(preference.sort) ? preference.sort : 'return3y',
    category: CATEGORIES.has(preference.category) ? preference.category : 'all',
    search: typeof preference.search === 'string' ? preference.search.slice(0, 200) : '',
    historyOnly: preference.historyOnly === true,
  };
  if (data.profile && isRecord(value.personaConfirmation)) {
    const confirmedAt = normalizeTimestamp(value.personaConfirmation.confirmedAt);
    if (confirmedAt && value.personaConfirmation.signature === profileSignature(data.profile)) {
      data.personaConfirmation = { signature: value.personaConfirmation.signature, confirmedAt };
    }
  }
  const requestedPage = value.lastPage === 'saved' ? 'discover' : value.lastPage;
  data.lastPage = PAGES.has(requestedPage) ? requestedPage : 'profile';
  if (!data.profile && !UNGATED_PAGES.has(data.lastPage)) data.lastPage = 'profile';
  else if (!data.personaConfirmation && data.lastPage === 'discover') data.lastPage = 'persona';
  data.updatedAt = normalizeTimestamp(value.updatedAt);
  return { data, issues };
}

/** Allowlist normalization: caller can use it to inspect or export non-secret user state. */
export function normalizeUserData(value) { return normalizePayload(value).data; }

export function exportUserData(value) {
  return `${JSON.stringify(normalizeUserData(value), null, 2)}\n`;
}

function storageError(error, operation) {
  if (operation === 'clear') return 'Local data could not be cleared. Browser storage may be blocked; your saved data may still be present.';
  if (operation === 'save' && ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error?.name)) {
    return 'This browser has no storage space available. Your latest changes are only in this session.';
  }
  if (operation === 'save') return 'Local storage is unavailable. Your latest changes are only in this session.';
  return 'Local storage is unavailable. This session can continue, but saved data could not be restored.';
}

export function createLocalUserStore(storage) {
  return {
    load() {
      let raw;
      try {
        if (!storage || typeof storage.getItem !== 'function') throw new Error('Storage unavailable');
        raw = storage.getItem(STORAGE_KEY);
      } catch (error) { return { data: createDefaultUserData(), error: storageError(error, 'load') }; }
      if (raw === null) return { data: createDefaultUserData(), error: null };
      if (typeof raw !== 'string' || raw.length > MAX_STORED_CHARACTERS) {
        return { data: createDefaultUserData(), error: 'Saved local data is too large or invalid and could not be restored. It has not been changed.' };
      }
      let value;
      try { value = JSON.parse(raw); }
      catch { return { data: createDefaultUserData(), error: 'Saved local data could not be read. It has not been changed; you can start again or clear it.' }; }
      const result = normalizePayload(value);
      return { data: result.data, error: result.issues.length ? result.issues.join(' ') : null };
    },
    save(value) {
      const result = normalizePayload(value);
      if (result.issues.length) return { ok: false, error: result.issues.join(' '), data: result.data };
      result.data.updatedAt = new Date().toISOString();
      const serialized = JSON.stringify(result.data);
      if (serialized.length > MAX_STORED_CHARACTERS) return { ok: false,
        error: 'Local user data exceeds the storage size limit. The previous saved data has not been changed.', data: result.data };
      try {
        if (!storage || typeof storage.setItem !== 'function') throw new Error('Storage unavailable');
        storage.setItem(STORAGE_KEY, serialized);
        return { ok: true, error: null, data: result.data };
      } catch (error) { return { ok: false, error: storageError(error, 'save'), data: result.data }; }
    },
    clear() {
      try {
        if (!storage || typeof storage.removeItem !== 'function') throw new Error('Storage unavailable');
        storage.removeItem(STORAGE_KEY);
        return { ok: true, error: null };
      } catch (error) { return { ok: false, error: storageError(error, 'clear') }; }
    },
    exportData: exportUserData,
  };
}
