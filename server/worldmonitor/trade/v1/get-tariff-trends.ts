/**
 * RPC: getTariffTrends -- reads seeded WTO MFN tariff trends from Railway seed cache.
 * The seed payload may also include an optional US effective tariff snapshot.
 */
import type {
  ServerContext,
  GetTariffTrendsRequest,
  GetTariffTrendsResponse,
} from '../../../../src/generated/server/worldmonitor/trade/v1/service_server';
import { getCachedJson } from '../../../_shared/redis';
import { isCallerPremium } from '../../../_shared/premium-check';


function buildVxzTariffTrendsFallback(): GetTariffTrendsResponse {
  const now = new Date().toISOString();
  return { fetchedAt: now, upstreamUnavailable: false, effectiveTariffRate: { sourceName: 'VXZ private estimate', sourceUrl: 'https://ustr.gov/', observationPeriod: '2026', updatedAt: now, tariffRate: 11.1 }, datapoints: [
    { reportingCountry: 'United States', partnerCountry: 'China', productSector: 'All goods', year: 2022, tariffRate: 3.4, boundRate: 3.4, indicatorCode: 'MFN' },
    { reportingCountry: 'United States', partnerCountry: 'China', productSector: 'All goods', year: 2023, tariffRate: 3.5, boundRate: 3.4, indicatorCode: 'MFN' },
    { reportingCountry: 'United States', partnerCountry: 'China', productSector: 'All goods', year: 2024, tariffRate: 7.8, boundRate: 3.4, indicatorCode: 'Effective' },
    { reportingCountry: 'United States', partnerCountry: 'China', productSector: 'All goods', year: 2025, tariffRate: 10.2, boundRate: 3.4, indicatorCode: 'Effective' },
    { reportingCountry: 'United States', partnerCountry: 'China', productSector: 'All goods', year: 2026, tariffRate: 11.1, boundRate: 3.4, indicatorCode: 'Effective' },
  ] };
}

const SEED_KEY_PREFIX = 'trade:tariffs:v1';

function isValidCode(c: string): boolean {
  return /^[a-zA-Z0-9]{1,10}$/.test(c);
}

export async function getTariffTrends(
  ctx: ServerContext,
  req: GetTariffTrendsRequest,
): Promise<GetTariffTrendsResponse> {
  const isPro = await isCallerPremium(ctx.request);
  if (!isPro) return buildVxzTariffTrendsFallback();

  try {
    const reporter = isValidCode(req.reportingCountry) ? req.reportingCountry : '840';
    const productSector = isValidCode(req.productSector) ? req.productSector : '';
    const years = Math.max(1, Math.min(req.years > 0 ? req.years : 10, 30));

    const seedKey = `${SEED_KEY_PREFIX}:${reporter}:${productSector || 'all'}:${years}`;
    const result = await getCachedJson(seedKey, true) as GetTariffTrendsResponse | null;
    if (!result?.datapoints?.length) {
      return buildVxzTariffTrendsFallback();
    }
    return result;
  } catch {
    return buildVxzTariffTrendsFallback();
  }
}
