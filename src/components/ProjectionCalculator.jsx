import { useEffect, useId, useState } from 'react';
import { Calculator, Info, RefreshCw } from 'lucide-react';
import { money } from '../lib/format.mjs';

const defaultMonths={under1:6,'1to3':36,'3to5':60,'5plus':60};
export default function ProjectionCalculator({profile,settings,onChange,initialAmount=0,valuationAvailable=true}) {
  const id=useId();
  const controls=settings||{monthlyAmount:profile?.monthlyAmount||10000,months:defaultMonths[profile?.horizon]||60,annualReturn:8};
  const {monthlyAmount,months,annualReturn}=controls;
  const [calculation,setCalculation]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const signature=JSON.stringify({initialAmount,monthlyAmount,months,annualReturn});
  useEffect(()=>{
    if(!valuationAvailable){setCalculation(null);setBusy(false);return;}
    const controller=new AbortController();
    let active=true;
    setBusy(true);setError('');
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch('/api/projections',{method:'POST',headers:{'Content-Type':'application/json'},body:signature,signal:controller.signal});
        const result=await response.json();
        if(!response.ok||!Array.isArray(result.series)||!Number.isFinite(result.projectedValue))throw new Error(result.error||'Projection is unavailable. Please retry.');
        if(active)setCalculation({signature,result});
      }catch(failure){if(active&&failure.name!=='AbortError')setError(failure.message);}
      finally{if(active)setBusy(false);}
    },160);
    return()=>{active=false;clearTimeout(timer);controller.abort();};
  },[signature,retry,valuationAvailable]);
  const result=calculation?.signature===signature?calculation.result:null;
  const change=patch=>onChange({...controls,...patch,...('monthlyAmount' in patch?{monthlyAmount:Math.min(10000000,Math.max(0,Number.isFinite(patch.monthlyAmount)?patch.monthlyAmount:0))}:{})});
  const contributionsLabel=initialAmount>0?'Starting value + contributions':'Your contributions';
  const term=months<12?`${months} months`:`${Math.floor(months/12)} year${months>=24?'s':''}${months%12?` ${months%12} months`:''}`;
  const maximum=result?Math.max(1,...result.series.flatMap(point=>[point.value,point.contributions])):1;
  const points=field=>result.series.map(point=>`${16+point.month/months*568},${144-point[field]/maximum*122}`).join(' ');
  return <section className="projection-card" aria-labelledby={`${id}-title`}>
    <div className="projection-heading"><div><span className="eyebrow">SEE THE POSSIBILITIES</span><h2 id={`${id}-title`}>What could your investment become?</h2><p>Explore an illustration over time. Adjust the assumptions to see what changes.</p></div><span className="projection-badge"><Calculator size={14}/>Scenario calculator</span></div>
    <div className="projection-layout"><div className="projection-controls">
      <div className="projection-control"><label htmlFor={`${id}-monthly`}>Monthly contribution</label><div className="projection-number"><span>₹</span><input id={`${id}-monthly`} type="number" min="0" max="10000000" step="100" value={monthlyAmount} onChange={event=>change({monthlyAmount:Number(event.target.value)})}/></div></div>
      <div className="projection-control"><div><label htmlFor={`${id}-months`}>Time horizon</label><output htmlFor={`${id}-months`}>{term}</output></div><input id={`${id}-months`} type="range" min="6" max="360" step="6" value={months} onChange={event=>change({months:Number(event.target.value)})}/><div className="range-labels"><span>6 months</span><span>30 years</span></div><div className="time-presets">{[[6,'6 months'],[60,'5 years'],[120,'10 years']].map(([value,label])=><button key={value} aria-pressed={months===value} onClick={()=>change({months:value})}>{label}</button>)}</div></div>
      <div className="projection-control"><div><label htmlFor={`${id}-return`}>Assumed annual return</label><output htmlFor={`${id}-return`}>{annualReturn}%</output></div><input id={`${id}-return`} type="range" min="-10" max="20" step="0.5" value={annualReturn} onChange={event=>change({annualReturn:Number(event.target.value)})}/><div className="range-labels"><span>−10%</span><span>20%</span></div></div>
    </div><div className="projection-output" aria-busy={busy}>
      {!valuationAvailable?<div className="projection-unavailable">Refresh your portfolio NAVs to include its current value in an illustration.</div>:error?<div className="projection-unavailable" role="alert"><p>{error}</p><button className="text-button" onClick={()=>setRetry(retry+1)}>Retry calculation<RefreshCw size={13}/></button></div>:!result?<div className="projection-unavailable" role="status"><RefreshCw size={18} className="spin"/>Calculating your illustration…</div>:<>
        <span className="projected-label">Illustrated value after {term}</span><strong className="projected-value">{money(result.projectedValue)}</strong>
        <div className="projection-totals"><span>{contributionsLabel}<strong>{money(result.totalContributions)}</strong></span><span>Estimated {result.estimatedGrowth<0?'change':'growth'}<strong className={result.estimatedGrowth<0?'negative':'positive'}>{money(result.estimatedGrowth)}</strong></span></div>
        <svg className="projection-chart" viewBox="0 0 600 166" role="img" aria-label={`Illustration after ${term}: ${contributionsLabel.toLowerCase()} ${money(result.totalContributions)}, value ${money(result.projectedValue)}, at an assumed ${annualReturn}% annual return.`}><line x1="16" y1="144" x2="584" y2="144" stroke="#e7edf5"/><polyline points={points('contributions')} fill="none" stroke="#bbc9dc" strokeWidth="3" strokeDasharray="6 5"/><polyline points={points('value')} fill="none" stroke="#3984ed" strokeWidth="3.5"/><text x="16" y="163">Today</text><text x="584" y="163" textAnchor="end">{term}</text></svg>
        <div className="projection-chart-key"><span><i/>Illustrated value</span><span><i/>{initialAmount>0?'Starting value + contributions':'Contributions'}</span></div>
      </>}
    </div></div>
    <p className="projection-footnote"><Info size={14}/><span>{initialAmount>0?`Starts with ${money(initialAmount,2)} of current simulated portfolio value, plus monthly contributions. `:'Starts with monthly contributions; no initial balance. '}Assumes a constant return and contributions at month-end. Excludes tax, fees and inflation. This is not a prediction or a Bharosa return forecast.</span></p>
  </section>;
}
