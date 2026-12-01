import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFundCatalogService } from '../server/bharosa-catalog.mjs';
import { hasRecentNav } from '../src/lib/fund-screening.mjs';

test('a fresh clone still has a usable fictional NAV even years after the fixture was written', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../public/data/funds.json', import.meta.url)));
  const instant = Date.parse('2030-05-01T12:00:00Z');
  const get = createFundCatalogService({ loadCache: async () => snapshot, now: () => instant });
  const demo = await get({ apiKey: '' });
  assert.ok(demo.funds.every(fund => hasRecentNav(fund, { now: instant })));
  assert.notEqual(snapshot.funds[0].nav.date, demo.funds[0].nav.date);
  const real = { ...snapshot, source: { ...snapshot.source, provider: 'Bharosa' } };
  const readReal = createFundCatalogService({ loadCache: async () => real, now: () => instant });
  assert.equal((await readReal({ apiKey: '' })).funds[0].nav.date, snapshot.funds[0].nav.date);
});
