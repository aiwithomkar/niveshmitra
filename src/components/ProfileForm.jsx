import { useId, useRef, useState } from 'react';
import { ArrowRight, Check, ShieldCheck, Target, Clock, TrendingUp } from 'lucide-react';

const goals = [
  { value: 'wealth', label: 'Build long-term wealth' },
  { value: 'retirement', label: 'Plan for retirement' },
  { value: 'home', label: 'Save for a home' },
  { value: 'education', label: 'Fund an education' },
];

const horizons = [
  { value: 'under1', label: 'Less than 1 year' },
  { value: '1to3', label: '1–3 years' },
  { value: '3to5', label: '3–5 years' },
  { value: '5plus', label: 'More than 5 years' },
];

const comfortOptions = [
  { value: 'steady', label: 'Steady', description: 'I prefer smaller ups and downs.', Icon: ShieldCheck },
  { value: 'balanced', label: 'Balanced', description: 'I can handle some market swings.', Icon: Target },
  { value: 'growth', label: 'Growth', description: 'I’m comfortable with bigger swings.', Icon: TrendingUp },
];

function startProfile(initialProfile) {
  return {
    name: initialProfile?.name ?? '',
    age: initialProfile?.age == null ? '' : String(initialProfile.age),
    monthlyAmount: initialProfile?.monthlyAmount == null ? '' : String(initialProfile.monthlyAmount),
    goal: initialProfile?.goal ?? 'wealth',
    horizon: initialProfile?.horizon ?? '',
    comfort: initialProfile?.comfort ?? '',
  };
}

function validate(profile) {
  const errors = {};
  const name = profile.name.trim();
  const age = Number(profile.age);
  const amount = Number(profile.monthlyAmount);

  if (name.length < 2 || name.length > 60) errors.name = 'Enter a name between 2 and 60 characters.';
  if (!profile.age || !Number.isInteger(age) || age < 18 || age > 100) {
    errors.age = 'Enter an age from 18 to 100. This flow is for adults.';
  }
  if (!profile.monthlyAmount || !Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    errors.monthlyAmount = 'Enter a monthly amount above ₹0 and up to ₹1,00,00,000.';
  }
  if (!goals.some(({ value }) => value === profile.goal)) errors.goal = 'Choose an investment goal.';
  if (!horizons.some(({ value }) => value === profile.horizon)) errors.horizon = 'Choose when you expect to need this money.';
  if (!comfortOptions.some(({ value }) => value === profile.comfort)) errors.comfort = 'Choose the level of ups and downs you are comfortable with.';
  return errors;
}

export default function ProfileForm({ initialProfile, onSubmit, onDraftChange, storageAvailable = true }) {
  const [profile, setProfile] = useState(() => startProfile(initialProfile));
  const [errors, setErrors] = useState({});
  const [exampleFilled, setExampleFilled] = useState(false);
  const formRef = useRef(null);
  const id = useId();
  const fieldId = (name) => `${id}-${name}`;
  const errorId = (name) => `${id}-${name}-error`;

  function update(name, value) {
    const nextProfile = { ...profile, [name]: value };
    setProfile(nextProfile);
    onDraftChange?.(nextProfile);
    setErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    setExampleFilled(false);
  }

  function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validate(profile);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const firstInvalid = Object.keys(nextErrors)[0];
      formRef.current?.querySelector(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    onSubmit({
      name: profile.name.trim(),
      age: Number(profile.age),
      monthlyAmount: Number(profile.monthlyAmount),
      goal: profile.goal,
      horizon: profile.horizon,
      comfort: profile.comfort,
    });
  }

  function fillExample() {
    const example = { name: 'Riya', age: '29', monthlyAmount: '10000', goal: 'wealth', horizon: '5plus', comfort: 'balanced' };
    setProfile(example);
    onDraftChange?.(example);
    setErrors({});
    setExampleFilled(true);
  }

  const inputProps = (name) => ({
    id: fieldId(name),
    name,
    value: profile[name],
    onChange: (event) => update(name, event.target.value),
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? errorId(name) : undefined,
  });

  const fieldError = (name) => errors[name]
    ? <span className="field-error" id={errorId(name)}>{errors[name]}</span>
    : null;

  return (
    <section className="profile-section" aria-labelledby={`${id}-title`}>
      <div className="profile-heading">
        <h1 id={`${id}-title`}>A few details. A clearer starting point.</h1>
        <p>Tell us what you’re investing for. Build your investor persona, then explore funds that fit your starting point.</p>
      </div>

      <div className="profile-layout">
        <form ref={formRef} className="profile-card" onSubmit={handleSubmit} noValidate>
          <fieldset className="profile-fieldset">
            <legend>About you</legend>
            <div className="profile-fields">
              <div className="field-group">
                <label htmlFor={fieldId('name')}>What should we call you?</label>
                <input {...inputProps('name')} type="text" autoComplete="given-name" placeholder="Your first name" maxLength={60} required />
                {fieldError('name')}
              </div>
              <div className="field-group">
                <label htmlFor={fieldId('age')}>Your age</label>
                <input {...inputProps('age')} type="number" inputMode="numeric" min="18" max="100" step="1" placeholder="e.g. 29" required />
                {fieldError('age')}
              </div>
            </div>
          </fieldset>

          <fieldset className="profile-fieldset">
            <legend>Your investment plan</legend>
            <div className="profile-fields">
              <div className="field-group">
                <label htmlFor={fieldId('monthlyAmount')}>Monthly investment</label>
                <div className="field-currency">
                  <span aria-hidden="true">₹</span>
                  <input {...inputProps('monthlyAmount')} type="number" inputMode="decimal" min="0.01" max="10000000" step="any" placeholder="10,000" required />
                </div>
                {fieldError('monthlyAmount')}
                <span className="field-hint">An amount you’re comfortable setting aside.</span>
              </div>
              <div className="field-group">
                <label htmlFor={fieldId('goal')}>What are you investing for?</label>
                <select {...inputProps('goal')} required>
                  {goals.map((goal) => <option key={goal.value} value={goal.value}>{goal.label}</option>)}
                </select>
                {fieldError('goal')}
              </div>
            </div>
          </fieldset>

          <fieldset className="profile-fieldset">
            <legend>Your time &amp; comfort</legend>
            <div className="field-group profile-horizon">
              <label htmlFor={fieldId('horizon')}>When might you need this money?</label>
              <select {...inputProps('horizon')} required>
                <option value="" disabled>Select a time horizon</option>
                {horizons.map((horizon) => <option key={horizon.value} value={horizon.value}>{horizon.label}</option>)}
              </select>
              {fieldError('horizon')}
            </div>
            <fieldset className="choice-fieldset" aria-describedby={errors.comfort ? errorId('comfort') : `${id}-comfort-hint`}>
              <legend>How do you feel about market ups and downs?</legend>
              <div className="choice-grid">
                {comfortOptions.map(({ value, label, description, Icon }) => (
                  <label className={`choice-card${profile.comfort === value ? ' is-selected' : ''}`} key={value}>
                    <input
                      type="radio"
                      name="comfort"
                      value={value}
                      checked={profile.comfort === value}
                      onChange={() => update('comfort', value)}
                      aria-invalid={errors.comfort ? true : undefined}
                      aria-describedby={errors.comfort ? errorId('comfort') : undefined}
                      required
                    />
                    <span className="choice-card-top"><Icon size={19} strokeWidth={1.7} aria-hidden="true" /><span className="choice-check" aria-hidden="true">{profile.comfort === value && <Check size={12} strokeWidth={2.5} />}</span></span>
                    <strong>{label}</strong>
                    <span className="choice-description">{description}</span>
                  </label>
                ))}
              </div>
              {fieldError('comfort')}
              <p className="field-hint" id={`${id}-comfort-hint`}>A starting preference, not a complete risk assessment.</p>
            </fieldset>
          </fieldset>

          <div className="profile-actions">
            <button className="primary-button" type="submit">Build my persona <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="secondary-button" type="button" onClick={fillExample}>Try an example</button>
          </div>
          {Object.keys(errors).length > 0 && <p className="field-error profile-status" role="alert">Please check the highlighted details to continue.</p>}
          {exampleFilled && <p className="profile-status" role="status">Sample details for Riya filled. Adjust anything, then build and review your persona.</p>}
          <p className="profile-privacy"><ShieldCheck size={15} aria-hidden="true" />{storageAvailable ? 'Saved on this device as you type. No account needed.' : 'Storage unavailable. Your details remain in this session only.'}</p>
        </form>

        <aside className="profile-aside" aria-labelledby={`${id}-aside-title`}>
          <div className="profile-illustration" aria-hidden="true">
            <span className="profile-route-icon"><Target size={30} strokeWidth={1.5} /></span>
            <span className="profile-route-line" />
            <span className="profile-route-icon"><Clock size={25} strokeWidth={1.5} /></span>
            <span className="profile-route-line" />
            <span className="profile-route-icon"><TrendingUp size={30} strokeWidth={1.5} /></span>
          </div>
          <h2 id={`${id}-aside-title`}>Built around you.</h2>
          <p>Good investing starts with your goals, your timeline, and your comfort.</p>
          <ol className="profile-next-steps">
            <li><span className="profile-step-number">1</span><div><h3>Tell us a little</h3><p>Just the basics. No email, PAN, or bank details.</p></div></li>
            <li><span className="profile-step-number">2</span><div><h3>Review your persona</h3><p>Check how your goal, timeline, and comfort shape your starting point.</p></div></li>
            <li><span className="profile-step-number">3</span><div><h3>Explore funds</h3><p>See fund illustrations, choose your amounts, then add funds to your cart.</p></div></li>
          </ol>
          <div className="profile-aside-note"><ShieldCheck size={18} aria-hidden="true" /><p>Explore first. No money moves in this preview.</p></div>
        </aside>
      </div>
    </section>
  );
}
