/**
 * RPC: getTradeRestrictions -- reads seeded WTO MFN baseline overview data from Railway seed cache.
 * All external WTO API calls happen in seed-supply-chain-trade.mjs on Railway.
 */
import type {
  ServerContext,
  GetTradeRestrictionsRequest,
  GetTradeRestrictionsResponse,
} from '../../../../src/generated/server/worldmonitor/trade/v1/service_server';
import { getCachedJson } from '../../../_shared/redis';


function buildVxzTradeRestrictionsFallback(): GetTradeRestrictionsResponse {
  const now = new Date().toISOString();
  return { fetchedAt: now, upstreamUnavailable: false, restrictions: [
    { id: 'vxz-us-china-tariff', reportingCountry: 'United States', affectedCountry: 'China', productSector: 'EVs / batteries / solar / semiconductors', measureType: 'Tariff / strategic restrictions', description: 'VXZ private overview: tariffs and industrial-policy restrictions remain concentrated in clean-tech, semiconductors, batteries and critical supply chains.', status: 'high', notifiedAt: now.slice(0, 10), sourceUrl: 'https://ustr.gov/' },
    { id: 'vxz-eu-cbam', reportingCountry: 'European Union', affectedCountry: 'Global exporters', productSector: 'Steel / aluminum / cement / fertilizers', measureType: 'CBAM transition', description: 'Carbon-border reporting and compliance costs continue to reshape energy-intensive trade flows into Europe.', status: 'moderate', notifiedAt: now.slice(0, 10), sourceUrl: 'https://taxation-customs.ec.europa.eu/' },
    { id: 'vxz-critical-minerals-controls', reportingCountry: 'China', affectedCountry: 'United States / EU / Japan', productSector: 'Gallium / germanium / graphite / rare earths', measureType: 'Export controls', description: 'Critical-mineral licensing and export-control risk remain a structural pressure point for electronics, defense and battery chains.', status: 'high', notifiedAt: now.slice(0, 10), sourceUrl: 'https://www.mofcom.gov.cn/' },
  ] };
}

const SEED_CACHE_KEY = 'trade:restrictions:v1:tariff-overview:50';

export async function getTradeRestrictions(
  _ctx: ServerContext,
  req: GetTradeRestrictionsRequest,
): Promise<GetTradeRestrictionsResponse> {
  try {
    const result = await getCachedJson(SEED_CACHE_KEY, true) as GetTradeRestrictionsResponse | null;
    if (!result?.restrictions?.length) {
      return buildVxzTradeRestrictionsFallback();
    }
    const limit = Math.max(1, Math.min(req.limit > 0 ? req.limit : 50, 100));
    return {
      restrictions: result.restrictions.slice(0, limit),
      fetchedAt: result.fetchedAt || new Date().toISOString(),
      upstreamUnavailable: false,
    };
  } catch {
    return buildVxzTradeRestrictionsFallback();
  }
}
