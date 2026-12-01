import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, ArrowLeftRight } from 'lucide-react';
import { RebalanceReview } from './RebalanceDialog.jsx';
import { dateLabel } from '../lib/format.mjs';

export default function RebalanceWorkspace({proposal,catalog,busy,hasHoldings,confirmed,onPrepare,onApprove,onPortfolio,onPersona}) {
  const [selected,setSelected]=useState([]);
  useEffect(()=>{setSelected(proposal?.replacements||[]);},[proposal?.id]);
  const offers=proposal?.alternativeOffers||[];
  const changed=JSON.stringify(selected)!==JSON.stringify(proposal?.replacements||[]);
  return <section className="rebalance-workspace"><div className="explorer-heading"><div><span className="eyebrow">A THOUGHTFUL CHECK-IN</span><h1>Review & rebalance</h1><p>Explore changes here. Your holdings stay as they are until you approve.</p></div><button className="secondary-button" onClick={onPortfolio}>Your portfolio<ArrowRight size={16}/></button></div>
    {!hasHoldings?<div className="portfolio-empty"><span className="empty-icon"><ArrowLeftRight size={28}/></span><h2>Your first check-in comes after investing.</h2><p>Confirmed cart purchases will appear in your portfolio. You can review their mix here.</p><button className="primary-button" onClick={onPortfolio}>Go to portfolio</button></div>:!confirmed?<div className="data-alert"><p>Confirm your updated persona before reviewing portfolio changes.</p><button className="primary-button" onClick={onPersona}>Review persona</button></div>:<>
      <div className="rebalance-toolbar"><p>{proposal?`Prepared ${dateLabel(proposal.createdAt)} · Uses current goals and available NAVs`:'Check your current mix and explore comparable alternatives from Bharosa.'}</p><button className="secondary-button" disabled={busy} onClick={()=>onPrepare([])}><RefreshCw size={16} className={busy?'spin':''}/>{busy?'Preparing…':proposal?'Refresh review':'Review portfolio now'}</button></div>
      {offers.length>0&&<section className="replacement-options"><h2>Alternatives to consider</h2><p>These peers had a stronger 3-year return over the same dates. That does not mean they will perform better next. Select a switch to include it in your review.</p>{offers.map(offer=>{const checked=selected.some(pair=>pair.heldFundId===offer.heldFundId);return <label className="replacement-option" key={offer.heldFundId}><input type="checkbox" checked={checked} onChange={()=>setSelected(current=>checked?current.filter(pair=>pair.heldFundId!==offer.heldFundId):[...current,{heldFundId:offer.heldFundId,candidateFundId:offer.candidateFundId}])}/><div><div><strong>{offer.heldFundName}</strong><span>{offer.heldReturn.toFixed(2)}% 3Y CAGR</span></div><ArrowRight size={17}/><div><strong>{offer.candidateFundName}</strong><span>{offer.candidateReturn.toFixed(2)}% 3Y CAGR</span></div><small>{dateLabel(offer.window.startDate)} – {dateLabel(offer.window.endDate)}</small></div></label>;})}<button className="primary-button" disabled={busy||!changed} onClick={()=>onPrepare(selected)}>{busy?'Preparing…':'Update proposal'}<ArrowRight size={16}/></button></section>}
      {proposal&&<div className="rebalance-proposal-card">{changed&&<p className="data-alert">Update the proposal to include your current selection before confirming.</p>}<RebalanceReview key={proposal.id} proposal={proposal} catalog={catalog} onApprove={onApprove} onClose={onPortfolio} approvalDisabled={changed||busy}/></div>}
    </>}
  </section>;
}
