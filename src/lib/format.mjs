export const money = (value, digits = 0) => value == null || !Number.isFinite(Number(value)) ? 'Unavailable' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: digits }).format(Number(value));
export const dateLabel = (value) => {
  if (!value || !Number.isFinite(new Date(value).getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(value));
};
export const aumLabel = (metric) => metric?.status !== 'available' || metric.value == null ? '—' : `${money(Number(metric.value) / 10000000, 0)} Cr`;
export const horizonLabels = { under1: 'Under 1 year', '1to3': '1–3 years', '3to5': '3–5 years', '5plus': '5+ years' };
export const goalLabels = { wealth: 'Build wealth', retirement: 'Retirement', home: 'A new home', education: 'Education' };
export const comfortLabels = { steady: 'Steady', balanced: 'Balanced', growth: 'Growth' };
