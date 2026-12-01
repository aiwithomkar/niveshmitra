import { Bharosa } from 'bharosa';
import { readFile } from 'node:fs/promises';

const catalogPath = new URL('../public/data/funds.json', import.meta.url);
const requestOptions = { timeoutMs: 15000, maxRetries: 0 };
const identifier = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/i.test(value);
const text = value => typeof value === 'string' && value.trim() ? value.trim().slice(0, 500) : null;
const number = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
  && Number.isFinite(Number(value)) ? Number(value) : null;
const calendarDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value ? value : null;
const fail = (code = 'holdings_unavailable') => Object.assign(new Error(code === 'fund_not_found'
  ? 'This fund is not in the available catalog.' : 'Fund holdings are temporarily unavailable.'), { code });
const monthCutoff = instant => `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata',
  year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant)).slice(0, 7)}-01`;
const denominators = {
  issuer: 'recursively_normalized_eligible_equity_issuer_contributions',
  sector: 'recursively_normalized_eligible_equity_sector_contributions',
};

async function loadExistingCatalog() {
  const data = JSON.parse(await readFile(catalogPath, 'utf8'));
  if (data.schemaVersion !== 1 || !Array.isArray(data.funds)) throw fail();
  return data;
}

async function fetchHoldingsPage({ fundId, asOf, startingAfter, apiKey }) {
  const client = new Bharosa({ apiKey });
  return client.markets.funds.holdings(fundId, { asOf, limit: 100,
    ...(startingAfter ? { startingAfter } : {}) }, requestOptions);
}

async function fetchFundMix({ fundId, asOf, kind, apiKey }) {
  // This explicit public fund target never refers to a user's saved portfolio.
  const fund = new Bharosa({ apiKey }).mutualFunds.fromId(fundId);
  return kind === 'issuer' ? fund.issuerMix({ asOf }, requestOptions) : fund.sectorMix({ asOf }, requestOptions);
}

function normalizeHolding(row, portfolio) {
  if (!row || !identifier(row.id) || !identifier(row.asset_id)
    || String(row.portfolio_id) !== portfolio.id || row.date !== portfolio.date || !text(row.asset_type)) throw fail();
  const currency = text(row.value?.currency ?? row.currency);
  return {
    id: row.id, assetId: row.asset_id, name: null, securityType: text(row.asset_type),
    weightPercent: null, sector: null, country: null, currency,
    value: { amount: number(row.value?.amount), currency }, units: number(row.units), observationDate: row.date,
  };
}

function unavailableMix(kind, reason) {
  return { status: 'unavailable', reason, denominator: denominators[kind], asOfDate: null,
    sourceRoots: [], engineVersion: null, warnings: [], items: [], ...(kind === 'issuer' ? { topFivePercent: null } : {}) };
}

export function normalizeFundMix(response, { kind, fundId, portfolio, asOf }) {
  const roots = Array.isArray(response?.source_roots) ? response.source_roots.map(row => ({
    fundId: text(row.mutual_fund_id), portfolioId: text(row.portfolio_id), observationDate: calendarDate(row.date),
  })) : [];
  if (response?.mix_type !== kind || response.as_of_date !== asOf || response.mix?.denominator !== denominators[kind]
    || !roots.some(row => row.fundId === fundId && row.portfolioId === portfolio.id && row.observationDate === portfolio.date)) {
    return unavailableMix(kind, 'source_mismatch');
  }
  const metadata = { denominator: denominators[kind], asOfDate: asOf, sourceRoots: roots,
    engineVersion: text(response.engine_version),
    warnings: Array.isArray(response.warnings) ? response.warnings.map(row => text(row.code)).filter(Boolean).slice(0, 100) : [] };
  if (response.mix.status !== 'available' || !Array.isArray(response.mix.items)) {
    return { ...unavailableMix(kind, text(response.mix.unavailable_reason) ?? 'mix_unavailable'), ...metadata };
  }
  if (response.mix.items.length > 2000) return { ...unavailableMix(kind, 'mix_too_large'), ...metadata };
  const items = response.mix.items.map(row => kind === 'issuer'
    ? { id: text(row.issuer_id), type: text(row.issuer_type), name: text(row.name), percentage: number(row.percentage) }
    : { code: text(row.code), label: text(row.label), percentage: number(row.percentage) });
  if (items.some(row => row.percentage === null || (kind === 'issuer' ? !row.id || !row.type : !row.code || !row.label))) {
    return { ...unavailableMix(kind, 'invalid_mix_rows'), ...metadata };
  }
  items.sort((a, b) => b.percentage - a.percentage);
  const topFivePercent = items.length && items.every(row => row.percentage >= 0)
    ? items.slice(0, 5).reduce((total, row) => total + row.percentage, 0) : null;
  return { status: 'available', reason: null, ...metadata, items,
    ...(kind === 'issuer' ? { topFivePercent } : {}) };
}

function rowAnalytics(holdings) {
  const counts = new Map();
  for (const row of holdings) counts.set(row.securityType, (counts.get(row.securityType) ?? 0) + 1);
  const currencies = new Set(holdings.map(row => row.value.currency));
  const total = holdings.reduce((sum, row) => sum + (row.value.amount ?? 0), 0);
  const available = holdings.length > 0 && currencies.size === 1 && !currencies.has(null)
    && holdings.every(row => row.value.amount !== null) && Number.isFinite(total);
  return {
    topFiveWeightPercent: null, disclosedWeightPercent: null, holdingsWithWeights: 0, sectorBreakdown: [],
    assetTypeCounts: [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    disclosedValue: { amount: available ? total : null, currency: available ? [...currencies][0] : null,
      scope: 'returned_holdings', status: available ? 'available' : 'unavailable',
      reason: available ? null : !holdings.length ? 'no_holdings' : 'missing_or_mixed_currency_values' },
  };
}

/** Public-fund observations only; caches are keyed by provider owner ID and monthly cutoff. */
export function createFundHoldingsService({ loadCatalog = loadExistingCatalog, fetchPage = fetchHoldingsPage,
  fetchMix = fetchFundMix, now = Date.now, cacheMs = 300_000, maxPages = 5 } = {}) {
  const cache = new Map();
  const pending = new Map();
  async function collect(fundId, asOf, apiKey) {
    const apiCheckedAt = new Date(now()).toISOString();
    let portfolio = null;
    let cursor;
    let pagesFetched = 0;
    let complete = false;
    let reason = null;
    let status = 'available';
    const rows = new Map();
    const seenCursors = new Set();
    const warnings = ['Security-level names, sectors, and whole-fund weights are not provided by this holdings endpoint.'];
    while (pagesFetched < maxPages) {
      let response;
      try { response = await fetchPage({ fundId, asOf, apiKey, startingAfter: cursor }); }
      catch {
        if (!portfolio) throw fail();
        reason = 'page_request_failed';
        break;
      }
      pagesFetched++;
      if (response?.requested_date !== asOf) throw fail();
      if (response.status === 'missing' && !portfolio && response.data === null) {
        status = 'missing'; complete = true; reason = 'no_portfolio_observation'; break;
      }
      const selected = response.data?.portfolio;
      const list = response.data?.holdings;
      if (response.status !== 'available' || !selected || !identifier(selected.id) || selected.fund_id !== fundId
        || !calendarDate(selected.date) || selected.date > asOf || response.observation_date !== selected.date
        || !Array.isArray(list?.data) || list.data.length > 100 || typeof list.has_more !== 'boolean') throw fail();
      if (portfolio && (portfolio.id !== selected.id || portfolio.date !== selected.date)) throw fail();
      portfolio = { id: selected.id, date: selected.date };
      for (const item of list.data) {
        const row = normalizeHolding(item, portfolio);
        if (rows.has(row.id)) throw fail();
        rows.set(row.id, row);
      }
      if (!list.has_more) { complete = true; break; }
      if (!identifier(list.next_cursor) || seenCursors.has(list.next_cursor) || !list.data.length) {
        reason = 'invalid_pagination_cursor'; break;
      }
      seenCursors.add(list.next_cursor);
      cursor = list.next_cursor;
    }
    if (!complete && !reason) reason = 'page_limit';
    if (!complete) warnings.push('Only part of the provider holdings list was fetched. Counts and value totals cover returned rows.');
    const holdings = [...rows.values()];
    const analytics = rowAnalytics(holdings);
    for (const kind of ['issuer', 'sector']) analytics[`${kind}Mix`] = unavailableMix(kind, 'no_portfolio_observation');
    if (portfolio) {
      const mixes = await Promise.allSettled(['issuer', 'sector'].map(kind => fetchMix({ fundId, asOf, kind, apiKey })));
      for (const [index, kind] of ['issuer', 'sector'].entries()) {
        analytics[`${kind}Mix`] = mixes[index].status === 'fulfilled'
          ? normalizeFundMix(mixes[index].value, { kind, fundId, portfolio, asOf }) : unavailableMix(kind, 'request_failed');
        if (analytics[`${kind}Mix`].status !== 'available') warnings.push(`The equity ${kind} mix is unavailable for this source observation.`);
      }
    }
    const result = { status, source: { provider: 'Bharosa', mode: 'api', requestedAsOf: asOf,
      observationDate: portfolio?.date ?? null, portfolioId: portfolio?.id ?? null,
      retrievedAt: new Date(now()).toISOString(), apiCheckedAt, historyBasis: 'current_source_vintage' },
    holdings, coverage: { returnedCount: holdings.length, complete, truncated: !complete,
      pagesFetched, reason, scope: 'provider_rows' }, analytics, warnings };
    if (JSON.stringify(result).includes(apiKey)) throw fail();
    return result;
  }
  return async function getFundHoldings({ schemeId, apiKey = process.env.BHAROSA_SECRET_KEY } = {}) {
    if (!identifier(schemeId)) throw fail('fund_not_found');
    let catalog;
    try { catalog = await loadCatalog(); } catch { throw fail(); }
    const fund = catalog?.funds?.find(row => row.id === schemeId);
    if (!fund) throw fail('fund_not_found');
    if (!identifier(fund.fundId)) throw fail();
    const asOf = monthCutoff(now());
    const key = `${fund.fundId}:${asOf}`;
    const saved = cache.get(key);
    const elapsed = saved ? now() - saved.completedAt : Infinity;
    const wrap = data => ({ ...data, fund: { schemeId, fundId: fund.fundId, name: text(fund.name) } });
    if (saved && elapsed >= 0 && elapsed < (saved.error ? 60_000 : cacheMs)) {
      if (saved.error) throw fail();
      return wrap({ ...saved.data, source: { ...saved.data.source, mode: 'cached', cacheAgeSeconds: Math.floor(elapsed / 1000) } });
    }
    const secret = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!secret) throw fail();
    if (!pending.has(key)) {
      pending.set(key, collect(fund.fundId, asOf, secret).then(data => {
        cache.set(key, { data, completedAt: now() }); return data;
      }, () => { cache.set(key, { error: true, completedAt: now() }); throw fail(); }).finally(() => {
        pending.delete(key);
        if (cache.size > 100) cache.delete(cache.keys().next().value);
      }));
    }
    return wrap(await pending.get(key));
  };
}

export const prepareFundHoldings = createFundHoldingsService();
