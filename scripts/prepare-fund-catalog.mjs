import { prepareFundCatalog, writeFundCatalog } from '../server/bharosa-catalog.mjs';

const refresh = process.argv.includes('--refresh');
try {
  const catalog = await prepareFundCatalog({ refresh });
  await writeFundCatalog(catalog);
  console.log(JSON.stringify({
    mode: catalog.source.mode, retrievedAt: catalog.source.retrievedAt,
    funds: catalog.funds.length, categories: [...new Set(catalog.funds.map(fund => fund.assetClass))],
    completeThreeYearReturns: catalog.funds.filter(fund => fund.returns.threeYear.status === 'available').length,
    partialEndpointErrors: catalog.errors.length, refreshError: catalog.refreshError?.code ?? null,
  }, null, 2));
  if (refresh && catalog.refreshError) process.exitCode = 1;
} catch {
  console.error('Fund catalog unavailable. No credentials or provider error details were logged.');
  process.exitCode = 1;
}
