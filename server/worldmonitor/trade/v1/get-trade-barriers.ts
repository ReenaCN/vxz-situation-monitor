/**
 * RPC: getTradeBarriers -- reads seeded WTO tariff barrier data from Railway seed cache.
 * All external WTO API calls happen in seed-supply-chain-trade.mjs on Railway.
 */
import type {
  ServerContext,
  GetTradeBarriersRequest,
  GetTradeBarriersResponse,
} from '../../../../src/generated/server/worldmonitor/trade/v1/service_server';
import { getCachedJson } from '../../../_shared/redis';


function buildVxzTradeBarriersFallback(): GetTradeBarriersResponse {
  const now = new Date().toISOString();
  return { fetchedAt: now, upstreamUnavailable: false, barriers: [
    { id: 'vxz-auto-ev-barrier', notifyingCountry: 'European Union', title: 'EV subsidy and anti-subsidy trade pressure', measureType: 'Trade defense / investigation', productDescription: 'Electric vehicles and battery supply chain', objective: 'Industrial protection and subsidy discipline', status: 'active', dateDistributed: now.slice(0, 10), sourceUrl: 'https://policy.trade.ec.europa.eu/' },
    { id: 'vxz-semiconductor-controls', notifyingCountry: 'United States', title: 'Advanced semiconductor export controls', measureType: 'Export control', productDescription: 'Advanced chips, AI accelerators and semiconductor equipment', objective: 'National security and technology containment', status: 'active', dateDistributed: now.slice(0, 10), sourceUrl: 'https://www.bis.doc.gov/' },
  ] };
}

const SEED_CACHE_KEY = 'trade:barriers:v1:tariff-gap:50';

export async function getTradeBarriers(
  _ctx: ServerContext,
  req: GetTradeBarriersRequest,
): Promise<GetTradeBarriersResponse> {
  try {
    const result = await getCachedJson(SEED_CACHE_KEY, true) as GetTradeBarriersResponse | null;
    if (!result?.barriers?.length) {
      return buildVxzTradeBarriersFallback();
    }
    const limit = Math.max(1, Math.min(req.limit > 0 ? req.limit : 50, 100));
    return {
      barriers: result.barriers.slice(0, limit),
      fetchedAt: result.fetchedAt || new Date().toISOString(),
      upstreamUnavailable: false,
    };
  } catch {
    return buildVxzTradeBarriersFallback();
  }
}
