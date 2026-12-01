import { useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronUp, Info, RefreshCw } from 'lucide-react';
import { dateLabel } from '../lib/format.mjs';

function numeric(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function percent(value) {
  const amount = numeric(value);
  return amount === null ? 'Unavailable' : `${amount.toFixed(2)}%`;
}

function securityLabel(value) {
  return typeof value === 'string' && value.trim()
    ? value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
    : 'Security';
}

function unitsLabel(value) {
  const units = numeric(value);
  return units === null ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 6 }).format(units);
}

function valueLabel(holding) {
  const value = holding.value;
  const amount = numeric(value && typeof value === 'object' ? value.amount : value);
  if (amount === null) return '—';
  const currency = value && typeof value === 'object' ? value.currency || holding.currency : holding.currency;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    return `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(amount)} (currency unavailable)`;
  }
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount);
}

function totalValueLabel(value) {
  const amount=numeric(value?.amount);
  if(amount!==null && value.currency==='INR' && Math.abs(amount)>=10000000) return `₹${new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(amount/10000000)} Cr`;
  return valueLabel({value});
}

function Weight({ value }) {
  const amount = numeric(value);
  if (amount === null) return <span className="holding-weight-unavailable">—</span>;
  return <span className="holding-weight"><span>{percent(amount)}</span>{amount >= 0 && <span className="holding-weight-track" aria-hidden="true"><i style={{ width: `${Math.min(100, amount)}%` }} /></span>}</span>;
}

function validPayload(value) {
  return value && typeof value === 'object' && ['available', 'missing'].includes(value.status)
    && Array.isArray(value.holdings) && value.source && typeof value.source === 'object';
}

function EquityMix({ mix, kind }) {
  const [expanded, setExpanded] = useState(false);
  const isIssuer = kind === 'issuer';
  const items = Array.isArray(mix?.items) ? mix.items.filter(item => item && typeof item === 'object'
    && (isIssuer ? typeof item.name === 'string' || typeof item.id === 'string' : typeof item.label === 'string')
    && numeric(item.percentage) !== null) : [];
  const ordered = [...items].sort((left, right) => numeric(right.percentage) - numeric(left.percentage));
  const dates = [...new Set((Array.isArray(mix?.sourceRoots) ? mix.sourceRoots : [])
    .map(root => root?.observationDate).filter(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)))].sort();
  if (mix?.status !== 'available' || !items.length) return null;
  return <section className="holdings-equity-block">
    <h4>{isIssuer ? 'Equity issuer mix' : 'Equity sector mix'}</h4>
    {isIssuer && numeric(mix.topFivePercent) !== null && <p className="holdings-equity-concentration">Top 5 equity issuers <strong>{percent(mix.topFivePercent)}</strong><span> of eligible equity exposure</span></p>}
    <ul className="holdings-equity-list" aria-label={isIssuer ? 'Issuer shares of eligible equity exposure' : 'Sector shares of eligible equity exposure'}>
      {(expanded ? ordered : ordered.slice(0, 10)).map((item, index) => <li key={item.id || item.code || index}><span>{isIssuer ? item.name || `Issuer ${item.id}` : item.label}</span><Weight value={item.percentage} /></li>)}
    </ul>
    {ordered.length > 10 && <button className="text-button holdings-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? `Show fewer ${isIssuer ? 'issuers' : 'sectors'}` : `Show all ${ordered.length} ${isIssuer ? 'issuers' : 'sectors'}`}{expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
    <p className="holdings-source">{mix.asOfDate ? `Calculation as of ${dateLabel(mix.asOfDate)}. ` : ''}{dates.length ? `Source portfolio${dates.length > 1 ? 's' : ''} dated ${dateLabel(dates[0])}${dates.length > 1 ? ` to ${dateLabel(dates[dates.length - 1])}` : ''}.` : 'Source portfolio dates unavailable.'}{Array.isArray(mix.warnings) && mix.warnings.length > 0 ? ' Bharosa reports coverage limitations; only eligible contributions are represented.' : ''}</p>
  </section>;
}

export default function FundHoldings({ fund }) {
  const id = useId();
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [resource, setResource] = useState({ fundId: null, loading: true, data: null, error: '' });

  useEffect(() => {
    const controller = new AbortController();
    setExpanded(false);
    setResource({ fundId: fund.id, loading: true, data: null, error: '' });
    async function load() {
      try {
        const response = await fetch(`/api/funds/${encodeURIComponent(fund.id)}/holdings`, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) {
          const message = typeof body?.error === 'string' ? body.error : body?.error?.message;
          throw new Error(typeof message === 'string' ? message : 'Bharosa holdings are unavailable. Please try again.');
        }
        if (!validPayload(body)) throw new Error('The holdings response could not be read. Please try again.');
        if (!controller.signal.aborted) setResource({ fundId: fund.id, loading: false, data: body, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setResource({ fundId: fund.id, loading: false, data: null, error: error instanceof SyntaxError ? 'The holdings response could not be read. Please try again.' : error.message || 'Holdings could not be loaded. Please try again.' });
      }
    }
    load();
    return () => controller.abort();
  }, [fund.id, attempt]);

  const current = resource.fundId === fund.id ? resource : { loading: true, data: null, error: '' };
  const { loading, data, error } = current;
  const holdings = (data?.holdings || []).filter(row => row && typeof row === 'object');
  const ordered = [...holdings].sort((left, right) => {
    const a = numeric(left.weightPercent);
    const b = numeric(right.weightPercent);
    if (a === null || b === null) return a === null && b === null ? 0 : a === null ? 1 : -1;
    return b - a;
  });
  const shown = expanded ? ordered : ordered.slice(0, 10);
  const analytics = data?.analytics || {};
  const weightedCount = holdings.filter(row => numeric(row.weightPercent) !== null).length;
  const namedCount = holdings.filter(row => typeof row.name === 'string' && row.name.trim()).length;
  const sectors = Array.isArray(analytics.sectorBreakdown) ? analytics.sectorBreakdown.filter(row => row && typeof row === 'object') : [];
  const assetTypes = Array.isArray(analytics.assetTypeCounts) ? analytics.assetTypeCounts.filter(row => row && typeof row.type === 'string' && Number.isInteger(row.count) && row.count >= 0) : [];
  const hasIssuerMix = analytics.issuerMix?.status === 'available' && analytics.issuerMix.items?.length > 0;
  const hasSectorMix = analytics.sectorMix?.status === 'available' && analytics.sectorMix.items?.length > 0;
  const partial = data && (data.coverage?.complete !== true || data.coverage?.truncated === true);
  const reload = () => setAttempt(value => value + 1);

  return <section className="fund-holdings" aria-labelledby={`${id}-title`}>
    <div className="holdings-header"><div><h4 id={`${id}-title`}>Inside this fund</h4><p>Underlying securities and disclosed portfolio data.</p></div><button className="icon-button" aria-label="Reload fund holdings" onClick={reload} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} /></button></div>
    {loading ? <div className="holdings-status" role="status"><RefreshCw size={18} className="spin" /><p>Loading disclosed holdings from Bharosa…</p></div>
      : error ? <div className="holdings-error" role="alert"><Info size={18} /><div><p>{error}</p><button className="text-button" onClick={reload}>Retry holdings <RefreshCw size={14} /></button></div></div>
        : !holdings.length ? <div className="holdings-status"><Info size={18} /><p>No underlying holdings are available from Bharosa for this fund.</p></div>
          : <>
            <div className="holdings-summary">
              <div className="holdings-metric"><span>Disclosed securities</span><strong>{holdings.length}</strong><small>{partial ? 'Partial set of records' : 'All available API pages loaded'}</small></div>
              <div className="holdings-metric"><span>Disclosed stored value</span><strong>{analytics.disclosedValue?.status === 'available' ? totalValueLabel(analytics.disclosedValue) : 'Unavailable'}</strong><small>Total of returned records</small></div>
              <div className="holdings-metric"><span>{hasIssuerMix?'Top 5 equity issuers':'Top 5 security weights'}</span><strong>{percent(hasIssuerMix?analytics.issuerMix.topFivePercent:analytics.topFiveWeightPercent)}</strong><small>{hasIssuerMix?'Share of eligible equity only':numeric(analytics.topFiveWeightPercent) === null ? 'Whole-fund weights unavailable' : 'Combined reported fund weights'}</small></div>
              {numeric(analytics.disclosedWeightPercent) !== null && <div className="holdings-metric"><span>Disclosed weight</span><strong>{percent(analytics.disclosedWeightPercent)}</strong><small>{weightedCount} of {holdings.length} records have weights</small></div>}
            </div>
            {assetTypes.length > 0 && <div className="holdings-asset-types" aria-label="Security types by count">{assetTypes.map(type => <span key={type.type}>{securityLabel(type.type)} <strong>{type.count}</strong></span>)}</div>}
            {(hasIssuerMix || hasSectorMix) && <div className="holdings-equity-mix">
              <p className="holdings-mix-scope">These percentages describe eligible equity exposure, including underlying funds where provided. They are not whole-fund weights. Issuer names identify companies; they are separate from the individual security records below.</p>
              <EquityMix mix={analytics.issuerMix} kind="issuer" />
              <EquityMix mix={analytics.sectorMix} kind="sector" />
            </div>}
            {(namedCount < holdings.length || weightedCount < holdings.length) && <p className="holdings-status"><Info size={16} /><span>{namedCount === 0 ? 'Individual security names are not provided in the holdings records; asset IDs identify them. ' : namedCount < holdings.length ? 'Some security names are unavailable. ' : ''}{weightedCount === 0 ? 'Whole-fund portfolio weights are not provided, so whole-fund concentration cannot be verified.' : weightedCount < holdings.length ? 'Some weights are unavailable; weight analytics cover only the disclosed values.' : ''}</span></p>}
            {!hasIssuerMix && !hasSectorMix && ['equity', 'hybrid'].includes(fund.assetClass) && <p className="holdings-status">Equity issuer and sector analysis are unavailable from Bharosa for this snapshot.</p>}
            {partial && <p className="holdings-status"><Info size={16} /><span>Not all holdings were returned. Counts and analytics describe the disclosed records, not the full fund.</span></p>}
            <details className="raw-holdings"><summary>Individual security records ({holdings.length})</summary>
            <div className="holdings-table-wrap"><table className="holdings-table">
              <caption className="sr-only">Disclosed underlying securities for {fund.name}</caption>
              <thead><tr><th scope="col">Security</th><th scope="col">Weight</th><th scope="col">Units</th><th scope="col">Stored value</th></tr></thead>
              <tbody>{shown.map((holding, index) => <tr key={holding.id || `${holding.assetId}-${index}`}>
                <th scope="row"><strong>{holding.name || securityLabel(holding.securityType)}</strong><small>{holding.name ? securityLabel(holding.securityType) : 'Name unavailable'}{holding.assetId != null ? ` · Asset ${holding.assetId}` : ''}</small>{holding.sector && <small>{holding.sector}</small>}</th>
                <td><Weight value={holding.weightPercent} /></td><td>{unitsLabel(holding.units)}</td><td>{valueLabel(holding)}</td>
              </tr>)}</tbody>
            </table></div>
            {holdings.length > 10 && <button className="text-button holdings-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer holdings' : `Show all ${holdings.length} holdings`}{expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}</button>}
            </details>
            {sectors.length > 0 && <div className="holdings-sectors"><h4>Disclosed sector allocation</h4>{sectors.map((sector, index) => <div className="holdings-sector" key={sector.sector || sector.name || index}><span>{sector.sector || sector.name || 'Sector unavailable'}</span><Weight value={sector.weightPercent} /></div>)}</div>}
          </>}
    {data && <p className="holdings-source">Bharosa public fund holdings · {data.source.observationDate ? `Portfolio dated ${dateLabel(data.source.observationDate)}` : 'Portfolio date unavailable'}{data.source.portfolioId ? ` · Portfolio ${data.source.portfolioId}` : ''}.{data.source.retrievedAt ? ` ${data.source.mode === 'cached' ? 'Saved data retrieved' : 'Retrieved'} ${dateLabel(data.source.retrievedAt)}.` : ''} Stored values are source observations, not live valuations.{data.source.historyBasis === 'current_source_vintage' ? ' Source records may be revised.' : ''}</p>}
  </section>;
}
