import { isMetricAvailable } from './fund-screening.mjs';

export const PERSONA_METHODOLOGY_VERSION = 'basic-persona-v2';
export const PERFORMANCE_MAX_AGE_DAYS = 7;
const DAY_MS = 86400000;
const HORIZONS = new Set(['under1', '1to3', '3to5', '5plus']);
const COMFORTS = new Set(['steady', 'balanced', 'growth']);
const horizonLabels = { under1: 'Under 1 year', '1to3': '1–3 years', '3to5': '3–5 years', '5plus': 'More than 5 years' };
const comfortLabels = { steady: 'Smaller swings', balanced: 'Some swings', growth: 'Larger swings' };
const goalLabels = { wealth: 'Build wealth', retirement: 'Retirement', home: 'Buy a home', education: 'Education' };
const goalContexts = { wealth: 'building wealth', retirement: 'retirement', home: 'a home purchase', education: 'education' };
const RANKABLE_CATEGORIES = {
  equity: new Set(['large_cap', 'flexi_cap', 'multi_cap', 'large_mid_cap', 'mid_cap', 'nifty_50_index', 'sensex_index']),
  debt: new Set(['overnight', 'liquid', 'money_market', 'ultra_short_duration', 'low_duration', 'short_duration', 'corporate_bond', 'banking_psu']),
  hybrid: new Set(['balanced_advantage', 'dynamic_asset_allocation', 'balanced_hybrid', 'aggressive_hybrid', 'equity_savings']),
};

function allocation(equityPercent) {
  return [
    ...(equityPercent > 0 ? [{ assetClass: 'equity', label: 'Diversified equity', percent: equityPercent }] : []),
    ...(equityPercent < 100 ? [{ assetClass: 'debt', label: 'Selected debt', percent: 100 - equityPercent }] : []),
  ];
}

function approach(id, title, description, equityPercent, rationale) {
  return {
    id, title, description, allocation: allocation(equityPercent), rationale,
    notes: [
      'Illustrative category mix, not a managed portfolio, a fund allocation, or a completed suitability recommendation.',
      'No historical portfolio return is available for this illustration. Each fund’s past return is shown separately.',
      'Debt funds can lose value. Verify scheme risk, liquidity, costs, and minimum investment terms before investing.',
    ],
  };
}

function incompletePersona(profile) {
  return {
    id: 'incomplete', title: 'Complete your investor details',
    summary: 'A time horizon and a comfort preference are needed before creating a starting persona.',
    traits: [], reasons: [], considerations: ['This summary is not a full suitability assessment.'],
    screeningProfile: { ...(profile ?? {}), horizon: '', comfort: '' },
    approaches: [], primaryApproachId: null, methodologyVersion: PERSONA_METHODOLOGY_VERSION,
  };
}

/** Self-reported discovery persona. These conservative prototype choices are not regulatory rules. */
export function derivePersona(profile) {
  if (!profile || !HORIZONS.has(profile.horizon) || !COMFORTS.has(profile.comfort)) return incompletePersona(profile);
  // The basic journey collects six fields. Legacy optional fields must not change this screen.
  const screeningProfile = { ...profile };
  const goalLabel = Object.hasOwn(goalLabels, profile.goal) ? goalLabels[profile.goal] : 'Your goal';
  const goalContext = Object.hasOwn(goalContexts, profile.goal) ? goalContexts[profile.goal] : 'your goal';
  const amount = Number(profile.monthlyAmount);
  const monthlyAmountLabel = Number.isFinite(amount) && amount > 0
    ? `${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount)} / month`
    : 'Not specified';
  const reasons = [
    `You are planning for ${goalContext}, with a horizon of ${horizonLabels[profile.horizon].toLowerCase()}.`,
    `You described your preference as ${comfortLabels[profile.comfort].toLowerCase()}.`,
  ];
  if (monthlyAmountLabel !== 'Not specified') reasons.push(`Your planned contribution is ${monthlyAmountLabel.toLowerCase()} toward ${goalContext}.`);
  const considerations = [
    'This persona summarizes your answers; it is not an official risk rating or a full suitability assessment.',
    'Emergency reserves, income stability and other commitments are not assessed in this basic prototype.',
    'Time horizon and comfort determine the categories shown. Name, age, goal and monthly amount provide context; they do not change fund ratings or verify investment minimums.',
  ];

  let id; let title; let summary; let approaches;
  if (profile.horizon === 'under1') {
    id = 'liquidity-first'; title = 'Liquidity-first planner';
    summary = 'Your near-term need for the money takes priority over your willingness to handle market swings.';
    reasons.push('A horizon under one year keeps equity and hybrid categories outside this initial screen.');
    approaches = [approach('liquidity-first', 'Near-term liquidity', 'Explore the available overnight and liquid fund categories.', 0,
      `Your timeline for ${goalContext} governs this narrow starting point. It does not mean these funds are cash-equivalent or risk-free.`)];
  } else if (profile.horizon === '1to3') {
    id = 'near-term'; title = 'Near-term goal planner';
    summary = 'Your goal is close enough that this initial exploration focuses on selected short-term debt categories.';
    approaches = [approach('near-term-debt', 'A near-term foundation', 'A category mix for researching shorter-horizon options.', 0,
      `Your 1–3 year timeline for ${goalContext} keeps equity and hybrid categories outside this initial screen, regardless of comfort preference.`)];
  } else if (profile.horizon === '3to5' || profile.comfort === 'steady') {
    id = 'steady-planner'; title = 'Steady goal planner';
    summary = profile.horizon === '3to5'
      ? 'Your medium-term horizon keeps this prototype focused on selected debt categories for further research.'
      : 'Your preference for smaller swings keeps this initial exploration within selected debt categories.';
    approaches = [approach('steady-foundation', 'A measured foundation', 'Research a debt-focused category mix around your timeline.', 0,
      `A narrower category set reflects your timeline or comfort preference for ${goalContext}. Interest-rate, credit, and liquidity risks still need review.`)];
  } else if (profile.comfort === 'growth') {
    id = 'growth-explorer'; title = 'Long-term growth explorer';
    summary = 'You reported a longer horizon and comfort with larger swings. Explore a wider equity-led mix.';
    approaches = [
      approach('growth-core', 'Growth-oriented core', 'An illustrative equity-led mix with a debt component.', 80,
        `Your longer horizon for ${goalContext} and stated comfort support researching broader equity categories; they do not remove the risk of loss.`),
      approach('balanced-core', 'Diversified core', 'An alternative with less equity exposure than the growth-oriented illustration.', 60,
        `Compare how a larger debt component changes your mix for ${goalContext} before choosing individual funds.`),
    ];
  } else {
    id = 'balanced-planner'; title = 'Balanced long-term planner';
    summary = 'You reported a longer horizon and comfort with some swings. Explore equity and debt together around your goal.';
    approaches = [
      approach('balanced-core', 'Diversified core', 'An illustrative mix of diversified equity and selected debt.', 60,
        `This is a starting category mix for ${goalContext}, not a forecast or a ready-to-buy portfolio.`),
      approach('measured-core', 'A more measured mix', 'An alternative illustration with a larger debt component.', 40,
        `Explore how less equity exposure changes your mix for ${goalContext}. Verify scheme-specific risks before drawing conclusions.`),
    ];
  }
  return {
    id, title, summary,
    traits: [
      { label: 'Time horizon', value: horizonLabels[profile.horizon] },
      { label: 'Comfort preference', value: comfortLabels[profile.comfort] },
      { label: 'Your goal', value: goalLabel },
      { label: 'Monthly contribution', value: monthlyAmountLabel },
    ], reasons, considerations, screeningProfile, approaches,
    primaryApproachId: approaches[0].id, methodologyVersion: PERSONA_METHODOLOGY_VERSION,
  };
}

function dateDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const stamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) return null;
  return stamp / DAY_MS;
}

function todayDay(now) {
  const instant = now instanceof Date ? now : new Date(now ?? Date.now());
  if (!Number.isFinite(instant.getTime())) return null;
  return dateDay(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant));
}

function rankingCategory(fund) {
  if (typeof fund?.category !== 'string' || !fund.category.trim()) return null;
  let category = fund.category.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/_sebi$/, '');
  const aliases = {
    flexicap: 'flexi_cap', midcap: 'mid_cap', largecap: 'large_cap', multicap: 'multi_cap',
    large_and_mid_cap: 'large_mid_cap', ultra_short: 'ultra_short_duration',
    banking_and_psu: 'banking_psu', dynamic_asset_allocation_balanced_advantage: 'balanced_advantage',
  };
  category = aliases[category] ?? category;
  const name = `${fund.name ?? ''} ${fund.schemeName ?? ''}`.toLowerCase();
  if (/\belss\b|tax\s*saver|sector|thematic|credit\s*risk/.test(`${category} ${name}`)) return null;
  if (category === 'index_fund' || category === 'index' || category === 'broad_index') {
    if (/equal\s*weight|leverag|inverse|alpha|momentum|quality|low\s*volatility|next\s*50/.test(name)) return null;
    if (/nifty\s*50\b/.test(name)) category = 'nifty_50_index';
    else if (/\bsensex\b/.test(name)) category = 'sensex_index';
    else return null;
  }
  const assetClass = typeof fund.assetClass === 'string' ? fund.assetClass.toLowerCase() : '';
  if (!RANKABLE_CATEGORIES[assetClass]?.has(category)) return null;
  return { key: `${assetClass}:${category}`, label: category.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()) };
}

const periods = { oneYear: { label: '1Y return', kind: 'total_return' }, threeYear: { label: '3Y CAGR', kind: 'cagr' }, fiveYear: { label: '5Y CAGR', kind: 'cagr' } };

function performanceFreshness(fund, end, today) {
  const cutoffDate = fund.provenance?.performanceCutoff;
  if (cutoffDate === undefined || cutoffDate === null) {
    return { reason: today - end > PERFORMANCE_MAX_AGE_DAYS ? 'stale_return' : null };
  }
  // Bharosa historical performance uses explicit month-start cutoffs. A current
  // monthly observation remains the current monthly series throughout that month.
  const cutoff = dateDay(cutoffDate);
  if (cutoff === null || !cutoffDate.endsWith('-01')) return { reason: 'invalid_monthly_cutoff' };
  if (cutoff > today) return { reason: 'future_or_invalid_date' };
  if (end > cutoff) return { reason: 'window_outside_cutoff' };
  const currentMonth = `${new Date(today * DAY_MS).toISOString().slice(0, 7)}-01`;
  if (cutoffDate !== currentMonth || cutoff - end > PERFORMANCE_MAX_AGE_DAYS) return { reason: 'stale_return' };
  return { reason: null, cutoffDate };
}

/** Ranks are descriptive, limited-catalog peer comparisons, not recommendations. */
export function rankWithinCategories(funds, period = 'threeYear', { now } = {}) {
  if (!Array.isArray(funds)) return [];
  const specification = Object.hasOwn(periods, period) ? periods[period] : null;
  const today = todayDay(now);
  const groups = new Map();
  const rows = funds.filter(fund => fund && typeof fund === 'object').map(fund => {
    const category = rankingCategory(fund);
    const metric = specification ? fund.returns?.[period] : null;
    const start = dateDay(metric?.startDate);
    const end = dateDay(metric?.date);
    let freshness;
    let reason = !specification ? 'unsupported_period' : !category ? 'category_unavailable'
      : !isMetricAvailable(metric) ? 'return_unavailable'
        : metric.kind !== specification.kind ? 'return_kind_unverified'
          : start === null || end === null || start >= end ? 'window_unavailable'
            : today === null || end > today ? 'future_or_invalid_date' : null;
    if (!reason) {
      freshness = performanceFreshness(fund, end, today);
      reason = freshness.reason;
    }
    const window = reason ? null : { startDate: metric.startDate, endDate: metric.date, kind: metric.kind,
      ...(freshness.cutoffDate ? { cutoffDate: freshness.cutoffDate } : {}) };
    const row = { ...fund, peerRank: null, peerCount: 0, peerGroup: category?.label ?? 'Unclassified',
      comparableWindow: window, performanceLabel: `${specification?.label ?? 'Return'} · no comparable peer rank`, rankReason: reason };
    if (!reason) {
      const key = `${category.key}|${metric.kind}|${metric.startDate}|${metric.date}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    return row;
  });
  for (const group of groups.values()) {
    if (group.length < 2) {
      group[0].peerCount = group.length;
      group[0].rankReason = 'insufficient_comparable_peers';
      continue;
    }
    const ordered = [...group].sort((a, b) => Number(b.returns[period].value) - Number(a.returns[period].value));
    let rank = 1;
    ordered.forEach((row, index) => {
      if (index > 0 && Number(row.returns[period].value) !== Number(ordered[index - 1].returns[period].value)) rank = index + 1;
      row.peerRank = rank; row.peerCount = ordered.length; row.rankReason = null;
      row.performanceLabel = `#${rank} of ${ordered.length} comparable funds in this catalog · ${specification.label}`;
    });
  }
  return rows;
}

/** Category/window grouping avoids presenting an equity-vs-debt return leaderboard. */
export function sortRankedByCategory(funds, period = 'threeYear', options = {}) {
  return rankWithinCategories(funds, period, options).map((fund, index) => ({ fund, index })).sort((a, b) => {
    const group = a.fund.peerGroup.localeCompare(b.fund.peerGroup, 'en', { sensitivity: 'base' });
    if (group) return group;
    const aWindow = a.fund.comparableWindow;
    const bWindow = b.fund.comparableWindow;
    if (Boolean(aWindow) !== Boolean(bWindow)) return aWindow ? -1 : 1;
    if (aWindow && bWindow) {
      const windowOrder = `${bWindow.endDate}|${bWindow.startDate}|${bWindow.kind}`.localeCompare(`${aWindow.endDate}|${aWindow.startDate}|${aWindow.kind}`);
      if (windowOrder) return windowOrder;
      if (a.fund.peerRank !== b.fund.peerRank) return (a.fund.peerRank ?? Infinity) - (b.fund.peerRank ?? Infinity);
    }
    return String(a.fund.name ?? '').localeCompare(String(b.fund.name ?? ''), 'en', { sensitivity: 'base' }) || a.index - b.index;
  }).map(row => row.fund);
}
