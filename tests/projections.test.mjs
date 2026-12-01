import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProjection } from '../server/projections.mjs';

const base = { initialAmount: 10000, monthlyAmount: 5000, months: 60, annualReturn: 8 };
const currency = value => Math.round(value * 100) / 100;

test('zero-return projections equal initial value plus all monthly contributions', () => {
  const result = calculateProjection({ ...base, months: 6, annualReturn: 0 });
  assert.equal(result.projectedValue, 40000);
  assert.equal(result.totalContributions, 40000);
  assert.equal(result.estimatedGrowth, 0);
  assert.equal(result.series.length, 7);
  assert.deepEqual(result.series[0], { month: 0, contributions: 10000, value: 10000 });
  assert.deepEqual(result.series[6], { month: 6, contributions: 40000, value: 40000 });
});

test('effective annual return and month-end cash flows agree with the closed-form annuity', () => {
  const result = calculateProjection(base);
  const monthlyRate = (1 + base.annualReturn / 100) ** (1 / 12) - 1;
  const expected = base.initialAmount * (1 + monthlyRate) ** base.months
    + base.monthlyAmount * (((1 + monthlyRate) ** base.months - 1) / monthlyRate);
  assert.equal(result.projectedValue, currency(expected));
  assert.equal(result.totalContributions, 310000);
  assert.equal(result.estimatedGrowth, currency(expected - 310000));
  const oneMonth = calculateProjection({ ...base, initialAmount: 0, months: 1 });
  assert.equal(oneMonth.projectedValue, base.monthlyAmount);
  const twoMonths = calculateProjection({ ...base, initialAmount: 0, months: 2 });
  assert.equal(twoMonths.projectedValue, currency(base.monthlyAmount * (1 + monthlyRate) + base.monthlyAmount));
});

test('initial-only projection compounds the effective annual rate without inventing contributions', () => {
  const result = calculateProjection({ initialAmount: 123456.78, monthlyAmount: 0, months: 60, annualReturn: 7.25 });
  assert.equal(result.projectedValue, currency(123456.78 * 1.0725 ** 5));
  assert.equal(result.totalContributions, 123456.78);
  assert.ok(result.series.every(point => point.contributions === 123456.78));
});

test('negative return assumptions allow losses and preserve contribution totals', () => {
  const result = calculateProjection({ initialAmount: 10000, monthlyAmount: 0, months: 12, annualReturn: -10 });
  assert.equal(result.projectedValue, 9000);
  assert.equal(result.estimatedGrowth, -1000);
  assert.equal(result.totalContributions, 10000);
  assert.ok(result.series.slice(1).every((point, index) => point.value < result.series[index].value));
  const nearTotalLoss = calculateProjection({ initialAmount: 10000, monthlyAmount: 0, months: 12, annualReturn: -99 });
  assert.equal(nearTotalLoss.projectedValue, 100);
  assert.equal(nearTotalLoss.estimatedGrowth, -9900);
});

test('all-zero and small-decimal inputs remain finite through the complete series', () => {
  const zero = calculateProjection({ initialAmount: 0, monthlyAmount: 0, months: 360, annualReturn: 50 });
  assert.equal(zero.series.length, 361);
  assert.ok(zero.series.every(point => point.value === 0 && point.contributions === 0));
  const decimal = calculateProjection({ initialAmount: 0.01, monthlyAmount: 0.03, months: 360, annualReturn: 8 });
  const monthlyRate = Math.expm1(Math.log1p(0.08) / 12);
  let unrounded = 0.01;
  for (let month = 1; month <= 360; month++) {
    unrounded = unrounded * (1 + monthlyRate) + 0.03;
    assert.equal(decimal.series[month].month, month);
    assert.equal(decimal.series[month].contributions, currency(0.01 + 0.03 * month));
    assert.equal(decimal.series[month].value, currency(unrounded));
  }
  assert.equal(decimal.projectedValue, decimal.series.at(-1).value);
});

test('inputs are strict finite numbers within bounded horizons and assumptions', () => {
  for (const input of [undefined, null, [], 'input', {}]) assert.throws(() => calculateProjection(input), RangeError);
  for (const [field, invalid] of Object.entries({
    initialAmount: [-1, 1000000001, '10000', null, Infinity, NaN],
    monthlyAmount: [-1, 10000001, '5000', null, Infinity, NaN],
    months: [0, -1, 361, 1.5, '60', null, Infinity, NaN],
    annualReturn: [-100, 50.001, '8', null, Infinity, NaN],
  })) for (const value of invalid) assert.throws(() => calculateProjection({ ...base, [field]: value }), RangeError, `${field}: ${value}`);
});

test('unsafe output magnitudes are rejected even when individual inputs are within bounds', () => {
  assert.throws(() => calculateProjection({ initialAmount: 1000000000, monthlyAmount: 10000000, months: 360, annualReturn: 50 }),
    error => error instanceof RangeError && error.message.includes('currency range'));
});

test('projection is deterministic and does not mutate or invent assumptions', () => {
  const original = structuredClone(base);
  const result = calculateProjection(base);
  assert.deepEqual(result, calculateProjection(base));
  assert.deepEqual(base, original);
  for (const key of Object.keys(base)) assert.equal(result[key], base[key]);
});
