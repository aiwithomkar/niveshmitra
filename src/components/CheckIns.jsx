import { useState } from 'react';
import { ArrowRight, CalendarDays, Clock3, Target } from 'lucide-react';
import { dateLabel } from '../lib/format.mjs';

export default function CheckIns({ profile, portfolio, reviewStatus, personaConfirmed, hasHoldings, reviewing, refreshing, onReview, onFrequency, onPersona, onDiscover }) {
  const [showAll, setShowAll] = useState(false);
  const history = [...(portfolio.reviewHistory || [])].reverse();
  const busy = reviewing || refreshing;
  return <section className="checkins-section" aria-labelledby="checkins-title">
    <div className="explorer-heading"><div><span className="eyebrow">MAKE TIME FOR YOUR GOALS</span><h1 id="checkins-title">Regular check-ins</h1><p>Choose a quarterly or six-month rhythm to revisit your goals and investments. You approve any changes yourself.</p></div></div>
    {!hasHoldings ? <div className="portfolio-empty"><span className="empty-icon"><CalendarDays size={30} /></span><h2>Your check-ins start with your portfolio.</h2><p>After you confirm your first cart purchase, you can set a review rhythm and keep a record of your check-ins here.</p><button className="primary-button" onClick={onDiscover}>Explore funds <ArrowRight size={16} /></button></div>
      : <article className="portfolio-review-card checkins-schedule-card">
        <div className="card-topline"><span className="plan-card-icon"><CalendarDays size={19} /></span><h2>Your review schedule</h2></div>
        <p>Review your mix, fund observations, and changing goals before making a move.</p>
        <label className="review-frequency">Review frequency<select value={portfolio.reviewFrequencyMonths} onChange={event => onFrequency(Number(event.target.value))}><option value={3}>Quarterly · every 3 months</option><option value={6}>Every 6 months</option></select></label>
        <div className={`review-schedule${reviewStatus.due ? ' checkins-due' : ''}`}><span>{reviewStatus.due ? 'Review due' : 'Next review'}</span><strong>{reviewStatus.nextReviewAt ? dateLabel(reviewStatus.nextReviewAt) : 'Not scheduled yet'}</strong></div>
        {reviewStatus.lastReviewedAt && <p className="checkins-last-review"><Clock3 size={14} />Last reviewed {dateLabel(reviewStatus.lastReviewedAt)}</p>}
        {reviewStatus.goalChanged && <div className="goal-changed"><Target size={15} />Your details have changed since your portfolio was last reviewed.</div>}
        {!personaConfirmed && <div className="checkins-persona-note"><p>Complete your current persona before reviewing portfolio changes.</p><button className="text-button" onClick={onPersona}>{profile ? 'Review your persona' : 'Complete your details'} <ArrowRight size={15} /></button></div>}
        <button className="primary-button full-button" onClick={onReview} disabled={!personaConfirmed || busy}>{reviewing ? 'Preparing your review…' : refreshing ? 'Updating fund data…' : 'Review portfolio now'}<ArrowRight size={16} /></button>
        <p className="review-hint">You can review early. Scheduled reminders appear when you open the app; no automatic trades run.</p>
      </article>}
    {(hasHoldings || history.length > 0) && <section className="checkins-history" aria-labelledby="checkins-history-title">
      <div className="checkins-history-heading"><h2 id="checkins-history-title">Your check-in history</h2><span>{history.length} recorded</span></div>
      {history.length ? <><ul className="review-history">{(showAll ? history : history.slice(0, 6)).map(review => <li key={review.id}><strong>{dateLabel(review.reviewedAt)} · {review.kind === 'rebalance' ? 'Rebalanced' : 'Checked in'}</strong><span>{review.summary}</span></li>)}</ul>{history.length > 6 && <button className="text-button" onClick={() => setShowAll(value => !value)}>{showAll ? 'Show recent check-ins' : `View all ${history.length} check-ins`}</button>}</>
        : <p>Your first check-in will appear here after you review and confirm it.</p>}
    </section>}
  </section>;
}
