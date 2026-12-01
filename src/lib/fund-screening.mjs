/**
 * Transparent category discovery for a prototype, not investment advice.
 * The Bharosa API supplies observations, not these screening rules or a ranking.
 * A complete suitability assessment and verified scheme risk data remain required.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const NAV_MAX_AGE_DAYS = 7;

const SHORT_DEBT = new Set(['overnight', 'liquid', 'money_market', 'ultra_short_duration', 'low_duration']);
const MEDIUM_DEBT = new Set([...SHORT_DEBT, 'short_duration']);
const LONG_DEBT = new Set([...MEDIUM_DEBT, 'corporate_bond', 'banking_psu']);
const BROAD_EQUITY = new Set(['large_cap', 'flexi_cap', 'multi_cap', 'broad_index']);
const GROWTH_EQUITY = new Set([...BROAD_EQUITY, 'large_mid_cap', 'mid_cap']);
const MIXED = new Set(['balanced_advantage', 'dynamic_asset_allocation', 'balanced_hybrid', 'aggressive_hybrid', 'equity_savings']);
const HORIZONS = new Set(['under1', '1to3', '3to5', '5plus']);
const COMFORTS = new Set(['steady', 'balanced', 'growth']);

function numeric(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function isMetricAvailable(metric) {
  return metric?.status === 'available' && numeric(metric.value) !== null;
}

export function formatPercent(metric) {
  if (!isMetricAvailable(metric)) return '—';
  const value = numeric(metric.value);
  return `${value > 0 ? '+' : ''}${Object.is(value, -0) ? '0.00' : value.toFixed(2)}%`;
}

function dateDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const stamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) return null;
  return stamp / DAY_MS;
}

function todayDay(now) {
  const instant = now instanceof Date ? now : new Date(now ?? Date.now());
  if (!Number.isFinite(instant.getTime())) return null;
  const indiaDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(instant);
  return dateDay(indiaDate);
}

export function hasRecentNav(fund, { now } = {}) {
  if (!isMetricAvailable(fund?.nav) || numeric(fund.nav.value) <= 0) return false;
  const observed = dateDay(fund.nav.date);
  const today = todayDay(now);
  if (observed === null || today === null) return false;
  return today - observed >= 0 && today - observed <= NAV_MAX_AGE_DAYS;
}

function normalizeCategory(fund) {
  const raw = typeof fund?.category === 'string' ? fund.category : '';
  let category = raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/_sebi$/, '');
  const aliases = {
    flexicap: 'flexi_cap', midcap: 'mid_cap', largecap: 'large_cap', multicap: 'multi_cap',
    large_and_mid_cap: 'large_mid_cap', ultra_short: 'ultra_short_duration',
    banking_and_psu: 'banking_psu', dynamic_asset_allocation_balanced_advantage: 'balanced_advantage',
  };
  category = aliases[category] ?? category;
  const name = `${fund?.name ?? ''} ${fund?.schemeName ?? ''}`.toLowerCase();
  // Explicitly exclude lock-in and thematic products even if provider categorization is broad.
  if (/\belss\b|tax\s*saver|sector|thematic|credit\s*risk/.test(`${category} ${name}`)) return null;
  if (category === 'index_fund' || category === 'index') {
    // Generic index categories may include sector, factor, debt, or narrow strategies.
    // This small prototype only recognizes these named broad-market indices.
    if (/nifty\s*50\b|(?:bse\s*)?sensex\b/.test(name)
      && !/equal\s*weight|next\s*50|leverag|inverse|alpha|momentum|quality|low\s*volatility/.test(name)) {
      return 'broad_index';
    }
    return null;
  }
  return category || null;
}

function policyFor(profile) {
  if (!HORIZONS.has(profile?.horizon) || !COMFORTS.has(profile?.comfort)) return null;
  if (profile.horizon === 'under1') return { debt: new Set(['overnight', 'liquid']), equity: new Set(), hybrid: new Set(), key: 'short' };
  if (profile.horizon === '1to3') return { debt: SHORT_DEBT, equity: new Set(), hybrid: new Set(), key: 'short' };
  if (profile.horizon === '3to5') return { debt: MEDIUM_DEBT, equity: new Set(), hybrid: new Set(), key: 'medium' };
  if (profile.comfort === 'steady') return { debt: MEDIUM_DEBT, equity: new Set(), hybrid: new Set(), key: 'steady' };
  return {
    debt: LONG_DEBT,
    equity: profile.comfort === 'growth' ? GROWTH_EQUITY : BROAD_EQUITY,
    hybrid: MIXED,
    key: profile.comfort === 'growth' ? 'growth' : 'balanced',
  };
}

const METHODOLOGY = [
  'Time horizon and comfort select broad categories to explore; they do not establish suitability or an official risk rating.',
  'Only supported categories with a positive NAV observed within the last 7 Indian calendar days are included. Missing or future-dated observations are excluded.',
  'Age is used by onboarding for adult access. Your name, goal, and contribution amount personalize the summary, not fund ratings or minimum-investment eligibility.',
  'This is a limited discovery catalog, not a whole-market ranking. Past returns are historical observations, not forecasts.',
  'Official scheme risk ratings are unavailable in this feed. Verify current scheme documents and complete a full risk assessment before investing.',
];

export function getScreeningContext(profile) {
  const policy = policyFor(profile);
  const copy = {
    short: ['A shorter horizon, a narrower starting point', 'Explore selected short-term debt categories. These funds still carry risk and do not guarantee capital or returns.', ['Liquid & overnight', ...(profile?.horizon === '1to3' ? ['Money market & low-duration debt'] : [])]],
    medium: ['Starting points for a 3–5 year horizon', 'This initial screen keeps the focus on selected debt categories. It does not assess your full financial position.', ['Short-duration debt', 'Liquid & overnight']],
    steady: ['A more measured starting point', 'Your comfort preference keeps this initial screen within selected debt categories; “debt” does not mean risk-free.', ['Short-duration debt', 'Liquid & overnight']],
    balanced: ['Starting points for a longer horizon', 'Explore diversified equity, hybrid, and selected debt categories. A longer horizon alone does not make a fund suitable.', ['Diversified equity', 'Hybrid', 'Selected debt']],
    growth: ['Explore a wider long-term mix', 'Your longer horizon and comfort with swings open more equity categories for research, alongside hybrid and debt options.', ['Diversified & mid-cap equity', 'Hybrid', 'Selected debt']],
  };
  const [title, description, categories] = copy[policy?.key] ?? [
    'Complete your details to explore funds',
    'Choose a time horizon and comfort preference to create an initial category screen.',
    [],
  ];
  return { title, description, categories, methodology: [...METHODOLOGY] };
}

export function screenFunds(funds, profile, options = {}) {
  const policy = policyFor(profile);
  if (!policy || !Array.isArray(funds)) return [];
  return funds.flatMap(fund => {
    if (!fund || !hasRecentNav(fund, options)) return [];
    const category = normalizeCategory(fund);
    const assetClass = typeof fund.assetClass === 'string' ? fund.assetClass.toLowerCase() : '';
    if (!category || !policy[assetClass]?.has(category)) return [];
    const reasons = {
      equity: 'A recognized equity category to explore for your longer horizon; suitability and scheme risk still need review.',
      hybrid: 'A mixed-asset category to explore for your longer horizon; its equity exposure and scheme risk still need review.',
      debt: policy.key === 'short'
        ? 'A selected short-term debt category for further research; credit, liquidity, and interest-rate risks still apply.'
        : 'A selected debt category to explore alongside your horizon and comfort preference; it is not risk-free.',
    };
    return [{ ...fund, matchReason: reasons[assetClass] }];
  });
}

export function sortFunds(funds, sort = 'name') {
  if (!Array.isArray(funds)) return [];
  const metricFor = sort === 'return3y' ? fund => fund.returns?.threeYear
    : sort === 'return1y' ? fund => fund.returns?.oneYear
      : sort === 'aum' ? fund => fund.aum : null;
  return funds.map((fund, index) => ({ fund, index })).sort((a, b) => {
    if (!metricFor) {
      const order = String(a.fund.name ?? a.fund.schemeName ?? '').localeCompare(String(b.fund.name ?? b.fund.schemeName ?? ''), 'en', { numeric: true, sensitivity: 'base' });
      return order || a.index - b.index;
    }
    const left = metricFor(a.fund);
    const right = metricFor(b.fund);
    const leftAvailable = isMetricAvailable(left);
    const rightAvailable = isMetricAvailable(right);
    if (leftAvailable !== rightAvailable) return leftAvailable ? -1 : 1;
    if (!leftAvailable) return a.index - b.index;
    return numeric(right.value) - numeric(left.value) || a.index - b.index;
  }).map(({ fund }) => fund);
}
