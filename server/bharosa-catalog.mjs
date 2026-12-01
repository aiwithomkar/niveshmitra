import { Bharosa } from 'bharosa';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalogPath = path.join(root, 'public/data/funds.json');
const requestOptions = { timeoutMs: 15000, maxRetries: 0 };
const searches = [
  'HDFC Nifty 50', 'UTI Nifty 50', 'ICICI Pru Nifty 50',
  'Parag Parikh Flexi Cap', 'HDFC Flexi Cap',
  'HDFC Mid Cap', 'HDFC Liquid', 'SBI Liquid', 'ICICI Pru Corp Bond',
  'HDFC Corp Bond', 'HDFC Balanced Advantage', 'ICICI Pru Balanced Advantage',
];

const nullableNumber = value => value !== null && value !== undefined && value !== ''
  && Number.isFinite(Number(value)) ? Number(value) : null;
const text = value => typeof value === 'string' ? value : null;
const dateInIndia = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

function navFreshness(date) {
  const ageDays = date ? Math.floor((Date.parse(`${dateInIndia()}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000) : null;
  return { freshness: !Number.isFinite(ageDays) || ageDays < 0 ? 'unknown' : ageDays > 3 ? 'stale' : 'recent',
    ageDays: Number.isFinite(ageDays) ? ageDays : null };
}

function cachedView(catalog) {
  return { ...catalog, source: { ...catalog.source, mode: 'cached' },
    funds: catalog.funds.map(fund => ({ ...fund, assetClass: (fund.assetClass ?? 'other').toLowerCase(),
      nav: { ...fund.nav, ...navFreshness(fund.nav.date) } })) };
}

function safeError(error, operation) {
  return {
    operation,
    code: typeof error?.code === 'string' && /^[a-z_]{1,80}$/i.test(error.code) ? error.code : 'request_failed',
    status: Number.isInteger(error?.status) ? error.status : null,
  };
}

async function read(operation, fn, errors) {
  if (errors.some(error => error.status === 429)) return null;
  try { return await fn(); }
  catch (error) { errors.push(safeError(error, operation)); return null; }
}

export function classifyFund(category, name) {
  const raw = category ?? '';
  if (/liquid|overnight|corporate_bond|short_duration|money_market|banking.*psu|gilt|credit_risk|dynamic_bond/.test(raw)) {
    return { assetClass: 'debt', assetClassSource: 'api_category_mapping' };
  }
  if (/balanced_advantage|dynamic_asset|hybrid|arbitrage|equity_savings|multi_asset/.test(raw)) {
    return { assetClass: 'hybrid', assetClassSource: 'api_category_mapping' };
  }
  if (/flexi_cap|large_cap|large_mid_cap|mid_cap|small_cap|multi_cap|focused|value_fund|contra|elss/.test(raw)) {
    return { assetClass: 'equity', assetClassSource: 'api_category_mapping' };
  }
  // The API's generic index category does not identify the underlying asset class.
  // A Nifty 50 name is an explicit product identity; retain this inference separately.
  if (/nifty\s*50/i.test(name ?? '')) {
    return { assetClass: 'equity', assetClassSource: 'scheme_name_inference' };
  }
  return { assetClass: 'other', assetClassSource: 'unclassified' };
}

function categoryLabel(category) {
  if (!category) return 'Category unavailable';
  return category.replace(/_sebi$/, '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

function returnMetric(performance, period) {
  const row = performance?.periods?.find(item => item.period === period);
  const metric = period === '1y' ? row?.total_return_pct : row?.cagr_pct;
  const value = metric?.status === 'available' ? nullableNumber(metric.value) : null;
  return {
    value, status: value === null ? 'unavailable' : 'available',
    reason: value === null ? metric?.reason ?? row?.reason ?? 'not_returned' : null,
    kind: period === '1y' ? 'total_return' : 'cagr',
    date: row?.end_observation_date ?? null,
    startDate: row?.start_observation_date ?? null,
  };
}

export function normalizeFund({ scheme, performance, identity, nav, aum, expense, query }) {
  const name = scheme.instrument?.mutual_fund?.fund_name ?? identity?.name ?? scheme.instrument?.name;
  const navData = nav ? (nav.status === 'available' ? nav.data : null) : scheme.latest_nav ?? null;
  const navValue = nullableNumber(navData?.amount);
  const navDate = navData?.date ?? nav?.observation_date ?? null;
  const aumData = aum?.status === 'available' ? aum.data : null;
  const aumValue = nullableNumber(aumData?.amount);
  const expenseValue = expense?.status === 'available' ? nullableNumber(expense.data?.value) : null;
  const classificationConflict = /flexi\s*cap/i.test(name ?? '') && identity?.category && !/flexi_cap/.test(identity.category);
  return {
    id: String(scheme.scheme_id), fundId: text(performance?.fund_id ?? identity?.id),
    name, schemeName: scheme.instrument?.name ?? name,
    plan: scheme.plan_label ?? null, option: scheme.option_label ?? null,
    amfiCode: scheme.amfi_code ?? null, isin: scheme.isin ?? null,
    category: identity?.category ?? null, categoryLabel: categoryLabel(identity?.category),
    ...classifyFund(identity?.category, name),
    ...(classificationConflict ? { assetClass: 'other', assetClassSource: 'classification_conflict' } : {}),
    active: identity?.active ?? null,
    nav: { value: navValue, date: navDate, status: navValue === null ? 'unavailable' : 'available',
      ...navFreshness(navDate) },
    returns: {
      oneYear: returnMetric(performance, '1y'), threeYear: returnMetric(performance, '3y'), fiveYear: returnMetric(performance, '5y'),
    },
    aum: { value: aumValue, date: aum?.observation_date ?? null,
      status: aumValue === null ? 'unavailable' : 'available', basis: aumData?.basis ?? 'stored_fund_portfolio_value',
      freshness: aum?.quality?.status ?? null, currency: 'INR', unit: 'rupee' },
    expense: { value: expenseValue, date: expense?.observation_date ?? null,
      status: expenseValue === null ? 'unavailable' : 'available', basis: 'stored_expense_observation' },
    risk: null, minSip: null, lockIn: null,
    sourceWarnings: [...(performance?.warnings ?? []), ...(classificationConflict ? ['classification_conflict'] : [])],
    provenance: { query, performanceMethodology: performance?.methodology_version ?? null,
      performanceCutoff: performance?.requested_as_of ?? null,
      categorySource: identity?.category ? 'bharosa_fund_identity' : null },
  };
}

async function readCache() {
  try {
    const cached = JSON.parse(await readFile(catalogPath, 'utf8'));
    if (cached.schemaVersion === 1 && Array.isArray(cached.funds) && cached.funds.length) return cached;
  } catch { /* Fall back to the existing public API export below. */ }
  try {
    const directory = path.join(root, 'data/public-market');
    const directories = (await readdir(directory)).sort().reverse();
    for (const entry of directories) {
      try {
        const snapshot = JSON.parse(await readFile(path.join(directory, entry, 'public-data.json'), 'utf8'));
        if (!snapshot.funds?.length) continue;
        return {
          schemaVersion: 1,
          source: { provider: 'Bharosa', url: 'https://api.bharosa.finance', retrievedAt: snapshot.retrieved_at,
            cutoffDate: snapshot.monthly_cutoff, mode: 'cached', limitedUniverse: true,
            selectionMethod: snapshot.selection, discoveryQueries: snapshot.searches?.map(item => item.query) ?? [],
            coverage: 'Existing public API sample; not a complete market catalog or recommendation ranking.' },
          funds: snapshot.funds.map(item => normalizeFund({
            scheme: item.scheme, performance: item.performance?.ok ? item.performance.response : null,
            identity: item.fund_identity?.ok ? item.fund_identity.response : null,
            nav: item.latest_nav?.ok ? item.latest_nav.response : null,
            aum: item.fund_portfolio?.ok ? item.fund_portfolio.response?.aum : null,
            expense: item.expense_observation?.ok ? item.expense_observation.response : null, query: item.query,
          })), errors: [],
        };
      } catch { /* Ignore invalid sample files; no source text is exposed. */ }
    }
  } catch { /* No cached source is available. */ }
  return null;
}

export async function writeFundCatalog(catalog) {
  await mkdir(path.dirname(catalogPath), { recursive: true });
  const temporary = `${catalogPath}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(catalog, null, 2)}\n`, { mode: 0o644 });
  await rename(temporary, catalogPath);
}

export function preserveFailedFields(fund, previous, failedFields) {
  if (!previous) return fund;
  const merged = { ...fund, sourceWarnings: [...fund.sourceWarnings], provenance: { ...fund.provenance } };
  const preserve = key => { merged[key] = previous[key]; merged.sourceWarnings.push(`cached_${key}`); };
  if (failedFields.performance) {
    preserve('returns');
    merged.provenance.performanceMethodology = previous.provenance?.performanceMethodology ?? null;
    merged.provenance.performanceCutoff = previous.provenance?.performanceCutoff ?? null;
  }
  if (failedFields.identity) {
    for (const key of ['category', 'categoryLabel', 'assetClass', 'assetClassSource', 'active']) merged[key] = previous[key];
    merged.sourceWarnings.push('cached_identity');
    merged.assetClass = (merged.assetClass ?? 'other').toLowerCase();
    merged.provenance.categorySource = previous.provenance?.categorySource ?? null;
  }
  if (failedFields.nav && fund.nav.value === null) preserve('nav');
  if (failedFields.aum) preserve('aum');
  if (failedFields.expense) preserve('expense');
  merged.nav = { ...merged.nav, ...navFreshness(merged.nav.date) };
  return merged;
}

export function preserveMissingDiscovery(funds, cached, failedQueries) {
  const present = new Set(funds.map(fund => fund.id));
  const failed = new Set(failedQueries);
  const retained = (cached?.funds ?? []).filter(fund => failed.has(fund.provenance?.query) && !present.has(fund.id))
    .map(fund => ({ ...fund, assetClass: (fund.assetClass ?? 'other').toLowerCase(),
      nav: { ...fund.nav, ...navFreshness(fund.nav.date) },
      sourceWarnings: [...new Set([...fund.sourceWarnings, 'cached_discovery'])],
      provenance: { ...fund.provenance, discoveryMode: 'cached_after_search_failure',
        cachedRetrievedAt: cached.source?.retrievedAt ?? null } }));
  return [...funds, ...retained];
}

async function fetchCatalog(apiKey, cached, { apiCheckedAt } = {}) {
  const client = new Bharosa({ apiKey });
  const cutoffDate = `${dateInIndia().slice(0, 7)}-01`;
  const errors = [];
  const discovery = await Promise.all(searches.map(async query => ({ query,
    response: await read(`search:${query}`, () => client.markets.schemes.search({ query, limit: 20 }, requestOptions), errors),
  })));
  const selected = [];
  const seen = new Set();
  for (const { query, response } of discovery) {
    const scheme = response?.data?.find(item => /^direct$/i.test(item.plan_label ?? '')
      && /^growth$/i.test(item.option_label ?? '') && !/elss|tax saver/i.test(item.instrument?.name ?? '')
      && !seen.has(item.scheme_id));
    if (scheme) { seen.add(scheme.scheme_id); selected.push({ query, scheme }); }
  }
  const funds = [];
  // Four concurrent funds keep provider traffic bounded without serialising every read.
  for (let offset = 0; offset < selected.length; offset += 4) {
    const batch = await Promise.all(selected.slice(offset, offset + 4).map(async ({ query, scheme }) => {
      const id = scheme.scheme_id;
      const previous = cached?.funds.find(fund => fund.id === id);
      // Search already includes the current dated NAV. Do not spend shared quota
      // requesting the identical value again. Stated TER is not supported by this
      // SDK's expense-observation endpoint, so it remains explicitly unavailable.
      const performance = await read(`performance:${id}`, () => client.markets.schemes.performance.retrieve(id,
        { asOf: cutoffDate, periods: ['1y', '3y', '5y'] }, requestOptions), errors);
      const nav = null;
      const expense = null;
      const fundId = performance?.fund_id ?? previous?.fundId;
      const [identity, aum] = fundId ? await Promise.all([
        read(`identity:${fundId}`, () => client.mutualFunds.retrieve(fundId, requestOptions), errors),
        read(`aum:${fundId}`, () => client.markets.funds.aum.retrieve(fundId, { asOf: cutoffDate }, requestOptions), errors),
      ]) : [null, null];
      const fund = normalizeFund({ scheme, performance, identity, nav, aum, expense, query });
      if (!fund.fundId && previous?.fundId) fund.fundId = previous.fundId;
      return preserveFailedFields(fund, previous, { performance: !performance, identity: !identity,
        nav: false, aum: !aum, expense: false });
    }));
    funds.push(...batch.filter(item => item.active !== false));
  }
  const completeFunds = preserveMissingDiscovery(funds, cached,
    discovery.filter(item => !item.response).map(item => item.query));
  const useful = completeFunds.some(fund => fund.category && fund.nav.status === 'available');
  if (!funds.length || !completeFunds.length || (!useful && cached?.funds?.length)) {
    const error = new Error('Bharosa fund data is temporarily unavailable.');
    error.code = 'catalog_unavailable';
    error.publicErrors = errors;
    throw error;
  }
  const hasPartialData = errors.length > 0
    || completeFunds.some(fund => fund.sourceWarnings?.some(warning => warning.startsWith('cached_')));
  const catalog = {
    schemaVersion: 1,
    source: {
      provider: 'Bharosa', url: 'https://api.bharosa.finance', retrievedAt: new Date().toISOString(),
      cutoffDate, mode: hasPartialData ? 'api-partial' : 'api-refresh', limitedUniverse: true,
      ...(apiCheckedAt ? { apiCheckedAt } : {}),
      selectionMethod: 'One Direct Growth match per named discovery query, excluding ELSS. This is a representative exploration set, not an API-recommended or whole-market ranking.',
      discoveryQueries: searches,
      coverage: `${completeFunds.length} verified scheme identities from ${searches.length} targeted public-market searches.`,
      hasPartialData,
      truncatedQueries: discovery.filter(item => item.response?.has_more).map(item => item.query),
    }, funds: completeFunds, errors,
  };
  // Defense in depth: a public static catalog must never contain the credential.
  if (JSON.stringify(catalog).includes(apiKey)) throw new Error('Refusing to expose server credentials.');
  await writeFundCatalog(catalog);
  return catalog;
}

const catalogUnavailable = () => Object.assign(new Error('Fund data is temporarily unavailable.'), { code: 'catalog_unavailable' });

/**
 * GET and explicit refresh share one bounded provider request. Disk data never
 * satisfies the first request as fresh; it is retained only for labeled fallback.
 * Dependencies let tests cover retries and concurrency without calling Bharosa.
 */
export function createFundCatalogService({ loadCache = readCache, fetchFresh = fetchCatalog,
  now = Date.now, freshnessMs = 60_000 } = {}) {
  let pending = null;
  let latestResult = null;
  let lastCompletedAt = null;
  let latestFailure = false;
  return async function prepare({ apiKey = process.env.BHAROSA_SECRET_KEY } = {}) {
    if (pending) return pending;
    const elapsed = lastCompletedAt === null ? Infinity : now() - lastCompletedAt;
    if (elapsed >= 0 && elapsed < freshnessMs) {
      if (latestResult) return latestResult;
      if (latestFailure) throw catalogUnavailable();
    }
    pending = (async () => {
      let cached = null;
      try { cached = await loadCache(); } catch { /* A broken cache must not prevent a fresh API request. */ }
      const key = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (!key) {
        if (cached?.source?.provider === 'Fictional demo catalog') {
          // These are invented prices. Give this simulation a usable observation day
          // without changing any real provider observation or its freshness rules.
          const day = new Date(now()).toISOString().slice(0, 10);
          return {
            ...cached,
            source: { ...cached.source, cutoffDate: day, retrievedAt: day + 'T00:00:00Z' },
            funds: cached.funds.map(fund => ({
              ...fund, nav: { ...fund.nav, date: day, freshness: 'recent', ageDays: 0 }
            }))
          };
        }
        if (cached) return { ...cachedView(cached),
          refreshError: { code: 'api_key_unavailable', message: 'Showing the saved Bharosa snapshot; the API connection is unavailable.' } };
        throw catalogUnavailable();
      }
      const apiCheckedAt = new Date(now()).toISOString();
      try {
        const result = await fetchFresh(key, cached, { apiCheckedAt });
        const hasPartialData = result.source?.hasPartialData === true || Boolean(result.errors?.length)
          || result.funds.some(fund => fund.sourceWarnings?.some(warning => warning.startsWith('cached_')));
        return { ...result, source: { ...result.source, apiCheckedAt, hasPartialData,
          mode: hasPartialData ? 'api-partial' : 'api-refresh' } };
      }
      catch {
        if (cached) return { ...cachedView(cached), source: { ...cached.source, mode: 'cached', apiCheckedAt },
          refreshError: { code: 'refresh_failed', message: 'Bharosa could not be refreshed. Showing the saved snapshot.' } };
        throw catalogUnavailable();
      }
    })().then(result => {
      latestResult = result;
      latestFailure = false;
      return result;
    }, error => {
      latestResult = null;
      latestFailure = true;
      throw error;
    }).finally(() => {
      lastCompletedAt = now();
      pending = null;
    });
    return pending;
  };
}

// The refresh option remains accepted for existing callers. Neither GET nor an
// explicit refresh bypasses the provider cooldown or duplicates an in-flight fetch.
export const prepareFundCatalog = createFundCatalogService();
