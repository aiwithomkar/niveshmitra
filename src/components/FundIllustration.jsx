import useFundIllustrations from '../hooks/useFundIllustrations.js';
import { dateLabel, money } from '../lib/format.mjs';

export default function FundIllustration({ fund, monthlyAmount, compact = false, illustration,
  loading = false, error = '', onRetry }) {
  const validAmount = Number.isFinite(monthlyAmount) && monthlyAmount > 0 && monthlyAmount <= 10000000;
  const own = useFundIllustrations(validAmount ? [{ schemeId: fund.id, monthlyAmount }] : [],
    { enabled: illustration === undefined && validAmount, refreshKey: fund.returns?.threeYear?.date || '' });
  const result = illustration === undefined ? own.illustrations.get(fund.id) : illustration;
  const pending = illustration === undefined ? own.busy : loading;
  const failure = illustration === undefined ? own.error : error;
  if (!validAmount) return null;
  return <section className={`fund-illustration${compact ? ' compact' : ''}`} aria-label={`${fund.name} monthly illustration`}>
    <div className="fund-illustration-heading"><strong>{money(monthlyAmount)}/month in this fund</strong><span>What if you keep investing?</span></div>
    {failure ? <p className="fund-illustration-status">Illustration unavailable. <button className="text-button" onClick={onRetry || own.retry}>Retry</button></p>
      : !result ? <p className="fund-illustration-status" role="status">{pending ? 'Calculating…' : 'Preparing illustration…'}</p>
        : result.status !== 'available' ? <p className="fund-illustration-status">A current, verified 3-year return is unavailable for this illustration.</p>
          : <>
            <div className="fund-outcomes">{result.scenarios.map(scenario => <div key={scenario.months}><span>{scenario.months / 12} {scenario.months === 12 ? 'year' : 'years'}</span><strong>{money(scenario.projectedValue)}</strong><small>{money(scenario.totalContributions)} contributed</small></div>)}</div>
            <p className="fund-illustration-note">If its past 3Y annualized return of <b>{result.annualReturn.toFixed(2)}%</b> repeated. Illustration, not a forecast.</p>
            {!compact && <p className="fund-illustration-source">Bharosa history: {dateLabel(result.rateStartDate)} – {dateLabel(result.rateEndDate)}. Monthly contributions at month-end; excludes tax, fees and inflation. Adding to cart does not invest. Checkout makes one purchase, not a recurring SIP.</p>}
          </>}
  </section>;
}
