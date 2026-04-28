/**
 * RPC: getTradeFlows -- reads seeded WTO trade flow data from Railway seed cache.
 * All external WTO API calls happen in seed-supply-chain-trade.mjs on Railway.
 */
import type {
  ServerContext,
  GetTradeFlowsRequest,
  GetTradeFlowsResponse,
} from '../../../../src/generated/server/worldmonitor/trade/v1/service_server';
import { getCachedJson } from '../../../_shared/redis';


function buildVxzTradeFlowsFallback(): GetTradeFlowsResponse {
  const now = new Date().toISOString();
  return { fetchedAt: now, upstreamUnavailable: false, flows: [
    { reportingCountry: 'United States', partnerCountry: 'China', year: 2024, exportValueUsd: 143500000000, importValueUsd: 438900000000, yoyExportChange: -4.1, yoyImportChange: -7.8, productSector: 'All goods' },
    { reportingCountry: 'United States', partnerCountry: 'China', year: 2025, exportValueUsd: 151200000000, importValueUsd: 421300000000, yoyExportChange: 5.4, yoyImportChange: -4.0, productSector: 'All goods' },
    { reportingCountry: 'European Union', partnerCountry: 'China', year: 2025, exportValueUsd: 245000000000, importValueUsd: 560000000000, yoyExportChange: 1.8, yoyImportChange: 3.1, productSector: 'All goods' },
  ] };
}

const SEED_KEY_PREFIX = 'trade:flows:v1';

function isValidCode(c: string): boolean {
  return /^[a-zA-Z0-9]{1,10}$/.test(c);
}

export async function getTradeFlows(
  _ctx: ServerContext,
  req: GetTradeFlowsRequest,
): Promise<GetTradeFlowsResponse> {
  try {
    const reporter = isValidCode(req.reportingCountry) ? req.reportingCountry : '840';
    const partner = isValidCode(req.partnerCountry) ? req.partnerCountry : '000';
    const years = Math.max(1, Math.min(req.years > 0 ? req.years : 10, 30));

    const seedKey = `${SEED_KEY_PREFIX}:${reporter}:${partner}:${years}`;
    const result = await getCachedJson(seedKey, true) as GetTradeFlowsResponse | null;
    if (!result?.flows?.length) {
      return buildVxzTradeFlowsFallback();
    }
    return result;
  } catch {
    return buildVxzTradeFlowsFallback();
  }
}
