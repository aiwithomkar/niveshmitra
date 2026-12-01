import { useState } from 'react';
import { ArrowRight, Check, FlaskConical } from 'lucide-react';
import Modal from './Modal.jsx';
import { AllocationComparison } from './Portfolio.jsx';
import { money, dateLabel } from '../lib/format.mjs';
import { formatPercent } from '../lib/fund-screening.mjs';

export function RebalanceReview({proposal,catalog,onApprove,onClose,approvalDisabled=false}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function approve(){if(busy)return;setBusy(true);setError('');try{const result=await onApprove(proposal);if(!result.ok)setError(result.error);}catch{setError('This review could not be saved. Please try again.');}finally{setBusy(false);}}
  const contextIds=new Set(proposal.quoteSnapshots?.map(quote=>quote.fundId));
  const context=(catalog?.funds||[]).filter(fund=>contextIds.has(fund.id));
  return <>
    <div className="simulation-banner"><FlaskConical size={17}/><span>Simulation · Changes happen only after you confirm</span></div>
    <p className="rebalance-intro">{proposal.noChanges?'Your current mix is within the review threshold and your holdings pass the current persona screen. You can record this check-in without trading.':'A proposal based on your current persona, allocation, and latest available fund NAVs. Review every change before applying it.'}</p>
    <ul className="rebalance-reasons">{proposal.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>
    <div className="rebalance-mix"><h3>Your allocation</h3><AllocationComparison current={proposal.currentAllocation} target={proposal.targetAllocation} after={proposal.afterAllocation}/></div>
    {!proposal.noChanges&&<><h3 className="trade-heading">Proposed changes</h3><div className="rebalance-trades">{proposal.trades.map((trade,index)=><article key={trade.id||`${trade.fundId}-${index}`}><span className={`trade-type ${trade.type}`}>{trade.type==='buy'?'Buy':'Sell'}</span><div><strong>{trade.fundName}</strong><small>{trade.units.toLocaleString('en-IN',{maximumFractionDigits:6})} units · NAV {money(trade.nav,4)} · {dateLabel(trade.navDate)}</small></div><b>{money(trade.amount,2)}</b></article>)}</div><div className="rebalance-totals"><span>Simulated sells <strong>{money(proposal.estimatedSellAmount,2)}</strong></span><ArrowRight size={16}/><span>Simulated buys <strong>{money(proposal.estimatedBuyAmount,2)}</strong></span></div></>}
    <details className="portfolio-context"><summary>Fund performance context</summary><p>Historical performance provides context; the proposal responds to allocation drift and your goals, not a forecast of future returns.</p>{context.map(fund=><div className="review-market-row" key={fund.id}><strong>{fund.name}</strong><span>1Y {formatPercent(fund.returns?.oneYear)} · 3Y CAGR {formatPercent(fund.returns?.threeYear)}</span><small>3Y observations: {dateLabel(fund.returns?.threeYear?.startDate)} → {dateLabel(fund.returns?.threeYear?.date)}</small></div>)}</details>
    <p className="small-copy">Based on {money(proposal.totalValue,2)} of simulated value. Fees, taxes, exit loads, and settlement delays are not modeled. This review expires after 15 minutes; changes to your profile, portfolio, or NAVs require a new review.</p>
    {error&&<p className="field-error" role="alert">{error}</p>}<div className="purchase-actions"><button className="secondary-button" disabled={busy} onClick={onClose}>Keep portfolio as is</button><button className="primary-button" disabled={busy||approvalDisabled} onClick={approve}>{busy?'Saving…':proposal.noChanges?'Record review':'Confirm rebalance'}<Check size={16}/></button></div>
  </>;
}

export default function RebalanceDialog(props) {return <Modal title={props.proposal.noChanges?'Your portfolio check-in':'Review your rebalance'} onClose={props.onClose} wide><RebalanceReview {...props}/></Modal>;}
