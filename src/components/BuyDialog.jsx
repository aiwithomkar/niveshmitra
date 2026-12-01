import { useId, useRef, useState } from 'react';
import { ArrowRight, FlaskConical } from 'lucide-react';
import Modal from './Modal.jsx';
import { FundMark } from './FundDetails.jsx';
import FundIllustration from './FundIllustration.jsx';
import { createMockBuy } from '../lib/mock-portfolio.mjs';
import { deriveFundBudget } from '../lib/monthly-plan.mjs';
import { money } from '../lib/format.mjs';

const categoryMeanings = {
  corporate_bond: 'This fund lends to companies through bonds. Its value can change with interest rates and credit quality.',
  flexi_cap: 'This fund buys shares in companies of different sizes and can change that mix over time.',
  large_cap: 'This fund buys shares in larger, established companies.',
  mid_cap: 'This fund buys shares in medium-sized companies, which can have larger price swings.',
  large_mid_cap: 'This fund combines shares in larger and medium-sized companies.',
  multi_cap: 'This fund spreads its share investments across large, medium and smaller companies.',
  index_fund: 'This fund aims to follow a market index.',
  index: 'This fund aims to follow a market index.',
  liquid: 'This fund holds very short-term debt instruments. Its value can still change.',
  overnight: 'This fund holds instruments that mature the next day.',
  money_market: 'This fund holds short-term money-market instruments.',
  ultra_short_duration: 'This fund holds debt with a short exposure to interest-rate changes.',
  low_duration: 'This fund holds short-term debt; interest-rate changes can affect its value.',
  short_duration: 'This fund holds debt with a shorter exposure to interest-rate changes.',
  banking_psu: 'This fund lends mainly to banks and public-sector entities through debt instruments.',
};

function categoryMeaning(fund) {
  const rawCategory = String(fund.category || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_sebi$/, '');
  const category = { flexicap: 'flexi_cap', largecap: 'large_cap', midcap: 'mid_cap', multicap: 'multi_cap', large_and_mid_cap: 'large_mid_cap', banking_and_psu: 'banking_psu' }[rawCategory] || rawCategory;
  return categoryMeanings[category] || {
    equity: 'This fund invests in company shares, so its value moves with the market.',
    debt: 'This fund invests mainly in debt instruments; its value can change with interest rates and credit conditions.',
    hybrid: 'This fund combines company shares and bonds within one fund.',
  }[fund.assetClass] || 'Review the fund’s investments and history before choosing your amount.';
}

export default function BuyDialog({ fund, profile, approach, portfolio, initialAmount, editing = false, onApprove, onClose }) {
  const budget = deriveFundBudget({ fund, profile, approach, portfolio });
  const [amount, setAmount] = useState(() => {
    const initial = initialAmount ?? budget.monthlyAmount;
    return Number(initial) > 0 ? String(initial) : '';
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const amountInput = useRef(null);
  const id = useId();
  const formId = `${id}-cart-form`;
  const amountId = `${id}-amount`;
  const amountValue = Number(amount);
  const previewAmount = Number.isFinite(amountValue) && amountValue > 0 && amountValue <= 10000000 ? amountValue : 0;
  const remainingAfter = Math.max(0, Math.round((budget.totalRemaining - previewAmount) * 100) / 100);
  const usedWidth = budget.budget > 0 ? Math.min(100, Math.max(0, (budget.budget - budget.totalRemaining) / budget.budget * 100)) : 0;
  const addedWidth = budget.budget > 0 ? Math.min(100 - usedWidth, previewAmount / budget.budget * 100) : 0;
  const overShare = Math.max(0, Math.round((previewAmount - budget.remaining) * 100) / 100);
  const overTotal = Math.max(0, Math.round((previewAmount - budget.totalRemaining) * 100) / 100);
  const overageMessage = overShare > 0 && overTotal > 0
    ? `This is ${money(overShare, 2)} above this share’s remaining amount and ${money(overTotal, 2)} above the remaining monthly plan.`
    : overShare > 0 ? `This is ${money(overShare, 2)} above this share’s remaining amount.`
      : overTotal > 0 ? `This is ${money(overTotal, 2)} above the remaining monthly plan.` : '';
  const fundType = ['equity', 'debt', 'hybrid'].includes(fund.assetClass) ? fund.assetClass : 'similar';
  const zeroHint = budget.target <= 0 ? 'Your mix has no monthly share for this category. You can enter an amount to explore.'
    : budget.totalRemaining <= 0 ? 'Your monthly plan is already used or reserved in your cart. Enter an amount if you want to add more.'
      : 'This share is already used or reserved in your cart for this month. You can enter another amount.';

  async function addToCart(event) {
    event.preventDefault();
    if (submitting.current) return;
    // Reuse amount/NAV validation without storing or submitting a transaction.
    const validation = createMockBuy({ fund, amount: amountValue, id: 'cart-amount-validation' });
    if (!validation.ok) {
      setError(validation.error.replace('mock amount', 'amount').replace('mock buy', 'purchase simulation'));
      amountInput.current?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await onApprove({ fundId: fund.id, amount: amountValue });
      if (!result?.ok) setError(result?.error || 'Your cart could not be updated. Please try again.');
    } catch {
      setError('Your cart could not be updated. Please try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Modal title="Choose your amount" onClose={onClose}>
    <p className="buy-budget-simulation"><FlaskConical size={15} /><span>Simulated investment · No money moves</span></p>
    <div className="detail-name"><FundMark fund={fund} /><div><h3>{fund.name}</h3><p>Direct · Growth · {fund.categoryLabel}</p></div></div>
    <p className="buy-budget-category">{categoryMeaning(fund)}</p>
    <div className="buy-budget-context">
      <strong>{money(budget.target)} of your {money(budget.budget)} monthly plan</strong>
      <p>{budget.percent}% is for {budget.assetLabel.toLowerCase()}. Use one {fundType} fund or split this share between several.</p>
      <span>{money(budget.remaining)} left in this share for {budget.monthLabel}.</span>
    </div>
    <form id={formId} className="buy-form" onSubmit={addToCart} noValidate>
      <div className="field-group"><label htmlFor={amountId}>Investment amount</label><div className="field-currency"><span aria-hidden="true">₹</span><input ref={amountInput} id={amountId} autoFocus type="number" inputMode="decimal" min="0.01" max="10000000" step="0.01" value={amount} onChange={event => { setAmount(event.target.value); setError(''); }} aria-invalid={Boolean(error) || undefined} aria-describedby={`${id}-amount-hint${error ? ` ${id}-error` : ''}`} required disabled={busy} /></div><span id={`${id}-amount-hint`} className="field-hint">{budget.monthlyAmount > 0 ? 'Suggested from the amount left in this share. You can change it.' : zeroHint}</span></div>
      <div className="buy-budget-preview">
        <div className="buy-budget-preview-top"><span>{budget.monthLabel} plan</span><strong>{money(remainingAfter)} left after this item</strong></div>
        <div className="buy-budget-bar" aria-hidden="true"><span className="buy-budget-used" style={{ width: `${usedWidth}%` }} /><span className="buy-budget-adding" style={{ width: `${addedWidth}%` }} /></div>
        <p>{money(budget.totalRemaining)} available before this item · {money(budget.budget)} monthly plan</p>
      </div>
      {overageMessage && <p className="buy-budget-warning">{overageMessage} You can still add it to your cart.</p>}
    </form>
    <FundIllustration fund={fund} monthlyAmount={Number(amount)} />
    {error && <p id={`${id}-error`} role="alert" className="field-error buy-budget-error">{error}</p>}
    <button className="primary-button full-button buy-budget-submit" type="submit" form={formId} disabled={busy}>{busy ? editing ? 'Updating…' : 'Adding…' : editing ? 'Update cart' : 'Add to cart'}<ArrowRight size={16} /></button>
    <p className="buy-budget-checkout-note">You’ll review and confirm the cart before anything enters your portfolio.</p>
  </Modal>;
}
