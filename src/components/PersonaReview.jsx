import { ArrowRight, Check, ContactRound, Pencil, ShieldCheck } from 'lucide-react';
import { money } from '../lib/format.mjs';

export function AllocationBar({ allocation }) {
  return <div className="allocation-bar" aria-hidden="true">{allocation.map(part => <span className={part.assetClass} key={part.assetClass} style={{width: `${part.percent}%`}} />)}</div>;
}

export default function PersonaReview({ profile, persona, selectedId, onSelect, onConfirm, onEdit, confirmed, hasPortfolio = false }) {
  return <section className="persona-section" aria-labelledby="persona-title">
    <div className="profile-heading"><div className="eyebrow">BUILT AROUND YOU</div><h1 id="persona-title">Your starting point, {profile.name}.</h1><p>Review what your answers tell us, then choose a portfolio approach to explore.</p></div>
    <div className="persona-layout">
      <div className="persona-main">
        <article className="persona-card">
          <div className="persona-card-heading"><span className="persona-icon"><ContactRound size={28} strokeWidth={1.6} /></span><div><span className="eyebrow">YOUR INVESTOR PERSONA</span><h2>{persona.title}</h2></div><button className="text-button" onClick={onEdit}><Pencil size={14} /> Edit details</button></div>
          <p className="persona-summary">{persona.summary}</p>
          <dl className="persona-traits">{persona.traits.map(trait=><div key={trait.label}><dt>{trait.label}</dt><dd>{trait.value}</dd></div>)}</dl>
          <details className="persona-reasons"><summary>Why this persona?</summary><ul>{persona.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></details>
        </article>
        <fieldset className="portfolio-options"><legend>Choose a portfolio approach</legend><p className="section-description">Illustrative category mixes to guide your research. They have no portfolio performance history.</p>
          <div className="portfolio-grid">{persona.approaches.map((approach,index)=><label className={`portfolio-card${selectedId===approach.id?' selected':''}`} key={approach.id}>
            <div className="portfolio-card-top"><span className="portfolio-label">{index===0?'STARTING APPROACH':'ANOTHER WAY TO EXPLORE'}</span><input type="radio" name="portfolio-approach" value={approach.id} checked={selectedId===approach.id} onChange={()=>onSelect(approach.id)} aria-label={approach.title} /></div>
            <h3>{approach.title}</h3><p>{approach.description}</p>
            <AllocationBar allocation={approach.allocation} />
            <ul className="allocation-list">{approach.allocation.map(part=><li key={part.assetClass}><span><i className={part.assetClass} />{part.label}</span><strong>{part.percent}%</strong></li>)}</ul>
            <div className="allocation-example"><span>Illustration at {money(profile.monthlyAmount)}/month</span><strong>{approach.allocation.map(part=>`${money(profile.monthlyAmount*part.percent/100)} ${part.assetClass}`).join(' + ')}</strong></div>
          </label>)}</div>
        </fieldset>
        <div className="persona-actions"><button className="primary-button" disabled={!selectedId} onClick={onConfirm}>{hasPortfolio?'Confirm & review my portfolio':confirmed?'Continue to matching funds':'Confirm persona & explore funds'}<ArrowRight size={17} /></button><span><Check size={14} /> You approve every next step.</span></div>
      </div>
      <aside className="persona-aside"><span className="sidebar-message-icon"><ShieldCheck size={23} /></span><h2>A starting point.<br />Room to refine.</h2><p>Your persona changes as your needs do. You can edit your answers at any time.</p><h3>Before you explore</h3><ul>{persona.considerations.map(item=><li key={item}>{item}</li>)}</ul><p className="persona-note">No money moves in this prototype. Cart choices become simulated holdings only after you confirm.</p></aside>
    </div>
  </section>;
}
