import { Fragment, useMemo, useState } from 'react';
import { ArrowDownWideNarrow, ArrowRight, Bookmark, Check, Info, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { screenFunds, getScreeningContext, sortFunds, formatPercent, hasRecentNav } from '../lib/fund-screening.mjs';
import { sortRankedByCategory } from '../lib/investor-persona.mjs';
import { dateLabel, money, horizonLabels, comfortLabels, goalLabels, aumLabel } from '../lib/format.mjs';
import { FundMark } from './FundDetails.jsx';
import FundIllustration from './FundIllustration.jsx';
import useFundIllustrations from '../hooks/useFundIllustrations.js';
import { deriveFundBudget, deriveMonthlyPlan } from '../lib/monthly-plan.mjs';

function ReturnValue({ metric }) {
  const value = metric?.status === 'available' && metric.value != null ? Number(metric.value) : null;
  return <span className={`return-value${value === null ? ' unavailable' : value < 0 ? ' negative' : ' positive'}`}>{formatPercent(metric)}</span>;
}

const defaultPreferences = { search: '', category: 'all', sort: 'return3y', historyOnly: false };
const goalPhrases = { wealth: 'building wealth', retirement: 'retirement', home: 'a home', education: 'education' };

function groupKey(fund) {
  const window = fund.comparableWindow;
  return `${fund.peerGroup}|${window ? `${window.kind}|${window.startDate}|${window.endDate}` : 'unavailable'}`;
}

function timeLabel(value) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return 'time unavailable';
  return `${new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(value))} IST`;
}

function hasTimestamp(value) {
  return Boolean(value) && Number.isFinite(new Date(value).getTime());
}

function timestampLabel(value) {
  return `${dateLabel(value)} at ${timeLabel(value)}`;
}

export default function FundExplorer({ profile, persona, selectedApproach, portfolio, projection, preferences, onPreferencesChange, catalog, loading, error, refreshing, savedIds, page, onSave, onDetails, onBuy, onEdit, onPersona, onRefresh, onMethodology, onDiscover }) {
  const [localPreferences, setLocalPreferences] = useState(defaultPreferences);
  const controls = { ...defaultPreferences, ...(preferences ?? localPreferences) };
  const { search, category, sort, historyOnly } = controls;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const isSaved = page === 'saved';
  const source = catalog?.source;
  const isCached = source?.mode === 'cached';
  const isApi = ['api', 'api-refresh'].includes(source?.mode);
  const isPartial = !isCached && (source?.mode === 'api-partial' || source?.hasPartialData === true);
  const checkedAt = hasTimestamp(source?.apiCheckedAt) ? source.apiCheckedAt : isApi && !isPartial && hasTimestamp(source?.retrievedAt) ? source.retrievedAt : null;
  const sourceLabel = !catalog ? loading ? 'Connecting to Bharosa…' : 'Bharosa unavailable'
    : isCached ? 'Bharosa · saved data'
      : isPartial ? 'Bharosa · partly refreshed'
        : isApi ? checkedAt ? `Bharosa · checked ${timeLabel(checkedAt)}` : 'Bharosa · API data'
          : 'Bharosa · snapshot';
  const sourceNote = !catalog ? '' : isCached
    ? `${checkedAt ? `Latest API attempt ${timestampLabel(checkedAt)}. ` : ''}${hasTimestamp(source.retrievedAt) ? `Saved snapshot retrieved ${timestampLabel(source.retrievedAt)}. ` : 'Showing saved observations. '}`
    : `${checkedAt ? `API checked ${timestampLabel(checkedAt)}. ` : ''}${isPartial ? 'Some fields retain earlier Bharosa observations; check dates. ' : ''}`;
  const screeningProfile = persona?.screeningProfile || profile;
  const context = getScreeningContext(screeningProfile);
  const matched = useMemo(() => {
    const allowedAssets = selectedApproach ? new Set(selectedApproach.allocation.filter(item => item.percent > 0).map(item => item.assetClass)) : null;
    return screenFunds(catalog?.funds || [], screeningProfile).filter(fund => !allowedAssets || allowedAssets.has(fund.assetClass));
  }, [catalog, screeningProfile, selectedApproach]);
  const matchById = useMemo(() => new Map(matched.map(fund => [fund.id, fund])), [matched]);
  const historicalSort = sort === 'return3y' || sort === 'return1y';
  const rankingPeriod = sort === 'return1y' ? 'oneYear' : 'threeYear';
  const rankedCatalog = useMemo(() => sortRankedByCategory(catalog?.funds || [], rankingPeriod), [catalog, rankingPeriod]);
  const pool = useMemo(() => rankedCatalog
    .filter(fund => isSaved ? savedIds.includes(fund.id) : matchById.has(fund.id))
    .map(fund => ({ ...fund, matchReason: matchById.get(fund.id)?.matchReason })), [rankedCatalog, isSaved, savedIds, matchById]);
  const missingSavedIds = useMemo(() => {
    if (!isSaved || loading || !catalog) return [];
    const available = new Set(catalog.funds.map(fund => fund.id));
    return savedIds.filter(id => !available.has(id));
  }, [catalog, savedIds, isSaved, loading]);
  const filtered = useMemo(() => {
    const visible = pool.filter(fund => (category === 'all' || fund.assetClass === category)
      && `${fund.name} ${fund.categoryLabel}`.toLowerCase().includes(search.toLowerCase().trim())
      && (!historyOnly || fund.returns?.threeYear?.status === 'available'));
    return historicalSort ? visible : sortFunds(visible, sort);
  }, [pool, category, search, sort, historyOnly, historicalSort]);
  const monthlyPlan = deriveMonthlyPlan({profile,approach:selectedApproach,portfolio});
  const budgets = new Map(filtered.map(fund => [fund.id, deriveFundBudget({fund,profile,approach:selectedApproach,portfolio})]));
  const illustrationItems = filtered.filter(fund => matchById.has(fund.id) && budgets.get(fund.id).target > 0)
    .map(fund => ({schemeId:fund.id,monthlyAmount:budgets.get(fund.id).monthlyAmount||budgets.get(fund.id).target}));
  const fundIllustrations = useFundIllustrations(illustrationItems,{refreshKey:catalog?.source?.retrievedAt||''});
  const mockBuyBlock = fund => !matchById.has(fund.id) ? 'Outside your persona screen'
    : !hasRecentNav(fund) ? 'Recent NAV needed'
      : typeof onBuy !== 'function' ? 'Simulation unavailable' : '';
  const updatePreferences = (patch) => {
    const next = { ...controls, ...patch };
    setLocalPreferences(next);
    onPreferencesChange?.(next);
  };
  const resetFilters = () => updatePreferences({ search: '', category: 'all', historyOnly: false });

  return <section className="explorer-section" aria-labelledby="explorer-title">
    <div className="explorer-heading"><div><h1 id="explorer-title">{isSaved ? 'Your shortlist' : `Your funds, ${profile.name}.`}</h1><p>{isSaved ? 'Your saved funds stay here as your goals and preferences evolve.' : `A starting point for ${goalPhrases[profile.goal]} over ${horizonLabels[profile.horizon].toLowerCase()}. Explore your mix and build your portfolio.`}</p></div><button className="text-button" onClick={onEdit}>Edit your details <ArrowRight size={16} /></button></div>
    <div className="profile-summary"><div><span>Your goal</span><strong>{goalLabels[profile.goal]}</strong></div><div><span>Monthly amount</span><strong>{money(profile.monthlyAmount)}</strong></div><div><span>Time horizon</span><strong>{horizonLabels[profile.horizon]}</strong></div><div><span>Your preference</span><strong>{comfortLabels[profile.comfort]}</strong></div><span className="profile-summary-label"><Check size={14} />Your starting point</span></div>
    {!isSaved && <section className="monthly-plan" aria-label="Your monthly investment plan"><div className="monthly-plan-heading"><div><h2>Your {money(monthlyPlan.budget)} monthly plan</h2><p>Pick funds within each share. Funds in the same group are alternatives—you don’t need to buy them all.</p></div><div className="monthly-plan-aside"><span>{money(monthlyPlan.remaining)} left in {monthlyPlan.monthLabel}</span><button className="text-button" onClick={onPersona}>Review persona<ArrowRight size={13}/></button></div></div><div className="monthly-buckets">{monthlyPlan.buckets.filter(bucket=>bucket.percent>0).map(bucket=><div key={bucket.assetClass}><span className={`budget-dot ${bucket.assetClass}`}/><div><strong>{money(bucket.target)} <small>/ month</small></strong><span>{bucket.label} · {bucket.percent}%</span>{bucket.spent>0&&<small>{money(bucket.remaining)} of this share left</small>}</div></div>)}</div><p className="monthly-plan-footnote">Cart selections and this month’s purchases use the same budget. Amounts are editable; no recurring payments are created.</p></section>}

    <div className="section-topline"><div><h2>{isSaved ? 'Funds you saved' : 'Discover mutual funds'} <span>{isSaved ? savedIds.length : pool.length}</span></h2><p>Direct plans · Growth option · Limited Bharosa catalog</p></div><div className="source-actions"><button className="text-button" onClick={onMethodology}>How funds are selected<Info size={14}/></button><span className="data-source">{sourceLabel}</span><button className="icon-button" onClick={onRefresh} disabled={refreshing || loading} aria-label="Refresh Bharosa fund data"><RefreshCw size={17} className={refreshing ? 'spin' : ''} /></button></div></div>
    <p className="source-freshness-note">{sourceNote}NAVs are end-of-day values; historical returns use Bharosa’s monthly cutoff. See each fund’s details for observation dates.</p>
    <p className="simulation-note">Simulated investment • no money moves</p>
    <div className="fund-toolbar"><div className="category-tabs" aria-label="Fund category">{[['all','All funds'],['equity','Equity'],['debt','Debt'],['hybrid','Hybrid']].map(([key,label])=><button key={key} aria-pressed={category===key} className={category===key?'selected':''} onClick={()=>updatePreferences({ category: key })}>{label}</button>)}</div><div className="search-tools"><label className="search-field"><Search size={18} /><input type="search" value={search} maxLength={200} onChange={event=>updatePreferences({ search: event.target.value })} placeholder="Search a fund" aria-label="Search funds" /></label><button className={`icon-button filter-button${filtersOpen?' active':''}`} onClick={()=>setFiltersOpen(!filtersOpen)} aria-label="Filter and sort funds" aria-expanded={filtersOpen}><SlidersHorizontal size={19} /></button></div></div>
    {filtersOpen && <div className="filter-panel"><label><ArrowDownWideNarrow size={16} />Sort by<select value={sort} onChange={event=>updatePreferences({ sort: event.target.value })}><option value="return3y">3Y CAGR within comparable categories</option><option value="return1y">1Y return within comparable categories</option><option value="name">Fund name</option><option value="aum">Fund AUM: high to low</option></select></label><label className="checkbox-label"><input type="checkbox" checked={historyOnly} onChange={event=>updatePreferences({ historyOnly: event.target.checked })} />Only funds with 3Y history</label></div>}
    <p className="performance-note"><Info size={15}/><span>Historical ranks compare category peers over matching dates in this limited catalog. Future results can differ.</span></p>
    {error && <div className="data-alert" role="status"><Info size={17} /><p>{error}</p></div>}
    {refreshing && <div className="refresh-status" role="status">Updating public fund data from Bharosa… Your details are not sent.</div>}
    {loading ? <div className="loading-state" role="status"><RefreshCw className="spin" size={24} /><h3>Bringing your options together</h3><p>Reading fund information from Bharosa.</p></div> : filtered.length ? <>
      <div className="fund-table" role="table" aria-label="Mutual fund options">
        <div className="fund-table-head" role="row"><span role="columnheader">Scheme name</span><span role="columnheader">1Y return</span><span role="columnheader">3Y CAGR</span><span role="columnheader">Fund AUM</span><span role="columnheader">Your next step</span></div>
        {filtered.map((fund, index) => <Fragment key={fund.id}>
          {historicalSort && (index === 0 || groupKey(fund) !== groupKey(filtered[index - 1])) && <div className="fund-group-row" role="row"><div role="cell" aria-colspan={5}><strong>{fund.peerGroup}</strong><span>{fund.comparableWindow ? `${dateLabel(fund.comparableWindow.startDate)} → ${dateLabel(fund.comparableWindow.endDate)}${fund.comparableWindow.cutoffDate ? ' · Cutoff '+dateLabel(fund.comparableWindow.cutoffDate) : ''}` : 'No comparable return window'}</span></div></div>}
          <div className="fund-row" role="row">
          <div className="fund-name-cell" role="cell"><FundMark fund={fund} /><div><button className="fund-title" onClick={()=>onDetails(fund)}>{fund.name}</button><div className="fund-tags"><span className={`tag ${fund.assetClass}`}>{fund.categoryLabel || 'Unclassified'}</span><span className="plan-label">Direct · Growth</span></div><div className="fund-tags"><span className={`peer-rank${fund.peerRank ? ' ranked' : ''}`} title={fund.performanceLabel}>{fund.peerRank ? `#${fund.peerRank} of ${fund.peerCount} category peers · ${rankingPeriod === 'oneYear' ? '1Y' : '3Y'}` : 'No comparable peer rank'}</span>{isSaved && !matchById.has(fund.id) && <span className="mismatch-tag">Outside your current screen</span>}</div>{fund.matchReason && <p className="fund-match-reason"><strong>Why it’s here:</strong> Your {horizonLabels[profile.horizon].toLowerCase()} plan for {goalPhrases[profile.goal]}. {fund.matchReason}</p>}{matchById.has(fund.id) && <><FundIllustration fund={fund} monthlyAmount={budgets.get(fund.id).monthlyAmount||budgets.get(fund.id).target} compact illustration={fundIllustrations.illustrations.get(fund.id)||null} loading={fundIllustrations.busy} error={fundIllustrations.error} onRetry={fundIllustrations.retry}/>{budgets.get(fund.id).monthlyAmount===0&&<p className="fund-budget-used">Your planned share is already allocated. This illustration shows an alternative, not an extra contribution.</p>}</>}</div></div>
          <div className="metric-cell" role="cell"><span className="mobile-metric-label">1Y return</span><ReturnValue metric={fund.returns?.oneYear} /></div>
          <div className="metric-cell" role="cell"><span className="mobile-metric-label">3Y CAGR</span><ReturnValue metric={fund.returns?.threeYear} /></div>
          <div className="metric-cell aum-cell" role="cell"><span className="mobile-metric-label">Fund AUM</span><span>{aumLabel(fund.aum)}</span></div>
          <div className="fund-actions" role="cell"><button className="primary-button mock-buy-button" aria-label={`Buy ${fund.name}`} disabled={Boolean(mockBuyBlock(fund))} title={mockBuyBlock(fund) || 'Review this investment'} onClick={() => { if (!mockBuyBlock(fund)) onBuy(fund); }}>Buy</button>{mockBuyBlock(fund) && <span className="mock-buy-unavailable">{mockBuyBlock(fund)}</span>}</div>
          </div>
        </Fragment>)}
      </div>
      <div className="results-caption"><span>Showing {filtered.length} of {pool.length} {isSaved?'saved':'screened'} funds</span><span>{isCached ? 'Saved snapshot' : isPartial ? 'Partly refreshed snapshot' : isApi ? 'API snapshot' : 'Fund snapshot'}{hasTimestamp(source?.retrievedAt) ? ` · Retrieved ${dateLabel(source.retrievedAt)}` : ''}</span></div>
    </> : <div className="empty-state"><span className="empty-icon">{isSaved ? <Bookmark size={26} /> : <Search size={26} />}</span><h3>{pool.length ? 'No funds match these filters' : missingSavedIds.length ? 'Your saved funds are outside this snapshot' : isSaved ? 'Good options deserve a place.' : 'No funds passed this initial screen'}</h3><p>{pool.length ? 'Try another search or clear your category and history filters.' : missingSavedIds.length ? 'Your bookmarks are still saved below. Refresh the catalog or explore other funds while these records are unavailable.' : isSaved ? 'Tap the bookmark beside a fund to keep it here.' : 'The available catalog may not cover your preferences, or its data may need refreshing. We won’t substitute a fund that falls outside this screen.'}</p><button className="secondary-button" onClick={pool.length ? resetFilters : isSaved ? onDiscover : onPersona || onEdit}>{pool.length ? 'Clear filters' : isSaved ? 'Explore mutual funds' : 'Review my persona'}<ArrowRight size={16} /></button></div>}
    {missingSavedIds.length > 0 && <section className="missing-saved" aria-labelledby="missing-saved-title">
      <h3 id="missing-saved-title">Saved funds unavailable in this snapshot</h3>
      <p>These bookmarks are retained even when their fund data is missing. Filters above do not hide these records.</p>
      {missingSavedIds.map(id => <div className="missing-saved-row" key={id}><div><strong>Fund data unavailable</strong><span>Saved ID: {id}</span></div><button className="text-button" onClick={() => onSave(id)} aria-label={`Remove unavailable fund ${id} from shortlist`}>Remove bookmark <X size={14} /></button></div>)}
    </section>}
    <p className="investment-note"><Info size={15} /><span>Initial category screening, not investment advice. This is a limited catalog, not the whole market. Risk ratings and minimum investment eligibility still need verification. Past returns do not guarantee future results.</span></p>
  </section>;
}
