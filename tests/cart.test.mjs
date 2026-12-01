import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCartPurchase, applyCartPurchase, portfolioWithCartReservations } from '../src/lib/cart.mjs';
import { createDefaultPortfolio } from '../src/lib/local-user-store.mjs';
const now='2026-11-01T10:00:00.000Z';
const funds=[{id:'eq',name:'Example equity',assetClass:'equity',category:'flexi_cap',nav:{value:100,status:'available',date:'2026-10-30'}},{id:'debt',name:'Example debt',assetClass:'debt',category:'liquid_sebi',nav:{value:20,status:'available',date:'2026-10-31'}}];
const cart=[{id:'cart-a',fundId:'eq',amount:6000,addedAt:now},{id:'cart-b',fundId:'debt',amount:4000,addedAt:now}];
const input=()=>({cart:structuredClone(cart),portfolio:createDefaultPortfolio(),funds:structuredClone(funds),profileSignature:'profile',approachId:'balanced',now});
test('cart review does not create holdings and approval purchases all items atomically',()=>{
 const args=input();const before=structuredClone(args);const prepared=prepareCartPurchase(args);assert.equal(prepared.ok,true);assert.deepEqual(args,before);assert.equal(prepared.review.total,10000);assert.equal(args.portfolio.transactions.length,0);
 const applied=applyCartPurchase({...args,review:prepared.review});assert.equal(applied.ok,true);assert.equal(applied.portfolio.transactions.length,2);assert.deepEqual(applied.cart,[]);assert.equal(applied.portfolio.transactions.reduce((sum,tx)=>sum+tx.amount,0),10000);assert.deepEqual(args,before);
 assert.equal(applyCartPurchase({...args,portfolio:applied.portfolio,cart:[],review:prepared.review}).ok,false);
});
test('checkout blocks changed amounts, stale NAVs, profiles, ledgers, tampered units and expired reviews',()=>{
 const args=input();const {review}=prepareCartPurchase(args);
 for(const patch of [ {cart:[{...cart[0],amount:5000},cart[1]]},{profileSignature:'different'},{approachId:'different'},{portfolio:{...args.portfolio,lastReviewedAt:now}},{now:'2026-11-01T10:16:00.000Z'}, {funds:[{...funds[0],nav:{...funds[0].nav,value:101}},funds[1]]},{funds:[{...funds[0],nav:{...funds[0].nav,date:'2026-10-01'}},funds[1]]}, {review:{...review,transactions:review.transactions.map(tx=>({...tx,units:tx.units+1}))}}])assert.equal(applyCartPurchase({...args,review,...patch}).ok,false);
});
test('an unavailable cart fund blocks the entire review without partial buys',()=>{
 const args=input();assert.equal(prepareCartPurchase({...args,funds:[funds[0]]}).ok,false);assert.equal(args.portfolio.transactions.length,0);assert.equal(prepareCartPurchase({...args,cart:[cart[0],cart[0]]}).ok,false);
});
test('cart budget reservations never mutate the ledger and exclude the edited item',()=>{
 const portfolio=createDefaultPortfolio();const reserved=portfolioWithCartReservations(portfolio,cart,funds,'cart-a',now);assert.equal(portfolio.transactions.length,0);assert.equal(reserved.transactions.length,1);assert.equal(reserved.transactions[0].assetClass,'debt');assert.equal(reserved.transactions[0].amount,4000);
});
