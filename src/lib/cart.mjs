import { createMockBuy } from './mock-portfolio.mjs';

const signature = value => JSON.stringify(value);
const fail = error => ({ok:false,error});
export function prepareCartPurchase({cart,portfolio,funds,profileSignature,approachId,now=new Date()}) {
  if (!Array.isArray(cart) || !cart.length || cart.length>20) return fail('Add between 1 and 20 funds to your cart.');
  if (!profileSignature || !approachId) return fail('Confirm your persona before reviewing your cart.');
  const instant=new Date(now);
  if (!Number.isFinite(instant.getTime())) return fail('The review date is unavailable.');
  if (new Set(cart.map(item=>item.fundId)).size!==cart.length || new Set(cart.map(item=>item.id)).size!==cart.length) return fail('Your cart contains duplicate entries.');
  const transactions=[];
  for (const item of cart) {
    const fund=funds?.find(value=>value.id===item.fundId);
    if (!fund) return fail('A cart fund is outside your current persona. Remove it or update your persona.');
    const result=createMockBuy({fund,amount:item.amount,id:`purchase-${item.id}`,now:instant});
    if (!result.ok) return result;
    if (portfolio?.transactions?.some(tx=>tx.id===result.transaction.id)) return fail('A cart item has already been purchased.');
    transactions.push(result.transaction);
  }
  return {ok:true,review:{createdAt:instant.toISOString(),cartSignature:signature(cart),
    portfolioSignature:signature(portfolio),profileSignature,approachId,transactions,
    total:Math.round(transactions.reduce((sum,tx)=>sum+tx.amount,0)*100)/100}};
}

export function applyCartPurchase({cart,portfolio,funds,review,profileSignature,approachId,now=new Date()}) {
  if (!review || signature(cart)!==review.cartSignature || signature(portfolio)!==review.portfolioSignature
    || profileSignature!==review.profileSignature || approachId!==review.approachId) return fail('Your cart, portfolio or persona changed. Review your purchase again.');
  const age=new Date(now).getTime()-Date.parse(review.createdAt);
  if (!Number.isFinite(age) || age<0 || age>15*60*1000) return fail('This review expired. Review your purchase again.');
  const checked=prepareCartPurchase({cart,portfolio,funds,profileSignature,approachId,now});
  if (!checked.ok) return checked;
  if (!Array.isArray(review.transactions) || checked.review.transactions.length!==review.transactions.length
    || checked.review.transactions.some((tx,index)=>{
      const quoted=review.transactions[index];
      return !quoted || tx.id!==quoted.id || tx.fundId!==quoted.fundId || tx.amount!==quoted.amount
        || tx.nav!==quoted.nav || tx.navDate!==quoted.navDate || Math.abs(tx.units-quoted.units)>1e-10;
    })) return fail('A price or purchase amount changed. Review the latest amounts before confirming.');
  if ((portfolio.transactions.length+review.transactions.length)>2000) return fail('The local portfolio has reached its activity limit. Export your data before starting again.');
  return {ok:true,portfolio:{...portfolio,transactions:[...portfolio.transactions,...checked.review.transactions],
    goalSignatureAtReview:portfolio.goalSignatureAtReview||profileSignature},cart:[]};
}

/** Reserve cart amounts only for budget hints; this is never stored as portfolio activity. */
export function portfolioWithCartReservations(portfolio,cart,funds,excludeId,now=new Date()) {
  return {...portfolio,transactions:[...(portfolio?.transactions||[]),...(cart||[]).filter(item=>item.id!==excludeId).map(item=>({
    type:'buy',amount:item.amount,assetClass:funds?.find(fund=>fund.id===item.fundId)?.assetClass||'other',createdAt:new Date(now).toISOString(),
  }))]};
}
