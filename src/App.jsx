import { useEffect, useRef, useState } from 'react';
import AppShell from './components/AppShell.jsx';
import ProfileForm from './components/ProfileForm.jsx';
import PersonaReview from './components/PersonaReview.jsx';
import FundExplorer from './components/FundExplorer.jsx';
import FundDetails from './components/FundDetails.jsx';
import Portfolio from './components/Portfolio.jsx';
import BuyDialog from './components/BuyDialog.jsx';
import Cart from './components/Cart.jsx';
import CheckIns from './components/CheckIns.jsx';
import CheckoutDialog from './components/CheckoutDialog.jsx';
import RebalanceWorkspace from './components/RebalanceWorkspace.jsx';
import { prepareCartPurchase, applyCartPurchase, portfolioWithCartReservations } from './lib/cart.mjs';
import ProjectionCalculator from './components/ProjectionCalculator.jsx';
import Modal from './components/Modal.jsx';
import useLocalUser from './hooks/useLocalUser.js';
import { derivePersona } from './lib/investor-persona.mjs';
import { applyProfile, confirmPersona, canExplore, resolvePage } from './lib/user-journey.mjs';
import { profileSignature } from './lib/local-user-store.mjs';
import { getScreeningContext, screenFunds } from './lib/fund-screening.mjs';
import { applyProposal, buildRebalanceProposal, createMockBuy, deriveHoldings, deriveReviewStatus } from './lib/mock-portfolio.mjs';
import { dateLabel, money } from './lib/format.mjs';

function validCatalog(data) { return data && Array.isArray(data.funds) && data.source && data.funds.every(fund=>typeof fund.id==='string'&&typeof fund.name==='string'); }
function eligibleFunds(user,catalog) {
  if(!canExplore(user))return [];
  const persona=derivePersona(user.profile);
  const approach=persona.approaches.find(item=>item.id===user.selectedPortfolioId);
  const assets=new Set(approach?.allocation.filter(part=>part.percent>0).map(part=>part.assetClass));
  return screenFunds(catalog?.funds||[],persona.screeningProfile).filter(fund=>assets.has(fund.assetClass));
}

export default function App() {
  const local=useLocalUser();
  const user=local.data;
  const profile=user.profile;
  const page=resolvePage(user);
  const persona=derivePersona(profile);
  const personaConfirmed=canExplore(user);
  const selectedApproach=persona.approaches.find(item=>item.id===user.selectedPortfolioId)||persona.approaches[0];
  const [catalog,setCatalog]=useState(null);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [reviewing,setReviewing]=useState(false);
  const [checkingOut,setCheckingOut]=useState(false);
  const [rebalanceProposal,setRebalanceProposal]=useState(null);
  const [error,setError]=useState('');
  const [actionError,setActionError]=useState('');
  const [modal,setModal]=useState(null);
  const [announcement,setAnnouncement]=useState('');
  const [notice,setNotice]=useState('');
  const [clearRequested,setClearRequested]=useState(false);
  const approving=useRef(false);
  const catalogRef=useRef(null);
  const valuation=deriveHoldings(user.portfolio,catalog);
  const reviewStatus=deriveReviewStatus(user.portfolio,{profileSignature:profileSignature(profile)});
  const eligibleIds=new Set(eligibleFunds(user,catalog).map(fund=>fund.id));

  async function loadCatalog(refresh=false,signal) {
    if(refresh)setRefreshing(true);else setLoading(true);
    setError('');
    try {
      const response=await fetch(refresh?'/api/funds/refresh':'/api/funds',{method:refresh?'POST':'GET',signal});
      const body=await response.json();
      if(!response.ok||!validCatalog(body))throw new Error(body.error||'The fund data service is unavailable.');
      catalogRef.current=body;setCatalog(body);
      if(body.refreshError)setError(body.refreshError.message||'Showing the last verified Bharosa snapshot.');
      else if(body.errors?.length)setError('Some observations could not be refreshed. Check each fund’s original observation dates.');
      return body;
    } catch(failure) {
      if(failure.name==='AbortError')return null;
      const previous=catalogRef.current;
      setError(`${failure.message} ${previous?'The last verified Bharosa snapshot is shown with its original dates.':'Please retry when the Bharosa connection is available.'}`);
      const fallback=previous?{...previous,source:{...previous.source,mode:'cached'}}:null;
      catalogRef.current=fallback;setCatalog(fallback);return fallback;
    } finally {if(!signal?.aborted){setLoading(false);setRefreshing(false);}}
  }
  useEffect(()=>{const controller=new AbortController();loadCatalog(false,controller.signal);return()=>controller.abort();},[]);
  useEffect(()=>{setModal(null);setRebalanceProposal(null);},[local.revision]);
  const scrollTop=()=>window.scrollTo({top:0,behavior:'instant'});
  const navigate=next=>{local.update(current=>({...current,lastPage:resolvePage(current,next)}));setActionError('');setNotice('');scrollTop();};
  const discover=()=>navigate(personaConfirmed?'discover':profile?'persona':'profile');
  const save=id=>{
    const saved=user.savedIds.includes(id);
    local.update(current=>({...current,savedIds:current.savedIds.includes(id)?current.savedIds.filter(value=>value!==id):[...current.savedIds,id]}));
    setAnnouncement(saved?'Fund removed from your shortlist.':'Fund saved to your shortlist.');
  };
  const submitProfile=value=>{local.update(current=>({...applyProfile(current,value),projection:profileSignature(current.profile)===profileSignature(value)?current.projection:null}));scrollTop();};
  const confirm=()=>{
    if(!selectedApproach)return;
    local.update(current=>{const next=confirmPersona(current,selectedApproach.id);return {...next,lastPage:next.portfolio.transactions.length?'portfolio':'discover'};});
    loadCatalog(false);scrollTop();
  };
  const onDetails=fund=>setModal({type:'fund',fund,source:catalog?.source});
  function openBuy(fund,cartItem=null) {
    const current=local.getCurrent();
    const matched=eligibleFunds(current,catalogRef.current).find(item=>item.id===fund.id);
    if(!matched){setActionError('Review your current persona and refresh the fund data before buying this fund.');return;}
    setActionError('');setModal({type:'buy',fund:matched,signature:profileSignature(current.profile),approachId:current.selectedPortfolioId,cartItem});
  }
  function addToCart({fundId,amount}) {
    const current=local.getCurrent();
    if(!canExplore(current)||profileSignature(current.profile)!==modal.signature||current.selectedPortfolioId!==modal.approachId)return {ok:false,error:'Your persona changed. Review it before adding this fund.'};
    const fund=eligibleFunds(current,catalogRef.current).find(item=>item.id===fundId);
    const existing=current.cart.find(item=>item.fundId===fundId);
    const nextAmount=modal.cartItem?amount:(existing?.amount||0)+amount;
    const checked=createMockBuy({fund,amount:nextAmount,id:'cart-validation'});
    if(!checked.ok)return checked;
    if(!existing&&current.cart.length>=20)return {ok:false,error:'Your cart can hold up to 20 funds.'};
    if(modal.cartItem&&!current.cart.some(item=>item.id===modal.cartItem.id))return {ok:false,error:'This cart item changed. Open your cart again.'};
    const item={id:existing?.id||`cart-${crypto.randomUUID()}`,fundId,amount:checked.transaction.amount,addedAt:existing?.addedAt||new Date().toISOString()};
    local.update(data=>({...data,cart:[...data.cart.filter(row=>row.fundId!==fundId),item]}));
    if(!local.getCurrent().cart.some(row=>row.id===item.id&&row.amount===item.amount))return {ok:false,error:'The cart could not be updated. Check the storage message.'};
    setModal(null);setNotice(`${fund.name} ${modal.cartItem?'updated in':'added to'} your cart. Your portfolio has not changed.`);setAnnouncement('Cart updated.');return {ok:true};
  }
  async function reviewCart() {
    if(checkingOut)return;setCheckingOut(true);setActionError('');
    try {
      const fresh=await loadCatalog(false);const current=local.getCurrent();
      if(!canExplore(current)){setActionError('Confirm your current persona before checkout.');return;}
      const result=prepareCartPurchase({cart:current.cart,portfolio:current.portfolio,funds:eligibleFunds(current,fresh),profileSignature:profileSignature(current.profile),approachId:current.selectedPortfolioId});
      if(!result.ok){setActionError(result.error);return;}
      setModal({type:'checkout',review:result.review});
    }catch{setActionError('We could not prepare checkout. Refresh the data and try again.');}
    finally{setCheckingOut(false);}
  }
  function approveCart(review) {
    if(approving.current)return {ok:false,error:'This purchase is already being processed.'};approving.current=true;
    try {
      const current=local.getCurrent();
      if(!canExplore(current))return {ok:false,error:'Confirm your current persona before checkout.'};
      const result=applyCartPurchase({cart:current.cart,portfolio:current.portfolio,funds:eligibleFunds(current,catalogRef.current),review,profileSignature:profileSignature(current.profile),approachId:current.selectedPortfolioId});
      if(!result.ok)return result;
      const persisted=local.update(data=>({...data,cart:result.cart,portfolio:result.portfolio,lastPage:'portfolio'}));
      if(!review.transactions.every(tx=>local.getCurrent().portfolio.transactions.some(row=>row.id===tx.id)))return {ok:false,error:'The purchase could not be added. Check the local storage message.'};
      setModal(null);setRebalanceProposal(null);setAnnouncement('Purchase confirmed in your simulated portfolio.');setNotice(`${money(review.total,2)} invested across ${review.transactions.length} fund${review.transactions.length===1?'':'s'} in your simulated portfolio.${persisted?' Saved on this device.':' Available in this session; local saving needs attention.'}`);scrollTop();return {ok:true};
    }finally{approving.current=false;}
  }
  async function reviewPortfolio(replacements=[]) {
    if(reviewing)return;
    setReviewing(true);setActionError('');local.update(current=>({...current,lastPage:'rebalance'}));scrollTop();
    try {
      const fresh=await loadCatalog(false);
      const current=local.getCurrent();
      if(!canExplore(current)){setActionError('Complete your updated persona review before rebalancing.');return;}
      const currentPersona=derivePersona(current.profile);
      const approach=currentPersona.approaches.find(item=>item.id===current.selectedPortfolioId);
      const result=buildRebalanceProposal({portfolio:current.portfolio,catalog:fresh,profile:current.profile,approach,id:`review-${crypto.randomUUID()}`,profileSignature:profileSignature(current.profile),replacements:Array.isArray(replacements)?replacements:[]});
      if(!result.ok){setActionError(result.error);return;}
      setRebalanceProposal(result.proposal);
    }catch{setActionError('We could not prepare this review. Refresh fund data and try again.');}
    finally{setReviewing(false);}
  }
  function approveRebalance(proposal) {
    if(approving.current)return {ok:false,error:'This review is already being processed.'};
    approving.current=true;
    try {
      const current=local.getCurrent();
      if(!canExplore(current))return {ok:false,error:'Review your current persona first.'};
      const result=applyProposal(current.portfolio,proposal,{profileSignature:profileSignature(current.profile),catalog:catalogRef.current,approachId:current.selectedPortfolioId});
      if(!result.ok)return result;
      const persisted=local.update(data=>({...data,portfolio:result.portfolio,lastPage:'portfolio'}));
      if(!local.getCurrent().portfolio.reviewHistory.some(review=>review.id===proposal.id))return {ok:false,error:'This review could not be saved. Check the local storage message.'};
      setModal(null);setRebalanceProposal(null);setNotice(`${proposal.noChanges?'Review recorded. Your portfolio stays as it is.':'Rebalance complete in your simulated portfolio.'}${persisted?'':' Changes are in this session; local saving needs attention.'}`);scrollTop();return {ok:true};
    }finally{approving.current=false;}
  }
  const projection=profile?<ProjectionCalculator profile={profile} settings={user.projection} onChange={settings=>local.update(current=>({...current,projection:settings}))} initialAmount={valuation.currentValue||0} valuationAvailable={valuation.completeValuation}/>:null;
  const budgetPortfolio=portfolioWithCartReservations(user.portfolio,user.cart,catalog?.funds,modal?.cartItem?.id);
  const dataSettings=()=>{setClearRequested(false);setModal({type:'data'});};

  return <AppShell catalogSource={catalog?.source?.provider} page={page} profile={profile} cartCount={user.cart.length} portfolioCount={valuation.holdings.length} onNavigate={navigate} onHelp={()=>setModal({type:'help'})} personaConfirmed={personaConfirmed} onDataSettings={dataSettings} storageError={local.error}>
    {local.error&&<div className="data-alert" role="status"><p>{local.error}</p><button className="text-button" onClick={local.retry}>Retry saving</button></div>}
    {actionError&&<div className="data-alert" role="alert"><p>{actionError}</p><button className="text-button" onClick={()=>setActionError('')}>Dismiss</button></div>}
    {notice&&page!=='portfolio'&&<div className="success-note" role="status"><span>{notice}</span><button className="text-button" onClick={()=>navigate('cart')}>View cart</button></div>}
    {page==='profile'?<ProfileForm key={local.revision} initialProfile={user.draft||profile} storageAvailable={!local.error} onDraftChange={draft=>local.update(current=>({...current,draft,profile:null,personaConfirmation:null,selectedPortfolioId:null,lastPage:'profile'}))} onSubmit={submitProfile}/>
      :page==='persona'?<PersonaReview profile={profile} persona={persona} selectedId={selectedApproach?.id} onSelect={id=>local.update(current=>({...current,selectedPortfolioId:id,personaConfirmation:null}))} onConfirm={confirm} onEdit={()=>navigate('profile')} confirmed={personaConfirmed} hasPortfolio={user.portfolio.transactions.length>0}/>
      :page==='cart'?<Cart cart={user.cart} catalog={catalog} profile={profile} confirmed={personaConfirmed} onDiscover={discover} onEdit={item=>openBuy(catalog.funds.find(fund=>fund.id===item.fundId),item)} onRemove={id=>{local.update(current=>({...current,cart:current.cart.filter(item=>item.id!==id)}));setNotice('');}} onReview={reviewCart} busy={checkingOut||loading} onPersona={()=>navigate(profile?'persona':'profile')}/>
      :page==='checkins'?<CheckIns profile={profile} portfolio={user.portfolio} reviewStatus={reviewStatus} personaConfirmed={personaConfirmed} hasHoldings={valuation.holdings.length>0} reviewing={reviewing} refreshing={refreshing||loading} onReview={reviewPortfolio} onFrequency={months=>local.update(current=>({...current,portfolio:{...current.portfolio,reviewFrequencyMonths:months}}))} onPersona={()=>navigate(profile?'persona':'profile')} onDiscover={discover}/>
      :page==='rebalance'?<RebalanceWorkspace proposal={rebalanceProposal} catalog={catalog} busy={reviewing||loading} hasHoldings={valuation.holdings.length>0} confirmed={personaConfirmed} onPrepare={reviewPortfolio} onApprove={approveRebalance} onPortfolio={()=>navigate('portfolio')} onPersona={()=>navigate(profile?'persona':'profile')}/>
      :page==='portfolio'?<Portfolio profile={profile} persona={persona} approach={selectedApproach} portfolio={user.portfolio} valuation={valuation} reviewStatus={reviewStatus} catalog={catalog} eligibleIds={eligibleIds} personaConfirmed={personaConfirmed} refreshing={refreshing||loading} reviewing={reviewing} error={[error,...valuation.errors].filter(Boolean).join(' ')} notice={notice} projection={projection} onDiscover={discover} onBuy={openBuy} onEdit={()=>navigate('profile')} onPersona={()=>navigate('persona')} onReview={reviewPortfolio} onFrequency={months=>local.update(current=>({...current,portfolio:{...current.portfolio,reviewFrequencyMonths:months}}))} onRefresh={()=>loadCatalog(true)} onDetails={onDetails}/>
      :<FundExplorer key={page} profile={profile} persona={persona} selectedApproach={selectedApproach} portfolio={budgetPortfolio} projection={null} preferences={user.preferences} onPreferencesChange={preferences=>local.update(current=>({...current,preferences}))} catalog={catalog} loading={loading} refreshing={refreshing} error={error} page={page} savedIds={user.savedIds} onSave={save} onBuy={openBuy} onDetails={onDetails} onEdit={()=>navigate('profile')} onPersona={()=>navigate('persona')} onRefresh={()=>loadCatalog(true)} onMethodology={()=>setModal({type:'method'})} onDiscover={discover}/>}
    {modal?.type==='buy'&&profile&&selectedApproach&&<BuyDialog fund={modal.fund} profile={profile||user.draft} approach={selectedApproach} portfolio={budgetPortfolio} initialAmount={modal.cartItem?.amount} editing={Boolean(modal.cartItem)} onApprove={addToCart} onClose={()=>setModal(null)}/>}
    {modal?.type==='checkout'&&<CheckoutDialog review={modal.review} onApprove={approveCart} onClose={()=>setModal(null)}/>}
    {modal?.type==='fund'&&<FundDetails fund={modal.fund} profile={profile} approach={selectedApproach} portfolio={budgetPortfolio} source={modal.source} saved={user.savedIds.includes(modal.fund.id)} onSave={save} onBuy={openBuy} canBuy={eligibleIds.has(modal.fund.id)} onClose={()=>setModal(null)}/>}
    {modal?.type==='data'&&<Modal title="Your data, on this device" onClose={()=>setModal(null)}><div className="local-data-content"><p>Your details, persona, cart, simulated portfolio, reviews and calculator settings are saved in this browser.</p><dl className="local-data-list"><div><dt>Storage</dt><dd>{local.error?'Session only — saving needs attention':'This browser only'}</dd></div><div><dt>Profile</dt><dd>{profile?profile.name:user.draft?'Draft saved':'Not started'}</dd></div><div><dt>Portfolio activity</dt><dd>{user.portfolio.transactions.length} entries</dd></div><div><dt>Last saved</dt><dd>{local.error?'Latest changes may not be saved':user.updatedAt?new Date(user.updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'No data saved yet'}</dd></div></dl><p className="small-copy">This is browser storage, not an account. Anyone using this browser profile may see it. Clearing browser data removes it. Bharosa receives only public market requests. The local server calculates projections from numeric amounts and assumptions; your name and profile are not sent to it.</p><div className="local-data-actions"><button className="secondary-button" onClick={()=>{local.download();setAnnouncement('Local data export requested.');}}>Export my data</button><button className="text-button danger-text" onClick={()=>setClearRequested(true)}>Clear local data</button></div>{clearRequested&&<div className="clear-confirmation"><h3>Start fresh on this browser?</h3><p>This removes your profile, drafts, cart, simulated purchases, review history and calculator settings.</p><div className="local-data-actions"><button className="danger-button" onClick={()=>{if(local.clear()){setModal(null);setNotice('');setAnnouncement('Your local data was cleared.');scrollTop();}}}>Yes, clear my local data</button><button className="secondary-button" onClick={()=>setClearRequested(false)}>Keep my data</button></div></div>}</div></Modal>}
    {(modal?.type==='help'||modal?.type==='method')&&<Modal title={modal.type==='method'?'How your suggestions are made':'From your goal to your portfolio'} onClose={()=>setModal(null)}><div className="method-content"><p>Your answers shape a research screen and illustrative allocation. Your choices go to your cart; confirmed purchases then become a simulated portfolio that can evolve with your goals.</p><ol><li><strong>Your persona comes first.</strong> Horizon and comfort determine categories; goal and monthly amount personalize the experience. Your selected mix narrows the fund list.</li><li><strong>Bharosa provides the observations.</strong> NAVs, historical fund returns and available underlying holdings come from the provider. Current-month historical ranks require comparable categories, conventions and dates. This is a limited catalog, not a whole-market ranking.</li><li><strong>Discover, add to cart, then confirm.</strong> See each fund’s monthly illustration and choose an amount. Cart selections are not holdings. Review the total and dated NAVs, then confirm to add simulated purchases to your portfolio.</li><li><strong>Explore possible outcomes.</strong> The local server compounds the starting value and month-end contributions using your assumed constant return. Projections are illustrations, not predictions from Bharosa or guaranteed results.</li><li><strong>Review as life changes.</strong> The separate Review & rebalance view compares actual allocation with your current target, and offers comparable peers with stronger historical returns when available. A drift of five percentage points or holdings outside your persona can lead to a proposal. You approve each rebalance; no background trades occur.</li></ol>{profile&&<><h3>Your current screen</h3><p>{getScreeningContext(persona.screeningProfile).description}</p></>}<p>Fees, taxes, minimum investments, exit loads and real settlement are not modeled. Historical fund performance is separate from the change in your own simulated holdings.</p><p className="small-copy">Everything personal remains locally saved. Only numeric calculator inputs reach the local projection server. Use Local data to export or reset.</p>{catalog&&<p className="small-copy">Bharosa catalog retrieved {dateLabel(catalog.source.retrievedAt)}.</p>}</div></Modal>}
    <div className="sr-only" role="status">{announcement}</div>
  </AppShell>;
}
