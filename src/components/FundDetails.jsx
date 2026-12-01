import { ArrowRight, Bookmark, Check, Info } from 'lucide-react';
import Modal from './Modal.jsx';
import FundHoldings from './FundHoldings.jsx';
import FundIllustration from './FundIllustration.jsx';
import { deriveFundBudget } from '../lib/monthly-plan.mjs';
import { dateLabel, money, aumLabel } from '../lib/format.mjs';
import { formatPercent, hasRecentNav } from '../lib/fund-screening.mjs';

export function FundMark({ fund }) {
  const short = fund.name?.split(' ').filter(Boolean).slice(0,2).map(word => word[0]).join('') || 'MF';
  const palette = ['blue','purple','rose','teal'][[...(fund.name || '')].reduce((total, char) => total + char.charCodeAt(0), 0) % 4];
  return <span className={`fund-mark ${palette}`} aria-hidden="true">{short}</span>;
}

export default function FundDetails({ fund, profile, approach, portfolio, source, saved, onSave, onBuy, canBuy = true, onClose }) {
  const budget = deriveFundBudget({fund,profile,approach,portfolio});
  const mockBuyBlock = !canBuy ? 'This fund is outside your current persona screen.'
    : !hasRecentNav(fund) ? 'A recent NAV is needed for this simulation. Refresh the fund data to try again.'
      : typeof onBuy !== 'function' ? 'Investment simulation is unavailable in this view.' : '';
  return <Modal title="A closer look" onClose={onClose}>
    <div className="detail-name"><FundMark fund={fund} /><div><h3>{fund.name}</h3><p>{fund.plan || 'Direct'} · {fund.option || 'Growth'}</p></div></div>
    <div className="fund-tags"><span className={`tag ${fund.assetClass}`}>{fund.categoryLabel || 'Category unavailable'}</span><span className="tag neutral">Scheme {fund.id}</span></div>
    {fund.matchReason && <div className="detail-reason"><Info size={18} /><p>{fund.matchReason} This is a starting point for exploration, not a completed suitability assessment.</p></div>}
    {canBuy && profile && <div className="detail-budget"><strong>{budget.monthlyAmount>0?`${money(budget.monthlyAmount)} suggested from your ${money(budget.budget)} monthly plan`:"Your planned monthly share is already allocated"}</strong><p>{budget.monthlyAmount > 0 ? `Choose this as one option for your ${budget.assetLabel.toLowerCase()} share. You can change the amount before buying.` : 'This month’s planned share is already used. You can still enter a different amount when you buy.'}</p><FundIllustration fund={fund} monthlyAmount={budget.monthlyAmount||budget.target}/></div>}
    <h4>Historical performance</h4>
    <div className="detail-metrics">{[['oneYear','1Y return'],['threeYear','3Y CAGR'],['fiveYear','5Y CAGR']].map(([key,label]) => <div key={key}><span>{label}</span><strong>{formatPercent(fund.returns?.[key])}</strong><small>{fund.returns?.[key]?.date ? `To ${dateLabel(fund.returns[key].date)}` : 'History unavailable'}</small></div>)}</div>
    <p className="small-copy">Past performance does not guarantee future returns. CAGR is the annualized return over the period.</p>
    <FundHoldings fund={fund} />
    <dl className="detail-list"><div><dt>Latest available NAV</dt><dd>{money(fund.nav?.value,4)}<small>{dateLabel(fund.nav?.date)}</small></dd></div><div><dt>Fund portfolio AUM</dt><dd>{aumLabel(fund.aum)}<small>{fund.aum?.value != null ? dateLabel(fund.aum?.date) : 'Not available in this response'}</small></dd></div><div><dt>Official risk rating</dt><dd>{fund.risk || 'Unavailable'}<small>Check the scheme’s current Riskometer</small></dd></div><div><dt>Verified expense ratio / minimum SIP</dt><dd>Unavailable<small>Confirm current scheme terms before investing</small></dd></div></dl>
    <p className="small-copy source-note">Source: Bharosa · Retrieved {dateLabel(source?.retrievedAt)}. Fund observations may be from earlier dates. Expense observations are not treated as verified expense ratios.</p>
    <div className="detail-actions">
      <button className="primary-button full-button" aria-label={`Buy ${fund.name}`} disabled={Boolean(mockBuyBlock)} onClick={() => { if (!mockBuyBlock) onBuy(fund); }}>Buy <ArrowRight size={18} /></button>

    </div>
    {mockBuyBlock && <p className="mock-buy-unavailable">{mockBuyBlock}</p>}
    <p className="simulation-note">Simulated investment • no money moves</p>
  </Modal>;
}
