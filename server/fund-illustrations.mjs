import { prepareFundCatalog } from './bharosa-catalog.mjs';
import { calculateProjection } from './projections.mjs';
import { rankWithinCategories } from '../src/lib/investor-persona.mjs';

const BASIS = 'historical_3y_cagr_if_repeated';
const identifier = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

export function validateFundIllustrationInput(input) {
  if (!record(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'items')
    || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) {
    throw new RangeError('Provide between one and twenty fund illustration items.');
  }
  const seen = new Set();
  return Array.from(input.items, item => {
    if (!record(item) || Object.keys(item).length !== 2 || !Object.hasOwn(item, 'schemeId')
      || !Object.hasOwn(item, 'monthlyAmount') || !identifier(item.schemeId) || seen.has(item.schemeId)
      || typeof item.monthlyAmount !== 'number' || !Number.isFinite(item.monthlyAmount)
      || item.monthlyAmount < 0 || item.monthlyAmount > 10_000_000) {
      throw new RangeError('Each item requires a unique scheme ID and a valid numeric monthly amount.');
    }
    seen.add(item.schemeId);
    return { schemeId: item.schemeId, monthlyAmount: item.monthlyAmount };
  });
}

function unavailable(item, reason) {
  return { ...item, status: 'unavailable', reason, annualReturn: null, rateStartDate: null,
    rateEndDate: null, cutoffDate: null, basis: BASIS, scenarios: [] };
}

function illustrateFund(item, catalog, now) {
  if (catalog?.schemaVersion !== 1 || catalog.source?.provider !== 'Bharosa' || !Array.isArray(catalog.funds)) {
    return unavailable(item, 'catalog_unverified');
  }
  // Scheme IDs, not parent fund IDs, own the performance observations.
  const matches = catalog.funds.filter(fund => fund?.id === item.schemeId);
  if (matches.length !== 1) return unavailable(item, matches.length ? 'scheme_identity_unverified' : 'fund_not_found');
  const fund = matches[0];
  const metric = fund.returns?.threeYear;
  if (fund.active === false || !/^direct$/i.test(fund.plan ?? '') || !/^growth$/i.test(fund.option ?? '')) {
    return unavailable(item, 'scheme_identity_unverified');
  }
  if (typeof fund.provenance?.performanceMethodology !== 'string' || !fund.provenance.performanceMethodology.trim()
    || typeof fund.provenance.performanceCutoff !== 'string'
    || fund.provenance.performanceCutoff !== catalog.source.cutoffDate) return unavailable(item, 'performance_unverified');
  const ranked = rankWithinCategories([fund], 'threeYear', { now })[0];
  if (!ranked?.comparableWindow?.cutoffDate) return unavailable(item, ranked?.rankReason ?? 'return_unavailable');
  const annualReturn = typeof metric?.value === 'number' ? metric.value
    : typeof metric?.value === 'string' && metric.value.trim() ? Number(metric.value) : NaN;
  if (!Number.isFinite(annualReturn)) return unavailable(item, 'return_unavailable');
  const { startDate, endDate, cutoffDate } = ranked.comparableWindow;
  // The declared 3Y period must also have a plausible three-year observation window.
  const expectedStart = new Date(`${cutoffDate}T00:00:00Z`);
  expectedStart.setUTCFullYear(expectedStart.getUTCFullYear() - 3);
  const startLagDays = (expectedStart.getTime() - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000;
  if (startLagDays < 0 || startLagDays > 7) return unavailable(item, 'three_year_window_unverified');
  try {
    const scenarios = [12, 36, 60].map(months => {
      const result = calculateProjection({ initialAmount: 0, monthlyAmount: item.monthlyAmount, months, annualReturn });
      return { months, totalContributions: result.totalContributions, projectedValue: result.projectedValue,
        estimatedGrowth: result.estimatedGrowth };
    });
    return { ...item, status: 'available', reason: null, annualReturn,
      rateStartDate: startDate, rateEndDate: endDate, cutoffDate, basis: BASIS, scenarios };
  } catch { return unavailable(item, 'projection_rate_unsupported'); }
}

/** Uses one verified catalog read; request amounts are never forwarded to Bharosa. */
export function createFundIllustrationService({ getCatalog = prepareFundCatalog, now = Date.now } = {}) {
  return async function prepare(input, { apiKey = process.env.BHAROSA_SECRET_KEY } = {}) {
    const items = validateFundIllustrationInput(input);
    let catalog;
    try { catalog = await getCatalog({ apiKey, refresh: false }); }
    catch { return { illustrations: items.map(item => unavailable(item, 'catalog_unavailable')) }; }
    return { illustrations: items.map(item => illustrateFund(item, catalog, now())) };
  };
}

export const prepareFundIllustrations = createFundIllustrationService();
