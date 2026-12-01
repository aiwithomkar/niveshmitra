import { useState } from 'react';
import { Check, ShoppingBag } from 'lucide-react';
import Modal from './Modal.jsx';
import { money, dateLabel } from '../lib/format.mjs';

export default function CheckoutDialog({review,onApprove,onClose}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function approve(){if(busy)return;setBusy(true);setError('');try{const result=await onApprove(review);if(!result.ok)setError(result.error);}catch{setError('The purchase could not be completed. Please review your cart again.');}finally{setBusy(false);}}
  return <Modal title="Review your purchase" onClose={onClose}><div className="checkout-hero"><span><ShoppingBag size={20}/>One simulated purchase today</span><strong>{money(review.total,2)}</strong><p>Across {review.transactions.length} fund{review.transactions.length===1?'':'s'}. No monthly payment is scheduled.</p></div><div className="checkout-funds">{review.transactions.map(tx=><article key={tx.id}><div><strong>{tx.fundName}</strong><b>{money(tx.amount,2)}</b></div><details><summary>Price and units</summary><p>{tx.units.toLocaleString('en-IN',{maximumFractionDigits:6})} units at NAV {money(tx.nav,4)} · {dateLabel(tx.navDate)}</p></details></article>)}</div><p className="checkout-next"><Check size={17}/>After you confirm, these funds appear in Your portfolio.</p><p className="small-copy">Simulation only. No money moves. Fees, taxes and actual allotment are not modeled.</p>{error&&<p className="field-error" role="alert">{error}</p>}<div className="purchase-actions"><button className="secondary-button" disabled={busy} onClick={onClose}>Back to cart</button><button className="primary-button" disabled={busy} onClick={approve}>{busy?'Adding to portfolio…':'Confirm purchase'}<Check size={16}/></button></div></Modal>;
}
