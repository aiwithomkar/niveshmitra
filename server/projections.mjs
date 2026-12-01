const MAX_SAFE_CURRENCY = Number.MAX_SAFE_INTEGER / 100;

function boundedNumber(value, name, minimum, maximum) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} must be a finite number from ${minimum} to ${maximum}.`);
  }
  return value;
}

function roundedCurrency(value) {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_SAFE_CURRENCY) {
    throw new RangeError('This projection exceeds the supported currency range. Reduce its amount, return assumption, or duration.');
  }
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * A hypothetical cash-flow projection, not a forecast or a fund recommendation.
 * annualReturn is an effective annual percentage. Contributions occur at each
 * month-end; no taxes, fees, inflation, or market-volatility model is implied.
 * Keep full precision internally and round only the returned currency fields.
 */
export function calculateProjection(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Provide an object containing the projection inputs.');
  }
  const initialAmount = boundedNumber(input.initialAmount, 'initialAmount', 0, 1_000_000_000);
  const monthlyAmount = boundedNumber(input.monthlyAmount, 'monthlyAmount', 0, 10_000_000);
  const months = boundedNumber(input.months, 'months', 1, 360);
  if (!Number.isInteger(months)) throw new RangeError('months must be a whole number.');
  const annualReturn = boundedNumber(input.annualReturn, 'annualReturn', -99, 50);
  const monthlyRate = Math.expm1(Math.log1p(annualReturn / 100) / 12);
  let balance = initialAmount;
  const series = [{ month: 0, contributions: roundedCurrency(initialAmount), value: roundedCurrency(initialAmount) }];
  for (let month = 1; month <= months; month++) {
    balance = balance * (1 + monthlyRate) + monthlyAmount;
    series.push({ month, contributions: roundedCurrency(initialAmount + monthlyAmount * month), value: roundedCurrency(balance) });
  }
  const totalContributions = initialAmount + monthlyAmount * months;
  return { initialAmount, monthlyAmount, months, annualReturn,
    totalContributions: roundedCurrency(totalContributions), projectedValue: roundedCurrency(balance),
    estimatedGrowth: roundedCurrency(balance - totalContributions), series };
}
